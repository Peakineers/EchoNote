// src/js/settings/tts-panel.js
// Sección "Text to speech": elegir la voz que usa el botón "Read aloud" de la barra.
// La voz elegida se guarda con saveVoiceURI() (tts.js la lee al hablar).

<<<<<<< HEAD
import { ttsSupported, getVoices, onVoicesChanged, loadVoiceURI, saveVoiceURI } from '../voice/tts.js';
import { getLanguage, onLanguageChange } from '../i18n/index.js';

// true: oculta las voces de Google (las "online"). false: las muestra sin el prefijo "Google".
const HIDE_GOOGLE = false;

function langLabel(tag) {
    try {
        return new Intl.DisplayNames([getLanguage()], { type: 'language'}).of(tag) || tag;
=======
import { ttsSupported, onVoicesChanged, loadVoiceURI, saveVoiceURI } from '../voice/tts.js';
function langLabel(tag) {
    try {
        return new Intl.DisplayNames([navigator.language], { type: 'language', languageDisplay: 'standard' }).of(tag) || tag;
>>>>>>> c726006f31efb59036203943438a88438ae58827
    } catch {
        return tag;
    }
}

<<<<<<< HEAD
// "Microsoft David - English (United States)" -> "David";  "Google UK English Male" -> "UK English Male"
function cleanName(name) {
    const clean = name
        .replace(/^(Microsoft|Google)\s+/i, '')
        .replace(/\s+-\s+.*$/, '')
        .trim();
    return clean.charAt(0).toLocaleUpperCase() + clean.slice(1);
}

// Rellena la lista: "System default" arriba y después todas las voces en una sola lista,
// ordenadas por idioma y luego por nombre. Cada opción es un radio button (.settings-option).
function fillVoices(list, voices) {
    const saved = loadVoiceURI();

    const visible = HIDE_GOOGLE ? voices.filter((v) => !/^google/i.test(v.name)) : voices;

    // Si la voz guardada ya no existe (o está oculta), se marca la del sistema
    const selectedUri = visible.some((v) => v.voiceURI === saved) ? saved : '';
    function langLabel(tag) {
    let label;
    try {
        label = new Intl.DisplayNames([getLanguage()], { type: 'language' }).of(tag) || tag;
    } catch {
        label = tag;
    }
    return label.charAt(0).toLocaleUpperCase(getLanguage()) + label.slice(1);
}
    const items = visible
        .map((voice) => {
            const lang = langLabel(voice.lang.replace('_', '-'));
            const name = cleanName(voice.name);
            return {
                uri: voice.voiceURI,
                lang,
                name,
                text: `${lang} — ${name}`,
            };
        })
        .sort((a, b) => a.lang.localeCompare(b.lang, getLanguage()) || a.name.localeCompare(b.name, getLanguage()))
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
        ...items.map((item) => option(item.text, item.uri))
    );
=======
// Rellena el menú con todas las voces disponibles, agrupadas por idioma
// (primero los idiomas del navegador). Los nombres se insertan como texto, nunca como HTML.
function fillVoices(menu, voices, onPick) {
    const mine = navigator.language.split('-')[0].toLowerCase();
    const saved = loadVoiceURI();
    // Si la voz guardada ya no existe (o aún no ha cargado), se marca la del sistema
    const selectedUri = voices.some((v) => v.voiceURI === saved) ? saved : '';

    const groups = new Map();
    for (const voice of voices) {
        const tag = voice.lang.replace('_', '-');
        const label = langLabel(tag);
        if (!groups.has(label)) {
            groups.set(label, { label, mine: tag.toLowerCase().startsWith(mine), voices: [] });
        }
        groups.get(label).voices.push(voice);
    }

    const sorted = [...groups.values()].sort(
        (a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label)
    );

    function option(text, uri) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tts-option' + (uri === selectedUri ? ' selected' : '');
        btn.dataset.uri = uri;
        btn.textContent = text;
        return btn;
    }

    const nodes = [option('System default', '')];

    for (const group of sorted) {
        const heading = document.createElement('div');
        heading.className = 'tts-group';
        heading.setAttribute('role', 'presentation');
        heading.textContent = group.label;
        nodes.push(heading);

        group.voices
            .sort((a, b) => a.name.localeCompare(b.name))
            .forEach((voice) => {
                const text = voice.localService ? voice.name : `${voice.name} · online`;
                nodes.push(option(text, voice.voiceURI));
            });
    }

    menu.replaceChildren(...nodes);

    menu.querySelectorAll('.tts-option').forEach((opt) => {
        opt.addEventListener('click', () => {
            saveVoiceURI(opt.dataset.uri);
            menu.querySelectorAll('.tts-option').forEach((o) => o.classList.remove('selected'));
            opt.classList.add('selected');
            onPick(opt.textContent);
        });
    });
>>>>>>> c726006f31efb59036203943438a88438ae58827
}

export const ttsPanel = {
    id: 'tts',
    label: 'Text to speech',
    supported: ttsSupported, // sin speechSynthesis la sección no aparece

    html() {
        return `
            <h2>Text to speech</h2>
            <p class="settings-help">Voice used by the "Read aloud" button in the toolbar.</p>
<<<<<<< HEAD
            <div role="group" aria-label="Text to speech" data-list></div>`;
=======
            <div class="tts-dropdown">
                <button type="button" class="tts-dropdown-btn" aria-label="TTS voice" aria-haspopup="true" aria-expanded="false">
                    <span data-voice-label>System default</span>
                    <img src="assets/CaretDown.png" alt="">
                </button>
                <div class="tts-menu" data-voice-menu></div>
            </div>`;
>>>>>>> c726006f31efb59036203943438a88438ae58827
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
<<<<<<< HEAD
        const list = root.querySelector('[data-list]');

        const refresh = (voices = getVoices()) => {
            fillVoices(list, voices);
        };

        // Las voces cargan de forma asíncrona: se rellena ahora y cada vez que cambie la lista
        onVoicesChanged(refresh);
        onLanguageChange(() => refresh());

        root.addEventListener('change', (e) => {
            if (e.target instanceof HTMLInputElement && e.target.name === 'tts-voice') {
                saveVoiceURI(e.target.value);
            }
        });

        refresh();

        return { reset: () => {} };
=======
        const dropdown = root.querySelector('.tts-dropdown');
        const btn = dropdown.querySelector('.tts-dropdown-btn');
        const menu = dropdown.querySelector('[data-voice-menu]');
        const label = dropdown.querySelector('[data-voice-label]');

        const isOpen = () => dropdown.classList.contains('open');
        function setOpen(open) {
            dropdown.classList.toggle('open', open);
            btn.setAttribute('aria-expanded', String(open));
        }

        btn.addEventListener('click', () => setOpen(!isOpen()));

        // Pulsar en otra parte de la sección lo cierra
        root.addEventListener('click', (e) => {
            if (!(e.target instanceof Element && e.target.closest('.tts-dropdown'))) setOpen(false);
        });

        // Escape cierra primero el desplegable (y no todo el popup)
        root.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && isOpen()) {
                e.stopPropagation();
                setOpen(false);
                btn.focus();
            }
        });

        // Las voces cargan de forma asíncrona: se rellena ahora y cada vez que cambie la lista
        onVoicesChanged((voices) => {
            fillVoices(menu, voices, (text) => {
                label.textContent = text;
                setOpen(false);
                btn.focus();
            });
            label.textContent = menu.querySelector('.tts-option.selected')?.textContent || 'System default';
        });

        return { reset: () => setOpen(false) };
>>>>>>> c726006f31efb59036203943438a88438ae58827
    },
};