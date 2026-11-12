// src/js/settings.js
// Menú de configuración que se abre con el botón de ajustes.

import { ttsSupported, onVoicesChanged, loadVoiceURI, saveVoiceURI } from './tts.js';

const STORAGE_KEY = 'echonotes-theme';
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
    } catch {}
}

function langLabel(tag) {
    try {
        return new Intl.DisplayNames([navigator.language], { type: 'language', languageDisplay: 'standard' }).of(tag) || tag;
    } catch {
        return tag;
    }
}

// Rellena el menú desplegable personalizado con las voces disponibles
function fillVoices(menuContainer, voices, selectCallback) {
    const mine = navigator.language.split('-')[0].toLowerCase();
    const google = voices
        .filter((v) => /^google/i.test(v.name))
        .map((voice) => {
            const tag = voice.lang.replace('_', '-');
            return { voice, label: langLabel(tag), mine: tag.toLowerCase().startsWith(mine) };
        })
        .sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label));

    const total = new Map();
    google.forEach(({ label }) => total.set(label, (total.get(label) || 0) + 1));
    const seen = new Map();

    const saved = loadVoiceURI();
    
    // Create default option
    let html = `<button type="button" class="font-option ${!saved ? 'selected' : ''}" data-uri="">System default</button>`;

    google.forEach(({ voice, label }) => {
        let text = label;
        if (total.get(label) > 1) {
            const n = (seen.get(label) || 0) + 1;
            seen.set(label, n);
            text = `${label} (${n})`;
        }
        const isSelected = voice.voiceURI === saved ? 'selected' : '';
        html += `<button type="button" class="font-option ${isSelected}" data-uri="${voice.voiceURI}">${text}</button>`;
    });

    menuContainer.innerHTML = html;

    // Attach click events to options
    menuContainer.querySelectorAll('.font-option').forEach((opt) => {
        opt.addEventListener('click', () => {
            const uri = opt.getAttribute('data-uri');
            saveVoiceURI(uri);
            selectCallback(opt.textContent);
            menuContainer.querySelectorAll('.font-option').forEach((o) => o.classList.remove('selected'));
            opt.classList.add('selected');
            menuContainer.closest('.font-dropdown-container')?.classList.remove('open');
        });
    });
}

function applyTheme(theme) {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
}

export function initSettings({ button }) {
    let theme = loadTheme();
    applyTheme(theme);

    const menu = document.createElement('div');
    menu.className = 'settings-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Settings');
    
    const savedVoice = loadVoiceURI();
    // We will render a custom font-dropdown-container inside the settings panel for TTS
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
            <div class="font-dropdown-container settings-tts-container">
                <button type="button" class="font-type-btn settings-tts-btn" aria-label="TTS Voice">
                    <span id="tts-voice-label">System default</span>
                    <img src="assets/CaretDown.png" alt="">
                </button>
                <div class="font-menu" id="tts-voice-menu"></div>
            </div>
        </div>` : '');

    document.body.append(menu);

    const ttsContainer = menu.querySelector('.settings-tts-container');
    const ttsBtn = menu.querySelector('.settings-tts-btn');
    const ttsVoiceMenu = menu.querySelector('#tts-voice-menu');
    const ttsVoiceLabel = menu.querySelector('#tts-voice-label');

    if (ttsBtn && ttsContainer) {
        ttsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            ttsContainer.classList.toggle('open');
        });
    }

    // Close custom dropdown when clicking elsewhere inside settings
    menu.addEventListener('click', (e) => {
        if (!e.target.closest('.font-dropdown-container') && ttsContainer) {
            ttsContainer.classList.remove('open');
        }
    });

    if (ttsVoiceMenu) {
        onVoicesChanged((voices) => {
            fillVoices(ttsVoiceMenu, voices, (label) => {
                if (ttsVoiceLabel) ttsVoiceLabel.textContent = label;
            });
            // Update initial label if a voice was saved
            const currentSelected = ttsVoiceMenu.querySelector('.font-option.selected');
            if (currentSelected && ttsVoiceLabel) {
                ttsVoiceLabel.textContent = currentSelected.textContent;
            }
        });
    }

    menu.addEventListener('change', (e) => {
        if (!(e.target instanceof HTMLInputElement) || e.target.name !== 'theme') return;
        theme = e.target.value;
        applyTheme(theme);
        saveTheme(theme);
    });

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