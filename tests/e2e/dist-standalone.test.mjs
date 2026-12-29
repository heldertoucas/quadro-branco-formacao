import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', '..', 'dist');

function fileUrl(rel, query = '') {
    return pathToFileURL(path.join(DIST, rel)).href + query;
}

describe('E2E Offline & file:// CSP Verification for dist/', () => {
    it('loads all 6 standalone dist/ files via file:// with offline network blocked and zero CSP errors', async () => {
        const browser = await chromium.launch({ headless: true });
        try {
            const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
            // Simulate offline classroom / captive Wi-Fi blocking external requests
            await ctx.route(/^https?:\/\//, (route) => route.abort('failed'));

            const cases = [
                {
                    rel: 'slides/futuro-digital-classico.html',
                    query: '?text=Equipa%20Alfa&theme=scheme2&img=javascript:alert(1)',
                    check: async (page) => {
                        const h2 = await page.locator('.main-title h2').textContent();
                        assert.equal(h2?.trim(), 'Equipa Alfa');
                        const hasScheme2 = await page.evaluate(() => document.body.classList.contains('scheme-scheme2'));
                        assert.equal(hasScheme2, true);
                        const imgSrc = await page.locator('.team-image img').getAttribute('src');
                        assert.ok(!/^javascript:/i.test(imgSrc || ''));
                    }
                },
                {
                    rel: 'slides/futuro-digital-fluido.html',
                    query: '?text=https://futurodigital.pt/formacao/modulo-1&theme=scheme3',
                    check: async (page) => {
                        const h2 = (await page.locator('.main-title h2').textContent()) || '';
                        assert.ok(h2.includes('\u200B'), 'fluido must insert zero-width wrap points in URLs');
                        assert.ok(h2.replace(/\u200B/g, '').includes('futurodigital.pt'));
                        const hasScheme3 = await page.evaluate(() => document.body.classList.contains('scheme-scheme3'));
                        assert.equal(hasScheme3, true);
                    }
                },
                {
                    rel: 'slides/futuro-digital-sintonizador.html',
                    query: '?theme=scheme2',
                    check: async (page) => {
                        const hasCanvas = await page.locator('canvas').count();
                        assert.ok(hasCanvas >= 1);
                    }
                },
                {
                    rel: 'slides/futuro-digital-broll.html',
                    query: '',
                    check: async (page) => {
                        await page.locator('#btn-prop-b').click();
                        const activeB = await page.locator('#btn-prop-b').evaluate((el) => el.classList.contains('active'));
                        assert.equal(activeB, true);
                        await page.locator('#btn-prop-e').click();
                        const activeE = await page.locator('#btn-prop-e').evaluate((el) => el.classList.contains('active'));
                        assert.equal(activeE, true);
                    }
                },
                {
                    rel: 'index.html',
                    query: '?text=Teste%20Offline',
                    check: async (page) => {
                        await page.evaluate(() => {
                            const btn = document.querySelector('[data-qb-click="score.setup"]');
                            if (!btn) throw new Error('score.setup button missing');
                            btn.click();
                        });
                        const modalVisible = await page.locator('#modal-overlay').isVisible();
                        assert.equal(modalVisible, true);
                    }
                },
                {
                    rel: 'futuro-digital.html',
                    query: '?text=Predefinido%20Clássico',
                    check: async (page) => {
                        const h2 = await page.locator('.main-title h2').textContent();
                        assert.equal(h2?.trim(), 'Predefinido Clássico');
                    }
                }
            ];

            for (const c of cases) {
                const page = await ctx.newPage();
                const cspErrors = [];
                page.on('console', (msg) => {
                    if (msg.type() === 'error' && /content security policy|refused to execute/i.test(msg.text())) {
                        cspErrors.push(msg.text());
                    }
                });
                page.on('pageerror', (err) => {
                    cspErrors.push(`pageerror: ${err.message}`);
                });

                await page.goto(fileUrl(c.rel, c.query), { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(150);
                await c.check(page);

                assert.deepEqual(cspErrors, [], `${c.rel} produced CSP/page errors: ${cspErrors.join('; ')}`);
                await page.close();
            }
        } finally {
            await browser.close();
        }
    });
});
