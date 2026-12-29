/**
 * src/features/index.js
 * Ponto de entrada único empacotado pelo esbuild para o Quadro Branco.
 * Expõe window.QBFeatures com fábricas puras de cada funcionalidade.
 */
import { createTimerFeature } from './timer.js';
import { createDiceFeature } from './dice.js';
import { createPickerFeature } from './picker.js';
import { createPollFeature } from './poll.js';
import { createScoreFeature } from './score.js';
import { createSlideFeature } from './slide.js';
import { createInkFeature } from './ink.js';

export const QBFeatures = {
    createTimerFeature,
    createDiceFeature,
    createPickerFeature,
    createPollFeature,
    createScoreFeature,
    createSlideFeature,
    createInkFeature
};

if (typeof window !== 'undefined') {
    window.QBFeatures = QBFeatures;
}
