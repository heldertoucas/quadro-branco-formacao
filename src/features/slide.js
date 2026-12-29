/**
 * src/features/slide.js
 * Ponte para abrir slides Futuro Digital com texto e esquema guardados localmente.
 */
export function createSlideFeature({ ui }) {
    return {
        activeScheme: 'scheme2',
        active: false,
        setScheme(scheme) {
            if (['default', 'original', 'scheme2', 'scheme3'].includes(scheme)) {
                this.activeScheme = scheme;
            }
        },
        open(customText) {
            let text = (typeof customText === 'string') ? customText : (ui.els.input ? ui.els.input.innerText : '');
            text = text.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
            if (!text) text = 'Equipas ON !';

            const data = {
                text,
                subtext: '',
                scheme: this.activeScheme || 'scheme2'
            };
            try { localStorage.setItem('slideData', JSON.stringify(data)); } catch { /* noop */ }
            window.location.href = 'futuro-digital.html';
        },
        create(customText) {
            this.open(customText);
        },
        openSlides() {
            this.open();
        },
        openPortal() {
            const data = { text: 'bit.ly/futurodigitalcml', subtext: '', scheme: 'scheme2' };
            try { localStorage.setItem('slideData', JSON.stringify(data)); } catch { /* noop */ }
            window.location.href = 'futuro-digital.html';
        },
        openChallenge() {
            const data = { text: 'bit.ly/desafiocml', subtext: '', scheme: 'scheme3' };
            try { localStorage.setItem('slideData', JSON.stringify(data)); } catch { /* noop */ }
            window.location.href = 'futuro-digital.html';
        }
    };
}
