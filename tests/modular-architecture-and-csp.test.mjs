import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    clampNumber,
    isSafeHttpOrDataImageUrl,
    isSafeQrContent,
    parseSlideParams,
    parseBoardParams
} from '../src/core/url-params.js';
import {
    escapeHtml,
    sanitizeRichHtml,
    formatUrlWrapping
} from '../src/core/dom-safe.js';
import {
    STORAGE_SLOT,
    CORRUPT_BACKUP_SLOT,
    MIGRATION_FLAG_NAME,
    createStorageManager
} from '../src/core/storage.js';
import {
    SYNC_PROTOCOL_VERSION,
    generateSessionId,
    isValidSyncMessage,
    createSyncChannel
} from '../src/core/sync.js';
import { createAudioPlayer } from '../src/core/audio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

function makeMemoryStorage(initial = {}, { throwOnGet = false, throwOnSet = false } = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        getItem(k) {
            if (throwOnGet) throw new Error('SecurityError');
            return map.has(k) ? map.get(k) : null;
        },
        setItem(k, v) {
            if (throwOnSet) throw new Error('QuotaExceededError');
            map.set(k, String(v));
        },
        removeItem(k) {
            map.delete(k);
        }
    };
}

describe('Modular Core: url-params.js', () => {
    it('clamps numeric bounds and guards NaN/Infinity', () => {
        assert.equal(clampNumber('5', 1, 10, 3), 5);
        assert.equal(clampNumber('-2', 1, 10, 3), 1);
        assert.equal(clampNumber('999', 1, 10, 3), 10);
        assert.equal(clampNumber('abc', 1, 10, 3), 3);
        assert.equal(clampNumber(Infinity, 1, 10, 3), 3);
    });

    it('rejects dangerous image URLs and permits safe ones', () => {
        assert.equal(isSafeHttpOrDataImageUrl('javascript:alert(1)'), false);
        assert.equal(isSafeHttpOrDataImageUrl('vbscript:msgbox(1)'), false);
        assert.equal(isSafeHttpOrDataImageUrl('file:///etc/passwd'), false);
        assert.equal(isSafeHttpOrDataImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
        assert.equal(isSafeHttpOrDataImageUrl('../secret.png'), false);
        assert.equal(isSafeHttpOrDataImageUrl('//evil.example/x.png'), false);
        assert.equal(isSafeHttpOrDataImageUrl('https://i.imgur.com/6FOOuFp.png'), true);
        assert.equal(isSafeHttpOrDataImageUrl('data:image/png;base64,iVBORw0K'), true);
    });

    it('sanitizes QR content and parses slide/board params strictly', () => {
        assert.equal(isSafeQrContent('javascript:alert(1)'), '');
        assert.equal(isSafeQrContent('https://futurodigital.pt'), 'https://futurodigital.pt');

        const s = parseSlideParams('?theme=evil&text=Olá%20Coração&img=javascript:alert(1)');
        assert.equal(s.theme, 'scheme2');
        assert.equal(s.text, 'Olá Coração');
        assert.equal(s.img, '');

        const b = parseBoardParams('?theme=neon&program=cml&mode=projector&timer=999&placar=1&sorteio=Ana,,Rui,Eva&sid=abc123456');
        assert.equal(b.theme, 'neon');
        assert.equal(b.program, 'cml');
        assert.equal(b.mode, 'projector');
        assert.equal(b.timer, 180);
        assert.equal(b.placar, 2);
        assert.deepEqual(b.sorteio, ['Ana', 'Rui', 'Eva']);
        assert.equal(b.sid, 'abc123456');

        const bBadSid = parseBoardParams('?sid=short');
        assert.equal(bBadSid.sid, '');
    });
});

describe('Modular Core: dom-safe.js', () => {
    it('escapes HTML and preserves PT-PT diacritics', () => {
        const pt = 'Atenção: Programação, «Avançar» — 1º/2ª Sessão (€100) <script>';
        const out = escapeHtml(pt);
        assert.ok(out.includes('Atenção: Programação, «Avançar»'));
        assert.ok(out.includes('&lt;script&gt;'));
        assert.ok(!out.includes('<script>'));
    });

    it('sanitizes rich HTML without DOMPurify fallback', () => {
        const cleaned = sanitizeRichHtml('<img src=x onerror=alert(1)><b>Olá</b><script>bad()</script>');
        assert.ok(!cleaned.includes('<script>'));
        assert.ok(!cleaned.includes('<img'));
    });

    it('inserts zero-width wrap points only in URLs/long tokens', () => {
        const url = 'https://futurodigital.pt/sessao/intro';
        assert.ok(formatUrlWrapping(url).includes('/\u200B'));
        assert.equal(formatUrlWrapping('Olá turma'), 'Olá turma');
    });
});

describe('Modular Core: storage.js', () => {
    it('migrates legacy keys transactionally and idempotently while keeping originals', () => {
        const backing = makeMemoryStorage({
            qv_theme: 'ocean',
            qv_mode: 'simple',
            qv_brand: 'passaporte',
            qb_session_scores: JSON.stringify({ A: 3, B: 2 }),
            qb_session_queue: JSON.stringify(['msg1']),
            qb_session_history: JSON.stringify(['h0', 'h1']),
            qb_session_hindex: '99',
            qb_session_poll: JSON.stringify({ active: true, labels: ['Sim', 'Não'], votes: [1, 0] }),
            slideData: JSON.stringify({ text: 'Equipa', scheme: 'scheme3' })
        });
        const mgr = createStorageManager({ storage: backing });
        const st = mgr.load();

        assert.equal(st.theme, 'ocean');
        assert.equal(st.mode, 'simple');
        assert.equal(st.brand, 'passaporte');
        assert.deepEqual(st.scores, { A: 3, B: 2 });
        assert.equal(st.historyIndex, 1); // clamped to history.length - 1
        assert.equal(backing.getItem(MIGRATION_FLAG_NAME), '1');
        assert.ok(backing.getItem(STORAGE_SLOT));
        // Legacy keys remain intact after confirmed migration
        assert.equal(backing.getItem('qv_theme'), 'ocean');
    });

    it('preserves corrupt state in backup and emits warning without silent loss', () => {
        const warnings = [];
        const backing = makeMemoryStorage({ [STORAGE_SLOT]: '{broken-json' });
        const mgr = createStorageManager({ storage: backing, onWarning: (m) => warnings.push(m) });
        const st = mgr.load();

        assert.equal(st.version, 1);
        assert.ok(warnings.length > 0);
        assert.ok(backing.getItem(CORRUPT_BACKUP_SLOT).includes('{broken-json'));
    });

    it('enforces read-only mode on projector and survives blocked localStorage', () => {
        const backing = makeMemoryStorage({ qv_theme: 'neon' });
        const proj = createStorageManager({ storage: backing, readOnly: true });
        const st = proj.load();
        assert.equal(st.theme, 'neon');
        assert.equal(backing.getItem(STORAGE_SLOT), null);
        assert.equal(proj.save({ theme: 'dark' }), false);
        assert.equal(proj.reset(), false);

        const warnings = [];
        const blocked = makeMemoryStorage({}, { throwOnGet: true, throwOnSet: true });
        const safeMgr = createStorageManager({ storage: blocked, onWarning: (m) => warnings.push(m) });
        assert.equal(safeMgr.load().version, 1);
        assert.equal(safeMgr.save({ theme: 'light' }), false);
        assert.ok(warnings.length > 0);
    });
});

describe('Modular Core: sync.js & audio.js', () => {
    it('validates protocol version, session id, and message allowlist', () => {
        const sid = generateSessionId();
        assert.ok(sid.length >= 16);
        assert.equal(isValidSyncMessage({ v: SYNC_PROTOCOL_VERSION, type: 'ping', sid, ts: Date.now() }, sid), true);
        assert.equal(isValidSyncMessage({ v: SYNC_PROTOCOL_VERSION, type: 'ping', sid: 'wrong', ts: Date.now() }, sid), false);
        assert.equal(isValidSyncMessage({ v: 99, type: 'ping', sid, ts: Date.now() }, sid), false);
        assert.equal(isValidSyncMessage({ v: SYNC_PROTOCOL_VERSION, type: 'eval_evil', sid, ts: Date.now() }, sid), false);
    });

    it('reports timeout status when projector handshake gets no response', async () => {
        const statuses = [];
        const ch = createSyncChannel({
            channelName: 'qb_test_timeout_' + Date.now(),
            role: 'projector',
            sessionId: generateSessionId(),
            handshakeTimeoutMs: 40,
            onStatus: (s) => statuses.push(s.status)
        });
        ch.connect();
        await new Promise((r) => setTimeout(r, 80));
        ch.close();
        assert.ok(statuses.includes('timeout'));
    });

    it('exposes all 9 canonical sound keys in audio.js', () => {
        const player = createAudioPlayer({});
        assert.equal(player.keys().length, 9);
    });
});

describe('Built dist/ Standalone Artifacts & CSP Integrity', () => {
    const files = [
        'index.html',
        'futuro-digital.html',
        'slides/futuro-digital-classico.html',
        'slides/futuro-digital-fluido.html',
        'slides/futuro-digital-sintonizador.html',
        'slides/futuro-digital-broll.html'
    ];

    it('emits valid HTML, strict hash-based CSP (no unsafe-inline scripts), zero inline handlers, and async fonts', () => {
        for (const rel of files) {
            const full = path.join(DIST, rel);
            assert.ok(fs.existsSync(full), `Missing ${rel}`);
            const html = fs.readFileSync(full, 'utf8');
            assert.ok(/<\/html>\s*$/i.test(html.trim()), `${rel} must terminate with </html>`);

            const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)">/i);
            assert.ok(cspMatch, `${rel} must declare CSP meta tag`);
            const csp = cspMatch[1];
            assert.ok(csp.includes("default-src 'none'"), `${rel} CSP must set default-src 'none'`);
            const scriptSrc = csp.match(/script-src ([^;]+)/i)?.[1] || '';
            assert.ok(scriptSrc.includes("'sha256-"), `${rel} script-src must use sha256 hashes`);
            assert.ok(!scriptSrc.includes("'unsafe-inline'"), `${rel} script-src must NOT allow unsafe-inline`);
            assert.ok(!scriptSrc.includes("'unsafe-eval'"), `${rel} script-src must NOT allow unsafe-eval`);

            // Zero inline on* attributes in tags
            const stripped = html
                .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
                .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
                .replace(/<!--[\s\S]*?-->/g, '');
            assert.equal(/\son[a-z]+=/i.test(stripped), false, `${rel} must not contain inline on* handlers`);

            // Async non-blocking Google Fonts
            const gfTags = html.match(/<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/gi) || [];
            for (const tag of gfTags) {
                assert.ok(tag.includes('data-async-font="1"'), `${rel} Google Fonts must load asynchronously`);
                assert.ok(tag.includes('referrerpolicy="no-referrer"'), `${rel} Google Fonts must set no-referrer`);
            }
        }
    });

    it('keeps classico as default slide and keeps classico/fluido ultra-light with zero heavy deps', () => {
        const def = fs.readFileSync(path.join(DIST, 'futuro-digital.html'), 'utf8');
        const cls = fs.readFileSync(path.join(DIST, 'slides/futuro-digital-classico.html'), 'utf8');
        const flu = fs.readFileSync(path.join(DIST, 'slides/futuro-digital-fluido.html'), 'utf8');
        assert.equal(def, cls);

        for (const [name, content] of [['classico', cls], ['fluido', flu]]) {
            assert.ok(!content.includes('DOMPurify'), `${name} must not bundle DOMPurify`);
            assert.ok(!content.includes('BroadcastChannel'), `${name} must not bundle BroadcastChannel`);
            assert.ok(!content.includes('<canvas'), `${name} must not include canvas`);
            assert.ok(!content.includes('.mp3'), `${name} must not reference mp3`);
        }
    });

    it('embeds all 9 audio assets as data URIs in dist/index.html', () => {
        const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
        const count = (html.match(/data:audio\/mpeg;base64,/g) || []).length;
        assert.equal(count, 9, `Expected 9 embedded data:audio/mpeg URIs, found ${count}`);
    });
});
