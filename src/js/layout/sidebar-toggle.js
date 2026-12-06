// src/js/layout/sidebar-toggle.js
// Botón de hamburguesa: contrae la sidebar a una barra estrecha (solo quedan la hamburguesa
// y el botón de ajustes) y la vuelve a expandir. El estado se guarda en el navegador.

import { t, onLanguageChange } from '../i18n/index.js';

const STORAGE_KEY = 'echonotes-sidebar-collapsed';
const MOBILE = '(max-width: 640px)';

function read() {
    // En la vista móvil la lista ocupa toda la pantalla y no hay hamburguesa: nunca contraída
    if (matchMedia(MOBILE).matches) return false;
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === null) return matchMedia('(max-width: 768px)').matches;
        return saved === '1';
    } catch { return false; }
}

function write(collapsed) {
    try { localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0'); } catch { /* sin almacenamiento */ }
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button   el botón de hamburguesa (.btn-menu)
 * @param {HTMLElement} opts.sidebar  el <aside class="sidebar">
 */
export function initSidebarToggle({ button, sidebar }) {
    const root = document.documentElement;
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

    if (!sidebar.id) sidebar.id = 'sidebar';
    button.setAttribute('aria-controls', sidebar.id);
    button.dataset.i18nSkip = ''; // este botón gestiona sus propios textos: el traductor no lo toca

    const isCollapsed = () => root.dataset.sidebar === 'collapsed';

    // Texto del botón, tooltip y estado para lectores de pantalla
    function syncButton() {
        const collapsed = isCollapsed();
        const label = t(collapsed ? 'Expand sidebar' : 'Collapse sidebar');
        button.setAttribute('aria-expanded', String(!collapsed));
        button.setAttribute('aria-label', label);
        button.dataset.tooltip = label;
    }

    function setCollapsed(collapsed, { animate = true } = {}) {
        // La animación solo se activa al pulsar (no al arrastrar el borde ni al cargar)
        if (animate && !reduceMotion.matches) {
            document.body.classList.add('sidebar-animating');
            setTimeout(() => document.body.classList.remove('sidebar-animating'), 350);
        }
        if (collapsed) root.dataset.sidebar = 'collapsed';
        else delete root.dataset.sidebar;

        write(collapsed);
        syncButton();
        // sidebar-resize.js vuelve a medir el ancho mínimo cuando se expande
        document.dispatchEvent(new Event('sidebar-toggle'));
    }

    // El script del <head> ya pudo aplicar el estado guardado antes de pintar
    if (read()) {
    root.dataset.sidebar = 'collapsed';
    } else if (matchMedia(MOBILE).matches) {
        delete root.dataset.sidebar; // por si el script del <head> lo aplicó
    }

    // Si se gira el móvil o cambia el ancho, se recalcula
    matchMedia(MOBILE).addEventListener('change', (e) => {
        if (e.matches) {
            delete root.dataset.sidebar;
            document.dispatchEvent(new Event('sidebar-toggle'));
        }
    });
    syncButton();
    onLanguageChange(syncButton);

    button.addEventListener('click', () => setCollapsed(!isCollapsed()));
}