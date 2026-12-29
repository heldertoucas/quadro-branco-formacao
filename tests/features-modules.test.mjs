import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createTimerFeature } from '../src/features/timer.js';
import { createDiceFeature } from '../src/features/dice.js';
import { createPickerFeature } from '../src/features/picker.js';
import { createPollFeature } from '../src/features/poll.js';
import { createScoreFeature } from '../src/features/score.js';
import { createSlideFeature } from '../src/features/slide.js';
import { createInkFeature } from '../src/features/ink.js';

function makeEl(initial = {}) {
    return {
        innerText: '',
        innerHTML: '',
        style: { display: '', color: '', height: '', animation: '', transform: '' },
        classList: {
            _set: new Set(),
            add(c) { this._set.add(c); },
            remove(c) { this._set.delete(c); },
            toggle(c, force) {
                if (force === undefined) {
                    if (this._set.has(c)) this._set.delete(c);
                    else this._set.add(c);
                } else if (force) this._set.add(c);
                else this._set.delete(c);
            },
            contains(c) { return this._set.has(c); }
        },
        querySelectorAll() { return []; },
        ...initial
    };
}

function withFakeDom(elements, fn) {
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevLS = globalThis.localStorage;
    const lsMap = new Map();
    globalThis.document = {
        body: makeEl(),
        activeElement: { tagName: 'BODY', contentEditable: 'false' },
        getElementById(id) { return elements[id] || null; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener() {},
        removeEventListener() {}
    };
    globalThis.window = { location: { search: '', href: '' } };
    globalThis.localStorage = {
        getItem: (k) => lsMap.get(k) ?? null,
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k)
    };
    try {
        return fn(lsMap);
    } finally {
        globalThis.document = prevDoc;
        globalThis.window = prevWin;
        globalThis.localStorage = prevLS;
    }
}

describe('Extracted Feature Modules (src/features/)', () => {
    it('timer: rejects invalid durations and starts/stops cleanly', () => {
        const el = makeEl();
        const messages = [];
        const state = { timerInterval: null, channel: { postMessage: (m) => messages.push(m) } };
        const ui = { dismissWelcomeIfPresent() {}, updateProjectorClockVisibility() {}, confetti() {} };
        withFakeDom({ 'timer-overlay': el }, () => {
            const timer = createTimerFeature({ state, ui, modal: {}, audio: { toggle() {} } });
            timer.start(0);
            timer.start(-5);
            timer.start(NaN);
            timer.start(Infinity);
            assert.equal(state.timerInterval, null);

            timer.start(2);
            assert.equal(el.innerText, '02:00');
            assert.equal(el.style.display, 'block');
            timer.stop(true);
            assert.equal(state.timerInterval, null);
            assert.equal(el.innerText, '00:00');
            assert.ok(messages.some((m) => m.type === 'timer_clear'));
        });
    });

    it('dice & picker: guard invalid inputs and toggle active state', () => {
        const state = { view: 'text', channel: { postMessage() {} } };
        const ui = { updateProjectorClockVisibility() {} };
        const app = { broadcastState() {} };
        const features = { setView(v) { state.view = v; } };
        withFakeDom({}, () => {
            const dice = createDiceFeature({ state, ui, audio: { toggle() {} }, getFeatures: () => features, getApp: () => app });
            dice.roll();
            assert.equal(state.view, 'dice');
            dice.dismiss();
            assert.equal(state.view, 'text');

            const picker = createPickerFeature({ state, ui, modal: {}, audio: { toggle() {} }, getFeatures: () => features, getApp: () => app });
            picker.run(['Só Um']);
            assert.equal(state.view, 'text'); // rejected < 2 names
            picker.run(['Ana', 'Rui']);
            assert.equal(state.view, 'picker');
            picker.dismiss();
            assert.equal(state.view, 'text');
        });
    });

    it('poll: blocks zero-vote winner check and tracks votes & bars cleanly', () => {
        const victory = [];
        const els = {
            'poll-display': makeEl(),
            'poll-actions': makeEl(),
            'poll-count-0': makeEl(),
            'poll-count-1': makeEl(),
            'poll-bar-0': makeEl(),
            'poll-bar-1': makeEl()
        };
        const state = { view: 'text', saveSession() {}, channel: { postMessage() {} } };
        const ui = { els: { mainText: makeEl(), qrContainer: makeEl() }, showVictoryScreen: (l) => victory.push(l) };
        withFakeDom(els, () => {
            const poll = createPollFeature({ state, ui, modal: {}, audio: { toggle() {} }, getApp: () => ({ broadcastState() {} }) });
            poll.build(['Sim', 'Não']);
            poll.checkWinner();
            assert.equal(victory.length, 0); // 0 votes guard

            poll.update(0, -1); // clamped to 0
            assert.equal(poll.votes[0], 0);
            poll.update(1, 1);
            poll.update(1, 1);
            poll.checkWinner();
            assert.equal(poll.winnerLabel, 'Opção Não');
            assert.equal(victory[0], 'Opção Não');
            poll.close();
            assert.equal(poll.active, false);
        });
    });

    it('score: enforces >= 0 floor, builds without inline onmousedown, detects winner', () => {
        const sb = makeEl();
        const victory = [];
        const els = { scoreboard: sb, 'score-A': makeEl(), 'score-B': makeEl() };
        const state = { view: 'text', scores: {}, saveSession() {}, channel: { postMessage() {} } };
        const ui = { els: { mainText: makeEl() }, dismissWelcomeIfPresent() {}, updateProjectorClockVisibility() {}, showVictoryScreen: (w) => victory.push(w) };
        withFakeDom(els, () => {
            const score = createScoreFeature({
                state,
                ui,
                modal: {},
                audio: { toggle() {} },
                icons: { Target: '' },
                getFeatures: () => ({ setView(v) { state.view = v; } }),
                getApp: () => ({ broadcastState() {} })
            });
            score.build(2);
            assert.ok(!sb.innerHTML.includes('onmousedown='));
            assert.ok(sb.innerHTML.includes('data-qb-mousedown="score.update"'));
            score.update('A', { shiftKey: true, button: 0 });
            assert.equal(state.scores.A, 0);
            score.update('B', { shiftKey: false, button: 0 });
            score.checkWinner();
            assert.equal(victory[0], 'Equipa B');
        });
    });

    it('slide: allowlists themes and persists slideData safely', () => {
        const ui = { els: { input: { innerText: 'Equipa\u200B Nova' } } };
        withFakeDom({}, (ls) => {
            const slide = createSlideFeature({ ui });
            slide.setScheme('evil');
            assert.equal(slide.activeScheme, 'scheme2');
            slide.setScheme('scheme3');
            slide.open();
            const saved = JSON.parse(ls.get('slideData'));
            assert.equal(saved.text, 'Equipa Nova');
            assert.equal(saved.scheme, 'scheme3');
            assert.equal(globalThis.window.location.href, 'futuro-digital.html');
        });
    });

    it('ink: normalizes reversed rects and guards NaN coordinates', () => {
        const ops = [];
        const ink = createInkFeature({ state: { channel: null } });
        ink.ctx = {
            beginPath: () => ops.push(['beginPath']),
            moveTo: (x, y) => ops.push(['moveTo', x, y]),
            lineTo: (x, y) => ops.push(['lineTo', x, y]),
            stroke: () => ops.push(['stroke']),
            strokeRect: (x, y, w, h) => ops.push(['strokeRect', x, y, w, h]),
            ellipse: (cx, cy, rx, ry) => ops.push(['ellipse', cx, cy, rx, ry])
        };
        ink.drawShape('rect', 200, 150, 50, 25);
        assert.deepEqual(ops.find((o) => o[0] === 'strokeRect'), ['strokeRect', 50, 25, 150, 125]);
        const before = ops.length;
        ink.drawShape('line', NaN, 0, 10, 10);
        assert.equal(ops.length, before);
    });
});
