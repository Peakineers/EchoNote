// src/js/settings/nfc-panel.js
// Sección "NFC": etiquetas (escribir / leer la nota) e intercambio de notas con otro móvil.
// Reutiliza .btn-secondary y .settings-help de los otros paneles.

import { t } from '../i18n/index.js';
import { notesApi } from '../notes/notes.js';
import { nfcSupported, nfcState, writeTag, readTag, cancelNfc, errorMessage } from './nfc.js';
import { shareState, buildPayload, sendNote, receiveNote, cancelShare } from './share.js';

const SEND_TIMEOUT = 60000; // si nadie acerca el otro móvil, se deja de esperar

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

            <p class="settings-help px-2 mt-4 mb-1"><strong>Exchange notes with another phone</strong></p>
            <button type="button" class="btn btn-secondary w-100 text-start" data-send>Send the open note to another phone</button>
            <button type="button" class="btn btn-secondary w-100 text-start mt-2" data-receive>Receive a note from another phone</button>

            <button type="button" class="btn btn-secondary w-100 text-start mt-2" data-cancel hidden>Cancel</button>
            <p class="settings-help px-2 mt-3" role="status" aria-live="polite" data-status></p>
            <p class="settings-help px-2">A tag stores very little: the title and the text, without images or audio. If the note is on this phone, touching the tag opens the full original. Use NTAG215 or NTAG216 tags to fit more text.</p>
            <p class="settings-help px-2">To exchange a note, choose "Receive" on one phone and "Send" on the other, then put the backs of the phones together. Both need NFC on and the screen unlocked. Only the text travels, and the other phone gets a new copy.</p>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        const buttons = [...root.querySelectorAll('button[data-write], button[data-read], button[data-send], button[data-receive]')];
        const cancelBtn = root.querySelector('[data-cancel]');
        const status = root.querySelector('[data-status]');

        const cancelAll = () => { cancelNfc(); cancelShare(); };

        const setBusy = (on) => {
            buttons.forEach((b) => { b.disabled = on; });
            cancelBtn.hidden = !on;
        };

        async function run(action, { state = nfcState, hce = false, wait, timeout = 0 } = {}) {
            const s = await state();
            if (!s.available) { status.textContent = t('This device has no NFC'); return; }
            if (!s.enabled) { status.textContent = t('NFC is turned off. Turn it on in your phone settings.'); return; }
            if (hce && !s.hce) { status.textContent = t('This phone cannot send notes over NFC.'); return; }

            setBusy(true);
            status.textContent = t(wait || 'Hold the back of your phone against the tag…');
            const timer = timeout ? setTimeout(cancelAll, timeout) : null;
            try {
                await action();
            } catch (err) {
                status.textContent = err?.code === 'cancelled' ? '' : errorMessage(err);
            } finally {
                clearTimeout(timer);
                setBusy(false);
            }
        }

        // ----- Etiquetas -----
        root.querySelector('[data-write]').addEventListener('click', () => run(async () => {
            const note = notesApi.current();
            if (!note) throw { code: 'no_open' };
            const result = await writeTag(note);
            status.textContent = result.truncated
                ? t('Written, but the text was cut to fit the tag ({bytes} of {max} bytes). Use a bigger tag to fit more.',
                    { bytes: result.bytes, max: result.max })
                : t('Note written to the tag.');
        }));

        root.querySelector('[data-read]').addEventListener('click', () => run(async () => {
            const payload = await readTag();
            if (!payload) throw { code: 'no_note' };
            notesApi.openOrImport(payload);
            window.bootstrap.Modal.getInstance(root.closest('.modal'))?.hide(); // se cierra Ajustes para ver la nota
            status.textContent = '';
        }));

        // ----- Intercambio con otro móvil -----
        root.querySelector('[data-send]').addEventListener('click', () => run(async () => {
            const note = notesApi.current();
            if (!note) throw { code: 'no_open' };
            const { payload, truncated, kb } = buildPayload(note);
            await sendNote(payload); // se resuelve cuando el otro móvil ha leído la nota entera
            status.textContent = truncated
                ? t('Note sent, but the text was cut to fit ({kb} KB).', { kb })
                : t('Note sent.');
        }, {
            state: shareState,
            hce: true,
            wait: 'Now bring the other phone close, back to back…',
            timeout: SEND_TIMEOUT,
        }));

        root.querySelector('[data-receive]').addEventListener('click', () => run(async () => {
            const note = await receiveNote();
            notesApi.importNote(note);
            window.bootstrap.Modal.getInstance(root.closest('.modal'))?.hide();
            status.textContent = '';
        }, {
            state: shareState,
            wait: 'Now bring the other phone close, back to back…',
            timeout: SEND_TIMEOUT,
        }));

        cancelBtn.addEventListener('click', cancelAll);

        // Al cerrar Ajustes o cambiar de sección se deja de esperar
        return { reset: () => { cancelAll(); setBusy(false); } };
    },
};