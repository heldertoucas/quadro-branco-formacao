/**
 * src/core/dom-safe.js
 * Construção segura de DOM (textContent), escape de HTML e sanitização opcional.
 * Os slides simples importam apenas escapeHtml / setSafeText / createEl (zero DOMPurify).
 */

const ESC_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
};

export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
}

export function setSafeText(el, value) {
    if (!el) return;
    el.textContent = value === null || value === undefined ? '' : String(value);
}

export function createEl(tag, attrs = {}, text = null) {
    const el = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
        if (val === null || val === undefined || val === false) continue;
        // Nunca permitir handlers inline on* via createEl
        if (/^on/i.test(key)) continue;
        if (key === 'className') {
            el.className = String(val);
        } else if (key === 'textContent') {
            el.textContent = String(val);
        } else {
            el.setAttribute(key, String(val));
        }
    }
    if (text !== null) {
        el.textContent = String(text);
    }
    return el;
}

const ALLOWED_TAGS = new Set(['B', 'I', 'EM', 'STRONG', 'BR', 'U', 'SPAN', 'P', 'MARK']);
const ALLOWED_ATTRS = new Set(['class']);

/**
 * Sanitização de HTML rico com lista fechada de etiquetas.
 * Se DOMPurify for fornecido (no Quadro Branco), usa-o; caso contrário usa DOMParser seguro.
 */
export function sanitizeRichHtml(input, domPurify = null) {
    if (typeof input !== 'string') return '';
    if (!input) return '';

    if (domPurify && typeof domPurify.sanitize === 'function') {
        return domPurify.sanitize(input, {
            ALLOWED_TAGS: ['b', 'i', 'em', 'strong', 'br', 'u', 'span', 'p', 'mark'],
            ALLOWED_ATTR: ['class'],
            FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'img', 'link', 'meta'],
            FORBID_ATTR: ['style', 'src', 'href', 'onerror', 'onload', 'onclick']
        });
    }

    try {
        if (typeof DOMParser === 'undefined') return escapeHtml(input);
        const doc = new DOMParser().parseFromString(input, 'text/html');
        const cleanNode = (node) => {
            if (node.nodeType === 3) {
                return escapeHtml(node.nodeValue || '');
            }
            if (node.nodeType !== 1) return '';
            const tag = node.tagName.toUpperCase();
            if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'IMG', 'LINK', 'META', 'NOSCRIPT'].includes(tag)) {
                return '';
            }
            const inner = Array.from(node.childNodes).map(cleanNode).join('');
            if (!ALLOWED_TAGS.has(tag)) return inner;
            if (tag === 'BR') return '<br>';
            const safeAttrs = [];
            for (const attr of Array.from(node.attributes)) {
                if (ALLOWED_ATTRS.has(attr.name.toLowerCase())) {
                    safeAttrs.push(`${attr.name}="${escapeHtml(attr.value)}"`);
                }
            }
            const attrStr = safeAttrs.length ? ' ' + safeAttrs.join(' ') : '';
            return `<${tag.toLowerCase()}${attrStr}>${inner}</${tag.toLowerCase()}>`;
        };
        return Array.from(doc.body.childNodes).map(cleanNode).join('');
    } catch {
        return escapeHtml(input);
    }
}

export function formatUrlWrapping(text) {
    if (typeof text !== 'string') return '';
    // Insere ponto de quebra invisível após /, ., -, _, ?, &, = apenas em URLs ou tokens longos
    return text.replace(/(https?:\/\/\S+|\S{22,})/g, (token) =>
        token.replace(/([/._?&=-])/g, '$1\u200B')
    );
}
