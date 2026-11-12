// src/js/settings.js
// Menú de configuración que se abre con el botón de ajustes.
// Ahora mismo incluye el tema (Sistema / Claro / Oscuro); se puede ampliar con más secciones.

import { ttsSupported, onVoicesChanged, loadVoiceURI, saveVoiceURI } from './tts.js';

const STORAGE_KEY = 'echonotes-theme';
// Una sola lista: todos los temas están disponibles para todo el mundo.
// El primer valor es el que se guarda y se usa en data-theme (debe coincidir con base.css).
const GROUPS = [
    {
        id: 'themes',
        title: 'Theme',
        themes: [
            ['system', 'System'],
            ['light', 'Light'],
            ['dark', 'Dark'],
            ['cb-redgreen', 'Ocean'],
            ['cb-blueyellow', 'Rose'],
            ['cb-mono', 'Monochrome'],
        ],
    },
];
const THEMES = GROUPS.flatMap((g) => g.themes);

function loadTheme() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        return THEMES.some(([value]) => value === saved) ? saved : 'system';
    } catch {
        return 'system';
    }
}

function saveTheme(theme) {
    try {
        localStorage.setItem(STORAGE_KEY, theme);
    } catch {
        /* sin almacenamiento: el tema dura solo la sesión */
    }
}

// Nombre legible del idioma de una voz ("es-ES" -> "Spanish (Spain)")
function langLabel(tag) {
    try {
        return new Intl.DisplayNames([navigator.language], { type: 'language', languageDisplay: 'standard' }).of(tag) || tag;
    } catch {
        return tag;
    }
}

// Rellena el desplegable solo con las voces de Google, mostrando únicamente el idioma de cada una.
// El idioma del navegador va primero.
function fillVoices(select, voices) {
    const mine = navigator.language.split('-')[0].toLowerCase();
    const google = voices
        .filter((v) => /^google/i.test(v.name))
        .map((voice) => {
            const tag = voice.lang.replace('_', '-');
            return { voice, label: langLabel(tag), mine: tag.toLowerCase().startsWith(mine) };
        })
        .sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label));

    // Si dos voces comparten idioma, se numeran para poder distinguirlas
    const total = new Map();
    google.forEach(({ label }) => total.set(label, (total.get(label) || 0) + 1));
    const seen = new Map();

    select.innerHTML = '';
    select.add(new Option('System default', ''));
    google.forEach(({ voice, label }) => {
        let text = label;
        if (total.get(label) > 1) {
            const n = (seen.get(label) || 0) + 1;
            seen.set(label, n);
            text = `${label} (${n})`;
        }
        select.add(new Option(text, voice.voiceURI));
    });

    const saved = loadVoiceURI();
    select.value = google.some(({ voice }) => voice.voiceURI === saved) ? saved : '';
    select.disabled = google.length === 0;
}

// "system" quita data-theme para que mande el tema del sistema
function applyTheme(theme) {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button  botón que abre el menú (#settings-btn)
 */
export function initSettings({ button }) {
    let theme = loadTheme();
    applyTheme(theme);

    const menu = document.createElement('div');
    menu.className = 'settings-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Settings');
    menu.innerHTML = GROUPS.map((group) => `
        <h2 id="settings-${group.id}-title">${group.title}</h2>
        <div role="group" aria-labelledby="settings-${group.id}-title">
            ${group.themes.map(([value, label]) => `
                <label class="settings-option">
                    <input type="radio" name="theme" value="${value}" ${value === theme ? 'checked' : ''}>
                    <span>${label}</span>
                </label>`).join('')}
        </div>`).join('') + (ttsSupported ? `
        <h2 id="settings-speech-title">Text to speech</h2>
        <div role="group" aria-labelledby="settings-speech-title">
            <label class="settings-field">
                <span>Voice</span>
                <select class="settings-select" id="tts-voice"></select>
            </label>
        </div>` : '');
    document.body.append(menu);

    // Las voces cargan de forma asíncrona: onVoicesChanged vuelve a rellenar la lista cuando llegan
    const voiceSelect = menu.querySelector('#tts-voice');
    if (voiceSelect) onVoicesChanged((voices) => fillVoices(voiceSelect, voices));

    menu.addEventListener('change', (e) => {
        if (e.target === voiceSelect) saveVoiceURI(voiceSelect.value);
        if (!(e.target instanceof HTMLInputElement) || e.target.name !== 'theme') return;
        theme = e.target.value;
        applyTheme(theme);
        saveTheme(theme);
    });

    // El menú aparece justo encima del botón de ajustes
    function position() {
        const r = button.getBoundingClientRect();
        menu.style.left = Math.max(r.left, 8) + 'px';
        menu.style.bottom = innerHeight - r.top + 8 + 'px';
    }

    function setOpen(open) {
        if (open) position();
        menu.classList.toggle('open', open);
        button.setAttribute('aria-expanded', String(open));
        if (open) menu.querySelector('input:checked')?.focus();
    }

    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');

    button.addEventListener('click', () => setOpen(!menu.classList.contains('open')));
    document.addEventListener('click', (e) => {
        if (!(e.target instanceof Node)) return;
        if (!menu.contains(e.target) && !button.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && menu.classList.contains('open')) {
            setOpen(false);
            button.focus();
        }
    });
    window.addEventListener('resize', () => {
        if (menu.classList.contains('open')) position();
    });
}