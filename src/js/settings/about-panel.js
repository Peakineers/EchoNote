// src/js/settings/about-panel.js
// Sección "About": información de la app. Solo muestra texto, no guarda nada.
// Reutiliza .settings-help de popup.css; los estilos propios van en about-panel.css.

const VERSION = '1.0.0'; // cámbiala aquí cuando publiques una versión nueva

export const aboutPanel = {
    id: 'about',
    label: 'About',

    html() {
        return `
            <h2>About</h2>
            <p class="settings-about-name">Echo<span style="color: var(--accent-color);">Notes</span></p>
            <p class="settings-help">A note-taking app with text formatting, voice dictation and read aloud.</p>

            <dl class="settings-about-list">
                <dt>Version</dt>
                <dd>${VERSION}</dd>

                <dt>Dictation</dt>
                <dd>Uses your browser's speech recognition when available. Otherwise, a Whisper model runs locally on your device.</dd>

                <dt>Privacy</dt>
                <dd>Your settings are stored in this browser.</dd>
            </dl>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init() {
        // Sin comportamiento: es solo informativa
    },
};