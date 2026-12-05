// src/js/speech-to-text.js
// Dictado por voz. Usa la Web Speech API cuando el navegador la soporta y funciona
// (Chrome, Edge, Safari). En el resto (Firefox, Brave...) o si falla, cambia sola a
// Whisper en local (whisper-engine.js), así que sirve en cualquier navegador.
// Sirve para un contenteditable (el editor) o para un <input> (el buscador).

import { createWhisperEngine } from './whisper-engine.js';
import { getLanguage } from '../i18n/index.js';

// En las apps (Electron / Capacitor) el reconocimiento nativo no funciona: se usa Whisper en local
const IN_APP = Boolean(window.desktop || window.Capacitor?.isNativePlatform?.());
const SpeechRecognition = IN_APP ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);

// Errores del reconocimiento nativo que no tiene sentido reintentar
const FATAL = {
    'not-allowed': 'Microphone access was denied',
    'audio-capture': 'No microphone was found',
    'language-not-supported': 'This language is not supported for dictation',
};
// Errores que indican que el motor nativo no sirve aquí (Brave, sin servicio...): se usa Whisper
const USE_FALLBACK = ['network', 'service-not-allowed'];

// Código de idioma de dictado para cada idioma de la interfaz
const DICTATION_LANG = { es: 'es-ES', en: 'en-US' };

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button  botón del micrófono
 * @param {HTMLElement} opts.target  contenteditable o <input> donde se escribe lo dictado
 * @param {string} [opts.lang]       idioma fijo del dictado (por defecto, el de la interfaz)
 */
export function initSpeech({ button, target, lang }) {
    // Se calcula al empezar a dictar, así sigue los cambios de idioma de Ajustes
    const getLang = () => lang || DICTATION_LANG[getLanguage()] || navigator.language || 'en-US';

    const idleTip = button.dataset.tooltip || 'Dictate';
    const idleLabel = button.getAttribute('aria-label') || idleTip;

    const isEditable = target.isContentEditable;
    let wantListening = false;
    let useWhisper = !SpeechRecognition; // sin soporte nativo: directamente Whisper
    let recognition = null;
    let whisper = null;
    let savedRange = null;

    // En el editor hay que recordar dónde estaba el cursor
    if (isEditable) {
        document.addEventListener('selectionchange', () => {
            const sel = window.getSelection();
            if (sel.rangeCount && target.contains(sel.anchorNode)) {
                savedRange = sel.getRangeAt(0).cloneRange();
            }
        });
    }

    function insertText(text) {
        const clean = text.trim();
        if (!clean) return;

        if (isEditable) {
            target.focus();
            const sel = window.getSelection();
            sel.removeAllRanges();
            if (savedRange) {
                sel.addRange(savedRange);
            } else {
                const end = document.createRange();
                end.selectNodeContents(target);
                end.collapse(false); // sin cursor previo: al final del texto
                sel.addRange(end);
            }
            // @ts-ignore
            document.execCommand('insertText', false, clean + ' ');
        } else {
            const needsSpace = target.value && !target.value.endsWith(' ');
            target.value += (needsSpace ? ' ' : '') + clean;
            target.dispatchEvent(new Event('input', { bubbles: true }));
        }
    }

    function setListening(on) {
        button.classList.toggle('listening', on);
        button.setAttribute('aria-pressed', String(on));
        button.dataset.tooltip = on ? 'Stop dictation' : idleTip;
        button.setAttribute('aria-label', on ? 'Stop dictation' : idleLabel);
    }

    function fail(message) {
        wantListening = false;
        setListening(false);
        button.dataset.tooltip = message;
    }

    // ---------- Motor 1: Web Speech API (nativo) ----------
    function startNative() {
        let switchToWhisper = false;
        let errorMessage = '';

        recognition = new SpeechRecognition();
        recognition.lang = getLang();
        recognition.continuous = true;
        recognition.interimResults = false;

        recognition.onresult = (e) => {
            for (let i = e.resultIndex; i < e.results.length; i++) {
                if (e.results[i].isFinal) insertText(e.results[i][0].transcript);
            }
        };

        recognition.onerror = (e) => {
            console.warn('Speech recognition error:', e.error);
            if (USE_FALLBACK.includes(e.error)) {
                useWhisper = true;
                switchToWhisper = true;
                wantListening = false;
            } else if (FATAL[e.error]) {
                wantListening = false;
                errorMessage = FATAL[e.error];
            }
            // "no-speech" y "aborted" no son fallos reales: onend decide si reintentar
        };

        recognition.onend = () => {
            if (switchToWhisper) {
                startWhisper(); // el nativo no funciona aquí: se continúa con Whisper
            } else if (wantListening) {
                // El navegador corta el dictado tras un rato o un silencio: se reinicia
                setTimeout(() => {
                    try { recognition.start(); } catch { fail('Dictation stopped unexpectedly'); }
                }, 250);
            } else {
                setListening(false);
                if (errorMessage) button.dataset.tooltip = errorMessage;
            }
        };

        wantListening = true;
        setListening(true);
        try {
            recognition.start();
        } catch {
            fail('Could not start dictation');
        }
    }

    // ---------- Motor 2: Whisper en local (cualquier navegador) ----------
    async function startWhisper() {
        // Se recrea en cada dictado para usar el idioma actual.
        // El modelo se comparte a nivel de módulo, así que no se vuelve a descargar.
        whisper = createWhisperEngine({
            lang: getLang(),
            onText: insertText,
            onStatus: (message) => {
                // '' = vuelve el texto normal del botón
                button.dataset.tooltip = message || (wantListening ? 'Stop dictation' : idleTip);
            },
        });

        wantListening = true;
        setListening(true);
        try {
            await whisper.start();
        } catch (err) {
            console.warn('Whisper dictation failed:', err);
            const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
            const missing = err?.name === 'NotFoundError';
            fail(
                denied ? 'Microphone access was denied'
                : missing ? 'No microphone was found'
                : 'Could not load the speech model (check your connection)'
            );
        }
    }

    function stop() {
        wantListening = false;
        recognition?.stop();
        whisper?.stop();
        setListening(false);
    }

    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
        if (wantListening) stop();
        else if (useWhisper) startWhisper();
        else startNative();
    });
}