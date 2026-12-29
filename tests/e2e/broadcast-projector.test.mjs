import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LEGACY_ROOT = path.resolve(__dirname, '..', '..', 'legacy');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.mp3': 'audio/mpeg',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon'
};

function startStaticServer() {
    const server = http.createServer(async (req, res) => {
        try {
            const urlPath = new URL(req.url, 'http://127.0.0.1').pathname;
            const relPath = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath.replace(/^\/+/, ''));
            const fullPath = path.resolve(LEGACY_ROOT, relPath);
            if (!fullPath.startsWith(LEGACY_ROOT)) {
                res.writeHead(403);
                res.end('Forbidden');
                return;
            }
            let data;
            try {
                data = await fs.readFile(fullPath);
            } catch (err) {
                if (relPath.endsWith('.mp3')) {
                    data = await fs.readFile(path.resolve(LEGACY_ROOT, 'sounds', path.basename(relPath)));
                } else {
                    throw err;
                }
            }
            const ext = path.extname(fullPath).toLowerCase();
            res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
            res.end(data);
        } catch {
            res.writeHead(404);
            res.end('Not found');
        }
    });

    return new Promise((resolve, reject) => {
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
        });
    });
}

describe('Multi-tab BroadcastChannel Trainer ↔ Projector E2E', () => {
    let server;
    let baseUrl;
    let browser;

    before(async () => {
        const started = await startStaticServer();
        server = started.server;
        baseUrl = started.baseUrl;
        browser = await chromium.launch({ headless: true });
    });

    after(async () => {
        if (browser) await browser.close();
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    it('hides trainer controls on projector, syncs score/state, and dispatches sfx_trigger visual FX', async () => {
        const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        try {
            const trainer = await context.newPage();
            const projector = await context.newPage();

            await trainer.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
            await projector.goto(`${baseUrl}/index.html?mode=projector`, { waitUntil: 'load' });
            await projector.waitForFunction(() => document.body.classList.contains('projector-mode'), { timeout: 5000 });

            // 1. Assert trainer controls are strictly hidden on projector
            const projectorHasClass = await projector.evaluate(() =>
                document.body.classList.contains('projector-mode')
            );
            assert.equal(projectorHasClass, true, 'Projector body must have projector-mode class');

            const hiddenSelectors = [
                '#control-panel',
                '#ink-toolbar',
                '#logo-area',
                '#links-drawer',
                '#rich-toolbar'
            ];
            for (const sel of hiddenSelectors) {
                const display = await projector.evaluate((s) => {
                    const el = document.querySelector(s);
                    return el ? getComputedStyle(el).display : 'missing';
                }, sel);
                assert.equal(display, 'none', `Expected ${sel} to be display:none on projector, got ${display}`);
            }

            // 2. Attach BroadcastChannel spy on projector to observe sfx_trigger messages
            await projector.evaluate(() => {
                window.__e2eReceived = [];
                window.__e2eSpy = new BroadcastChannel('quadro_branco_sync');
                window.__e2eSpy.onmessage = (e) => window.__e2eReceived.push(e.data);
            });

            // 3. Change score/state on trainer and assert real-time sync to projector
            await trainer.evaluate(() => {
                features.score.build(2);
                features.score.update('A', { shiftKey: false, button: 0 });
                features.score.update('A', { shiftKey: false, button: 0 });
                features.score.update('B', { shiftKey: false, button: 0 });
            });

            await projector.waitForFunction(() => {
                const a = document.getElementById('score-A');
                const b = document.getElementById('score-B');
                return a && a.innerText === '2' && b && b.innerText === '1';
            }, { timeout: 5000 });

            const projWinBtnPresent = await projector.evaluate(() => !!document.getElementById('score-win-btn'));
            assert.equal(projWinBtnPresent, false, '#score-win-btn must not be rendered on projector');

            // 4. Trigger pointUp and trophy SFX on trainer and assert sfx_trigger + visual FX on projector
            await trainer.evaluate(() => {
                AudioService.toggle('pointUp');
            });

            await projector.waitForFunction(() =>
                !!document.querySelector('#fx-overlay .floating-badge.badge-plus'),
                { timeout: 5000 }
            );

            await trainer.evaluate(() => {
                AudioService.toggle('trophy');
            });

            await projector.waitForFunction(() =>
                !!document.querySelector('#fx-overlay .victory-overlay'),
                { timeout: 5000 }
            );

            const sfxEvents = await projector.evaluate(() =>
                window.__e2eReceived.filter((m) => m && m.type === 'sfx_trigger').map((m) => m.key)
            );
            assert.ok(sfxEvents.includes('pointUp'), 'Expected pointUp sfx_trigger over BroadcastChannel');
            assert.ok(sfxEvents.includes('trophy'), 'Expected trophy sfx_trigger over BroadcastChannel');
        } finally {
            await context.close();
        }
    });

    it('hydrates a late-opening projector via request_sync handshake', async () => {
        const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        try {
            const trainer = await context.newPage();
            await trainer.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });

            // Install BroadcastChannel spy on trainer to capture incoming request_sync
            await trainer.evaluate(() => {
                window.__e2eTrainerReceived = [];
                window.__e2eSpy = new BroadcastChannel('quadro_branco_sync');
                window.__e2eSpy.onmessage = (e) => window.__e2eTrainerReceived.push(e.data);
            });

            // Establish mid-session trainer state before projector opens
            await trainer.evaluate(() => {
                app.setMode('pro');
                features.score.build(3);
                features.score.update('A', { shiftKey: false, button: 0 });
                features.score.update('A', { shiftKey: false, button: 0 });
                features.score.update('C', { shiftKey: false, button: 0 });
                features.timer.start(3);
            });

            // Open projector tab LATE in the same BrowserContext
            const lateProjector = await context.newPage();
            await lateProjector.goto(`${baseUrl}/index.html?mode=projector`, { waitUntil: 'load' });

            // Assert trainer received request_sync with numeric timestamp
            await trainer.waitForFunction(() =>
                window.__e2eTrainerReceived.some(
                    (m) => m && m.type === 'request_sync' && typeof m.timestamp === 'number'
                ),
                { timeout: 5000 }
            );

            // Assert late projector hydrated scores, mode, and active timer immediately
            await lateProjector.waitForFunction(() => {
                const a = document.getElementById('score-A');
                const c = document.getElementById('score-C');
                const timer = document.getElementById('timer-overlay');
                return (
                    a && a.innerText === '2' &&
                    c && c.innerText === '1' &&
                    timer && getComputedStyle(timer).display !== 'none' &&
                    timer.innerText !== '00:00' &&
                    document.body.getAttribute('data-mode') === 'pro'
                );
            }, { timeout: 5000 });
        } finally {
            await context.close();
        }
    });
});
