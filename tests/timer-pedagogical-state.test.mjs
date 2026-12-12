import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    loadQuadroBranco,
    loadFuturoDigital,
    loadMultifile,
    BroadcastBus,
    MockStorage
} from './helpers/dom-sandbox.mjs';

describe('Pillar 2: Timer, Pedagogical Utilities & State Persistence', () => {
    describe('Countdown Timer Edge Cases (index.html)', () => {
        it('formats MM:SS accurately, counts down to 00:00, celebrates, and auto-hides after 5s', () => {
            const bus = new BroadcastBus();
            const env = loadQuadroBranco({ bus });
            const el = env.document.getElementById('timer-overlay');

            // Start a 1-minute (60s) countdown
            env.features.timer.start(1);
            assert.equal(el.style.display, 'block');
            assert.equal(el.innerText, '01:00');
            assert.ok(env.state.timerInterval !== null);

            // After 1 second -> 00:59
            env.timers.tick(1000);
            assert.equal(el.innerText, '00:59');

            // After 58 more seconds -> 00:01
            env.timers.tick(58000);
            assert.equal(el.innerText, '00:01');

            // Final tick -> 00:00, finished state
            env.timers.tick(1000);
            assert.equal(el.innerText, '00:00');
            assert.equal(el.style.color, '#ff4b4b');
            assert.equal(env.state.timerInterval, null);
            assert.ok(env.confettiCalls.length >= 1);
            assert.ok(bus.messages.some(m => m.data.type === 'timer_tick' && m.data.finished === true));

            // Still visible before 5000ms timeout, hidden at 5000ms
            env.timers.tick(4999);
            assert.notEqual(el.style.display, 'none');
            env.timers.tick(1);
            assert.equal(el.style.display, 'none');
            env.timers.clearAll();
        });

        it('rejects zero, negative, NaN, and Infinity timer durations safely', () => {
            const env = loadQuadroBranco();
            const el = env.document.getElementById('timer-overlay');

            for (const bad of [0, -1, -10, NaN, Infinity, -Infinity, null, undefined, '5']) {
                env.features.timer.start(bad);
                assert.equal(env.state.timerInterval, null, `Timer must not start for duration=${String(bad)}`);
            }
            assert.notEqual(el.innerText, 'NaN:NaN');
            assert.ok(!el.innerText.includes('-'), 'Timer must never display negative values');
            env.timers.clearAll();
        });

        it('stops cleanly mid-countdown, cancels pending timeouts, and restarts without interval leaks', () => {
            const bus = new BroadcastBus();
            const env = loadQuadroBranco({ bus });
            const el = env.document.getElementById('timer-overlay');

            env.features.timer.start(2);
            env.timers.tick(5000);
            assert.equal(el.innerText, '01:55');

            // Restart directly with 1 min -> cancels prior interval cleanly
            env.features.timer.start(1);
            assert.equal(el.innerText, '01:00');
            env.timers.tick(1000);
            assert.equal(el.innerText, '00:59', 'Must decrement by 1s only (no duplicate intervals)');

            // Stop resets UI and broadcasts timer_clear
            env.features.timer.stop(true);
            assert.equal(env.state.timerInterval, null);
            assert.equal(el.style.display, 'none');
            assert.equal(el.innerText, '00:00');
            assert.ok(bus.messages.some(m => m.data.type === 'timer_clear'));
            env.timers.clearAll();
        });
    });

    describe('Multifile Timer Extensions & SVG Zero-Division Guard (proj-multifile/features.js)', () => {
        it('supports live time extension, hectic threshold <= 10s, and guards zero/negative/NaN durations', () => {
            const env = loadMultifile();
            const overlay = env.document.getElementById('timer-overlay');
            const display = env.document.getElementById('timer-display');
            const progress = env.document.getElementById('timer-progress');

            // Invalid durations ignored
            for (const bad of [0, -30, NaN, Infinity]) {
                env.features.timer.start(bad);
                assert.equal(env.state.timerInterval, null);
            }

            // Start 15s timer
            env.features.timer.start(15);
            assert.equal(display.innerText, '00:15');
            assert.equal(parseFloat(progress.style.strokeDashoffset), 0);
            assert.equal(overlay.classList.contains('hectic'), false);

            // Tick 5s -> 10s remaining -> hectic mode activates
            env.timers.tick(5000);
            assert.equal(display.innerText, '00:10');
            assert.equal(overlay.classList.contains('hectic'), true);
            assert.ok(Number.isFinite(parseFloat(progress.style.strokeDashoffset)));

            // Live extension +60s
            env.features.timer.start(60, false, true);
            assert.equal(env.features.timer.remaining, 70);
            assert.equal(env.features.timer.duration, 75);

            // Tick to completion
            env.timers.tick(70000);
            assert.equal(env.state.timerInterval, null);
            assert.equal(display.innerText, '00:00');
            env.timers.clearAll();
        });
    });

    describe('State Persistence & Malformed-JSON Recovery', () => {
        it('round-trips scores, queue, history, historyIndex, and active poll across reloads', () => {
            const sharedStorage = new MockStorage();
            const env1 = loadQuadroBranco({ storage: sharedStorage });

            env1.app.showContent('Introdução à IA');
            env1.app.showContent('Exercício Prático');
            env1.ui.els.input.innerText = 'Conclusão';
            env1.app.addToQueue();
            env1.features.score.build(2);
            env1.features.score.update('A', { shiftKey: false, button: 0 });
            env1.features.score.update('A', { shiftKey: false, button: 0 });
            env1.features.score.update('B', { shiftKey: false, button: 0 });
            env1.state.saveSession();

            // Reload fresh session from same localStorage
            const env2 = loadQuadroBranco({ storage: sharedStorage });
            assert.deepEqual(structuredClone(env2.state.scores), { A: 2, B: 1 });
            assert.deepEqual(structuredClone(env2.state.queue), ['Conclusão']);
            assert.deepEqual(structuredClone(env2.state.history), ['Introdução à IA', 'Exercício Prático']);
            assert.equal(env2.state.historyIndex, 1);

            env1.timers.clearAll();
            env2.timers.clearAll();
        });

        it('recovers gracefully from malformed JSON, wrong types, and out-of-range historyIndex per key', () => {
            const corruptStorage = new MockStorage({
                qb_session_scores: '{invalid json!!!',
                qb_session_queue: JSON.stringify(['Item Válido', 42, null]),
                qb_session_history: JSON.stringify(['Primeiro', 'Segundo']),
                qb_session_hindex: '9999'
            });
            const env = loadQuadroBranco({ storage: corruptStorage });

            // Corrupt scores ignored without blocking healthy keys
            assert.deepEqual(structuredClone(env.state.scores), {});
            assert.deepEqual(structuredClone(env.state.queue), ['Item Válido']);
            assert.deepEqual(structuredClone(env.state.history), ['Primeiro', 'Segundo']);
            // Out-of-bounds index clamped to history.length - 1
            assert.equal(env.state.historyIndex, 1);

            // Non-numeric historyIndex & negative/NaN scores sanitized
            const weirdStorage = new MockStorage({
                qb_session_scores: JSON.stringify({ A: -5, B: 3, C: 'hack' }),
                qb_session_queue: JSON.stringify({ not: 'an array' }),
                qb_session_history: JSON.stringify(['Único']),
                qb_session_hindex: 'not-a-number'
            });
            const env2 = loadQuadroBranco({ storage: weirdStorage });
            assert.deepEqual(structuredClone(env2.state.scores), { A: 0, B: 3, C: 0 });
            assert.deepEqual(structuredClone(env2.state.queue), []);
            assert.equal(env2.state.historyIndex, 0);

            env.timers.clearAll();
            env2.timers.clearAll();
        });

        it('handles localStorage QuotaExceededError / SecurityError without crashing', () => {
            const storage = new MockStorage();
            storage.throwOnSet = true;
            storage.throwOnRemove = true;
            const env = loadQuadroBranco({ storage });

            assert.doesNotThrow(() => {
                env.state.saveSession();
                env.app.showContent('Sem erro mesmo com storage bloqueado');
            });
            env.timers.clearAll();
        });

        it('resets session state and clears localStorage only when modal confirmed', async () => {
            const storage = new MockStorage();
            const env = loadQuadroBranco({ storage });
            env.app.showContent('Aula 1');
            env.features.score.build(2);
            env.features.score.update('A', { shiftKey: false, button: 0 });

            // Cancel reset -> state preserved
            const pCancel = env.state.resetSession();
            env.document.getElementById('modal-cancel').click();
            await pCancel;
            assert.deepEqual(structuredClone(env.state.scores), { A: 1, B: 0 });
            assert.equal(env.state.history.length, 1);

            // Confirm reset -> state & localStorage wiped
            const pConfirm = env.state.resetSession();
            env.document.getElementById('modal-confirm').click();
            await pConfirm;
            assert.deepEqual(structuredClone(env.state.scores), {});
            assert.deepEqual(structuredClone(env.state.history), []);
            assert.deepEqual(structuredClone(env.state.queue), []);
            assert.equal(env.state.historyIndex, -1);
            assert.equal(storage.getItem('qb_session_poll'), null);
            env.timers.clearAll();
        });

        it('recovers from malformed slideData JSON in futuro-digital.html and exports configuration cleanly', () => {
            const badStorage = new MockStorage({ slideData: '{{corrupt' });
            const env = loadFuturoDigital({ storage: badStorage });

            // Fallback theme scheme2 applied cleanly
            assert.equal(env.document.body.classList.contains('scheme-scheme2'), true);

            // Valid JSON export & summary
            const cfg = env.window.getActiveConfiguration();
            assert.equal(cfg.tema, 'scheme2');
            assert.equal(typeof cfg.ondas.modelo, 'number');
            assert.equal(typeof cfg.particulas.quantidade, 'number');
            const summary = env.window.getActiveConfigSummary();
            assert.ok(summary.includes('CONFIGURAÇÃO FUTURO DIGITAL'));

            // URL params override localStorage slideData
            const validStorage = new MockStorage({
                slideData: JSON.stringify({ text: 'Do Storage', subtext: 'Sub', scheme: 'default' })
            });
            const env2 = loadFuturoDigital({
                storage: validStorage,
                search: '?text=Do%20URL&theme=scheme3&hidelogo=1'
            });
            assert.equal(env2.document.getElementById('slide-heading').textContent, 'Do URL');
            assert.equal(env2.document.body.classList.contains('scheme-scheme3'), true);
            assert.equal(env2.document.getElementById('element-logo').classList.contains('element-hidden'), true);

            env.timers.clearAll();
            env2.timers.clearAll();
        });
    });

    describe('Pedagogical Tools: Scoreboard, Poll, Dice, Picker & Clear Guard', () => {
        it('manages scoreboard points (>= 0 floor), single winners, ties, and zero-score guard', () => {
            const env = loadQuadroBranco();
            env.features.score.build(3);
            assert.deepEqual(structuredClone(env.state.scores), { A: 0, B: 0, C: 0 });

            // Decrement at 0 must stay at 0
            env.features.score.update('A', { shiftKey: true, button: 0 });
            assert.equal(env.state.scores.A, 0);

            // Zero-score checkWinner must not highlight any team
            env.features.score.checkWinner();
            assert.equal(env.document.querySelectorAll('.winner-highlight').length, 0);

            // Increment A=2, B=2 (tie)
            env.features.score.update('A', { shiftKey: false, button: 0 });
            env.features.score.update('A', { shiftKey: false, button: 0 });
            env.features.score.update('B', { shiftKey: false, button: 0 });
            env.features.score.update('B', { shiftKey: false, button: 0 });
            env.features.score.checkWinner();
            assert.equal(env.document.getElementById('team-A').classList.contains('winner-highlight'), true);
            assert.equal(env.document.getElementById('team-B').classList.contains('winner-highlight'), true);
            assert.equal(env.document.getElementById('team-C').classList.contains('winner-highlight'), false);

            // Right-click (button===2) decrements B -> A becomes sole winner
            env.features.score.update('B', { shiftKey: false, button: 2 });
            assert.equal(env.state.scores.B, 1);
            env.features.score.checkWinner();
            assert.equal(env.document.getElementById('team-A').classList.contains('winner-highlight'), true);
            assert.equal(env.document.getElementById('team-B').classList.contains('winner-highlight'), false);
            env.timers.clearAll();
        });

        it('manages poll votes, 0-vote bar guard, keyboard shortcuts, and tie/winner resolution', () => {
            const env = loadQuadroBranco();
            env.features.poll.build(['Sim', 'Não', 'Talvez']);
            assert.equal(env.features.poll.active, true);
            assert.deepEqual(structuredClone(env.features.poll.votes), [0, 0, 0]);

            // Zero votes must produce 0% height (no NaN from 0/0)
            assert.equal(env.document.getElementById('poll-bar-0').style.height, '0%');

            // Decrement at 0 stays at 0
            env.features.poll.update(0, -1);
            assert.equal(env.features.poll.votes[0], 0);

            // Keyboard shortcut '2' increments index 1; Shift+'2' decrements it
            env.document.activeElement = env.document.body;
            env.document.dispatchEvent({ type: 'keydown', key: '2', shiftKey: false });
            env.document.dispatchEvent({ type: 'keydown', key: '2', shiftKey: false });
            assert.equal(env.features.poll.votes[1], 2);
            assert.equal(env.document.getElementById('poll-bar-1').style.height, '100%');

            // Keyboard shortcut ignored while typing inside contenteditable input
            env.ui.els.input.focus();
            env.document.dispatchEvent({ type: 'keydown', key: '1', shiftKey: false });
            assert.equal(env.features.poll.votes[0], 0);

            // Winner detection
            env.features.poll.checkWinner();
            assert.deepEqual(structuredClone(env.features.poll.winners), [1]);
            assert.equal(env.document.getElementById('poll-item-1').classList.contains('poll-winner-highlight'), true);

            // Close cleans up listener & state
            env.features.poll.close();
            assert.equal(env.features.poll.active, false);
            assert.equal(env.features.poll._keyHandler, null);
            env.timers.clearAll();
        });

        it('rolls dice to valid sum [2..12] across 20 ticks and cleans up interval on dismiss', () => {
            const env = loadQuadroBranco();
            env.features.dice.roll();
            assert.equal(env.state.view, 'dice');
            assert.ok(env.features.dice.interval !== null);

            env.timers.tick(20 * 80);
            assert.equal(env.features.dice.interval, null);
            const sum = parseInt(env.document.getElementById('dice-result').innerText, 10);
            assert.ok(sum >= 2 && sum <= 12, `Dice sum ${sum} must be in [2..12]`);

            const d1 = env.document.getElementById('d1').innerText;
            const d2 = env.document.getElementById('d2').innerText;
            const validFaces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
            assert.ok(validFaces.includes(d1) && validFaces.includes(d2));

            // Calling roll again while in dice view dismisses cleanly
            env.features.dice.roll();
            assert.equal(env.state.view, 'text');
            env.timers.clearAll();
        });

        it('guards picker against < 2 names and selects a valid participant after 30 spins', () => {
            const env = loadQuadroBranco();

            env.features.picker.run(['Apenas Um']);
            assert.notEqual(env.state.view, 'picker');

            const names = ['Ana', 'João', 'Inês', 'Hélder'];
            env.features.picker.run(names);
            assert.equal(env.state.view, 'picker');

            env.timers.tick(30 * 100);
            assert.equal(env.features.picker.interval, null);
            const winner = env.document.getElementById('picker-result').innerText;
            assert.ok(names.includes(winner), `Winner "${winner}" must belong to input list`);
            env.timers.clearAll();
        });

        it('enforces two-click confirmation on app.clear() within 2.5s window and immediate force clear', () => {
            const env = loadQuadroBranco();
            env.app.showContent('Conteúdo Importante');

            // First click arms confirmation without wiping
            env.app.clear();
            assert.equal(env.app.clearPending, true);
            assert.equal(env.ui.els.mainText.innerText, 'Conteúdo Importante');

            // Timeout disarms after 2500ms
            env.timers.tick(2500);
            assert.equal(env.app.clearPending, false);
            assert.equal(env.ui.els.mainText.innerText, 'Conteúdo Importante');

            // Double click within window wipes completely
            env.app.clear();
            assert.equal(env.app.clearPending, true);
            env.timers.tick(500);
            env.app.clear();
            assert.equal(env.app.clearPending, false);
            assert.equal(env.ui.els.mainText.innerText, '');
            assert.equal(env.ui.els.mainText.style.display, 'none');

            // force=true wipes in one call
            env.app.showContent('Outro Conteúdo');
            env.app.clear(true);
            assert.equal(env.ui.els.mainText.innerText, '');
            env.timers.clearAll();
        });
    });

    describe('Dual-Screen Teacher ↔ Projector Sync & Offline Web Audio Fallback', () => {
        it('synchronizes teacher state, ping/pong, suspense reveal, and blocks slave broadcasts', () => {
            const bus = new BroadcastBus();
            const teacher = loadQuadroBranco({ bus, search: '' });
            const projector = loadQuadroBranco({ bus, search: '?mode=projector' });

            // Heartbeat ping -> pong establishes hasProjector on teacher
            teacher.timers.tick(2500);
            assert.equal(teacher.state.hasProjector, true);

            // Teacher updates content -> projector mirrors it
            teacher.app.showContent('Bem-vindos ao Futuro Digital');
            assert.equal(projector.ui.els.mainText.innerText, 'Bem-vindos ao Futuro Digital');

            // Projector must NEVER emit master 'sync' broadcasts
            const msgCountBefore = bus.messages.length;
            projector.app.broadcastState();
            assert.equal(bus.messages.length, msgCountBefore);

            // Question/Suspense flow -> reveal_answer on projector
            teacher.AudioService.toggle('question');
            assert.equal(teacher.state.suspenseActive, true);
            assert.equal(projector.document.getElementById('suspense-overlay').classList.contains('active'), true);

            teacher.ui.els.input.innerText = 'Inteligência Artificial';
            teacher.app.manualSubmit();
            assert.equal(teacher.state.suspenseActive, false);
            assert.equal(projector.document.getElementById('suspense-overlay').classList.contains('active'), false);
            assert.ok(projector.ui.els.mainText.innerHTML.includes('Inteligência Artificial'));

            // Malformed broadcast payloads are safely ignored
            assert.doesNotThrow(() => {
                projector.app.handleBroadcast(null);
                projector.app.handleBroadcast(undefined);
                projector.app.handleBroadcast({});
                projector.app.handleBroadcast({ type: 'sync', state: null });
            });

            teacher.timers.clearAll();
            projector.timers.clearAll();
        });

        it('falls back to procedural Web Audio synthesis for all sound keys when audio playback fails offline', async () => {
            const env = loadQuadroBranco({ rejectAudioPlay: true });
            const keys = ['success', 'error', 'pointUp', 'pointDown', 'fanfare', 'trophy', 'drum', 'clap', 'palmas', 'question'];

            for (const key of keys) {
                env.synthTones.length = 0;
                env.AudioService.playSynth(key);
                assert.ok(env.synthTones.length >= 2, `playSynth('${key}') must synthesize oscillators`);
                for (const t of env.synthTones) {
                    assert.ok(Number.isFinite(t.freq) && t.freq > 0);
                    assert.ok(t.stopTime > t.startTime);
                }
            }

            // Triggering toggle with rejected Audio.play() invokes playSynth fallback
            env.synthTones.length = 0;
            env.AudioService.toggle('success');
            await new Promise(r => setImmediate(r));
            assert.ok(env.synthTones.length >= 3, 'Rejected Audio.play() must trigger playSynth fallback');
            env.timers.clearAll();
        });

        it('bootstraps brand, mode, theme, timer, scoreboard, and Zen idle timeout from URL params', () => {
            const env = loadQuadroBranco({
                search: '?program=passaporte&mode=simple&theme=neon&timer=3&placar=4'
            });
            assert.equal(env.state.brand, 'passaporte');
            assert.equal(env.state.mode, 'simple');
            assert.equal(env.state.theme, 'neon');
            assert.equal(env.document.getElementById('timer-overlay').innerText, '03:00');
            assert.deepEqual(structuredClone(env.state.scores), { A: 0, B: 0, C: 0, D: 0 });

            // Zen Mode idle timeout triggers after 4500ms in simple mode
            assert.equal(env.document.body.classList.contains('idle'), false);
            env.timers.tick(4500);
            assert.equal(env.document.body.classList.contains('idle'), true);

            // User mousemove cancels idle state immediately
            env.document.dispatchEvent({ type: 'mousemove' });
            assert.equal(env.document.body.classList.contains('idle'), false);

            // Switching to pro mode prevents idle timeout from firing
            env.app.setMode('pro');
            env.timers.tick(5000);
            assert.equal(env.document.body.classList.contains('idle'), false);

            // Timer setup() stops active timer instead of opening modal
            assert.ok(env.state.timerInterval !== null);
            env.features.timer.setup();
            assert.equal(env.state.timerInterval, null);
            env.timers.clearAll();
        });
    });
});
