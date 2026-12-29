/**
 * src/features/poll.js
 * Votação (Poll) interativa 2-6 opções com apuramento cinematográfico sincronizado.
 */
import { escapeHtml } from '../core/dom-safe.js';

export function createPollFeature({ state, ui, modal, audio, getApp }) {
    return {
        votes: [],
        labels: [],
        winners: [],
        winnerLabel: '',
        active: false,
        _keyHandler: null,
        async setup() {
            if (this.active) { this.close(); return; }
            ui.dismissWelcomeIfPresent();

            const input = await modal.show({
                title: 'Configurar Votação',
                html: `
                    <p style="font-size:0.9rem; opacity:0.8;">Indique o número de opções (2-6) ou escreva os nomes separados por vírgula.</p>
                    <input type="text" id="poll-setup-input" class="modal-input" placeholder="Ex: 2 (para A e B) ou Opção 1, Opção 2" value="2">
                `
            });

            if (!input) return;

            let options = [];
            if (!isNaN(input) && input.trim() !== '') {
                const n = Math.min(Math.max(parseInt(input, 10), 2), 6);
                for (let i = 0; i < n; i++) options.push(String.fromCharCode(65 + i));
            } else {
                options = input.split(',').map((s) => s.trim().replace(/^opção\s+/i, '')).filter(Boolean);
            }

            if (options.length < 2) return;
            this.winners = [];
            this.winnerLabel = '';
            this.build(options);
        },
        applyWinnerEffects() {
            const pDisp = document.getElementById('poll-display');
            if (this.winners && this.winners.length > 0) {
                if (pDisp) pDisp.classList.add('has-winner');
                document.querySelectorAll('.poll-item').forEach((el) => el.classList.remove('poll-winner-highlight'));
                document.querySelectorAll('.poll-winner-badge').forEach((el) => { el.style.display = 'none'; });
                this.winners.forEach((i) => {
                    const el = document.getElementById(`poll-item-${i}`);
                    if (el) el.classList.add('poll-winner-highlight');
                    const trophy = document.getElementById(`poll-trophy-${i}`);
                    if (trophy) trophy.style.display = 'block';
                });
            } else {
                if (pDisp) pDisp.classList.remove('has-winner');
                document.querySelectorAll('.poll-item').forEach((el) => el.classList.remove('poll-winner-highlight'));
                document.querySelectorAll('.poll-winner-badge').forEach((el) => { el.style.display = 'none'; });
            }
        },
        build(options, isSync = false) {
            this.labels = options;
            if (!isSync) {
                this.votes = new Array(options.length).fill(0);
                this.winners = [];
                this.winnerLabel = '';
            }
            this.active = true;
            state.view = 'poll';
            const pollBtn = document.getElementById('btn-poll');
            if (pollBtn) pollBtn.classList.add('active');
            const scoreBtn = document.getElementById('btn-score');
            if (scoreBtn) scoreBtn.classList.remove('active');
            const qrBtn = document.getElementById('btn-qr');
            if (qrBtn) qrBtn.classList.remove('active');

            ui.els.mainText.innerText = '';
            ui.els.mainText.classList.remove('visible', 'rich-content');
            ui.els.mainText.style.display = 'none';
            const sb = document.getElementById('scoreboard');
            if (sb) { sb.style.display = 'none'; sb.innerHTML = ''; }
            if (ui.els.qrContainer) ui.els.qrContainer.style.display = 'none';

            let html = '';
            options.forEach((label, i) => {
                html += `
                    <div class="poll-item" id="poll-item-${i}">
                        <div class="poll-winner-badge" id="poll-trophy-${i}" style="display:none;">🏆</div>
                        <div class="poll-count" id="poll-count-${i}">${this.votes[i] || 0}</div>
                        <div class="poll-bar-track">
                            <div class="poll-bar-fill" id="poll-bar-${i}"></div>
                        </div>
                        <div class="poll-footer">
                            <div class="poll-label" title="${escapeHtml(label)}">${escapeHtml(label)}</div>
                            <div class="poll-btn-group">
                                <button class="poll-btn" data-qb-click="poll.up" data-qb-arg="${i}">+</button>
                                <button class="poll-btn" data-qb-click="poll.down" data-qb-arg="${i}">-</button>
                            </div>
                        </div>
                    </div>
                `;
            });

            const display = document.getElementById('poll-display');
            display.innerHTML = html;
            display.style.display = 'flex';
            document.getElementById('poll-actions').style.display = 'flex';

            if (!this._keyHandler) {
                this._keyHandler = (e) => {
                    if (document.activeElement.tagName === 'INPUT' || document.activeElement.contentEditable === 'true') return;
                    const num = parseInt(e.key, 10);
                    if (!isNaN(num) && num >= 1 && num <= this.labels.length) {
                        this.update(num - 1, e.shiftKey ? -1 : 1);
                    }
                };
                document.addEventListener('keydown', this._keyHandler);
            }
            this.refreshBars();
            this.applyWinnerEffects();
            state.saveSession();
            if (!isSync) getApp().broadcastState();
        },
        update(index, delta) {
            if (!this.active) return;
            this.votes[index] = Math.max(0, this.votes[index] + delta);
            const countEl = document.getElementById(`poll-count-${index}`);
            if (countEl) countEl.innerText = this.votes[index];
            this.winners = [];
            this.winnerLabel = '';
            this.applyWinnerEffects();
            this.refreshBars();
            state.saveSession();
            audio.toggle(delta > 0 ? 'pointUp' : 'pointDown');
            getApp().broadcastState();
        },
        refreshBars() {
            const maxVotes = Math.max(...this.votes, 1);
            this.votes.forEach((v, i) => {
                const percent = (v / maxVotes) * 100;
                const barEl = document.getElementById(`poll-bar-${i}`);
                if (barEl) barEl.style.height = `${percent}%`;
            });
        },
        checkWinner() {
            const max = Math.max(...this.votes);
            if (max === 0) return;

            const winners = [];
            this.votes.forEach((v, i) => { if (v === max) winners.push(i); });
            this.winners = winners;
            const winnerLabels = winners.map((i) => this.labels[i]).join(', ');
            this.winnerLabel = winnerLabels ? `Opção ${winnerLabels}` : '';

            this.applyWinnerEffects();
            audio.toggle('trophy');
            ui.showVictoryScreen(this.winnerLabel);

            if (state.channel) {
                state.channel.postMessage({
                    type: 'poll_winner',
                    winners: this.winners,
                    winnerLabel: this.winnerLabel,
                    timestamp: Date.now()
                });
            }
            getApp().broadcastState();
        },
        close() {
            this.active = false;
            this.winners = [];
            this.winnerLabel = '';
            const pDisp = document.getElementById('poll-display');
            if (pDisp) {
                pDisp.classList.remove('has-winner');
                pDisp.style.display = 'none';
                pDisp.innerHTML = '';
            }
            const pAct = document.getElementById('poll-actions');
            if (pAct) pAct.style.display = 'none';
            if (this._keyHandler) {
                document.removeEventListener('keydown', this._keyHandler);
                this._keyHandler = null;
            }
            if (state.view === 'poll') state.view = 'text';
            const pollBtn = document.getElementById('btn-poll');
            if (pollBtn) pollBtn.classList.remove('active');
            try { localStorage.removeItem('qb_session_poll'); } catch { /* noop */ }
            state.saveSession();
            getApp().broadcastState();
        }
    };
}
