/**
 * src/core/url-params.js
 * Validação estrita de parâmetros URL (listas permitidas e limites seguros).
 * Módulo ultra-leve sem dependências externas.
 */

export const ALLOWED_THEMES_QB = new Set([
    'dark', 'light', 'neon', 'ocean', 'sketch', 'nature', 'sunset', 'gameboy', '8bit'
]);

export const ALLOWED_THEMES_SLIDE = new Set([
    'default', 'original', 'scheme2', 'scheme3'
]);

export const ALLOWED_PROGRAMS = new Set([
    'futuro', 'passaporte', 'ia', 'cml'
]);

export const ALLOWED_MODES = new Set([
    'pro', 'simple', 'projector'
]);

export function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

export function isSafeHttpOrDataImageUrl(raw) {
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed) return false;
    if (/^(javascript|vbscript|file):/i.test(trimmed)) return false;
    if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
        // Bloquear SVG em base64 com scripts potenciais se não for explicitamente validado
        return !/^data:image\/svg\+xml/i.test(trimmed);
    }
    if (/^https:\/\//i.test(trimmed)) return true;
    if (/^http:\/\//i.test(trimmed)) return true;
    // Caminhos relativos seguros sem traversal
    if (/^[a-zA-Z0-9._\-/]+$/.test(trimmed) && !trimmed.includes('..') && !trimmed.startsWith('//')) {
        return true;
    }
    return false;
}

export function isSafeQrContent(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim().slice(0, 1024);
    if (/^(javascript|vbscript|data):/i.test(trimmed)) return '';
    return trimmed;
}

export function parseSlideParams(search = '') {
    const params = new URLSearchParams(search);
    const rawTheme = (params.get('theme') || '').trim().toLowerCase();
    const theme = ALLOWED_THEMES_SLIDE.has(rawTheme) ? rawTheme : 'scheme2';
    const text = (params.get('text') || '').slice(0, 300);
    const rawImg = (params.get('img') || '').trim();
    const img = isSafeHttpOrDataImageUrl(rawImg) ? rawImg : '';
    return { theme, text, img };
}

export function parseBoardParams(search = '') {
    const params = new URLSearchParams(search);
    const rawTheme = (params.get('theme') || '').trim().toLowerCase();
    const rawProgram = (params.get('program') || '').trim().toLowerCase();
    const rawMode = (params.get('mode') || '').trim().toLowerCase();

    const timerRaw = params.get('timer');
    const timer = timerRaw !== null ? clampNumber(timerRaw, 1, 180, null) : null;

    const placarRaw = params.get('placar');
    const placar = placarRaw !== null ? Math.round(clampNumber(placarRaw, 2, 6, 2)) : null;

    const sorteioRaw = params.get('sorteio');
    const sorteio = sorteioRaw
        ? sorteioRaw.split(',').map((s) => s.trim().slice(0, 60)).filter(Boolean).slice(0, 100)
        : [];

    const sidRaw = (params.get('sid') || '').trim();
    const sid = /^[a-zA-Z0-9_\-]{8,64}$/.test(sidRaw) ? sidRaw : '';

    return {
        text: (params.get('text') || '').slice(0, 500),
        theme: ALLOWED_THEMES_QB.has(rawTheme) ? rawTheme : null,
        program: ALLOWED_PROGRAMS.has(rawProgram) ? rawProgram : null,
        mode: ALLOWED_MODES.has(rawMode) ? rawMode : null,
        timer,
        placar,
        dados: params.has('dados') && params.get('dados') !== 'false',
        sorteio,
        sons: params.has('sons'),
        qrcode: isSafeQrContent(params.get('qrcode') || ''),
        sid
    };
}
