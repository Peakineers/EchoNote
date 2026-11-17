// src/js/whisper-engine.js
// Reconocimiento de voz que funciona en cualquier navegador moderno (Firefox, Brave, etc.).
// Usa Whisper (modelo "tiny" multilingüe) ejecutado EN LOCAL con transformers.js:
// el audio no sale del dispositivo. Solo se descarga el modelo la primera vez
// (el navegador lo guarda en caché).
//
// Cómo funciona: graba con MediaRecorder, corta el audio cuando detecta una pausa al hablar
// y transcribe cada trozo. Por eso el texto aparece tras cada pausa, no palabra a palabra.

import { t } from '../i18n/index.js';

const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
const MODEL = 'Xenova/whisper-tiny'; // para más precisión: 'Xenova/whisper-base' (descarga mayor)

// Ajustes de la detección de pausas
const VOICE_RMS = 0.015;   // volumen mínimo para considerar que hay voz
const PAUSE_MS = 900;      // silencio que cierra un trozo
const IDLE_MS = 2000;      // si no se oye voz, se descarta el trozo cada tanto
const MAX_MS = 20000;      // duración máxima de un trozo (Whisper admite hasta 30 s)
const MIN_SAMPLES = 8000;  // trozos de menos de 0,5 s (a 16 kHz) se ignoran

// ---------- Modelo (se carga una sola vez y se comparte entre todos los botones) ----------
let transcriberPromise = null;

function loadTranscriber(onProgress) {
    if (!transcriberPromise) {
        transcriberPromise = import(/* @vite-ignore */ TRANSFORMERS_URL)
            .then(({ pipeline }) =>
                pipeline('automatic-speech-recognition', MODEL, { progress_callback: onProgress }))
            .catch((err) => {
                transcriberPromise = null; // permite reintentar
                throw err;
            });
    }
    return transcriberPromise;
}

// Whisper espera el nombre del idioma en inglés y en minúsculas ("spanish")
function whisperLanguage(tag) {
    try {
        const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(tag.split('-')[0]);
        return name ? name.toLowerCase() : null;
    } catch {
        return null; // null = Whisper detecta el idioma solo
    }
}

// Whisper necesita audio mono a 16 kHz: AudioContext lo remuestrea al decodificar
let decodeCtx = null;
async function decode(blob) {
    decodeCtx ??= new AudioContext({ sampleRate: 16000 });
    const audio = await decodeCtx.decodeAudioData(await blob.arrayBuffer());
    return audio.getChannelData(0);
}

/**
 * @param {Object} opts
 * @param {string} opts.lang                 idioma del dictado (p. ej. "es-ES")
 * @param {(text: string) => void} opts.onText   se llama con cada trozo transcrito
 * @param {(message: string) => void} [opts.onStatus]  avisos ("Downloading…"); '' = sin aviso
 */
export function createWhisperEngine({ lang, onText, onStatus }) {
    const language = whisperLanguage(lang);
    const samples = new Float32Array(1024);

    let running = false;
    let stream = null;
    let audioCtx = null;
    let analyser = null;
    let timer = null;
    let recorder = null;
    let segmentStart = 0;
    let lastVoice = 0;
    let heardVoice = false;
    let queue = Promise.resolve(); // las transcripciones se encadenan para conservar el orden

    function release() {
        clearInterval(timer);
        timer = null;
        stream?.getTracks().forEach((t) => t.stop());
        audioCtx?.close().catch(() => {});
        stream = null;
        audioCtx = null;
        analyser = null;
    }

    async function transcribe(blob) {
        try {
            const transcriber = await loadTranscriber();
            const audio = await decode(blob);
            if (audio.length < MIN_SAMPLES) return;
            const result = await transcriber(audio, { language, task: 'transcribe' });
            const text = (Array.isArray(result) ? result[0] : result).text.trim();
            // Whisper devuelve cosas como "[BLANK_AUDIO]" o "(música)" cuando solo hay ruido
            if (text && !/^[\[(].*[\])]$/.test(text)) onText(text);
        } catch (err) {
            console.warn('Whisper transcription failed:', err);
        }
    }

    // Empieza a grabar un trozo nuevo
    function newSegment() {
        const rec = new MediaRecorder(stream);
        const parts = [];
        rec.keep = false;
        rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        rec.onstop = () => {
            if (!rec.keep || !parts.length) return;
            const blob = new Blob(parts, { type: rec.mimeType });
            queue = queue.then(() => transcribe(blob));
        };
        recorder = rec;
        heardVoice = false;
        segmentStart = lastVoice = Date.now();
        rec.start();
    }

    // Cierra el trozo actual (y lo transcribe si había voz) y abre otro
    function cut(keep) {
        const rec = recorder;
        rec.keep = keep;
        rec.stop();
        if (running) newSegment();
    }

    function tick() {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) sum += v * v;
        const rms = Math.sqrt(sum / samples.length);

        const now = Date.now();
        if (rms > VOICE_RMS) {
            heardVoice = true;
            lastVoice = now;
        }
        const age = now - segmentStart;
        if (heardVoice) {
            if (now - lastVoice > PAUSE_MS || age > MAX_MS) cut(true);
        } else if (age > IDLE_MS) {
            cut(false); // solo silencio: se descarta
        }
    }

    return {
        async start() {
            running = true;
            // Se crea aquí, dentro del clic: si se creara tras las esperas, el navegador lo dejaría "suspended"
            audioCtx = new AudioContext();
            try {
                // Primero el micrófono: si se deniega, se falla enseguida y sin descargar nada
                stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                if (!running) return release();

                onStatus?.(t('Loading speech model…'));
                await loadTranscriber((p) => {
                    if (p.status === 'progress' && Number.isFinite(p.progress)) {
                        onStatus?.(t('Downloading speech model… {n}%', { n: Math.round(p.progress) }));
                    }
                });
                onStatus?.('');
                if (!running) return release();

                await audioCtx.resume();
                analyser = audioCtx.createAnalyser();
                analyser.fftSize = samples.length;
                audioCtx.createMediaStreamSource(stream).connect(analyser);

                newSegment();
                timer = setInterval(tick, 100);
            } catch (err) {
                running = false;
                release();
                throw err;
            }
        },

        stop() {
            running = false;
            clearInterval(timer);
            const rec = recorder;
            recorder = null;
            if (rec && rec.state !== 'inactive') {
                rec.keep = heardVoice; // lo que se estaba diciendo se transcribe igualmente
                rec.addEventListener('stop', release);
                rec.stop();
            } else {
                release();
            }
        },
    };
}