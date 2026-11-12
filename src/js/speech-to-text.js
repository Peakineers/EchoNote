// src/js/speech.js
// Dictado por voz (speech to text) con la Web Speech API.
// Sirve para un contenteditable (el editor) o para un <input> (el buscador).

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button  botón del micrófono
 * @param {HTMLElement} opts.target  contenteditable o <input> donde se escribe lo dictado
 * @param {string} [opts.lang]       idioma del dictado (por defecto, el del navegador)
 */
export function initSpeech({ button, target, lang = navigator.language || 'en-US' }) {
    const idleTip = button.dataset.tooltip || 'Dictate';
    const idleLabel = button.getAttribute('aria-label') || idleTip;

    // Navegador sin soporte (p. ej. Firefox): se avisa y no se rompe nada
    if (!SpeechRecognition) {
        button.classList.add('speech-unsupported');
        button.setAttribute('aria-disabled', 'true');
        button.dataset.tooltip = 'Speech recognition is not supported in this browser';
        return;
    }

    const isEditable = target.isContentEditable;
    let recognition = null;
    let wantListening = false;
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

    function start() {
        recognition = new SpeechRecognition();
        recognition.lang = lang;
        recognition.continuous = true;
        recognition.interimResults = false;

        recognition.onresult = (e) => {
            for (let i = e.resultIndex; i < e.results.length; i++) {
                if (e.results[i].isFinal) insertText(e.results[i][0].transcript);
            }
        };

        recognition.onerror = (e) => {
            if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
                wantListening = false;
                button.dataset.tooltip = 'Microphone access was denied';
            }
            // "no-speech" y "aborted" no son fallos reales: onend decide si reintentar
        };

        recognition.onend = () => {
            // El navegador corta el dictado tras un rato o un silencio: se reinicia si sigue activo
            if (wantListening) {
                setTimeout(() => {
                    try { recognition.start(); } catch { wantListening = false; setListening(false); }
                }, 250);
            } else {
                setListening(false);
            }
        };

        wantListening = true;
        setListening(true);
        try {
            recognition.start();
        } catch {
            wantListening = false;
            setListening(false);
        }
    }

    function stop() {
        wantListening = false;
        recognition?.stop();
        setListening(false);
    }

    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => (wantListening ? stop() : start()));
}