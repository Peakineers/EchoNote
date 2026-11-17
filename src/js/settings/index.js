// src/js/settings/index.js
// Popup de ajustes (estilo Obsidian): capa oscura + ventana con una barra lateral de secciones.
// Cada sección vive en su propio archivo y exporta { id, label, html(), init(root) }.
// Para añadir una sección nueva: crear su archivo y añadirlo a PANELS.

import { themePanel } from './theme-panel.js';
import { ttsPanel } from './tts-panel.js';
import { languagePanel } from './language-panel.js';

const PANELS = [themePanel, languagePanel, ttsPanel];


/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button  botón que abre el menú (#settings-btn)
 */
export function initSettings({ button }) {
    // Una sección puede declararse no soportada (p. ej. TTS sin speechSynthesis)
    const panels = PANELS.filter((p) => p.supported !== false);

    // `menu` es la capa oscura que cubre la pantalla; la ventana vive dentro
    const menu = document.createElement('div');
    menu.className = 'settings-overlay';
    menu.innerHTML = `
    <div class="settings-menu" role="dialog" aria-modal="true" aria-label="Settings">

        <nav class="settings-nav" role="tablist" aria-orientation="vertical" aria-label="Settings sections">
            <p class="settings-nav-title">Settings</p>
            ${panels.map((p, i) => `
            <button type="button" role="tab" class="settings-tab" id="settings-tab-${p.id}"
                    aria-controls="settings-panel-${p.id}" aria-selected="${i === 0}"
                    ${i === 0 ? '' : 'tabindex="-1"'} data-tab="${p.id}">${p.label}</button>`).join('')}
        </nav>

        <div class="settings-content">
            <button type="button" class="settings-close" aria-label="Close settings" data-close>&#10005;</button>
            ${panels.map((p, i) => `
            <section class="settings-panel" role="tabpanel" id="settings-panel-${p.id}"
                     aria-labelledby="settings-tab-${p.id}" data-panel="${p.id}" ${i === 0 ? '' : 'hidden'}>
                ${p.html()}
            </section>`).join('')}
        </div>
    </div>`;
    document.body.append(menu);

    const tabs = [...menu.querySelectorAll('[data-tab]')];
    const sections = [...menu.querySelectorAll('[data-panel]')];

    // Cada sección se inicia con su <section>. El tema guardado se aplica aquí, al arrancar
    const hooks = panels.map((p) => p.init(menu.querySelector(`[data-panel="${p.id}"]`)));
    const resetPanels = () => hooks.forEach((h) => h?.reset?.());

    // --- Cambiar de sección ---
    function showTab(name, { focus = false } = {}) {
        tabs.forEach((tab) => {
            const on = tab.dataset.tab === name;
            tab.setAttribute('aria-selected', String(on));
            tab.tabIndex = on ? 0 : -1;
            if (on && focus) tab.focus();
        });
        sections.forEach((section) => { section.hidden = section.dataset.panel !== name; });
        resetPanels();
    }

    tabs.forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.tab)));

    // Flechas, Home y End para moverse entre secciones
    menu.querySelector('.settings-nav').addEventListener('keydown', (e) => {
        const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
        let next = -1;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % tabs.length;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = tabs.length - 1;
        if (next < 0) return;
        e.preventDefault();
        showTab(tabs[next].dataset.tab, { focus: true });
    });

    // --- Abrir / cerrar ---
    const isOpen = () => menu.classList.contains('open');

    function setOpen(open) {
        menu.classList.toggle('open', open);
        button.setAttribute('aria-expanded', String(open));
        resetPanels();
        if (open) menu.querySelector('.settings-tab[aria-selected="true"]')?.focus();
    }

    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');

    button.addEventListener('click', () => setOpen(!isOpen()));

    menu.querySelector('[data-close]').addEventListener('click', () => {
        setOpen(false);
        button.focus();
    });

    // Pulsar en la capa oscura (fuera de la ventana) lo cierra
    menu.addEventListener('mousedown', (e) => {
        if (e.target === menu) setOpen(false);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isOpen()) {
            setOpen(false);
            button.focus();
        }
    });
}