import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    loadQuadroBranco,
    loadFuturoDigital,
    loadMultifile,
    BroadcastBus,
    REPO_ROOT
} from './helpers/dom-sandbox.mjs';

const PT_DIACRITICS_SAMPLE =
    'Atenção: Programação, Língua Portuguesa, «Avançar» — 1º/2ª Sessão (€100), ÁÀÂÃÇÉÊÍÓÔÕÚ áàâãçéêíóôõú';

describe('Pillar 3: Security, DOM Safety & Portuguese Diacritics', () => {
    describe('XSS Firewall — safeSanitize() & escapeHtml() (index.html)', () => {
        it('strips dangerous HTML/SVG/script/iframe/object/embed/img/style/link tags completely', () => {
            const env = loadQuadroBranco();
            const payloads = [
                '<script>alert("xss")</script>Olá',
                '<SCRIPT SRC="evil.js"></SCRIPT>Seguro',
                '<img src=x onerror="alert(1)">Texto',
                '<svg onload="alert(1)"><circle r="10"/></svg>Limpo',
                '<iframe src="javascript:alert(1)"></iframe>OK',
                '<object data="evil.swf"></object><embed src="evil.swf">OK',
                '<style>body{background:url(javascript:alert(1))}</style>Normal',
                '<link rel="stylesheet" href="https://evil.example/a.css">Normal',
                '<!-- secret comment --><b>Negrito</b>'
            ];

            for (const p of payloads) {
                const out = env.safeSanitize(p);
                assert.ok(!/<(script|img|svg|iframe|object|embed|style|link)/i.test(out), `Unsafe tag leaked in: ${out}`);
                assert.ok(!/onerror|onload|onclick|javascript:/i.test(out), `Unsafe handler/protocol leaked in: ${out}`);
                assert.ok(!out.includes('<!--'), `Comment node leaked in: ${out}`);
            }
            env.timers.clearAll();
        });

        it('strips event handlers, href/src, and CSS injection vectors while preserving safe formatting tags', () => {
            const env = loadQuadroBranco();

            const dirty =
                '<div class="box" onclick="alert(1)" onmouseover="evil()" data-x="1" href="javascript:alert(1)" src="x">' +
                '<b style="color: red; background: url(javascript:alert(1)); width: expression(1); behavior: url(x); background-image: data:text/html,x">Título</b>' +
                '<p><em>Ênfase</em> e <u>sublinhado</u><br><ul><li>Item 1</li></ul></p>' +
                '</div>';

            const clean = env.safeSanitize(dirty);
            assert.ok(clean.includes('<div class="box">'));
            assert.ok(clean.includes('<b>') || clean.includes('<b style='));
            assert.ok(clean.includes('<em>Ênfase</em>'));
            assert.ok(clean.includes('<u>sublinhado</u>'));
            assert.ok(clean.includes('<br>'));
            assert.ok(clean.includes('<ul><li>Item 1</li></ul>'));
            assert.ok(!/onclick|onmouseover|data-x|href|src|javascript|expression|behavior|url\(|data:/i.test(clean), `Leaked vector: ${clean}`);
            env.timers.clearAll();
        });

        it('escapes safely via textContent fallback when DOMParser throws, and handles non-strings', () => {
            const env = loadQuadroBranco({ throwDOMParser: true });

            assert.equal(env.safeSanitize(null), '');
            assert.equal(env.safeSanitize(undefined), '');
            assert.equal(env.safeSanitize(12345), '');
            assert.equal(env.safeSanitize(''), '');

            const escaped = env.safeSanitize('<script>alert(1)</script><img onerror=x>');
            assert.ok(!escaped.includes('<script>'));
            assert.ok(escaped.includes('&lt;script&gt;'));
            assert.ok(escaped.includes('&lt;img onerror=x&gt;'));
            env.timers.clearAll();
        });
    });

    describe('End-to-End DOM XSS Escaping Across Pedagogical Surfaces', () => {
        it('neutralizes XSS in updateDisplay, QR captions, poll labels, victory badge, picker modal, and projector reveal', () => {
            const bus = new BroadcastBus();
            const teacher = loadQuadroBranco({ bus });
            const projector = loadQuadroBranco({ bus, search: '?mode=projector' });

            const xssPayload = '"><img src=x onerror=alert(1)><svg onload=alert(2)>';

            // 1. updateDisplay rich HTML path
            teacher.ui.updateDisplay(`<b>Nota</b>${xssPayload}`);
            assert.ok(!teacher.ui.els.mainText.innerHTML.includes('<img'));
            assert.ok(!teacher.ui.els.mainText.innerHTML.includes('<svg'));
            assert.ok(teacher.ui.els.mainText.innerHTML.includes('<b>Nota</b>'));

            // 2. QR caption escaping
            teacher.features.setView('qr', xssPayload);
            assert.equal(teacher.ui.els.qrWrapper.querySelectorAll('img, svg, script').length, 0);
            assert.ok(teacher.ui.els.qrWrapper.innerHTML.includes('&lt;img'));

            // 3. Poll labels & title attribute escaping
            teacher.features.poll.build([xssPayload, 'Opção Segura']);
            const pollDisplay = teacher.document.getElementById('poll-display');
            assert.equal(pollDisplay.querySelectorAll('img, svg, script').length, 0);
            assert.equal(pollDisplay.querySelector('.poll-label').textContent, xssPayload);

            // 4. Victory screen winnerLabel escaping
            teacher.ui.showVictoryScreen(xssPayload);
            const fxOverlay = teacher.document.getElementById('fx-overlay');
            assert.equal(fxOverlay.querySelectorAll('img, script').length, 0);
            assert.equal(fxOverlay.querySelector('.victory-winner-badge').textContent, xssPayload);

            // 5. Picker setup modal textarea breakout guard
            teacher.features.picker.lastNames = ['</textarea><script>alert(1)</script>', 'Maria'];
            teacher.features.picker.setup();
            assert.equal(teacher.modal.body.querySelectorAll('script').length, 0);
            teacher.modal.close(null);

            // 6. Projector reveal_answer sanitization
            projector.app.handleBroadcast({
                type: 'reveal_answer',
                text: '<script>alert(9)</script><strong>42</strong>'
            });
            assert.ok(!projector.ui.els.mainText.innerHTML.includes('<script'));
            assert.ok(projector.ui.els.mainText.innerHTML.includes('<strong>42</strong>'));

            teacher.timers.clearAll();
            projector.timers.clearAll();
        });

        it('neutralizes XSS in proj-multifile QR view, poll labels, and BroadcastChannel sync', () => {
            const env = loadMultifile({ search: '?mode=projector' });
            const payload = '<img src=x onerror=alert(1)><script>evil()</script>Segurança';

            env.features.setView('qr', payload);
            assert.equal(env.ui.els.qrWrapper.querySelectorAll('img, script').length, 0);

            env.features.poll.build([payload, 'Alternativa B']);
            assert.equal(env.document.getElementById('poll-display').querySelectorAll('img, script').length, 0);

            env.sync.handleBroadcast({
                type: 'sync',
                state: { view: 'text', theme: 'dark', brand: 'futuro' },
                data: '<svg onload=alert(1)></svg><b>Olá</b><script>bad()</script>'
            });
            assert.ok(!env.ui.els.mainText.innerHTML.includes('<script'));
            assert.ok(!env.ui.els.mainText.innerHTML.includes('<svg'));
            assert.ok(env.ui.els.mainText.innerHTML.includes('<b>Olá</b>'));
            env.timers.clearAll();
        });
    });

    describe('Safe URL Handling & Natural Link Wrapping', () => {
        it('inserts zero-width spaces after URL separators without corrupting short normal words', () => {
            const env = loadQuadroBranco();

            // URL gets break opportunities after /, ., -, ?, =, &, _
            env.ui.updateDisplay('Visite https://futuro-digital.cm-lisboa.pt/curso?id=1&mod_a=2 hoje');
            const rendered = env.ui.els.mainText.innerText;
            assert.ok(rendered.includes('/\u200B'));
            assert.ok(rendered.includes('.\u200B'));
            assert.ok(rendered.includes('-\u200B'));
            assert.ok(rendered.includes('?\u200B'));
            assert.ok(rendered.includes('=\u200B'));
            assert.ok(rendered.includes('&\u200B'));
            assert.ok(rendered.includes('_\u200B'));
            // Normal short words remain clean
            assert.ok(rendered.startsWith('Visite '));
            assert.ok(rendered.endsWith(' hoje'));
            // Stripping ZWS restores exact original string
            assert.equal(rendered.replace(/\u200B/g, ''), 'Visite https://futuro-digital.cm-lisboa.pt/curso?id=1&mod_a=2 hoje');

            // features.slide.open strips zero-width characters before storing slideData
            env.features.slide.open('https://\u200Bbit.ly/\u200Bfuturo\uFEFF');
            const saved = JSON.parse(env.localStorage.getItem('slideData'));
            assert.equal(saved.text, 'https://bit.ly/futuro');
            env.timers.clearAll();
        });

        it('rejects dangerous image URL protocols and permits safe URLs in futuro-digital.html', () => {
            const env = loadFuturoDigital();
            const imgInput = env.document.getElementById('input-img-url');
            const teamImg = env.document.getElementById('team-img-elem');
            const initialSrc = teamImg.src;

            const dangerousUrls = [
                'javascript:alert(1)',
                '  JaVaScRiPt:alert(1)',
                'vbscript:msgbox(1)',
                'data:text/html,<script>alert(1)</script>',
                'data:image/svg+xml,<svg onload=alert(1)>'
            ];
            for (const url of dangerousUrls) {
                imgInput.value = url;
                imgInput.dispatchEvent({ type: 'input', target: imgInput });
                assert.equal(teamImg.src, initialSrc, `Dangerous URL must be rejected: ${url}`);
            }

            const safeUrls = [
                'https://example.org/equipa.png',
                'http://localhost:8080/logo.jpg',
                'img/frame-19.png',
                'data:image/png;base64,iVBORw0KGgo='
            ];
            for (const url of safeUrls) {
                imgInput.value = url;
                imgInput.dispatchEvent({ type: 'input', target: imgInput });
                assert.equal(teamImg.src, url, `Safe URL must be accepted: ${url}`);
            }
            env.timers.clearAll();
        });
    });

    describe('Portuguese (PT-PT) Diacritics Preservation', () => {
        it('preserves full PT-PT diacritics across sanitization, display, animation, persistence, poll, and slide export', () => {
            const env = loadQuadroBranco();

            // 1. safeSanitize & escapeHtml
            assert.equal(env.safeSanitize(`<b>${PT_DIACRITICS_SAMPLE}</b>`), `<b>${PT_DIACRITICS_SAMPLE}</b>`);
            assert.equal(env.escapeHtml(PT_DIACRITICS_SAMPLE), PT_DIACRITICS_SAMPLE);

            // 2. updateDisplay & animateTextIn
            env.state.isAnimated = false;
            env.ui.updateDisplay(PT_DIACRITICS_SAMPLE);
            assert.equal(env.ui.els.mainText.innerText.replace(/\u200B/g, ''), PT_DIACRITICS_SAMPLE);

            env.state.isAnimated = true;
            env.ui.updateDisplay(PT_DIACRITICS_SAMPLE);
            assert.equal(env.ui.els.mainText.textContent.replace(/\u200B/g, ''), PT_DIACRITICS_SAMPLE);

            // 3. History persistence round-trip
            env.app.showContent(PT_DIACRITICS_SAMPLE);
            const persistedHistory = JSON.parse(env.localStorage.getItem('qb_session_history'));
            assert.ok(persistedHistory.includes(PT_DIACRITICS_SAMPLE));

            // 4. Poll labels
            env.features.poll.build(['Formação', 'Inovação', 'Capacitação']);
            const labels = env.document.querySelectorAll('.poll-label').map(el => el.textContent);
            assert.deepEqual(labels, ['Formação', 'Inovação', 'Capacitação']);

            // 5. futuro-digital.html heading & config export
            const fd = loadFuturoDigital({
                search: `?text=${encodeURIComponent(PT_DIACRITICS_SAMPLE)}&subtext=${encodeURIComponent('Transformação Digital — Sessão 1ª')}`
            });
            const cfg = fd.window.getActiveConfiguration();
            assert.equal(cfg.texto.titulo.replace(/\u200B/g, ''), PT_DIACRITICS_SAMPLE);
            assert.equal(cfg.texto.subtitulo, 'Transformação Digital — Sessão 1ª');
            assert.ok(fd.window.getActiveConfigSummary().includes('Transformação Digital — Sessão 1ª'));

            env.timers.clearAll();
            fd.timers.clearAll();
        });
    });

    describe('Static HTML Structural Integrity & Offline Asset Verification', () => {
        it('verifies clean HTML termination, unique DOM IDs, and no literal template placeholders', () => {
            for (const file of ['legacy/index.html', 'legacy/futuro-digital.html', 'legacy/webcam-studio.html']) {
                const raw = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
                assert.match(raw.trimEnd(), /<\/html>$/i, `${file} must end cleanly with </html>`);

                // Strip <script> blocks before checking static HTML IDs and uninterpolated literals
                const htmlOnly = raw.replace(/<script\b[\s\S]*?<\/script>/gi, '');
                assert.ok(!htmlOnly.includes('${ICONS.'), `${file} must not have uninterpolated \${ICONS.*} literals in static HTML`);

                const ids = [...htmlOnly.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
                const seen = new Set();
                const duplicates = [];
                for (const id of ids) {
                    if (seen.has(id)) duplicates.push(id);
                    seen.add(id);
                }
                assert.deepEqual(duplicates, [], `${file} must not have duplicate DOM IDs`);
            }
        });

        it('verifies all local offline audio assets in SOUNDS exist on disk and render-config.json is valid', () => {
            const env = loadQuadroBranco();
            for (const [key, relPath] of Object.entries(env.SOUNDS)) {
                assert.ok(!/^https?:\/\//i.test(relPath), `SOUNDS.${key} must be local offline path, got: ${relPath}`);
                const abs = path.join(REPO_ROOT, 'legacy', 'sounds', relPath);
                assert.equal(fs.existsSync(abs), true, `Missing local audio asset for SOUNDS.${key}: ${relPath}`);
            }

            const renderCfg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'legacy', 'render-video', 'render-config.json'), 'utf8'));
            assert.ok(renderCfg.output && renderCfg.output.width > 0 && renderCfg.output.height > 0 && renderCfg.output.fps > 0);
            assert.ok(Array.isArray(renderCfg.timeline) && renderCfg.timeline.length > 0);
            for (const step of renderCfg.timeline) {
                assert.ok(typeof step.duration === 'number' && step.duration > 0);
                assert.ok(typeof step.title === 'string' && step.title.length > 0);
            }
            env.timers.clearAll();
        });
    });
});
