// src/js/settings/font-panel.js
// Sección "Interface font": elegir la fuente de la interfaz (sidebar, barra, menús).
// Solo se guarda el id; las familias están en src/css/settings/font-panel.css.
// Reutiliza los estilos .settings-option de theme-panel.css.

import { read, write } from './storage.js';

const FONT_KEY = 'echonotes-ui-font'; // "system" o un id de FONTS (lo lee también el script del <head>)

// [id, etiqueta]. Cada id debe tener su regla en font-panel.css
const FONTS = [
    ['system', 'System default'],
    ['mate', 'Mate'],
    ['atkinson', 'Atkinson Hyperlegible'],
    ['arial', 'Arial'],
    ['verdana', 'Verdana'],
    ['trebuchet', 'Trebuchet MS'],
    ['georgia', 'Georgia'],
    ['times', 'Times New Roman'],
    ['courier', 'Courier New'],
    ['comic', 'Comic Sans'],
];

function apply(id) {
    const root = document.documentElement;
    if (id === 'system') delete root.dataset.uiFont;
    else root.dataset.uiFont = id;
}

export const fontPanel = {
    id: 'font',
    label: 'Interface font',

    html() {
        return `
            <h2>Interface font</h2>
            <p class="settings-help">Font used by the interface. The text of your notes is not affected.</p>
            <div role="group" aria-label="Interface font" data-list></div>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const list = root.querySelector('[data-list]');
        const saved = read(FONT_KEY);
        let active = FONTS.some(([id]) => id === saved) ? saved : 'system';
        apply(active);

        list.replaceChildren(...FONTS.map(([id, label]) => {
            const row = document.createElement('label');
            row.className = 'form-check settings-option d-flex align-items-center gap-2 mb-0 ps-2';
            const input = document.createElement('input');
            input.className = 'form-check-input m-0 float-none flex-shrink-0';
            input.type = 'radio';
            input.name = 'ui-font';
            input.value = id;
            input.checked = id === active;
            const text = document.createElement('span');
            text.textContent = label;
            text.style.fontFamily = `var(--font-${id})`; // cada opción se ve en su propia fuente
            row.append(input, text);
            return row;
        }));

        root.addEventListener('change', (e) => {
            if (e.target instanceof HTMLInputElement && e.target.name === 'ui-font') {
                active = e.target.value;
                write(FONT_KEY, active);
                apply(active);
                // El logo y los botones cambian de ancho: sidebar-resize.js vuelve a medir
                document.dispatchEvent(new Event('ui-font-change'));
            }
        });
    },
};