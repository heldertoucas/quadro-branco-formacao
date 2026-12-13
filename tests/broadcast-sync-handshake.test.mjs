import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BroadcastBus, loadQuadroBranco } from './helpers/dom-sandbox.mjs';

describe('BroadcastChannel Late-Join Sync Handshake (index.html)', () => {
    it('emits request_sync with timestamp on projector init and hydrates scores, mode, and running timer', () => {
        const bus = new BroadcastBus();
        const teacher = loadQuadroBranco({ bus, search: '' });

        // Mid-session trainer state: switch mode/theme, build scoreboard, score points, start timer
        teacher.app.setMode('pro');
        teacher.app.setTheme('dark');
        teacher.features.score.build(3);
        teacher.features.score.update('A', { shiftKey: false, button: 0 });
        teacher.features.score.update('A', { shiftKey: false, button: 0 });
        teacher.features.score.update('C', { shiftKey: false, button: 0 });
        teacher.features.timer.start(2);
        teacher.timers.tick(5000); // 02:00 -> 01:55

        const msgCountBeforeJoin = bus.messages.length;

        // Late-join projector opens mid-session
        const projector = loadQuadroBranco({ bus, search: '?mode=projector' });

        // 1. Verify request_sync handshake payload with numeric timestamp
        const postJoinMessages = bus.messages.slice(msgCountBeforeJoin);
        const reqMsg = postJoinMessages.find(
            (m) => m.channel === 'quadro_branco_sync' && m.data.type === 'request_sync'
        );
        assert.ok(reqMsg, 'Projector must emit request_sync on initialization');
        assert.equal(typeof reqMsg.data.timestamp, 'number');
        assert.ok(Number.isFinite(reqMsg.data.timestamp) && reqMsg.data.timestamp > 0);

        // 2. Verify trainer immediately replied with full sync and flagged hasProjector
        assert.equal(teacher.state.hasProjector, true);
        const syncMsg = postJoinMessages.find(
            (m) => m.channel === 'quadro_branco_sync' && m.data.type === 'sync'
        );
        assert.ok(syncMsg, 'Trainer must immediately broadcast full sync on request_sync');
        assert.equal(syncMsg.data.state.mode, 'pro');
        assert.equal(syncMsg.data.state.timerActive, true);
        assert.equal(syncMsg.data.state.timerText, '01:55');
        assert.deepEqual(syncMsg.data.state.scores, { A: 2, B: 0, C: 1 });

        // 3. Verify projector hydrated scores, mode, theme, and timer overlay immediately
        assert.equal(projector.document.body.classList.contains('projector-mode'), true);
        assert.equal(projector.state.mode, 'pro');
        assert.equal(projector.state.theme, 'dark');
        assert.deepEqual(structuredClone(projector.state.scores), { A: 2, B: 0, C: 1 });
        assert.equal(projector.document.getElementById('score-A').innerText, '2');
        assert.equal(projector.document.getElementById('score-B').innerText, '0');
        assert.equal(projector.document.getElementById('score-C').innerText, '1');

        const projTimer = projector.document.getElementById('timer-overlay');
        assert.equal(projTimer.style.display, 'flex');
        assert.equal(projTimer.innerText, '01:55');

        teacher.timers.clearAll();
        projector.timers.clearAll();
    });

    it('hydrates text content, slideData, and ensures slave projectors ignore request_sync from peers', () => {
        const bus = new BroadcastBus();
        const teacher = loadQuadroBranco({ bus, search: '' });

        teacher.app.showContent('Sessão em Curso — Módulo 3');
        teacher.state.lastSlideData = { text: 'Slide Ativo', scheme: 'scheme2' };

        const projector1 = loadQuadroBranco({ bus, search: '?mode=projector' });
        assert.equal(projector1.ui.els.mainText.innerText, 'Sessão em Curso — Módulo 3');
        assert.deepEqual(structuredClone(projector1.state.lastSlideData), {
            text: 'Slide Ativo',
            scheme: 'scheme2'
        });

        // Close teacher channel so only projector1 is on the bus, then join projector2
        teacher.state.channel.close();
        const countBeforeProj2 = bus.messages.length;
        const projector2 = loadQuadroBranco({ bus, search: '?mode=projector' });

        const messagesFromProj2 = bus.messages.slice(countBeforeProj2);
        assert.equal(
            messagesFromProj2.filter((m) => m.data.type === 'request_sync').length,
            1,
            'Second projector emits its own request_sync'
        );
        assert.equal(
            messagesFromProj2.filter((m) => m.data.type === 'sync').length,
            0,
            'Slave projector must never answer request_sync with a master sync broadcast'
        );

        teacher.timers.clearAll();
        projector1.timers.clearAll();
        projector2.timers.clearAll();
    });

    it('propagates sfx_trigger (pointUp and trophy) from trainer to projector visual FX overlay', () => {
        const bus = new BroadcastBus();
        const teacher = loadQuadroBranco({ bus, search: '' });
        const projector = loadQuadroBranco({ bus, search: '?mode=projector' });

        teacher.AudioService.toggle('pointUp');
        const projOverlay = projector.document.getElementById('fx-overlay');
        assert.ok(
            projOverlay.querySelector('.floating-badge.badge-plus'),
            'Projector must render +1 floating badge on pointUp sfx_trigger'
        );

        teacher.AudioService.toggle('trophy');
        assert.ok(
            projOverlay.querySelector('.victory-overlay'),
            'Projector must render victory overlay on trophy sfx_trigger'
        );

        teacher.timers.clearAll();
        projector.timers.clearAll();
    });
});
