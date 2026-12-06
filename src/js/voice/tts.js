// src/js/voice/tts.js
// Lectura en voz alta. En el navegador usa la Web Speech API (speechSynthesis);
// en la app de Android (Capacitor) usa el motor nativo con @capacitor-community/text-to-speech,
// porque el WebView no expone voces. Los dos caminos comparten la misma lista de voces
// y la misma voz guardada (voiceURI), así que el panel de Ajustes funciona igual en ambos.

const VOICE_KEY = 'echonotes-tts-voice';
const synth = window.speechSynthesis;
const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.TextToSpeech : null;

export const ttsSupported = Boolean(synth) || Boolean(native);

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

// ---------- Lista de voces ----------
let nativeVoices = [];

async function loadNativeVoices() {
    try {
        const { voices } = await native.getSupportedVoices();
        nativeVoices = Array.isArray(voices) ? voices : [];
    } catch (err) {
        console.warn('Could not load native voices:', err);
        nativeVoices = [];
    }
    return nativeVoices;
}

export function getVoices() {
    if (native) return nativeVoices;
    return synth ? synth.getVoices() : [];
}

// Las voces cargan de forma asíncrona (en Chrome y en el motor de Android):
// se llama una vez ahora y otra cada vez que cambie la lista.
export function onVoicesChanged(callback) {
    if (native) {
        const load = async () => {
            const voices = await loadNativeVoices();
            callback(voices);
            return voices.length;
        };
        // Al arrancar, el motor de Android puede tardar en responder: si viene vacío, se reintenta
        load().then((count) => { if (!count) setTimeout(load, 1500); });
        return;
    }
    if (!synth) return;
    callback(getVoices());
    synth.addEventListener('voiceschanged', () => callback(getVoices()));
}

function findVoice(uri) {
    return uri ? getVoices().find((v) => v.voiceURI === uri) || null : null;
}

// ---------- Hablar ----------
const setPressed = (button, on) => button?.setAttribute('aria-pressed', String(on));

// El plugin elige la voz por su posición en la lista de getSupportedVoices()
async function nativeSpeak(text) {
    if (!nativeVoices.length) await loadNativeVoices();
    const index = nativeVoices.findIndex((v) => v.voiceURI === loadVoiceURI());
    const options = { text, lang: navigator.language, rate: 1.0, pitch: 1.0, volume: 1.0 };
    if (index >= 0) {
        options.lang = nativeVoices[index].lang.replace('_', '-');
        options.voice = index;
    }
    await native.speak(options);
}

function webSpeak(text, onDone) {
    const u = new SpeechSynthesisUtterance(text);
    const voice = findVoice(loadVoiceURI());
    if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
    } else {
        u.lang = navigator.language;
    }
    u.onend = onDone;
    u.onerror = (e) => { console.warn('TTS error:', e.error); onDone(); };
    synth.cancel(); // limpia la cola: a veces queda bloqueada
    synth.speak(u);
}

export function stopSpeaking() {
    synth?.cancel();
    native?.stop().catch(() => {});
}

// Frase corta con la voz elegida (la usa el panel de Ajustes al elegir una voz)
export async function previewVoice(text = 'EchoNotes') {
    stopSpeaking();
    try {
        if (native) await nativeSpeak(text);
        else if (synth) webSpeak(text, () => {});
    } catch (err) {
        console.warn('TTS preview failed:', err);
    }
}

// ---------- Botón de la barra ----------
export function initTTS({ button, source }) {
    if (!ttsSupported) { button.disabled = true; return; }

    // Solo lee la selección si está dentro de la nota
    const getText = () => {
        const sel = getSelection();
        const selected = source.contains(sel.anchorNode) ? sel.toString().trim() : '';
        return selected || source.innerText.trim();
    };

    if (native) {
        let speaking = false;
        button.addEventListener('click', async () => {
            if (speaking) {
                stopSpeaking();
                return;
            }
            const text = getText();
            if (!text) return;
            speaking = true;
            setPressed(button, true);
            try {
                await nativeSpeak(text);
            } catch (err) {
                console.warn('TTS error:', err);
            } finally {
                speaking = false;
                setPressed(button, false);
            }
        });
        return;
    }

    button.addEventListener('click', () => {
        if (synth.speaking || synth.pending) {
            synth.cancel();
            setPressed(button, false);
            return;
        }
        const text = getText();
        if (!text) return;
        webSpeak(text, () => setPressed(button, false));
        setPressed(button, true);
    });
}