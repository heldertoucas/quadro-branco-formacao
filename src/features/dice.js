/**
 * src/features/dice.js
 * Lançamento de 2 dados (2..12) com animação e sincronização para projetor.
 */
const DICE_CHARS = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

export function createDiceFeature({ state, ui, audio, getFeatures, getApp }) {
    return {
        interval: null,
        toggle() {
            if (state.view === 'dice') this.dismiss();
            else this.roll();
        },
        dismiss() {
            if (this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }
            if (state.view === 'dice') {
                getFeatures().setView('text', '');
            }
            this.updateButton();
            if (state.channel) state.channel.postMessage({ type: 'dice_dismiss' });
            ui.updateProjectorClockVisibility();
            getApp().broadcastState();
        },
        updateButton() {
            const btn = document.getElementById('btn-dice');
            if (btn) btn.classList.toggle('active', state.view === 'dice');
        },
        roll() {
            if (state.view === 'dice') {
                this.dismiss();
                return;
            }
            if (this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }
            getFeatures().setView('dice');
            this.updateButton();
            let rolls = 0;
            if (state.channel) state.channel.postMessage({ type: 'dice_start' });
            this.interval = setInterval(() => {
                if (state.view !== 'dice') {
                    clearInterval(this.interval);
                    this.interval = null;
                    return;
                }
                const v1 = Math.floor(Math.random() * 6);
                const v2 = Math.floor(Math.random() * 6);
                const d1 = document.getElementById('d1');
                const d2 = document.getElementById('d2');
                if (d1) d1.innerText = DICE_CHARS[v1];
                if (d2) d2.innerText = DICE_CHARS[v2];
                if (state.channel) {
                    state.channel.postMessage({
                        type: 'dice_tick',
                        d1: DICE_CHARS[v1],
                        d2: DICE_CHARS[v2]
                    });
                }
                if (++rolls >= 20) {
                    clearInterval(this.interval);
                    this.interval = null;
                    const vis = document.querySelector('.dice-visuals');
                    if (vis) vis.classList.remove('dice-shake');
                    const res = document.getElementById('dice-result');
                    const sum = v1 + v2 + 2;
                    if (res) {
                        res.innerText = sum;
                        res.classList.add('show');
                        audio.toggle('success');
                    }
                    if (state.channel) {
                        state.channel.postMessage({
                            type: 'dice_finish',
                            d1: DICE_CHARS[v1],
                            d2: DICE_CHARS[v2],
                            sum
                        });
                    }
                }
            }, 80);
        }
    };
}
