// src/js/settings/nfc-panel.js
// Sección "NFC": escribir la nota abierta en una etiqueta o leer una etiqueta.
// Reutiliza .btn-secondary y .settings-help de los otros paneles.

import { t } from '../i18n/index.js';
import { notesApi } from '../notes/notes.js';
import { nfcSupported, nfcState, writeTag, readTag, cancelNfc, errorMessage } from './nfc.js';

export const nfcPanel = {
    id: 'nfc',
    label: 'NFC',
    supported: nfcSupported, // fuera de la app de Android la sección no aparece

    html() {
        return `
            <h2>NFC</h2>
            <p class="settings-help">Save a note on an NFC tag and bring it back by touching the tag with your phone.</p>
            <button type="button" class="btn btn-secondary w-100 text-start" data-write>Write the open note to a tag</button>
            <button type="button" class="btn btn-secondary w-100 text-start mt-2" data-read>Read a note from a tag</button>
            <button type="button" class="btn btn-secondary w-100 text-start mt-2" data-cancel hidden>Cancel</button>
            <p class="settings-help px-2 mt-3" role="status" aria-live="polite" data-status></p>
            <p class="settings-help px-2">A tag stores very little: the title and the text, without images or audio. If the note is on this phone, touching the tag opens the full original. Use NTAG215 or NTAG216 tags to fit more text.</p>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const writeBtn = root.querySelector('[data-write]');
        const readBtn = root.querySelector('[data-read]');
        const cancelBtn = root.querySelector('[data-cancel]');
        const status = root.querySelector('[data-status]');

        const setBusy = (on) => {
            writeBtn.disabled = on;
            readBtn.disabled = on;
            cancelBtn.hidden = !on;
        };

        async function run(action) {
            const state = await nfcState();
            if (!state.available) { status.textContent = t('This device has no NFC'); return; }
            if (!state.enabled) { status.textContent = t('NFC is turned off. Turn it on in your phone settings.'); return; }

            setBusy(true);
            status.textContent = t('Hold the back of your phone against the tag…');
            try {
                await action();
            } catch (err) {
                if (err?.code !== 'cancelled') status.textContent = errorMessage(err);
                else status.textContent = '';
            } finally {
                setBusy(false);
            }
        }

        writeBtn.addEventListener('click', () => run(async () => {
            const note = notesApi.current();
            if (!note) throw new Error('No note');
            const result = await writeTag(note);
            status.textContent = result.truncated
                ? t('Written, but the text was cut to fit the tag ({bytes} of {max} bytes). Use a bigger tag to fit more.',
                    { bytes: result.bytes, max: result.max })
                : t('Note written to the tag.');
        }));

        readBtn.addEventListener('click', () => run(async () => {
            const payload = await readTag();
            if (!payload) throw { code: 'no_note' };
            notesApi.openOrImport(payload);
            // Se cierra Ajustes para ver la nota
            window.bootstrap.Modal.getInstance(root.closest('.modal'))?.hide();
            status.textContent = '';
        }));

        cancelBtn.addEventListener('click', () => cancelNfc());

        // Al cerrar Ajustes o cambiar de sección se deja de esperar la etiqueta
        return { reset: () => { cancelNfc(); setBusy(false); } };
    },
};