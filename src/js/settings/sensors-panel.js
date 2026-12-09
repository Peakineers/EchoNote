// src/js/settings/sensors-panel.js
// Sección "Sensors": activar o desactivar las funciones de sensors.js.
// Reutiliza .settings-option y .settings-help de los otros paneles.

import {
    isOn, setFeature, shakeSupported, lightSensorSupported, lockSupported,
} from './sensors.js';

// [id, texto, ayuda, ¿disponible?]
const ROWS = [
    ['shake', 'Shake to undo', 'Shake the phone while writing to undo the last change.', shakeSupported],
    ['sun', 'High contrast in bright light', 'In direct sunlight the text gets bolder and the contrast higher.', lightSensorSupported],
    ['night', 'Warm colors in the dark', 'With very little light the screen turns warmer and dimmer.', lightSensorSupported],
        ['lock', 'Lock the app with fingerprint or face', 'Asks for your fingerprint, face or phone PIN when you open the app or come back after 30 seconds.', lockSupported],
];

export const sensorsPanel = {
    id: 'sensors',
    label: 'Sensors',

    html() {
        return `
            <h2>Sensors</h2>
            <p class="settings-help">Options that react to your device's sensors.</p>
            ${ROWS.map(([name, label, help]) => `
            <label class="form-check settings-option d-flex align-items-center gap-2 mb-1 ps-2">
                <input class="form-check-input m-0 float-none flex-shrink-0" type="checkbox" data-feature="${name}">
                <span>${label}</span>
            </label>
            <p class="settings-help px-2" data-help="${name}">${help}</p>`).join('')}`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const rows = ROWS.map(([name, , help, available]) => ({
            name,
            help,
            available,
            box: root.querySelector(`[data-feature="${name}"]`),
            note: root.querySelector(`[data-help="${name}"]`),
        })).filter((row) => row.box && row.note);

        function sync() {
            for (const row of rows) {
                row.box.disabled = !row.available;
                row.box.checked = row.available && isOn(row.name);
                row.note.textContent = row.available ? row.help : 'Not available on this device';
            }
        }

        // Las funciones con sensor se activan al arrancar: si alguna falla, la casilla se apaga
        document.addEventListener('sensors-change', sync);
        sync();

        root.addEventListener('change', async (e) => {
            const box = e.target;
            if (!(box instanceof HTMLInputElement) || !box.dataset.feature) return;
            const row = rows.find((r) => r.name === box.dataset.feature);
            if (!row) return;

            const wanted = box.checked;
            box.disabled = true;
            const ok = await setFeature(row.name, wanted);
            box.disabled = !row.available;
            box.checked = ok;
            row.note.textContent = wanted && !ok ? 'Could not start this sensor' : row.help;
            if (ok && row.name === 'haptics') haptic('medium'); // para notar que funciona
        });
    },
};