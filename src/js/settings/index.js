// src/js/settings/index.js
// Popup de ajustes con Bootstrap (modal + nav-pills). Cada sección exporta
// { id, label, html(), init(root) }. Para añadir una: crear su archivo y añadirlo a PANELS.
//
// En escritorio: columna de secciones a la izquierda y opciones a la derecha.
// En móvil (ver mobile.css): primero solo la lista de secciones; al tocar una se abren sus
// opciones con una flecha para volver. Eso lo controla la clase .is-detail de .settings-body.

const { Modal } = window.bootstrap; // viene de bootstrap.bundle.min.js (index.html)
import { themePanel } from './theme-panel.js';
import { fontPanel } from './font-panel.js';
import { ttsPanel } from './tts-panel.js';
import { languagePanel } from './language-panel.js';
import { aboutPanel } from './about-panel.js';
import { handwritingPanel } from './handwriting-panel.js';
import { sensorsPanel } from './sensors-panel.js';
import { nfcPanel } from './nfc-panel.js';
const PANELS = [themePanel, languagePanel, fontPanel, ttsPanel, handwritingPanel, sensorsPanel, nfcPanel, aboutPanel];

const MOBILE = '(max-width: 640px)'; // el mismo breakpoint que popup.css y mobile.css

// Iconos de cada sección (solo se ven en la lista móvil; en escritorio están ocultos).
// Una sección nueva sin icono simplemente no muestra ninguno.
const svg = (inner, cls) => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

const CHEVRON = svg('<path d="m9 18 6-6-6-6"/>', 'settings-nav-chevron');

const ICONS = {
    theme: '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/>',
    language: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
        sensors: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
    font: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
    tts: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    handwriting: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
        nfc: '<path d="M6 8.32a7.43 7.43 0 0 1 0 7.36"/><path d="M9.46 6.21a11.76 11.76 0 0 1 0 11.58"/><path d="M12.91 4.1a15.91 15.91 0 0 1 .01 15.8"/><path d="M16.37 2a20.16 20.16 0 0 1 0 20"/>',
    about: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
};
const icon = (id) => (ICONS[id] ? svg(ICONS[id], 'settings-nav-icon') : '');

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button  botón que abre el menú (#settings-btn)
 */
export function initSettings({ button }) {
    const panels = PANELS.filter((p) => p.supported !== false);

    const el = document.createElement('div');
    el.className = 'modal fade';
    el.tabIndex = -1;
    el.setAttribute('aria-label', 'Settings');
    el.innerHTML = `
    <div class="modal-dialog modal-dialog-centered settings-dialog">
      <div class="modal-content settings-menu">
        <div class="modal-body settings-body p-0">

          <nav class="nav nav-pills flex-column settings-nav" role="tablist"
               aria-orientation="vertical" aria-label="Settings sections">
            <p class="settings-nav-title">Settings</p>
            ${panels.map((p, i) => `
            <button type="button" role="tab" class="nav-link text-start${i === 0 ? ' active' : ''}"
                    id="settings-tab-${p.id}" data-bs-toggle="pill"
                    data-bs-target="#settings-panel-${p.id}"
                    aria-controls="settings-panel-${p.id}">${CHEVRON}<span class="settings-nav-label">${p.label}</span>${icon(p.id)}</button>`).join('')}
          </nav>

          <div class="settings-content">
            <!-- Solo se ve en móvil, dentro de una sección: vuelve a la lista -->
            <button type="button" class="settings-back" aria-label="Back to settings">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                   stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6"/>
              </svg>
            </button>
            <button type="button" class="btn-close settings-close" data-bs-dismiss="modal"
                    aria-label="Close settings"></button>
            <div class="tab-content">
              ${panels.map((p, i) => `
              <section class="tab-pane fade settings-panel${i === 0 ? ' show active' : ''}"
                       role="tabpanel" id="settings-panel-${p.id}"
                       aria-labelledby="settings-tab-${p.id}">
                ${p.html()}
              </section>`).join('')}
            </div>
          </div>

        </div>
      </div>
    </div>`;
    document.body.append(el);

    // Cada sección se inicia con su <section>. El tema guardado se aplica aquí, al arrancar
    const hooks = panels.map((p) => p.init(el.querySelector(`#settings-panel-${p.id}`)));
    const resetPanels = () => hooks.forEach((h) => h?.reset?.());

    const modal = new Modal(el);

    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => modal.toggle());

    // ---------- Móvil: lista de secciones -> opciones de la sección ----------
    const isMobile = matchMedia(MOBILE);
    const body = el.querySelector('.settings-body');
    const nav = el.querySelector('.settings-nav');
    const backBtn = el.querySelector('.settings-back');

    const showList = () => body.classList.remove('is-detail');

    // Se escucha el clic (no show.bs.tab): tocar la sección que ya estaba activa no lanza ese evento
    nav.addEventListener('click', (e) => {
        if (!isMobile.matches || !(e.target instanceof Element) || !e.target.closest('.nav-link')) return;
        body.classList.add('is-detail');
        backBtn.focus({ preventScroll: true });
    });

    backBtn.addEventListener('click', () => {
        showList();
        resetPanels(); // cancela confirmaciones y editores abiertos
        nav.querySelector('.nav-link.active')?.focus({ preventScroll: true });
    });

    el.addEventListener('show.bs.modal', showList); // siempre se abre en la lista

    el.addEventListener('shown.bs.modal', () => button.setAttribute('aria-expanded', 'true'));
    el.addEventListener('hidden.bs.modal', () => {
        button.setAttribute('aria-expanded', 'false');
        resetPanels();
        button.focus();
    });
    // Al cambiar de sección se cancelan confirmaciones y desplegables abiertos
    el.addEventListener('show.bs.tab', resetPanels);
}