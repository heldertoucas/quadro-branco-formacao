/**
 * src/core/storage.js
 * Armazenamento local versionado, transacional e idempotente.
 * - Migra as 9 chaves antigas sem apagar até confirmação.
 * - Modo projetor é estritamente só de leitura (não migra nem sobrescreve).
 * - Envolvido em try/catch com memória temporária se localStorage estiver bloqueado (ex.: file://).
 * - Preserva estado corrompido em backup de diagnóstico e emite aviso visível.
 */

export const STORAGE_SLOT = 'qb_state_v1';
export const STORAGE_VERSION = 1;
export const CORRUPT_BACKUP_SLOT = 'qb_state_corrupt_backup';
export const MIGRATION_FLAG_NAME = 'qb_legacy_migrated_v1';

export const LEGACY_KEYS = [
    'qv_theme',
    'qv_mode',
    'qv_brand',
    'qb_session_scores',
    'qb_session_queue',
    'qb_session_history',
    'qb_session_hindex',
    'qb_session_poll',
    'slideData'
];

export function defaultState() {
    return {
        version: STORAGE_VERSION,
        theme: 'dark',
        mode: 'pro',
        brand: 'futuro',
        scores: {},
        queue: [],
        history: [],
        historyIndex: -1,
        poll: null,
        slideData: null
    };
}

function safeJsonParse(raw, fallback) {
    if (typeof raw !== 'string' || !raw.trim()) return { ok: true, value: fallback };
    try {
        return { ok: true, value: JSON.parse(raw) };
    } catch {
        return { ok: false, value: fallback, raw };
    }
}

export function createStorageManager({
    storage = null,
    readOnly = false,
    onWarning = () => {}
} = {}) {
    const memory = new Map();
    let backendAvailable = true;

    function getBackend() {
        if (storage) return storage;
        try {
            if (typeof window !== 'undefined' && window.localStorage) {
                return window.localStorage;
            }
        } catch {
            backendAvailable = false;
        }
        return null;
    }

    function rawGet(key) {
        const b = getBackend();
        if (b && backendAvailable) {
            try {
                return b.getItem(key);
            } catch {
                backendAvailable = false;
                onWarning('Armazenamento local bloqueado pelo navegador. A sessão está a usar memória temporária.');
            }
        }
        return memory.has(key) ? memory.get(key) : null;
    }

    function rawSet(key, val) {
        if (readOnly) return false;
        const b = getBackend();
        if (b && backendAvailable) {
            try {
                b.setItem(key, val);
                return true;
            } catch {
                backendAvailable = false;
                onWarning('Não foi possível guardar no navegador (sem espaço ou bloqueado). A usar memória temporária.');
            }
        }
        memory.set(key, val);
        return false;
    }

    function rawRemove(key) {
        if (readOnly) return false;
        const b = getBackend();
        if (b && backendAvailable) {
            try {
                b.removeItem(key);
                return true;
            } catch {
                backendAvailable = false;
            }
        }
        memory.delete(key);
        return false;
    }

    function hasAnyLegacyKey() {
        return LEGACY_KEYS.some((k) => rawGet(k) !== null);
    }

    function readLegacyState() {
        const next = defaultState();
        const corrupt = {};

        const theme = rawGet('qv_theme');
        if (theme) next.theme = theme;
        const mode = rawGet('qv_mode');
        if (mode) next.mode = mode;
        const brand = rawGet('qv_brand');
        if (brand) next.brand = brand;

        const scoresRes = safeJsonParse(rawGet('qb_session_scores'), {});
        if (scoresRes.ok && scoresRes.value && typeof scoresRes.value === 'object' && !Array.isArray(scoresRes.value)) {
            next.scores = scoresRes.value;
        } else if (!scoresRes.ok) {
            corrupt.qb_session_scores = scoresRes.raw;
        }

        const queueRes = safeJsonParse(rawGet('qb_session_queue'), []);
        if (queueRes.ok && Array.isArray(queueRes.value)) {
            next.queue = queueRes.value;
        } else if (!queueRes.ok) {
            corrupt.qb_session_queue = queueRes.raw;
        }

        const histRes = safeJsonParse(rawGet('qb_session_history'), []);
        if (histRes.ok && Array.isArray(histRes.value)) {
            next.history = histRes.value;
        } else if (!histRes.ok) {
            corrupt.qb_session_history = histRes.raw;
        }

        const hIdxRaw = rawGet('qb_session_hindex');
        if (hIdxRaw !== null) {
            const parsedIdx = parseInt(hIdxRaw, 10);
            if (Number.isFinite(parsedIdx) && parsedIdx >= -1 && parsedIdx < next.history.length) {
                next.historyIndex = parsedIdx;
            } else {
                next.historyIndex = next.history.length - 1;
            }
        }

        const pollRes = safeJsonParse(rawGet('qb_session_poll'), null);
        if (pollRes.ok && pollRes.value && typeof pollRes.value === 'object') {
            next.poll = pollRes.value;
        } else if (!pollRes.ok) {
            corrupt.qb_session_poll = pollRes.raw;
        }

        const slideRes = safeJsonParse(rawGet('slideData'), null);
        if (slideRes.ok && slideRes.value && typeof slideRes.value === 'object') {
            next.slideData = slideRes.value;
        } else if (!slideRes.ok) {
            corrupt.slideData = slideRes.raw;
        }

        return { state: next, corrupt };
    }

    function load() {
        const existingRaw = rawGet(STORAGE_SLOT);
        if (existingRaw !== null) {
            const parsed = safeJsonParse(existingRaw, null);
            if (parsed.ok && parsed.value && typeof parsed.value === 'object' && parsed.value.version === STORAGE_VERSION) {
                return { ...defaultState(), ...parsed.value };
            }
            // Estado corrompido: preservar cópia de diagnóstico, NÃO apagar em silêncio
            if (!readOnly) {
                rawSet(CORRUPT_BACKUP_SLOT, JSON.stringify({
                    savedAt: new Date().toISOString(),
                    raw: existingRaw
                }));
            }
            onWarning('Os dados guardados estão inválidos. Foi guardada uma cópia de diagnóstico; usa "Repor Sessão" se quiseres recomeçar de zero.');
            return defaultState();
        }

        // Migração transacional e idempotente das chaves antigas
        if (hasAnyLegacyKey()) {
            const { state, corrupt } = readLegacyState();
            const hasCorrupt = Object.keys(corrupt).length > 0;
            if (hasCorrupt && !readOnly) {
                rawSet(CORRUPT_BACKUP_SLOT, JSON.stringify({
                    savedAt: new Date().toISOString(),
                    legacyCorrupt: corrupt
                }));
                onWarning('Alguns dados antigos estavam danificados e foram preservados em cópia de diagnóstico.');
            }
            // Só marca como migrado depois de confirmar gravação bem-sucedida
            if (!readOnly && rawGet(MIGRATION_FLAG_NAME) !== '1') {
                const serialized = JSON.stringify(state);
                const wrote = rawSet(STORAGE_SLOT, serialized);
                if (wrote && rawGet(STORAGE_SLOT) === serialized) {
                    rawSet(MIGRATION_FLAG_NAME, '1');
                }
            }
            return state;
        }

        return defaultState();
    }

    function save(state) {
        if (readOnly) return false;
        const payload = { ...defaultState(), ...state, version: STORAGE_VERSION };
        try {
            return rawSet(STORAGE_SLOT, JSON.stringify(payload));
        } catch {
            onWarning('Erro ao serializar o estado da sessão.');
            return false;
        }
    }

    function reset() {
        if (readOnly) return false;
        rawRemove(STORAGE_SLOT);
        rawRemove(MIGRATION_FLAG_NAME);
        for (const k of LEGACY_KEYS) rawRemove(k);
        return true;
    }

    return {
        load,
        save,
        reset,
        isAvailable: () => backendAvailable,
        isReadOnly: () => readOnly
    };
}
