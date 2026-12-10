// src/js/layout/mobile.js
// Versión móvil: dos pantallas (lista de notas y editor) y la barra de formato plegable.
// Los estilos están en css/layout/mobile.css y solo actúan bajo el breakpoint de abajo
// (el mismo que usa popup.css). html[data-view="note"] muestra el editor; sin él, la lista.
import { stopSpeaking } from '../voice/tts.js';

const MOBILE = '(max-width: 640px)';

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.sidebar   el <aside class="sidebar">
 * @param {HTMLElement} opts.backBtn   flecha de la nota para volver a la lista (.btn-back)
 * @param {HTMLElement} opts.toolbar   la barra de formato (.main-toolbar)
 * @param {HTMLElement} opts.moreBtn   botón ⋮ que despliega la segunda fila de la barra
 */
export function initMobile({ sidebar, backBtn, toolbar, moreBtn }) {
    const root = document.documentElement;
    const isMobile = matchMedia(MOBILE);
    let opener = null; // lo que abrió la nota: al volver se le devuelve el foco

    // Si se recarga estando en una nota, el estado del historial sobra
    if (history.state?.view === 'note') history.replaceState(null, '');

    let navTimer = null;

    function setView(view) {
        // Dirección de la transición; se quita sola al terminar la animación
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
            root.dataset.nav = view === 'note' ? 'forward' : 'back';
            clearTimeout(navTimer);
            navTimer = setTimeout(() => delete root.dataset.nav, 300);
        }
        if (view === 'note') root.dataset.view = 'note';
        else delete root.dataset.view;
    }
    function openNote(trigger) {
        if (!isMobile.matches) return;
        opener = trigger;
        setView('note');
        // El gesto/botón "atrás" del móvil vuelve a la lista en vez de salir de la app
        history.pushState({ view: 'note' }, '');
        scrollTo(0, 0);
        // El foco va a la flecha, no al editor: así no salta el teclado al abrir la nota
        backBtn.focus({ preventScroll: true });
    }

    function closeNote() {
        stopSpeaking();
        setView('list');
        opener?.focus({ preventScroll: true });
    }

    // Tocar una nota (o "Añadir nota") abre el editor
    sidebar.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target : null;
        const trigger = target?.closest('.note, #add-note-btn');
        if (trigger) openNote(trigger);
    });

    backBtn.addEventListener('click', () => {
        if (history.state?.view === 'note') history.back();
        else closeNote();
    });

    window.addEventListener('popstate', (e) => {
        if (e.state?.view === 'note') setView('note');
        else closeNote();
    });

    // Segunda fila de la barra (fuente, tamaño, resaltado, listas, imagen, lectura)
    moreBtn.addEventListener('click', () => {
        const open = toolbar.classList.toggle('is-expanded');
        moreBtn.setAttribute('aria-expanded', String(open));
    });

    // El teclado en pantalla no encoge la ventana en todos los móviles: se mide el hueco
    // que deja y la barra de formato sube justo encima (variable --keyboard-inset).
    const vv = window.visualViewport;
    if (vv) {
        const syncKeyboard = () => {
            const inset = isMobile.matches
                ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))
                : 0;
            root.style.setProperty('--keyboard-inset', inset + 'px');
        };
        vv.addEventListener('resize', syncKeyboard);
        vv.addEventListener('scroll', syncKeyboard);
        isMobile.addEventListener('change', syncKeyboard);
        syncKeyboard();
    }
}