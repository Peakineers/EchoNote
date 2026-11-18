// src/js/settings/language-panel.js
// Sección "Language": elegir el idioma de la interfaz.
// Reutiliza los estilos .settings-option de theme-panel.css, así que no necesita CSS nuevo.

import { LANGUAGES, getPreference, setLanguage } from '../i18n/index.js';

export const languagePanel = {
    id: 'language',
    label: 'Language',

    html() {
        return `
            <h2>Language</h2>
            <p class="settings-help">Language of the interface.</p>
            <div role="group" aria-label="Language" data-list></div>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const list = root.querySelector('[data-list]');
        const current = getPreference();

        // "System" se traduce; los nombres de idioma se muestran siempre en su propio idioma
        const options = [['system', 'System'], ...Object.entries(LANGUAGES).map(([code, l]) => [code, l.name])];

        list.replaceChildren(...options.map(([value, label]) => {
            const row = document.createElement('label');
            row.className = 'form-check settings-option d-flex align-items-center gap-2 mb-0 ps-2';
            const input = document.createElement('input');
            input.className = 'form-check-input m-0 float-none flex-shrink-0';
            input.type = 'radio';
            input.name = 'language';
            input.value = value;
            input.checked = value === current;
            const text = document.createElement('span');
            text.textContent = label;
            row.append(input, text);
            return row;
        }));

        root.addEventListener('change', (e) => {
            if (e.target instanceof HTMLInputElement && e.target.name === 'language') {
                setLanguage(e.target.value);
            }
        });
    },
};