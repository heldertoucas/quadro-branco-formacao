/**
 * src/features/timer.js
 * Temporizador de contagem decrescente com sincronização para projetor e celebração final.
 */
export function createTimerFeature({ state, ui, modal, audio }) {
    return {
        finishTimeout: null,
        async setup() {
            if (state.timerInterval) {
                this.stop(true);
                return;
            }
            const min = await modal.show({
                title: 'Definir Timer',
                html: '<input type="number" class="modal-input" placeholder="Minutos (ex: 5)" value="5" min="1">'
            });
            if (min) this.start(parseInt(min, 10));
        },
        stop(clearBroadcast = true) {
            if (state.timerInterval) {
                clearInterval(state.timerInterval);
                state.timerInterval = null;
            }
            if (this.finishTimeout) {
                clearTimeout(this.finishTimeout);
                this.finishTimeout = null;
            }
            const el = document.getElementById('timer-overlay');
            if (el) {
                el.style.display = 'none';
                el.innerText = '00:00';
                el.style.color = '';
            }
            const btn = document.getElementById('btn-timer');
            if (btn) btn.classList.remove('active');
            if (clearBroadcast && state.channel) {
                state.channel.postMessage({ type: 'timer_clear' });
            }
            ui.updateProjectorClockVisibility();
        },
        start(min) {
            if (typeof min !== 'number' || !Number.isFinite(min) || min <= 0) return;
            this.stop(false);
            ui.dismissWelcomeIfPresent();
            ui.updateProjectorClockVisibility();
            let time = Math.round(min * 60);
            if (time <= 0) return;
            const el = document.getElementById('timer-overlay');
            if (!el) return;
            el.style.display = document.body.classList.contains('projector-mode') ? 'flex' : 'block';
            el.style.color = '';
            const btn = document.getElementById('btn-timer');
            if (btn) btn.classList.add('active');

            const update = () => {
                const txt = `${Math.floor(time / 60).toString().padStart(2, '0')}:${(time % 60).toString().padStart(2, '0')}`;
                el.innerText = txt;
                if (state.channel) {
                    state.channel.postMessage({
                        type: 'timer_tick',
                        timeText: txt,
                        running: true
                    });
                }
            };
            update();

            state.timerInterval = setInterval(() => {
                time--;
                update();
                if (time <= 0) {
                    clearInterval(state.timerInterval);
                    state.timerInterval = null;
                    el.style.color = '#ff4b4b';
                    audio.toggle('success');
                    ui.confetti();
                    if (state.channel) {
                        state.channel.postMessage({
                            type: 'timer_tick',
                            timeText: '00:00',
                            running: false,
                            finished: true
                        });
                    }
                    this.finishTimeout = setTimeout(() => {
                        el.style.display = 'none';
                        const btn = document.getElementById('btn-timer');
                        if (btn) btn.classList.remove('active');
                        ui.updateProjectorClockVisibility();
                    }, 5000);
                }
            }, 1000);
        }
    };
}
