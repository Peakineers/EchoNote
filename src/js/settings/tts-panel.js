// src/js/settings/tts-panel.js
// Sección "Text to speech": elegir la voz que usa el botón "Read aloud" de la barra.
// El desplegable es un dropdown de Bootstrap (bootstrap.bundle.min.js, cargado en index.html).

import { ttsSupported, getVoices, onVoicesChanged, loadVoiceURI, saveVoiceURI } from '../voice/tts.js';
import { t, getLanguage, onLanguageChange } from '../i18n/index.js';

function langLabel(tag) {
    try {
        return new Intl.DisplayNames([getLanguage()], { type: 'language', languageDisplay: 'standard' }).of(tag) || tag;
    } catch {
        return tag;
    }
}

// Rellena el menú con todas las voces disponibles, agrupadas por idioma
// (primero los idiomas del navegador). Los nombres se insertan como texto, nunca como HTML.
function fillVoices(menu, voices) {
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
        btn.className = 'dropdown-item' + (uri === selectedUri ? ' active' : '');
        btn.dataset.uri = uri;
        btn.textContent = text;
        if (uri === selectedUri) btn.setAttribute('aria-current', 'true');
        return btn;
    }

    const nodes = [option('System default', '')];

    for (const group of sorted) {
        const heading = document.createElement('h6');
        heading.className = 'dropdown-header';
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
}

export const ttsPanel = {
    id: 'tts',
    label: 'Text to speech',
    supported: ttsSupported, // sin speechSynthesis la sección no aparece

    html() {
        return `
            <h2>Text to speech</h2>
            <p class="settings-help">Voice used by the "Read aloud" button in the toolbar.</p>
            <div class="dropdown tts-dropdown">
                <button type="button" class="btn dropdown-toggle tts-dropdown-btn"
                        data-bs-toggle="dropdown" aria-expanded="false" aria-label="TTS voice">
                    <span data-voice-label>System default</span>
                </button>
                <div class="dropdown-menu tts-menu" data-voice-menu></div>
            </div>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const btn = root.querySelector('.tts-dropdown-btn');
        const menu = root.querySelector('[data-voice-menu]');
        const label = root.querySelector('[data-voice-label]');
        const dropdown = () => window.bootstrap.Dropdown.getOrCreateInstance(btn);

        // Elegir una voz (un solo listener para todas las opciones)
        menu.addEventListener('click', (e) => {
            const opt = e.target instanceof Element ? e.target.closest('.dropdown-item') : null;
            if (!opt) return;
            saveVoiceURI(opt.dataset.uri);
            menu.querySelectorAll('.dropdown-item').forEach((o) => {
                o.classList.remove('active');
                o.removeAttribute('aria-current');
            });
            opt.classList.add('active');
            opt.setAttribute('aria-current', 'true');
            label.textContent = opt.textContent;
            btn.focus(); // Bootstrap ya cierra el menú al elegir
        });

        // Escape cierra solo el desplegable y no todo el modal. Con stopPropagation el evento
        // no llega al modal, así que hay que cerrar el menú a mano.
        root.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && btn.classList.contains('show')) {
                e.stopPropagation();
                dropdown().hide();
                btn.focus();
            }
        });

        const refresh = (voices = getVoices()) => {
            fillVoices(menu, voices);
            label.textContent = menu.querySelector('.dropdown-item.active')?.textContent || t('System default');
        };

        // Las voces cargan de forma asíncrona: se rellena ahora y cada vez que cambie la lista
        onVoicesChanged(refresh);
        onLanguageChange(() => refresh());

        return { reset: () => dropdown().hide() };
    },
};