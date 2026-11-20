// src/js/settings/index.js
// Popup de ajustes con Bootstrap (modal + nav-pills). Cada sección exporta
// { id, label, html(), init(root) }. Para añadir una: crear su archivo y añadirlo a PANELS.

const { Modal } = window.bootstrap; // viene de bootstrap.bundle.min.js (index.html)
import { themePanel } from './theme-panel.js';
import { fontPanel } from './font-panel.js';
import { ttsPanel } from './tts-panel.js';
import { languagePanel } from './language-panel.js';
import { aboutPanel } from './about-panel.js';

const PANELS = [themePanel, languagePanel,fontPanel, ttsPanel, aboutPanel];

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
                    aria-controls="settings-panel-${p.id}">${p.label}</button>`).join('')}
          </nav>

          <div class="settings-content">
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

    el.addEventListener('shown.bs.modal', () => button.setAttribute('aria-expanded', 'true'));
    el.addEventListener('hidden.bs.modal', () => {
        button.setAttribute('aria-expanded', 'false');
        resetPanels();
        button.focus();
    });
    // Al cambiar de sección se cancelan confirmaciones y desplegables abiertos
    el.addEventListener('show.bs.tab', resetPanels);
}