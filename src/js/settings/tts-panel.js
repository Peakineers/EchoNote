// src/js/settings/tts-panel.js
// Sección "Text to speech": elegir la voz que usa el botón "Read aloud" de la barra.
// La voz elegida se guarda con saveVoiceURI() (tts.js la lee al hablar).
// Funciona igual en el navegador y en la app de Android (ver tts.js).

import { ttsSupported, getVoices, onVoicesChanged, loadVoiceURI, saveVoiceURI, previewVoice } from '../voice/tts.js';
import { getLanguage, onLanguageChange } from '../i18n/index.js';

// true: oculta las voces de Google (las "online"). false: las muestra sin el prefijo "Google".
const HIDE_GOOGLE = false;

function langLabel(tag) {
    let label;
    try {
        label = new Intl.DisplayNames([getLanguage()], { type: 'language' }).of(tag) || tag;
    } catch {
        label = tag;
    }
    return label.charAt(0).toLocaleUpperCase(getLanguage()) + label.slice(1);
}

// "Microsoft David - English (United States)" -> "David";  "Google UK English Male" -> "UK English Male"
function cleanName(name) {
    const clean = name
        .replace(/^(Microsoft|Google)\s+/i, '')
        .replace(/\s+-\s+.*$/, '')
        .trim();
    return clean.charAt(0).toLocaleUpperCase() + clean.slice(1);
}

// Android nombra las voces con códigos ("es-es-x-eed-local", "es-es-x-eea-network")
const isCodeName = (name) => /-x-|-(local|network)$/i.test(name);

// Rellena la lista: "System default" arriba y después todas las voces en una sola lista,
// ordenadas por idioma y luego por nombre. Cada opción es un radio button (.settings-option).
function fillVoices(list, voices) {
    const saved = loadVoiceURI();
    const visible = HIDE_GOOGLE ? voices.filter((v) => !/^google/i.test(v.name)) : voices;

    // Si la voz guardada ya no existe (o está oculta), se marca la del sistema
    const selectedUri = visible.some((v) => v.voiceURI === saved) ? saved : '';

    const collator = (a, b) => a.localeCompare(b, getLanguage());
    const items = visible
        .map((voice) => ({
            uri: voice.voiceURI,
            lang: langLabel(voice.lang.replace('_', '-')),
            raw: voice.name,
            name: cleanName(voice.name),
            coded: isCodeName(voice.name),
            online: /network/i.test(voice.name) || voice.localService === false,
        }))
        .sort((a, b) => collator(a.lang, b.lang) || collator(a.raw, b.raw));

    // Las voces con nombre en código se numeran dentro de su idioma: "Voice 1", "Voice 2 (online)"
    const counters = new Map();
    for (const item of items) {
        if (!item.coded) continue;
        const n = (counters.get(item.lang) || 0) + 1;
        counters.set(item.lang, n);
        item.name = `Voice ${n}${item.online ? ' (online)' : ''}`;
    }

    function option(text, uri) {
        const row = document.createElement('label');
        row.className = 'form-check settings-option d-flex align-items-center gap-2 mb-0 ps-2';
        const input = document.createElement('input');
        input.className = 'form-check-input m-0 float-none flex-shrink-0';
        input.type = 'radio';
        input.name = 'tts-voice';
        input.value = uri;
        input.checked = uri === selectedUri;
        const textSpan = document.createElement('span');
        textSpan.textContent = text;
        row.append(input, textSpan);
        return row;
    }

    list.replaceChildren(
        option('System default', ''),
        ...items.map((item) => option(`${item.lang} — ${item.name}`, item.uri)),
    );
}

export const ttsPanel = {
    id: 'tts',
    label: 'Text to speech',
    supported: ttsSupported, // sin motor de voz la sección no aparece

    html() {
        return `
            <h2>Text to speech</h2>
            <p class="settings-help">Voice used by the "Read aloud" button in the toolbar.</p>
            <div role="group" aria-label="Text to speech" data-list></div>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const list = root.querySelector('[data-list]');
        const refresh = (voices = getVoices()) => fillVoices(list, voices);

        // Las voces cargan de forma asíncrona: se rellena ahora y cada vez que cambie la lista
        onVoicesChanged(refresh);
        onLanguageChange(() => refresh());

        root.addEventListener('change', (e) => {
            if (e.target instanceof HTMLInputElement && e.target.name === 'tts-voice') {
                saveVoiceURI(e.target.value);
                previewVoice(); // se oye la voz elegida
            }
        });

        refresh();

        return { reset: () => {} };
    },
};