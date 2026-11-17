// src/js/settings/tts-panel.js
// Sección "Text to speech": elegir la voz que usa el botón "Read aloud" de la barra.
// La voz elegida se guarda con saveVoiceURI() (tts.js la lee al hablar).

import { ttsSupported, getVoices, onVoicesChanged, loadVoiceURI, saveVoiceURI } from '../voice/tts.js';
import { getLanguage, onLanguageChange } from '../i18n/index.js';

function langLabel(tag) {
    try {
        return new Intl.DisplayNames([getLanguage()], { type: 'language', languageDisplay: 'standard' }).of(tag) || tag;
    } catch {
        return tag;
    }
}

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
}

export const ttsPanel = {
    id: 'tts',
    label: 'Text to speech',
    supported: ttsSupported, // sin speechSynthesis la sección no aparece

    html() {
        return `
            <h2>Text to speech</h2>
            <p class="settings-help">Voice used by the "Read aloud" button in the toolbar.</p>
            <div class="tts-dropdown">
                <button type="button" class="tts-dropdown-btn" aria-label="TTS voice" aria-haspopup="true" aria-expanded="false">
                    <span data-voice-label>System default</span>
                    <img src="assets/CaretDown.png" alt="">
                </button>
                <div class="tts-menu" data-voice-menu></div>
            </div>`;
    },

        /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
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

        const refresh = (voices = getVoices()) => {
            fillVoices(menu, voices, (text) => {
                label.textContent = text;
                setOpen(false);
                btn.focus();
            });
            label.textContent = menu.querySelector('.tts-option.selected')?.textContent || t('System default');
        };

        // Las voces cargan de forma asíncrona: se rellena ahora y cada vez que cambie la lista
        onVoicesChanged(refresh);
        onLanguageChange(() => refresh());

        return { reset: () => setOpen(false) };
    },
};