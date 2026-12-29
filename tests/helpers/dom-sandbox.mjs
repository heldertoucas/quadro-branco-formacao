import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..');

export const NodeTypes = {
    ELEMENT_NODE: 1,
    TEXT_NODE: 3,
    COMMENT_NODE: 8
};

const VOID_TAGS = new Set([
    'AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT',
    'LINK', 'META', 'PARAM', 'SOURCE', 'TRACK', 'WBR'
]);

const RAW_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'TITLE']);

function decodeHtmlEntities(str) {
    return str
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

function escapeText(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeAttr(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;');
}

class MiniClassList {
    constructor(el) {
        this._el = el;
        this._set = new Set();
    }
    _syncFromAttr(val) {
        this._set.clear();
        if (val) {
            for (const tok of String(val).trim().split(/\s+/)) {
                if (tok) this._set.add(tok);
            }
        }
    }
    _syncToAttr() {
        const val = Array.from(this._set).join(' ');
        if (val) this._el._attrs.set('class', val);
        else this._el._attrs.delete('class');
    }
    add(...tokens) {
        for (const t of tokens) if (t) this._set.add(t);
        this._syncToAttr();
    }
    remove(...tokens) {
        for (const t of tokens) this._set.delete(t);
        this._syncToAttr();
    }
    contains(token) {
        return this._set.has(token);
    }
    toggle(token, force) {
        if (force === true) {
            this._set.add(token);
            this._syncToAttr();
            return true;
        }
        if (force === false) {
            this._set.delete(token);
            this._syncToAttr();
            return false;
        }
        if (this._set.has(token)) {
            this._set.delete(token);
            this._syncToAttr();
            return false;
        }
        this._set.add(token);
        this._syncToAttr();
        return true;
    }
    toString() {
        return Array.from(this._set).join(' ');
    }
}

class MiniStyle {
    constructor(el) {
        this._el = el;
        this._props = new Map();
        return new Proxy(this, {
            get(target, prop) {
                if (prop in target) return target[prop];
                if (typeof prop === 'string') {
                    const cssName = prop.startsWith('--') ? prop : prop.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
                    return target._props.get(cssName) ?? '';
                }
                return undefined;
            },
            set(target, prop, value) {
                if (prop === 'cssText') {
                    target._props.clear();
                    target._parseCssText(String(value || ''));
                    target._syncToAttr();
                    return true;
                }
                if (prop in target) {
                    target[prop] = value;
                    return true;
                }
                if (typeof prop === 'string') {
                    const cssName = prop.startsWith('--') ? prop : prop.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
                    if (value === '' || value === null || value === undefined) {
                        target._props.delete(cssName);
                    } else {
                        target._props.set(cssName, String(value));
                    }
                    target._syncToAttr();
                }
                return true;
            }
        });
    }
    _parseCssText(text) {
        for (const part of text.split(';')) {
            const idx = part.indexOf(':');
            if (idx > 0) {
                const k = part.slice(0, idx).trim();
                const v = part.slice(idx + 1).trim();
                if (k) this._props.set(k, v);
            }
        }
    }
    _syncToAttr() {
        const str = Array.from(this._props.entries()).map(([k, v]) => `${k}: ${v}`).join('; ');
        if (str) this._el._attrs.set('style', str);
        else this._el._attrs.delete('style');
    }
    setProperty(name, value) {
        if (value === '' || value === null || value === undefined) this._props.delete(name);
        else this._props.set(name, String(value));
        this._syncToAttr();
    }
    getPropertyValue(name) {
        return this._props.get(name) ?? '';
    }
    removeProperty(name) {
        const prev = this._props.get(name) ?? '';
        this._props.delete(name);
        this._syncToAttr();
        return prev;
    }
}

export class MiniNode {
    constructor(nodeType, ownerDocument) {
        this.nodeType = nodeType;
        this.ownerDocument = ownerDocument;
        this.parentNode = null;
        this.childNodes = [];
    }
    remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
    }
}

export class MiniTextNode extends MiniNode {
    constructor(text, ownerDocument) {
        super(NodeTypes.TEXT_NODE, ownerDocument);
        this.nodeValue = String(text);
    }
    get textContent() { return this.nodeValue; }
    set textContent(v) { this.nodeValue = String(v); }
}

export class MiniCommentNode extends MiniNode {
    constructor(data, ownerDocument) {
        super(NodeTypes.COMMENT_NODE, ownerDocument);
        this.nodeValue = String(data);
    }
}

export class MockCanvas2D {
    constructor(canvas) {
        this.canvas = canvas;
        this.ops = [];
        this.strokeStyle = '#000000';
        this.fillStyle = '#000000';
        this.lineWidth = 1;
        this.lineCap = 'butt';
        this.lineJoin = 'miter';
        this.globalCompositeOperation = 'source-over';
        this.globalAlpha = 1;
        this.shadowBlur = 0;
        this.shadowColor = 'rgba(0,0,0,0)';
        this.transform = [1, 0, 0, 1, 0, 0];
    }
    _rec(op, args = {}) {
        this.ops.push({
            op,
            ...args,
            strokeStyle: this.strokeStyle,
            fillStyle: this.fillStyle,
            lineWidth: this.lineWidth,
            globalCompositeOperation: this.globalCompositeOperation
        });
    }
    beginPath() { this._rec('beginPath'); }
    closePath() { this._rec('closePath'); }
    moveTo(x, y) { this._rec('moveTo', { x, y }); }
    lineTo(x, y) { this._rec('lineTo', { x, y }); }
    stroke() { this._rec('stroke'); }
    fill() { this._rec('fill'); }
    strokeRect(x, y, w, h) { this._rec('strokeRect', { x, y, w, h }); }
    fillRect(x, y, w, h) { this._rec('fillRect', { x, y, w, h }); }
    ellipse(x, y, rx, ry, rot, start, end) { this._rec('ellipse', { x, y, rx, ry, rot, start, end }); }
    arc(x, y, r, start, end) { this._rec('arc', { x, y, r, start, end }); }
    quadraticCurveTo(cpx, cpy, x, y) { this._rec('quadraticCurveTo', { cpx, cpy, x, y }); }
    clearRect(x, y, w, h) { this._rec('clearRect', { x, y, w, h }); }
    drawImage(src, dx, dy) {
        this._rec('drawImage', {
            srcWidth: src?.width ?? 0,
            srcHeight: src?.height ?? 0,
            dx,
            dy
        });
    }
    getImageData(x, y, w, h) {
        if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
            throw new RangeError(`IndexSizeError: The source width or height is 0 (${w}x${h})`);
        }
        this._rec('getImageData', { x, y, w, h });
        return { width: w, height: h, data: new Uint8ClampedArray(Math.min(w * h * 4, 64)) };
    }
    putImageData(imgData, x, y) {
        this._rec('putImageData', { width: imgData?.width ?? 0, height: imgData?.height ?? 0, x, y });
    }
    scale(sx, sy) {
        this.transform[0] *= sx;
        this.transform[3] *= sy;
        this._rec('scale', { sx, sy });
    }
    setTransform(a, b, c, d, e, f) {
        this.transform = [a, b, c, d, e, f];
        this._rec('setTransform', { a, b, c, d, e, f });
    }
    save() { this._rec('save'); }
    restore() { this._rec('restore'); }
    translate(x, y) { this._rec('translate', { x, y }); }
    rotate(a) { this._rec('rotate', { a }); }
}

function parseAttributes(rawAttrStr) {
    const attrs = [];
    const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(rawAttrStr)) !== null) {
        const name = m[1];
        const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
        attrs.push([name, decodeHtmlEntities(rawVal)]);
    }
    return attrs;
}

export function parseHtmlInto(html, parentEl, ownerDoc) {
    const src = String(html ?? '');
    const stack = [parentEl];
    let i = 0;

    while (i < src.length) {
        const lt = src.indexOf('<', i);
        if (lt === -1) {
            const text = decodeHtmlEntities(src.slice(i));
            if (text) stack[stack.length - 1].appendChild(new MiniTextNode(text, ownerDoc));
            break;
        }
        if (lt > i) {
            const text = decodeHtmlEntities(src.slice(i, lt));
            if (text) stack[stack.length - 1].appendChild(new MiniTextNode(text, ownerDoc));
        }

        // Comment
        if (src.startsWith('<!--', lt)) {
            const end = src.indexOf('-->', lt + 4);
            const closeIdx = end === -1 ? src.length : end + 3;
            const data = src.slice(lt + 4, end === -1 ? src.length : end);
            stack[stack.length - 1].appendChild(new MiniCommentNode(data, ownerDoc));
            i = closeIdx;
            continue;
        }

        // Doctype / PI
        if (src.startsWith('<!', lt) || src.startsWith('<?', lt)) {
            const end = src.indexOf('>', lt + 2);
            i = end === -1 ? src.length : end + 1;
            continue;
        }

        // Closing tag
        if (src[lt + 1] === '/') {
            const end = src.indexOf('>', lt + 2);
            if (end === -1) break;
            const closeTag = src.slice(lt + 2, end).trim().toUpperCase();
            for (let s = stack.length - 1; s > 0; s--) {
                if (stack[s].tagName === closeTag) {
                    stack.length = s;
                    break;
                }
            }
            i = end + 1;
            continue;
        }

        // Opening tag
        const openMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(src.slice(lt));
        if (!openMatch) {
            stack[stack.length - 1].appendChild(new MiniTextNode('<', ownerDoc));
            i = lt + 1;
            continue;
        }

        const tagName = openMatch[1].toUpperCase();
        // Scan to tag end respecting quotes
        let pos = lt + openMatch[0].length;
        let quote = null;
        while (pos < src.length) {
            const ch = src[pos];
            if (quote) {
                if (ch === quote) quote = null;
            } else if (ch === '"' || ch === "'") {
                quote = ch;
            } else if (ch === '>') {
                break;
            }
            pos++;
        }
        if (pos >= src.length) break;

        let rawAttrs = src.slice(lt + openMatch[0].length, pos);
        const selfClosing = /\/\s*$/.test(rawAttrs);
        if (selfClosing) rawAttrs = rawAttrs.replace(/\/\s*$/, '');

        const el = ownerDoc.createElement(tagName);
        for (const [k, v] of parseAttributes(rawAttrs)) {
            el.setAttribute(k, v);
        }
        stack[stack.length - 1].appendChild(el);
        i = pos + 1;

        if (RAW_TEXT_TAGS.has(tagName) && !selfClosing) {
            const closeRe = new RegExp(`</${tagName}\\s*>`, 'i');
            const rest = src.slice(i);
            const cm = closeRe.exec(rest);
            if (cm) {
                const rawInner = rest.slice(0, cm.index);
                if (tagName === 'TEXTAREA') {
                    el.value = decodeHtmlEntities(rawInner);
                    el.appendChild(new MiniTextNode(el.value, ownerDoc));
                } else if (rawInner) {
                    el.appendChild(new MiniTextNode(rawInner, ownerDoc));
                }
                i += cm.index + cm[0].length;
            } else {
                const rawInner = rest;
                if (tagName === 'TEXTAREA') el.value = decodeHtmlEntities(rawInner);
                el.appendChild(new MiniTextNode(rawInner, ownerDoc));
                i = src.length;
            }
            continue;
        }

        if (!selfClosing && !VOID_TAGS.has(tagName)) {
            stack.push(el);
        }
    }
}

function matchesSimpleSelector(el, simple) {
    if (!el || el.nodeType !== NodeTypes.ELEMENT_NODE) return false;
    let rest = simple.trim();
    if (!rest) return false;

    // Attribute selector [k="v"] or [k]
    const attrMatches = [];
    rest = rest.replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, v1, v2, v3) => {
        attrMatches.push([k.trim(), v1 ?? v2 ?? v3 ?? null]);
        return '';
    });

    // ID
    let idMatch = null;
    rest = rest.replace(/#([a-zA-Z0-9_-]+)/g, (_, id) => {
        idMatch = id;
        return '';
    });

    // Classes
    const classMatches = [];
    rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
        classMatches.push(cls);
        return '';
    });

    // Tag
    const tagMatch = rest.trim().toUpperCase();
    if (tagMatch && tagMatch !== '*' && el.tagName !== tagMatch) return false;
    if (idMatch && el.id !== idMatch) return false;
    for (const c of classMatches) {
        if (!el.classList.contains(c)) return false;
    }
    for (const [k, v] of attrMatches) {
        if (!el.hasAttribute(k)) return false;
        if (v !== null && el.getAttribute(k) !== v) return false;
    }
    return true;
}

function matchesSelector(el, selector) {
    for (const group of selector.split(',')) {
        const parts = group.trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) continue;
        if (!matchesSimpleSelector(el, parts[parts.length - 1])) continue;
        let ok = true;
        let curr = el.parentNode;
        for (let idx = parts.length - 2; idx >= 0; idx--) {
            let found = false;
            while (curr && curr.nodeType === NodeTypes.ELEMENT_NODE) {
                if (matchesSimpleSelector(curr, parts[idx])) {
                    found = true;
                    curr = curr.parentNode;
                    break;
                }
                curr = curr.parentNode;
            }
            if (!found) {
                ok = false;
                break;
            }
        }
        if (ok) return true;
    }
    return false;
}

export class MiniElement extends MiniNode {
    constructor(tagName, ownerDocument) {
        super(NodeTypes.ELEMENT_NODE, ownerDocument);
        this.tagName = String(tagName).toUpperCase();
        this.nodeName = this.tagName;
        this._attrs = new Map();
        this.classList = new MiniClassList(this);
        this.style = new MiniStyle(this);
        this._listeners = new Map();
        this.width = 0;
        this.height = 0;
        this._ctx = null;
        this._value = '';
        this.checked = false;
        this._rect = { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
        this.dataset = new Proxy({}, {
            get: (_, prop) => {
                const attr = 'data-' + String(prop).replace(/[A-Z]/g, m => '-' + m.toLowerCase());
                return this._attrs.get(attr);
            },
            set: (_, prop, val) => {
                const attr = 'data-' + String(prop).replace(/[A-Z]/g, m => '-' + m.toLowerCase());
                this._attrs.set(attr, String(val));
                return true;
            }
        });
    }

    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', v); }

    get className() { return this.classList.toString(); }
    set className(v) { this.setAttribute('class', v); }

    get src() { return this._attrs.get('src') || ''; }
    set src(v) { this.setAttribute('src', v); }

    get alt() { return this._attrs.get('alt') || ''; }
    set alt(v) { this.setAttribute('alt', v); }

    get title() { return this._attrs.get('title') || ''; }
    set title(v) { this.setAttribute('title', v); }

    get contentEditable() { return this._attrs.get('contenteditable') || 'inherit'; }
    set contentEditable(v) { this.setAttribute('contenteditable', v); }

    get value() {
        if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA' || this.tagName === 'SELECT') {
            return this._value;
        }
        return this._attrs.get('value') || '';
    }
    set value(v) {
        this._value = String(v ?? '');
        this._attrs.set('value', this._value);
    }

    get attributes() {
        return Array.from(this._attrs.entries()).map(([name, value]) => ({ name, value }));
    }

    get children() {
        return this.childNodes.filter(n => n.nodeType === NodeTypes.ELEMENT_NODE);
    }

    get firstChild() {
        return this.childNodes[0] || null;
    }

    get offsetWidth() { return this._rect.width; }
    get offsetHeight() { return this._rect.height; }

    setAttribute(name, value) {
        const lower = String(name).toLowerCase();
        const valStr = String(value ?? '');
        this._attrs.set(lower, valStr);
        if (lower === 'class') this.classList._syncFromAttr(valStr);
        else if (lower === 'style') {
            this.style._props.clear();
            this.style._parseCssText(valStr);
        } else if (lower === 'value') {
            this._value = valStr;
        } else if (lower === 'checked') {
            this.checked = true;
        }
    }

    getAttribute(name) {
        const lower = String(name).toLowerCase();
        return this._attrs.has(lower) ? this._attrs.get(lower) : null;
    }

    hasAttribute(name) {
        return this._attrs.has(String(name).toLowerCase());
    }

    removeAttribute(name) {
        const lower = String(name).toLowerCase();
        this._attrs.delete(lower);
        if (lower === 'class') this.classList._syncFromAttr('');
        if (lower === 'style') this.style._props.clear();
        if (lower === 'checked') this.checked = false;
    }

    appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
    }

    removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx >= 0) {
            this.childNodes.splice(idx, 1);
            child.parentNode = null;
        }
        return child;
    }

    contains(node) {
        let cur = node;
        while (cur) {
            if (cur === this) return true;
            cur = cur.parentNode;
        }
        return false;
    }

    closest(selector) {
        let cur = this;
        while (cur && cur.nodeType === NodeTypes.ELEMENT_NODE) {
            if (matchesSelector(cur, selector)) return cur;
            cur = cur.parentNode;
        }
        return null;
    }

    get textContent() {
        return this.childNodes.map(c => {
            if (c.nodeType === NodeTypes.TEXT_NODE) return c.nodeValue;
            if (c.nodeType === NodeTypes.ELEMENT_NODE) return c.textContent;
            return '';
        }).join('');
    }
    set textContent(v) {
        this.childNodes = [];
        const s = String(v ?? '');
        if (s.length > 0) this.appendChild(new MiniTextNode(s, this.ownerDocument));
    }

    get innerText() { return this.textContent; }
    set innerText(v) { this.textContent = v; }

    get innerHTML() {
        return this.childNodes.map(c => {
            if (c.nodeType === NodeTypes.TEXT_NODE) return escapeText(c.nodeValue);
            if (c.nodeType === NodeTypes.COMMENT_NODE) return `<!--${c.nodeValue}-->`;
            if (c.nodeType === NodeTypes.ELEMENT_NODE) return c.outerHTML;
            return '';
        }).join('');
    }
    set innerHTML(html) {
        this.childNodes = [];
        if (html !== null && html !== undefined && String(html) !== '') {
            parseHtmlInto(String(html), this, this.ownerDocument);
        }
    }

    get outerHTML() {
        const tag = this.tagName.toLowerCase();
        const attrStr = Array.from(this._attrs.entries())
            .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
            .join('');
        if (VOID_TAGS.has(this.tagName)) return `<${tag}${attrStr}>`;
        return `<${tag}${attrStr}>${this.innerHTML}</${tag}>`;
    }

    querySelectorAll(selector) {
        const results = [];
        const walk = (node) => {
            for (const child of node.childNodes) {
                if (child.nodeType === NodeTypes.ELEMENT_NODE) {
                    if (matchesSelector(child, selector)) results.push(child);
                    walk(child);
                }
            }
        };
        walk(this);
        return results;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    getContext(type) {
        if (this.tagName === 'CANVAS' && type === '2d') {
            if (!this._ctx) this._ctx = new MockCanvas2D(this);
            return this._ctx;
        }
        return null;
    }

    toDataURL() {
        return 'data:image/png;base64,MOCK';
    }

    getBoundingClientRect() {
        return { ...this._rect };
    }

    focus() {
        if (this.ownerDocument) this.ownerDocument.activeElement = this;
    }
    blur() {
        if (this.ownerDocument && this.ownerDocument.activeElement === this) {
            this.ownerDocument.activeElement = this.ownerDocument.body;
        }
    }
    select() {}
    click() {
        if (typeof this.onclick === 'function') this.onclick({ target: this, preventDefault() {}, stopPropagation() {} });
        this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
    }
    requestFullscreen() { return Promise.resolve(); }

    addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, []);
        this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
        const arr = this._listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(event) {
        const ev = {
            target: this,
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() { this.propagationStopped = true; },
            ...event
        };
        const arr = this._listeners.get(ev.type);
        if (arr) {
            for (const fn of [...arr]) fn.call(this, ev);
        }
        return !ev.defaultPrevented;
    }
}

export class MiniDocument {
    constructor() {
        this.documentElement = new MiniElement('HTML', this);
        this.head = new MiniElement('HEAD', this);
        this.body = new MiniElement('BODY', this);
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
        this.activeElement = this.body;
        this.fullscreenElement = null;
        this._listeners = new Map();
    }
    createElement(tag) {
        return new MiniElement(tag, this);
    }
    getElementById(id) {
        const walk = (node) => {
            for (const child of node.childNodes) {
                if (child.nodeType === NodeTypes.ELEMENT_NODE) {
                    if (child.id === id) return child;
                    const hit = walk(child);
                    if (hit) return hit;
                }
            }
            return null;
        };
        return walk(this.documentElement);
    }
    querySelectorAll(sel) {
        return this.documentElement.querySelectorAll(sel);
    }
    querySelector(sel) {
        return this.documentElement.querySelector(sel);
    }
    queryCommandState() { return false; }
    execCommand() { return true; }
    exitFullscreen() { return Promise.resolve(); }
    addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, []);
        this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
        const arr = this._listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(event) {
        const ev = {
            target: this.body,
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() { this.propagationStopped = true; },
            ...event
        };
        const arr = this._listeners.get(ev.type);
        if (arr) {
            for (const fn of [...arr]) fn.call(this, ev);
        }
        return !ev.defaultPrevented;
    }
}

export class FakeTimers {
    constructor() {
        this.now = 0;
        this._nextId = 1;
        this._tasks = new Map();
        this._rafs = new Map();
    }
    setTimeout(fn, delay = 0) {
        const id = this._nextId++;
        this._tasks.set(id, { id, fn, time: this.now + Math.max(0, Number(delay) || 0), interval: null });
        return id;
    }
    clearTimeout(id) {
        this._tasks.delete(id);
    }
    setInterval(fn, delay = 0) {
        const id = this._nextId++;
        const step = Math.max(1, Number(delay) || 1);
        this._tasks.set(id, { id, fn, time: this.now + step, interval: step });
        return id;
    }
    clearInterval(id) {
        this._tasks.delete(id);
    }
    requestAnimationFrame(fn) {
        const id = this._nextId++;
        this._rafs.set(id, fn);
        return id;
    }
    cancelAnimationFrame(id) {
        this._rafs.delete(id);
    }
    tick(ms) {
        const target = this.now + ms;
        let safety = 0;
        while (safety++ < 10000) {
            let nextTask = null;
            for (const task of this._tasks.values()) {
                if (task.time <= target && (!nextTask || task.time < nextTask.time)) {
                    nextTask = task;
                }
            }
            if (!nextTask) break;
            this.now = nextTask.time;
            if (nextTask.interval !== null) {
                nextTask.time += nextTask.interval;
            } else {
                this._tasks.delete(nextTask.id);
            }
            nextTask.fn();
        }
        this.now = target;
    }
    runAnimationFrame() {
        const entries = Array.from(this._rafs.entries());
        this._rafs.clear();
        for (const [, fn] of entries) fn(this.now);
    }
    clearAll() {
        this._tasks.clear();
        this._rafs.clear();
    }
}

export class MockStorage {
    constructor(initial = {}) {
        this._map = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
        this.throwOnSet = false;
        this.throwOnGet = false;
        this.throwOnRemove = false;
    }
    get length() { return this._map.size; }
    getItem(k) {
        if (this.throwOnGet) throw new Error('SecurityError: storage blocked');
        return this._map.has(k) ? this._map.get(k) : null;
    }
    setItem(k, v) {
        if (this.throwOnSet) throw new Error('QuotaExceededError: storage full');
        this._map.set(String(k), String(v));
    }
    removeItem(k) {
        if (this.throwOnRemove) throw new Error('SecurityError: storage blocked');
        this._map.delete(String(k));
    }
    clear() { this._map.clear(); }
    key(i) { return Array.from(this._map.keys())[i] ?? null; }
}

export class BroadcastBus {
    constructor() {
        this.channels = new Map();
        this.messages = [];
    }
    createChannelClass() {
        const bus = this;
        return class MockBroadcastChannel {
            constructor(name) {
                this.name = name;
                this.onmessage = null;
                if (!bus.channels.has(name)) bus.channels.set(name, new Set());
                bus.channels.get(name).add(this);
            }
            postMessage(data) {
                const clone = JSON.parse(JSON.stringify(data));
                bus.messages.push({ channel: this.name, sender: this, data: clone });
                const peers = bus.channels.get(this.name);
                if (peers) {
                    for (const peer of peers) {
                        if (peer !== this && typeof peer.onmessage === 'function') {
                            peer.onmessage({ data: JSON.parse(JSON.stringify(data)) });
                        }
                    }
                }
            }
            close() {
                bus.channels.get(this.name)?.delete(this);
            }
        };
    }
}

function extractBodyHtml(html) {
    const match = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
    if (!match) return '';
    return match[1].replace(/<script\b[\s\S]*?<\/script>/gi, '');
}

function extractLastScript(html) {
    const matches = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    if (matches.length === 0) throw new Error('No <script> tag found');
    return matches[matches.length - 1][1];
}

function createAudioMocks({ rejectPlay = false } = {}) {
    const playedUrls = [];
    const synthTones = [];

    class MockAudio {
        constructor(url) {
            this.src = url;
            this.loop = false;
            this.currentTime = 0;
            this.paused = true;
            this.onended = null;
        }
        play() {
            this.paused = false;
            playedUrls.push(this.src);
            if (rejectPlay) return Promise.reject(new Error('Autoplay blocked / offline'));
            return Promise.resolve();
        }
        pause() {
            this.paused = true;
        }
    }

    class MockAudioContext {
        constructor() {
            this.state = 'running';
            this.currentTime = 0;
            this.destination = {};
        }
        resume() { this.state = 'running'; return Promise.resolve(); }
        createOscillator() {
            const tone = { type: 'sine', freq: null, startTime: null, stopTime: null };
            synthTones.push(tone);
            return {
                set type(v) { tone.type = v; },
                get type() { return tone.type; },
                frequency: { setValueAtTime(f) { tone.freq = f; } },
                connect() {},
                start(t) { tone.startTime = t; },
                stop(t) { tone.stopTime = t; }
            };
        }
        createGain() {
            return {
                gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
                connect() {}
            };
        }
    }

    return { MockAudio, MockAudioContext, playedUrls, synthTones };
}

function createBaseSandbox({
    search = '',
    storage = {},
    innerWidth = 1920,
    innerHeight = 1080,
    devicePixelRatio = 1,
    bus = new BroadcastBus(),
    rejectAudioPlay = false,
    throwDOMParser = false
} = {}) {
    const document = new MiniDocument();
    const timers = new FakeTimers();
    const localStorage = storage instanceof MockStorage ? storage : new MockStorage(storage);
    const { MockAudio, MockAudioContext, playedUrls, synthTones } = createAudioMocks({ rejectPlay: rejectAudioPlay });
    const confettiCalls = [];
    const qrCalls = [];
    const windowListeners = new Map();

    const windowObj = {
        document,
        localStorage,
        innerWidth,
        innerHeight,
        devicePixelRatio,
        location: { search, href: `http://localhost/index.html${search}` },
        AudioContext: MockAudioContext,
        webkitAudioContext: MockAudioContext,
        BroadcastChannel: bus.createChannelClass(),
        navigator: { clipboard: { writeText: (txt) => Promise.resolve(txt) } },
        addEventListener(type, fn) {
            if (!windowListeners.has(type)) windowListeners.set(type, []);
            windowListeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
            const arr = windowListeners.get(type);
            if (!arr) return;
            const i = arr.indexOf(fn);
            if (i >= 0) arr.splice(i, 1);
        },
        dispatchEvent(ev) {
            const arr = windowListeners.get(ev.type);
            if (arr) for (const fn of [...arr]) fn(ev);
        }
    };

    class MockDOMParser {
        parseFromString(input) {
            if (throwDOMParser) throw new Error('Simulated DOMParser failure');
            const doc = new MiniDocument();
            doc.body.innerHTML = input;
            return doc;
        }
    }

    class MockQRious {
        constructor(opts) {
            qrCalls.push(opts);
            this.opts = opts;
        }
    }

    const sandbox = {
        window: windowObj,
        self: windowObj,
        globalThis: windowObj,
        document,
        Node: NodeTypes,
        DOMParser: MockDOMParser,
        localStorage,
        URLSearchParams,
        BroadcastChannel: windowObj.BroadcastChannel,
        Audio: MockAudio,
        AudioContext: MockAudioContext,
        QRious: MockQRious,
        confetti: (opts) => confettiCalls.push(opts),
        Image: class MockImage { set src(v) { this._src = v; if (this.onload) this.onload(); } },
        setTimeout: (fn, d) => timers.setTimeout(fn, d),
        clearTimeout: (id) => timers.clearTimeout(id),
        setInterval: (fn, d) => timers.setInterval(fn, d),
        clearInterval: (id) => timers.clearInterval(id),
        requestAnimationFrame: (fn) => timers.requestAnimationFrame(fn),
        cancelAnimationFrame: (id) => timers.cancelAnimationFrame(id),
        console: {
            log() {},
            warn() {},
            error() {}
        },
        Math,
        Date,
        JSON,
        Number,
        String,
        Array,
        Object,
        Set,
        Map,
        RegExp,
        Error,
        Promise,
        parseInt,
        parseFloat,
        isNaN,
        isFinite
    };

    return {
        sandbox,
        document,
        window: windowObj,
        timers,
        localStorage,
        bus,
        playedUrls,
        synthTones,
        confettiCalls,
        qrCalls
    };
}

export function loadQuadroBranco(options = {}) {
    const htmlPath = path.join(REPO_ROOT, 'legacy', 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const env = createBaseSandbox(options);
    env.document.body.innerHTML = extractBodyHtml(html);

    const scriptCode = extractLastScript(html) + `
;globalThis.__exports = {
    BRANDS, SOUNDS, SOUND_METADATA, ICONS,
    state, safeSanitize, escapeHtml,
    AudioService, ModalSystem, modal, ui, features, app,
    handleLogoAreaClick, toggleMenu
};`;

    const ctx = vm.createContext(env.sandbox);
    vm.runInContext(scriptCode, ctx, { filename: 'index.html' });

    const exports = env.window.__exports;
    if (options.autoInit !== false) {
        env.window.dispatchEvent({ type: 'load' });
    }
    return { ...env, ...exports, ctx };
}

export function loadFuturoDigital(options = {}) {
    const htmlPath = path.join(REPO_ROOT, 'legacy', 'futuro-digital.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const env = createBaseSandbox(options);
    env.document.body.innerHTML = extractBodyHtml(html);

    // Configure stage and obstacle bounding boxes before DOMContentLoaded runs
    const stage = env.document.querySelector('.slide-container');
    if (stage) {
        stage._rect = options.stageRect || { left: 0, top: 0, right: 1920, bottom: 1080, width: 1920, height: 1080 };
    }
    if (options.obstacleRects) {
        for (const [id, rect] of Object.entries(options.obstacleRects)) {
            const el = env.document.getElementById(id);
            if (el) el._rect = rect;
        }
    } else {
        const logo = env.document.getElementById('element-logo');
        if (logo) logo._rect = { left: 76, top: 54, right: 320, bottom: 160, width: 244, height: 106 };
        const headline = env.document.getElementById('element-headline');
        if (headline) headline._rect = { left: 76, top: 372, right: 900, bottom: 620, width: 824, height: 248 };
        const teamImg = env.document.getElementById('element-team-image');
        if (teamImg) teamImg._rect = { left: 1120, top: 380, right: 1715, bottom: 860, width: 595, height: 480 };
    }

    const scriptCode = extractLastScript(html);
    const ctx = vm.createContext(env.sandbox);
    vm.runInContext(scriptCode, ctx, { filename: 'futuro-digital.html' });

    if (options.autoInit !== false) {
        env.document.dispatchEvent({ type: 'DOMContentLoaded' });
    }
    return { ...env, ctx };
}

export function loadMultifile(options = {}) {
    const dir = path.join(REPO_ROOT, 'legacy', 'proj-multifile');
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    const env = createBaseSandbox(options);
    env.document.body.innerHTML = extractBodyHtml(html);

    // Provide a faithful offline DOMPurify stub aligned with safeSanitize if browser DOMPurify needs full DOM
    env.sandbox.DOMPurify = {
        sanitize(dirty) {
            if (!dirty || typeof dirty !== 'string') return '';
            const doc = new MiniDocument();
            doc.body.innerHTML = dirty;
            const forbidden = new Set(['SCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'STYLE', 'LINK']);
            const walk = (node) => {
                for (const child of [...node.childNodes]) {
                    if (child.nodeType === NodeTypes.ELEMENT_NODE) {
                        if (forbidden.has(child.tagName)) {
                            node.removeChild(child);
                            continue;
                        }
                        for (const attr of child.attributes) {
                            const n = attr.name.toLowerCase();
                            if (n.startsWith('on') || ((n === 'href' || n === 'src') && /^\s*javascript:/i.test(attr.value))) {
                                child.removeAttribute(attr.name);
                            }
                        }
                        walk(child);
                    }
                }
            };
            walk(doc.body);
            return doc.body.innerHTML;
        }
    };

    const files = ['state.js', 'ui.js', 'features.js', 'sync.js', 'app.js'];
    const combined = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n') + `
;globalThis.__exports = {
    BRANDS, PALETTES, SOUNDS, SOUND_METADATA, ICONS,
    state, AudioService, ui, features, sync, app
};`;

    const ctx = vm.createContext(env.sandbox);
    vm.runInContext(combined, ctx, { filename: 'proj-multifile/bundle.js' });

    const exports = env.window.__exports;
    if (options.autoInit !== false) {
        env.window.dispatchEvent({ type: 'load' });
    }
    return { ...env, ...exports, ctx };
}
