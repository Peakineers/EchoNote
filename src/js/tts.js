// src/js/text-to-speech.js
// Lectura en voz alta con la Web Speech API (speechSynthesis).
// También expone lo necesario para que el menú de ajustes elija la voz.

const VOICE_KEY = 'echonotes-tts-voice';
const synth = window.speechSynthesis;

export const ttsSupported = Boolean(synth);

// ---------- Voz elegida (se guarda como voiceURI; '' = la del sistema) ----------
export function loadVoiceURI() {
    try {
        return localStorage.getItem(VOICE_KEY) || '';
    } catch {
        return '';
    }
}

export function saveVoiceURI(uri) {
    try {
        if (uri) localStorage.setItem(VOICE_KEY, uri);
        else localStorage.removeItem(VOICE_KEY);
    } catch {
        /* sin almacenamiento: la voz dura solo la sesión */
    }
}

export function getVoices() {
    return synth ? synth.getVoices() : [];
}

// Las voces cargan de forma asíncrona (sobre todo en Chrome):
// se llama una vez ahora y otra cada vez que cambie la lista.
export function onVoicesChanged(callback) {
    if (!synth) return;
    callback(getVoices());
    synth.addEventListener('voiceschanged', () => callback(getVoices()));
}

function findVoice(uri) {
    return uri ? getVoices().find((v) => v.voiceURI === uri) || null : null;
}

// ---------- Botón de la barra ----------
export function initTTS({ button, source }) {
    if (!synth) { button.disabled = true; return; }

    // Solo lee la selección si está dentro de la nota
    const getText = () => {
        const sel = getSelection();
        const selected = source.contains(sel.anchorNode) ? sel.toString().trim() : '';
        return selected || source.innerText.trim();
    };

    button.addEventListener('click', () => {
        if (synth.speaking) { synth.cancel(); button.setAttribute('aria-pressed', 'false'); return; }
        const text = getText();
        if (!text) return;

        const u = new SpeechSynthesisUtterance(text);
        const voice = findVoice(loadVoiceURI());
        if (voice) {
            u.voice = voice;
            u.lang = voice.lang;
        } else {
            u.lang = navigator.language;
        }
        u.onend = u.onerror = () => button.setAttribute('aria-pressed', 'false');
        synth.speak(u);
        button.setAttribute('aria-pressed', 'true');
    });
}