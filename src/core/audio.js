/**
 * src/core/audio.js
 * Reprodução de áudio offline (data URIs embutidos) com fallback Web Audio API.
 */

const SYNTH_RECIPES = {
    certo: [{ f: 523.25, d: 0.12 }, { f: 659.25, d: 0.12 }, { f: 783.99, d: 0.24 }],
    errado: [{ f: 220, d: 0.18 }, { f: 164.81, d: 0.3 }],
    mais_um_ponto: [{ f: 587.33, d: 0.08 }, { f: 880, d: 0.16 }],
    menos_um_ponto: [{ f: 330, d: 0.1 }, { f: 246.94, d: 0.18 }],
    rufar: [{ f: 120, d: 0.06 }, { f: 130, d: 0.06 }, { f: 125, d: 0.06 }, { f: 135, d: 0.08 }],
    aplausos: [{ f: 440, d: 0.08 }, { f: 554.37, d: 0.08 }, { f: 659.25, d: 0.15 }],
    palmas: [{ f: 493.88, d: 0.08 }, { f: 659.25, d: 0.15 }],
    trompetas: [{ f: 392, d: 0.12 }, { f: 523.25, d: 0.12 }, { f: 659.25, d: 0.28 }],
    sucesso_guitarra: [{ f: 329.63, d: 0.1 }, { f: 440, d: 0.1 }, { f: 659.25, d: 0.28 }]
};

export function createAudioPlayer(embeddedSounds = {}) {
    let audioCtx = null;

    function playSynth(key) {
        const recipe = SYNTH_RECIPES[key] || [{ f: 440, d: 0.15 }];
        try {
            const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
            if (!Ctx) return false;
            if (!audioCtx) audioCtx = new Ctx();
            let t = audioCtx.currentTime;
            for (const step of recipe) {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(step.f, t);
                gain.gain.setValueAtTime(0.08, t);
                gain.gain.exponentialRampToValueAtTime(0.001, t + step.d);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start(t);
                osc.stop(t + step.d);
                t += step.d + 0.02;
            }
            return true;
        } catch {
            return false;
        }
    }

    function play(key) {
        const src = embeddedSounds[key];
        if (!src || typeof Audio === 'undefined') {
            return Promise.resolve(playSynth(key));
        }
        try {
            const a = new Audio(src);
            const p = a.play();
            if (p && typeof p.catch === 'function') {
                return p.then(() => true).catch(() => playSynth(key));
            }
            return Promise.resolve(true);
        } catch {
            return Promise.resolve(playSynth(key));
        }
    }

    return { play, playSynth, keys: () => Object.keys(SYNTH_RECIPES) };
}
