import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    loadQuadroBranco,
    loadFuturoDigital,
    loadMultifile,
    BroadcastBus
} from './helpers/dom-sandbox.mjs';

describe('Pillar 1: Transform, Canvas & Geometry Math', () => {
    describe('Ink Canvas Shapes & Coordinate Math (index.html)', () => {
        it('draws straight line with exact start and end coordinates', () => {
            const env = loadQuadroBranco();
            env.features.ink.setup();
            env.features.ink.ctx.ops.length = 0;

            env.features.ink.drawShape('line', 10, 20, 310, 220);

            const moves = env.features.ink.ctx.ops.filter(o => o.op === 'moveTo');
            const lines = env.features.ink.ctx.ops.filter(o => o.op === 'lineTo');
            const strokes = env.features.ink.ctx.ops.filter(o => o.op === 'stroke');
            assert.equal(moves.length, 1);
            assert.deepEqual({ x: moves[0].x, y: moves[0].y }, { x: 10, y: 20 });
            assert.equal(lines.length, 1);
            assert.deepEqual({ x: lines[0].x, y: lines[0].y }, { x: 310, y: 220 });
            assert.equal(strokes.length, 1);
            env.timers.clearAll();
        });

        it('normalizes reversed rectangle drag (bottom-right to top-left) to non-negative width/height', () => {
            const env = loadQuadroBranco();
            env.features.ink.setup();
            env.features.ink.ctx.ops.length = 0;

            env.features.ink.drawShape('rect', 400, 300, 120, 80);

            const rects = env.features.ink.ctx.ops.filter(o => o.op === 'strokeRect');
            assert.equal(rects.length, 1);
            assert.equal(rects[0].x, 120);
            assert.equal(rects[0].y, 80);
            assert.equal(rects[0].w, 280);
            assert.equal(rects[0].h, 220);
            env.timers.clearAll();
        });

        it('computes ellipse center/radii accurately and guards against zero-radius collapse', () => {
            const env = loadQuadroBranco();
            env.features.ink.setup();
            env.features.ink.ctx.ops.length = 0;

            // Normal ellipse
            env.features.ink.drawShape('circle', 200, 100, 100, 300);
            // Zero-area click (x1===x2, y1===y2)
            env.features.ink.drawShape('circle', 50, 50, 50, 50);

            const ellipses = env.features.ink.ctx.ops.filter(o => o.op === 'ellipse');
            assert.equal(ellipses.length, 2);
            assert.equal(ellipses[0].x, 150);
            assert.equal(ellipses[0].y, 200);
            assert.equal(ellipses[0].rx, 50);
            assert.equal(ellipses[0].ry, 100);
            // Minimum radius floor >= 1 prevents degenerate zero-radius ellipse
            assert.equal(ellipses[1].x, 50);
            assert.equal(ellipses[1].y, 50);
            assert.equal(ellipses[1].rx, 1);
            assert.equal(ellipses[1].ry, 1);
            env.timers.clearAll();
        });

        it('computes trigonometric arrow head wings (headlen=16, ±30 deg) accurately across quadrants', () => {
            const env = loadQuadroBranco();
            env.features.ink.setup();

            const cases = [
                { name: 'East (0 rad)', x1: 0, y1: 0, x2: 100, y2: 0 },
                { name: 'South (+π/2)', x1: 50, y1: 50, x2: 50, y2: 200 },
                { name: 'North-West (-3π/4)', x1: 200, y1: 200, x2: 100, y2: 100 }
            ];

            for (const c of cases) {
                env.features.ink.ctx.ops.length = 0;
                env.features.ink.drawShape('arrow', c.x1, c.y1, c.x2, c.y2);

                const lineOps = env.features.ink.ctx.ops.filter(o => o.op === 'lineTo');
                assert.equal(lineOps.length, 3, `${c.name}: shaft + 2 wings`);

                const angle = Math.atan2(c.y2 - c.y1, c.x2 - c.x1);
                const headlen = 16;
                const expectedWing1 = {
                    x: c.x2 - headlen * Math.cos(angle - Math.PI / 6),
                    y: c.y2 - headlen * Math.sin(angle - Math.PI / 6)
                };
                const expectedWing2 = {
                    x: c.x2 - headlen * Math.cos(angle + Math.PI / 6),
                    y: c.y2 - headlen * Math.sin(angle + Math.PI / 6)
                };

                assert.ok(Math.abs(lineOps[1].x - expectedWing1.x) < 1e-9, `${c.name} wing1 x`);
                assert.ok(Math.abs(lineOps[1].y - expectedWing1.y) < 1e-9, `${c.name} wing1 y`);
                assert.ok(Math.abs(lineOps[2].x - expectedWing2.x) < 1e-9, `${c.name} wing2 x`);
                assert.ok(Math.abs(lineOps[2].y - expectedWing2.y) < 1e-9, `${c.name} wing2 y`);

                // Wing lengths must equal headlen (16px)
                const dist1 = Math.hypot(lineOps[1].x - c.x2, lineOps[1].y - c.y2);
                const dist2 = Math.hypot(lineOps[2].x - c.x2, lineOps[2].y - c.y2);
                assert.ok(Math.abs(dist1 - 16) < 1e-9);
                assert.ok(Math.abs(dist2 - 16) < 1e-9);
            }
            env.timers.clearAll();
        });

        it('guards against NaN, Infinity, and -Infinity coordinates in drawShape/start/draw', () => {
            const env = loadQuadroBranco();
            env.features.ink.setup();
            env.features.ink.ctx.ops.length = 0;

            env.features.ink.drawShape('line', NaN, 0, 100, 100);
            env.features.ink.drawShape('rect', 0, Infinity, 100, 100);
            env.features.ink.drawShape('circle', 0, 0, -Infinity, 50);
            env.features.ink.drawShape('arrow', 10, 20, 30, NaN);

            assert.equal(env.features.ink.ctx.ops.length, 0, 'No canvas ops should be emitted for non-finite coordinates');

            env.features.ink.start({ clientX: NaN, clientY: 10 });
            assert.equal(env.features.ink.isDrawing, false);

            env.features.ink.start({ clientX: 10, clientY: 20 });
            assert.equal(env.features.ink.isDrawing, true);
            env.features.ink.draw({ clientX: Infinity, clientY: 30 });
            assert.equal(env.features.ink.lastX, 10);
            assert.equal(env.features.ink.lastY, 20);
            env.timers.clearAll();
        });

        it('preserves coordinate x=0 or y=0 on shape stop (falsy zero coordinate guard)', () => {
            const bus = new BroadcastBus();
            const env = loadQuadroBranco({ bus });
            env.features.ink.setup();
            env.features.ink.setTool('line');
            env.features.ink.start({ clientX: 100, clientY: 100 });
            env.features.ink.draw({ clientX: 50, clientY: 50 });
            env.features.ink.stop({ clientX: 0, clientY: 0 });

            const shapeMsg = bus.messages.find(m => m.data.type === 'ink_shape');
            assert.ok(shapeMsg);
            assert.deepEqual(shapeMsg.data.to, { x: 0, y: 0 });
            env.timers.clearAll();
        });

        it('preserves canvas artwork on window resize and restores brush properties', () => {
            const env = loadQuadroBranco({ innerWidth: 1280, innerHeight: 720 });
            env.features.ink.setup();
            env.features.ink.setColor('#4facfe');
            const canvas = env.document.getElementById('ink-canvas');
            assert.equal(canvas.width, 1280);
            assert.equal(canvas.height, 720);

            env.features.ink.ctx.ops.length = 0;
            env.window.innerWidth = 1920;
            env.window.innerHeight = 1080;
            env.features.ink.resize();

            assert.equal(canvas.width, 1920);
            assert.equal(canvas.height, 1080);
            const drawImages = env.features.ink.ctx.ops.filter(o => o.op === 'drawImage');
            assert.equal(drawImages.length, 1);
            assert.equal(drawImages[0].srcWidth, 1280);
            assert.equal(drawImages[0].srcHeight, 720);
            assert.equal(env.features.ink.ctx.strokeStyle, '#4facfe');
            assert.equal(env.features.ink.ctx.lineCap, 'round');
            assert.equal(env.features.ink.ctx.lineJoin, 'round');
            env.timers.clearAll();
        });
    });

    describe('Multifile Ink DPR Scaling & Quadratic Bézier Midpoints (proj-multifile/features.js)', () => {
        it('guards against zero-dimension canvas getImageData on initial resize and applies DPR scaling', () => {
            const env = loadMultifile({ innerWidth: 1000, innerHeight: 500, devicePixelRatio: 2 });
            const canvas = env.document.getElementById('ink-canvas');
            assert.equal(canvas.width, 2000);
            assert.equal(canvas.height, 1000);
            assert.equal(canvas.style.width, '1000px');
            assert.equal(canvas.style.height, '500px');
            assert.deepEqual(env.features.ink.ctx.transform, [2, 0, 0, 2, 0, 0]);
            env.timers.clearAll();
        });

        it('computes smooth quadratic Bézier midpoint control curves and broadcasts ink_stroke_v2', () => {
            const bus = new BroadcastBus();
            const env = loadMultifile({ bus });
            env.state.channel = new env.window.BroadcastChannel('quadro_branco_sync');
            env.features.ink.toggle();
            env.features.ink.ctx.ops.length = 0;

            env.features.ink.start({ clientX: 0, clientY: 0 });
            env.features.ink.draw({ clientX: 20, clientY: 40 });
            env.features.ink.draw({ clientX: 60, clientY: 80 });

            const curves = env.features.ink.ctx.ops.filter(o => o.op === 'quadraticCurveTo');
            assert.equal(curves.length, 1);
            // Midpoint of p1(20,40) and p2(60,80) is (40,60), control point is p1(20,40)
            assert.equal(curves[0].cpx, 20);
            assert.equal(curves[0].cpy, 40);
            assert.equal(curves[0].x, 40);
            assert.equal(curves[0].y, 60);

            const strokeMsg = bus.messages.find(m => m.data.type === 'ink_stroke_v2');
            assert.ok(strokeMsg);
            assert.deepEqual(strokeMsg.data.from, { x: 0, y: 0 });
            assert.deepEqual(strokeMsg.data.control, { x: 20, y: 40 });
            assert.deepEqual(strokeMsg.data.to, { x: 40, y: 60 });
            env.timers.clearAll();
        });
    });

    describe('Zoom Clamping & Optical Typography Scaling', () => {
        it('clamps Ctrl+wheel manual zoom strictly within [0.5, 5.0] in index.html', () => {
            const env = loadQuadroBranco();

            // Non-Ctrl wheel must not alter --manual-zoom
            env.document.dispatchEvent({ type: 'wheel', ctrlKey: false, deltaY: -100 });
            assert.equal(env.document.documentElement.style.getPropertyValue('--manual-zoom'), '');

            // Zoom out past floor (0.5)
            for (let i = 0; i < 20; i++) {
                env.document.dispatchEvent({ type: 'wheel', ctrlKey: true, deltaY: 100 });
            }
            assert.equal(parseFloat(env.document.documentElement.style.getPropertyValue('--manual-zoom')), 0.5);

            // Zoom in past ceiling (5.0)
            for (let i = 0; i < 80; i++) {
                env.document.dispatchEvent({ type: 'wheel', ctrlKey: true, deltaY: -100 });
            }
            assert.equal(parseFloat(env.document.documentElement.style.getPropertyValue('--manual-zoom')), 5);
            env.timers.clearAll();
        });

        it('clamps Ctrl+wheel title scale strictly within [0.5, 2.0] in futuro-digital.html', () => {
            const env = loadFuturoDigital();

            for (let i = 0; i < 30; i++) {
                env.document.dispatchEvent({ type: 'wheel', ctrlKey: true, deltaY: 100 });
            }
            assert.equal(parseFloat(env.document.documentElement.style.getPropertyValue('--text-scale')), 0.5);

            for (let i = 0; i < 60; i++) {
                env.document.dispatchEvent({ type: 'wheel', ctrlKey: true, deltaY: -100 });
            }
            assert.equal(parseFloat(env.document.documentElement.style.getPropertyValue('--text-scale')), 2);
            env.timers.clearAll();
        });

        it('enforces optical typography scaling monotonicity, bounds, and NaN/Infinity/negative guards', () => {
            const env = loadQuadroBranco();
            const getProps = () => ({
                factor: parseFloat(env.ui.els.mainText.style.getPropertyValue('--scale-factor')),
                weight: parseFloat(env.ui.els.mainText.style.getPropertyValue('--optical-weight')),
                spacing: env.ui.els.mainText.style.getPropertyValue('--optical-spacing'),
                lh: parseFloat(env.ui.els.mainText.style.getPropertyValue('--optical-lh'))
            });

            // Short text (<= 15 chars): max scale 1.0, weight 900, spacing 0.000em, lh 1.10
            env.ui.updateOpticalScaling(10);
            const pShort = getProps();
            assert.equal(pShort.factor, 1.0);
            assert.equal(pShort.weight, 900);
            assert.equal(pShort.spacing, '0.000em');
            assert.equal(pShort.lh, 1.1);

            // Monotonic decrease as charCount grows
            let prevFactor = pShort.factor;
            for (const len of [20, 50, 100, 145, 300]) {
                env.ui.updateOpticalScaling(len);
                const p = getProps();
                assert.ok(p.factor <= prevFactor, `factor should decrease monotonically at len=${len}`);
                assert.ok(p.factor >= 0.35 && p.factor <= 1.0);
                assert.ok(p.weight >= 500 && p.weight <= 900);
                assert.ok(p.lh >= 1.1 && p.lh <= 1.5);
                prevFactor = p.factor;
            }

            // Long text floor (charCount = 500 -> factor 0.35, weight 500, spacing 0.050em, lh 1.50)
            env.ui.updateOpticalScaling(500);
            const pLong = getProps();
            assert.equal(pLong.factor, 0.35);
            assert.equal(pLong.weight, 500);
            assert.equal(pLong.spacing, '0.050em');
            assert.equal(pLong.lh, 1.5);

            // Guards: NaN, negative, Infinity
            for (const bad of [NaN, -50, 0]) {
                env.ui.updateOpticalScaling(bad);
                const p = getProps();
                assert.equal(p.factor, 1.0);
                assert.ok(Number.isFinite(p.weight));
                assert.ok(Number.isFinite(p.lh));
            }
            env.ui.updateOpticalScaling(Infinity);
            assert.equal(getProps().factor, 0.35);
            env.timers.clearAll();
        });
    });

    describe('Undo/Redo History & Queue Stack Invariants (index.html)', () => {
        it('maintains history deduplication, strict index bounds, FIFO queue priority, and nav visibility', () => {
            const env = loadQuadroBranco();

            // Push items with consecutive duplicate
            env.app.showContent('Slide 1');
            env.app.showContent('Slide 1'); // duplicate ignored
            env.app.showContent('Slide 2');
            env.app.showContent('Slide 3');

            assert.deepEqual(structuredClone(env.state.history), ['Slide 1', 'Slide 2', 'Slide 3']);
            assert.equal(env.state.historyIndex, 2);
            assert.equal(env.document.getElementById('nav-left').classList.contains('visible'), true);
            assert.equal(env.document.getElementById('nav-right').classList.contains('visible'), false);

            // Navigate backward beyond floor (must stay >= 0)
            env.app.navHistory('back');
            assert.equal(env.state.historyIndex, 1);
            assert.equal(env.ui.els.mainText.innerText, 'Slide 2');
            env.app.navHistory('back');
            assert.equal(env.state.historyIndex, 0);
            assert.equal(env.ui.els.mainText.innerText, 'Slide 1');
            env.app.navHistory('back'); // underflow guard
            assert.equal(env.state.historyIndex, 0);
            assert.equal(env.document.getElementById('nav-left').classList.contains('visible'), false);
            assert.equal(env.document.getElementById('nav-right').classList.contains('visible'), true);

            // Queue item takes priority on forward navigation (FIFO)
            env.ui.els.input.innerText = 'Queued A';
            env.app.addToQueue();
            env.ui.els.input.innerText = 'Queued B';
            env.app.addToQueue();
            assert.equal(env.state.queue.length, 2);

            env.app.navHistory('fwd');
            assert.equal(env.ui.els.mainText.innerText, 'Queued A');
            assert.equal(env.state.queue.length, 1);

            env.app.navHistory('fwd');
            assert.equal(env.ui.els.mainText.innerText, 'Queued B');
            assert.equal(env.state.queue.length, 0);

            // Forward navigation beyond ceiling must stay clamped to history.length - 1
            const topIdx = env.state.history.length - 1;
            assert.equal(env.state.historyIndex, topIdx);
            env.app.navHistory('fwd');
            assert.equal(env.state.historyIndex, topIdx);
            env.timers.clearAll();
        });
    });

    describe('Procedural Waves & Particle Collision Avoidance (futuro-digital.html)', () => {
        it('renders all 3 wave models with finite geometry and proper closure points', () => {
            const env = loadFuturoDigital({ stageRect: { left: 0, top: 0, right: 1920, bottom: 1080, width: 1920, height: 1080 } });
            const canvas = env.document.getElementById('waves-canvas');
            const ctx = canvas.getContext('2d');

            for (const [btnId, expectedLabel] of [
                ['btn-wave-model-1', 'Mod. 1 (Rodapé)'],
                ['btn-wave-model-2', 'Mod. 2 (Fita Base)'],
                ['btn-wave-model-3', 'Mod. 3 (Curva Base)']
            ]) {
                ctx.ops.length = 0;
                env.document.getElementById(btnId).click();
                env.timers.runAnimationFrame();

                assert.equal(env.document.getElementById('val-wave-model').textContent, expectedLabel);
                const fills = ctx.ops.filter(o => o.op === 'fill');
                const lineTos = ctx.ops.filter(o => o.op === 'lineTo');
                assert.equal(fills.length, 3, `${expectedLabel} draws 3 layered wave bands`);
                assert.ok(lineTos.length >= 180, `${expectedLabel} samples >= 60 steps x 3 waves`);
                for (const pt of lineTos) {
                    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y), `${expectedLabel} coordinates must be finite`);
                }
            }
            env.timers.clearAll();
        });

        it('guards against zero-dimension stage in wave rendering, particle obstacle math, and mousemove parallax', () => {
            const env = loadFuturoDigital({
                innerWidth: 0,
                innerHeight: 0,
                stageRect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }
            });
            const canvas = env.document.getElementById('waves-canvas');
            const ctx = canvas.getContext('2d');
            ctx.ops.length = 0;

            // Should not throw or emit NaN when stage is 0x0
            env.timers.runAnimationFrame();
            assert.equal(ctx.ops.filter(o => o.op === 'fill').length, 0);

            // Trigger parallax with innerWidth=0, innerHeight=0: no NaN transforms
            env.document.dispatchEvent({ type: 'mousemove', clientX: 100, clientY: 100 });
            const particles = env.document.querySelectorAll('.particle');
            for (const p of particles) {
                assert.ok(!p.style.transform.includes('NaN'), 'Parallax transform must never produce NaN');
            }
            env.timers.clearAll();
        });

        it('places randomized particles strictly outside logo, headline, and team-image obstacle bounding boxes', () => {
            const stageRect = { left: 0, top: 0, right: 1000, bottom: 1000, width: 1000, height: 1000 };
            const obstacleRects = {
                'element-logo': { left: 40, top: 50, right: 240, bottom: 150, width: 200, height: 100 },
                'element-headline': { left: 40, top: 350, right: 440, bottom: 550, width: 400, height: 200 },
                'element-team-image': { left: 600, top: 360, right: 900, bottom: 760, width: 300, height: 400 }
            };
            const env = loadFuturoDigital({ stageRect, obstacleRects });

            // Trigger multiple randomizations to verify collision invariant reliably
            for (let run = 0; run < 5; run++) {
                env.document.getElementById('btn-randomize-particles').click();
                const particles = env.document.querySelectorAll('.particle');
                assert.ok(particles.length > 0, 'Should spawn particles in free regions');

                for (const p of particles) {
                    const x = parseFloat(p.dataset.baseX);
                    const y = parseFloat(p.dataset.baseY);
                    assert.ok(Number.isFinite(x) && Number.isFinite(y));
                    assert.ok(x >= 4 && x <= 94, `Particle x=${x} within [4, 94]%`);
                    assert.ok(y >= 3 && y <= 94, `Particle y=${y} within [3, 94]%`);

                    // Verify center does not fall inside any obstacle box (with margin 2.5%)
                    for (const rect of Object.values(obstacleRects)) {
                        const leftPct = (rect.left / 1000) * 100 - 2.5;
                        const topPct = (rect.top / 1000) * 100 - 2.5;
                        const rightPct = (rect.right / 1000) * 100 + 2.5;
                        const bottomPct = (rect.bottom / 1000) * 100 + 2.5;
                        const inside = x >= leftPct && x <= rightPct && y >= topPct && y <= bottomPct;
                        assert.equal(inside, false, `Particle (${x.toFixed(1)}, ${y.toFixed(1)}) must not overlap obstacle`);
                    }
                }
            }
            env.timers.clearAll();
        });
    });
});
