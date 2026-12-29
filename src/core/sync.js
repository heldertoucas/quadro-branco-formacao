/**
 * src/core/sync.js
 * Protocolo versionado BroadcastChannel com código aleatório de sessão,
 * validação estrita de mensagens, timeout de handshake e fallback postMessage.
 */

export const SYNC_PROTOCOL_VERSION = 1;
export const DEFAULT_CHANNEL_NAME = 'qb_sync_v1';

const ALLOWED_MSG_TYPES = new Set([
    'request_sync',
    'sync_state',
    'ping',
    'pong',
    'sfx_trigger',
    'poll_winner',
    'reveal',
    'ink_stroke',
    'ink_clear'
]);

export function generateSessionId() {
    const bytes = new Uint8Array(12);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isValidSyncMessage(msg, expectedSid = '') {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.v !== SYNC_PROTOCOL_VERSION) return false;
    if (typeof msg.type !== 'string' || !ALLOWED_MSG_TYPES.has(msg.type)) return false;
    if (expectedSid && msg.sid !== expectedSid) return false;
    if (typeof msg.ts !== 'number' || !Number.isFinite(msg.ts)) return false;
    return true;
}

export function createSyncChannel({
    channelName = DEFAULT_CHANNEL_NAME,
    role = 'trainer',
    sessionId = '',
    handshakeTimeoutMs = 2500,
    onMessage = () => {},
    onStatus = () => {}
} = {}) {
    const sid = sessionId || (role === 'trainer' ? generateSessionId() : '');
    let bc = null;
    let status = 'idle';
    let handshakeTimer = null;
    let windowMessageHandler = null;
    let targetWindow = null;

    function setStatus(next, detail = '') {
        status = next;
        onStatus({ status: next, detail, sid });
    }

    function handleIncoming(raw) {
        if (!isValidSyncMessage(raw, sid)) return;
        if (role === 'projector' && raw.type === 'request_sync') return;
        if (handshakeTimer && (raw.type === 'sync_state' || raw.type === 'pong')) {
            clearTimeout(handshakeTimer);
            handshakeTimer = null;
            setStatus('connected', 'Sincronizado');
        }
        onMessage(raw);
    }

    function connect() {
        close();
        try {
            if (typeof BroadcastChannel !== 'undefined') {
                bc = new BroadcastChannel(channelName);
                bc.onmessage = (event) => handleIncoming(event.data);
                bc.onmessageerror = () => setStatus('error', 'Mensagem inválida recebida.');
                setStatus(role === 'trainer' ? 'connected' : 'connecting', role === 'trainer' ? 'Canal ativo' : 'A aguardar formador...');
            } else {
                setStatus('unavailable', 'BroadcastChannel não disponível. Usa um servidor local.');
            }
        } catch {
            bc = null;
            setStatus('unavailable', 'O navegador bloqueou a sincronização direta. Abre através de um servidor local.');
        }

        // Fallback via postMessage (window.open / opener)
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            windowMessageHandler = (event) => {
                // Em file:// ambos têm origin 'null'; exigimos sempre sid válido no envelope
                if (!event || !event.data) return;
                handleIncoming(event.data);
            };
            window.addEventListener('message', windowMessageHandler);
        }

        if (role === 'projector') {
            send('request_sync', {});
            handshakeTimer = setTimeout(() => {
                handshakeTimer = null;
                setStatus('timeout', 'Sem resposta da janela do formador. Tenta novamente ou abre por servidor local.');
            }, handshakeTimeoutMs);
        }
    }

    function send(type, payload = {}) {
        if (!ALLOWED_MSG_TYPES.has(type)) return false;
        const envelope = {
            v: SYNC_PROTOCOL_VERSION,
            type,
            sid,
            ts: Date.now(),
            payload
        };
        let sent = false;
        if (bc) {
            try {
                bc.postMessage(envelope);
                sent = true;
            } catch {
                setStatus('error', 'Falha ao enviar mensagem.');
            }
        }
        const fallbackWin = targetWindow || (typeof window !== 'undefined' ? window.opener : null);
        if (fallbackWin && typeof fallbackWin.postMessage === 'function') {
            try {
                fallbackWin.postMessage(envelope, '*');
                sent = true;
            } catch {
                // silenciar falha de janela fechada
            }
        }
        return sent;
    }

    function attachWindow(win) {
        targetWindow = win;
    }

    function close() {
        if (handshakeTimer) {
            clearTimeout(handshakeTimer);
            handshakeTimer = null;
        }
        if (bc) {
            try { bc.close(); } catch { /* noop */ }
            bc = null;
        }
        if (windowMessageHandler && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('message', windowMessageHandler);
            windowMessageHandler = null;
        }
    }

    return {
        connect,
        send,
        attachWindow,
        close,
        getSessionId: () => sid,
        getStatus: () => status
    };
}
