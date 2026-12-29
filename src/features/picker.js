/**
 * src/features/picker.js
 * Sorteio aleatório de participantes com escape XSS e sincronização para projetor.
 */
import { escapeHtml } from '../core/dom-safe.js';

export function createPickerFeature({ state, ui, modal, audio, getFeatures, getApp }) {
    return {
        interval: null,
        lastNames: [],
        toggle() {
            if (state.view === 'picker') this.dismiss();
            else this.setup();
        },
        async setup() {
            if (state.view === 'picker') {
                this.dismiss();
                return;
            }
            const defaultText = (this.lastNames && this.lastNames.length > 0) ? this.lastNames.join(', ') : '';
            const text = await modal.show({
                title: 'Sorteio Aleatório',
                html: `<textarea class="modal-input" placeholder="Nomes separados por vírgula" rows="4">${escapeHtml(defaultText)}</textarea>`
            });
            if (text) {
                const parsed = text.split(',').map((s) => s.trim()).filter(Boolean);
                if (parsed.length > 0) {
                    this.lastNames = parsed;
                    this.run(parsed);
                }
            }
        },
        dismiss() {
            if (this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }
            if (state.view === 'picker') {
                getFeatures().setView('text', '');
            }
            this.updateButton();
            if (state.channel) state.channel.postMessage({ type: 'picker_dismiss' });
            ui.updateProjectorClockVisibility();
            getApp().broadcastState();
        },
        updateButton() {
            const btn = document.getElementById('btn-picker');
            if (btn) btn.classList.toggle('active', state.view === 'picker');
        },
        run(names) {
            if (!Array.isArray(names) || names.length < 2) return;
            if (this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }
            this.lastNames = names;
            getFeatures().setView('picker');
            this.updateButton();
            const resEl = document.getElementById('picker-result');
            let spins = 0;
            if (state.channel) {
                state.channel.postMessage({ type: 'picker_start', names });
            }
            this.interval = setInterval(() => {
                if (state.view !== 'picker' || !resEl) {
                    clearInterval(this.interval);
                    this.interval = null;
                    return;
                }
                const chosen = names[Math.floor(Math.random() * names.length)];
                resEl.innerText = chosen;
                if (state.channel) {
                    state.channel.postMessage({ type: 'picker_tick', name: chosen });
                }
                if (++spins >= 30) {
                    clearInterval(this.interval);
                    this.interval = null;
                    resEl.style.animation = 'none';
                    resEl.style.transform = 'scale(1.2)';
                    audio.toggle('fanfare');
                    if (state.channel) {
                        state.channel.postMessage({ type: 'picker_finish', winner: chosen });
                    }
                }
            }, 100);
        }
    };
}
