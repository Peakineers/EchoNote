// src/js/settings/handwriting-panel.js
// Sección "Handwriting": elegir cómo se lee el texto de una foto (ver editor/handwriting.js):
//   - Google Gemini (con nivel gratuito) o Anthropic Claude (de pago): IA en la nube, con clave de API.
//   - Local OCR: Tesseract en el dispositivo, sin clave y sin enviar la foto.
// Las claves se guardan solo en este navegador. Reutiliza .settings-option, .settings-help,
// .settings-name y .settings-warning de los otros paneles, así que no necesita CSS nuevo.

import { read, write } from './storage.js';

export const PROVIDER_STORAGE = 'echonotes-ai-provider'; // "gemini", "claude" o "local"
// La clave de Claude conserva su nombre anterior para no perder la ya guardada
const KEY_STORAGE = { gemini: 'echonotes-gemini-key', claude: 'echonotes-ai-key' };

// Los textos se escriben en inglés: el traductor del DOM los pasa al idioma activo
const PROVIDERS = {
    gemini: {
        label: 'Google Gemini (free tier)',
        keyed: true,
        placeholder: 'AIza...',
        link: 'https://aistudio.google.com/apikey',
        warning: 'The photo is sent to Google to be read. On the free tier, Google may use your data to improve its products (check its terms). Your API key is stored only in this browser.',
    },
    claude: {
        label: 'Anthropic Claude (paid)',
        keyed: true,
        placeholder: 'sk-ant-...',
        link: 'https://console.anthropic.com/settings/keys',
        warning: 'The photo is sent to Anthropic to be read. Your API key is stored only in this browser: use a key with a spending limit.',
    },
    local: {
        label: 'Local OCR (private, no API)',
        keyed: false,
        warning: 'The photo is read on your device and never leaves it. It works well with printed text, but it reads handwriting poorly. The first time it downloads the recognition data.',
    },
};

export const getApiKey = (provider) => (KEY_STORAGE[provider] ? (read(KEY_STORAGE[provider]) || '').trim() : '');

// Por defecto Gemini (es el que tiene nivel gratuito). Si solo había una clave de Claude guardada, se sigue usando.
export function getProvider() {
    const saved = read(PROVIDER_STORAGE);
    if (PROVIDERS[saved]) return saved;
    return getApiKey('claude') && !getApiKey('gemini') ? 'claude' : 'gemini';
}

export const handwritingPanel = {
    id: 'handwriting',
    label: 'Handwriting',

    html() {
        return `
            <h2>Handwriting</h2>
            <p class="settings-help">Read the text of a photo and add it to your note. Choose how it is read.</p>

            <div role="group" aria-label="Text recognition" data-list></div>
            <p class="settings-warning" data-warning></p>

            <div data-api>
                <label class="settings-field mt-3">
                    <span>API key</span>
                    <input type="password" class="settings-name" data-key autocomplete="off" spellcheck="false">
                </label>
                <p class="settings-help px-2" role="status" aria-live="polite" data-status></p>

                <button type="button" class="btn btn-secondary w-100 text-start mt-1" data-remove>Remove API key</button>
                <p class="settings-help mt-3 px-2">
                    <a data-link target="_blank" rel="noopener" style="color: var(--accent-color);">Get an API key</a>
                </p>
            </div>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const list = root.querySelector('[data-list]');
        const warning = root.querySelector('[data-warning]');
        const apiBox = root.querySelector('[data-api]');
        const input = root.querySelector('[data-key]');
        const status = root.querySelector('[data-status]');
        const removeBtn = root.querySelector('[data-remove]');
        const link = root.querySelector('[data-link]');
        let provider = getProvider();

        // Los textos de estado se crean aquí: el observador del DOM de i18n los traduce al aparecer
        function refresh() {
            const has = Boolean(input.value.trim());
            status.textContent = has ? 'API key saved in this browser' : 'No API key saved';
            removeBtn.disabled = !has;
        }

        // Muestra los datos de la opción elegida: aviso y, si usa clave, el campo y el enlace
        function render() {
            const info = PROVIDERS[provider];
            warning.textContent = info.warning;
            apiBox.hidden = !info.keyed;
            if (!info.keyed) return;
            input.placeholder = info.placeholder;
            input.value = getApiKey(provider);
            link.href = info.link;
            refresh();
        }

        list.replaceChildren(...Object.entries(PROVIDERS).map(([value, info]) => {
            const row = document.createElement('label');
            row.className = 'form-check settings-option d-flex align-items-center gap-2 mb-0 ps-2';
            const radio = document.createElement('input');
            radio.className = 'form-check-input m-0 float-none flex-shrink-0';
            radio.type = 'radio';
            radio.name = 'ai-provider';
            radio.value = value;
            radio.checked = value === provider;
            const text = document.createElement('span');
            text.textContent = info.label;
            row.append(radio, text);
            return row;
        }));

        root.addEventListener('change', (e) => {
            if (e.target instanceof HTMLInputElement && e.target.name === 'ai-provider') {
                provider = e.target.value;
                write(PROVIDER_STORAGE, provider);
                render();
            }
        });

        input.addEventListener('input', () => {
            write(KEY_STORAGE[provider], input.value.trim());
            refresh();
        });

        removeBtn.addEventListener('click', () => {
            input.value = '';
            write(KEY_STORAGE[provider], '');
            refresh();
            input.focus();
        });

        render();
    },
};