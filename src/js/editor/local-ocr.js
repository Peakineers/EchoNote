// src/js/editor/local-ocr.js
// Reconocimiento de texto EN LOCAL con Tesseract.js: la imagen no sale del dispositivo.
// Solo se descargan la librería y los datos del idioma la primera vez (el navegador los guarda).
// Funciona bien con texto impreso; con letra a mano da resultados pobres.
// Lo usa handwriting.js cuando en Ajustes > Handwriting se elige "Local OCR".

import { getLanguage } from '../i18n/index.js';

const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';

// Idioma de la interfaz -> idioma de Tesseract. Para otros idiomas se usa inglés.
const OCR_LANG = { es: 'spa', en: 'eng' };

// La librería se carga una sola vez, al primer uso
let modulePromise = null;

function loadTesseract() {
    if (!modulePromise) {
        modulePromise = import(/* @vite-ignore */ TESSERACT_URL).catch((err) => {
            modulePromise = null; // permite reintentar
            throw err;
        });
    }
    return modulePromise;
}

/**
 * @param {File} file  la imagen
 * @param {(percent: number) => void} [onProgress]  progreso del reconocimiento (0-100)
 * @returns {Promise<{ text: string, confidence: number }>}  confianza de 0 a 100
 */
export async function recognizeLocal(file, onProgress) {
    const mod = await loadTesseract();
    const createWorker = mod.createWorker ?? mod.default?.createWorker;
    const lang = OCR_LANG[getLanguage()] || 'eng';

    const worker = await createWorker(lang, 1, {
        logger: (m) => {
            if (m.status === 'recognizing text' && Number.isFinite(m.progress)) {
                onProgress?.(Math.round(m.progress * 100));
            }
        },
    });
    try {
        const { data } = await worker.recognize(file);
        return { text: data.text || '', confidence: data.confidence };
    } finally {
        worker.terminate().catch(() => {});
    }
}