/**
 * src/features/score.js
 * Placar de equipas (2-6) sem handlers inline onmousedown (usa data-qb-mousedown).
 */
export function createScoreFeature({ state, ui, modal, audio, icons, getFeatures, getApp }) {
    return {
        async setup() {
            const sb = document.getElementById('scoreboard');
            if (state.view === 'score' && sb && sb.style.display === 'flex') {
                this.close();
                return;
            }
            const num = await modal.show({
                title: 'Configurar Placar',
                html: '<input type="number" class="modal-input" placeholder="Número de Equipas (2-6)" min="2" max="6" value="2">'
            });
            if (num) {
                this.build(parseInt(num, 10));
            }
        },
        close() {
            const sb = document.getElementById('scoreboard');
            if (sb) {
                sb.style.display = 'none';
                sb.innerHTML = '';
            }
            if (state.view === 'score') {
                getFeatures().setView('text', '');
            }
            const scoreBtn = document.getElementById('btn-score');
            if (scoreBtn) scoreBtn.classList.remove('active');
            ui.updateProjectorClockVisibility();
            state.saveSession();
            getApp().broadcastState();
        },
        build(n, isSync = false) {
            ui.dismissWelcomeIfPresent();
            state.view = 'score';
            const scoreBtn = document.getElementById('btn-score');
            if (scoreBtn) scoreBtn.classList.add('active');
            const pollBtn = document.getElementById('btn-poll');
            if (pollBtn) pollBtn.classList.remove('active');
            const qrBtn = document.getElementById('btn-qr');
            if (qrBtn) qrBtn.classList.remove('active');
            ui.els.mainText.classList.remove('visible', 'rich-content');
            ui.els.mainText.style.display = 'none';
            const pDisp = document.getElementById('poll-display');
            if (pDisp) { pDisp.style.display = 'none'; pDisp.innerHTML = ''; }
            const pAct = document.getElementById('poll-actions');
            if (pAct) pAct.style.display = 'none';

            const params = (typeof window !== 'undefined' && window.location && window.location.search)
                ? new URLSearchParams(window.location.search)
                : new URLSearchParams('');
            const isProjector = params.get('mode') === 'projector';

            if (!isSync) {
                state.scores = {};
                for (let i = 0; i < n; i++) {
                    state.scores[String.fromCharCode(65 + i)] = 0;
                }
            }

            const sb = document.getElementById('scoreboard');
            if (!sb) return;

            const existingTeams = sb.querySelectorAll('.score-team');
            if (existingTeams.length === n) {
                for (let i = 0; i < n; i++) {
                    const char = String.fromCharCode(65 + i);
                    const valEl = document.getElementById(`score-${char}`);
                    if (valEl) valEl.innerText = state.scores[char] || 0;
                }
            } else {
                let html = '';
                for (let i = 0; i < n; i++) {
                    const char = String.fromCharCode(65 + i);
                    const scoreVal = state.scores[char] || 0;
                    const bindAttr = !isProjector ? `data-qb-mousedown="score.update" data-qb-arg="${char}"` : '';
                    html += `<div class="score-team" id="team-${char}" ${bindAttr}>
                                <div class="score-val" id="score-${char}">${scoreVal}</div>
                                <div class="score-label">Equipa ${char}</div>
                             </div>`;
                }
                if (!isProjector) {
                    html += `<button id="score-win-btn" data-qb-click="score.checkWinner" title="Apurar Vencedor" style="margin-left:15px; background:var(--glass-bg); border:1px solid var(--glass-border); border-radius:50%; width:75px; height:75px; display:flex; align-items:center; justify-content:center; cursor:pointer; color:var(--text-color); transition:all 0.2s; box-shadow: 0 4px 15px rgba(0,0,0,0.3);">
                                <svg viewBox="0 0 24 24" width="48" height="48" stroke="currentColor" stroke-width="2" fill="none">${icons.Target}</svg>
                             </button>`;
                }
                sb.innerHTML = html;
            }

            sb.style.display = 'flex';
            ui.updateProjectorClockVisibility();
            state.saveSession();
            if (!isSync && !isProjector) {
                getApp().broadcastState();
            }
        },
        update(team, e) {
            const delta = (e && (e.shiftKey || e.button === 2)) ? -1 : 1;
            state.scores[team] = Math.max(0, (state.scores[team] || 0) + delta);
            const valEl = document.getElementById(`score-${team}`);
            if (valEl) valEl.innerText = state.scores[team];
            audio.toggle(delta > 0 ? 'pointUp' : 'pointDown');
            state.saveSession();
            getApp().broadcastState();
        },
        checkWinner() {
            let max = -1;
            let winners = [];
            Object.entries(state.scores).forEach(([t, s]) => {
                if (s > max) { max = s; winners = [t]; }
                else if (s === max) winners.push(t);
            });
            document.querySelectorAll('.score-team').forEach((el) => el.classList.remove('winner-highlight'));
            if (max > 0) {
                winners.forEach((t) => {
                    const el = document.getElementById(`team-${t}`);
                    if (el) el.classList.add('winner-highlight');
                });
                const winnerTeams = winners.map((t) => `Equipa ${t}`).join(', ');
                audio.toggle('trophy');
                ui.showVictoryScreen(winnerTeams);
            }
            getApp().broadcastState();
        }
    };
}
