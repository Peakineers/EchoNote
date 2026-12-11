// src/js/settings/nfc.js
// Guardar una nota en una etiqueta NFC y recuperarla al acercar el móvil (plugin nativo Nfc,
// ver NfcPlugin.java). La etiqueta guarda el id, el título y el texto plano (recortado si no cabe).
// Al leerla: si la nota existe en este móvil se abre la original; si no, se crea una nueva.

import { t } from '../i18n/index.js';
import { notesApi } from '../notes/notes.js';

const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.Nfc : null;
export const nfcSupported = Boolean(native);

export async function nfcState() {
    try {
        return await native.isAvailable();
    } catch {
        return { available: false, enabled: false };
    }
}

/** Valida lo que viene de la etiqueta: puede haberla escrito cualquiera. */
export function parsePayload(json) {
    try {
        const o = JSON.parse(json);
        if (!o || o.v !== 1) return null;
        const id = typeof o.i === 'string' && /^[\w-]{1,40}$/.test(o.i) ? o.i : '';
        return { id, title: String(o.t ?? '').slice(0, 60), text: String(o.x ?? '') };
    } catch {
        return null;
    }
}

export const writeTag = (note) => native.write({ id: note.id, title: note.title, text: note.text });

export async function readTag() {
    const { payload } = await native.read();
    return parsePayload(payload);
}

export const cancelNfc = () => native.cancel().catch(() => {});

const ERRORS = {
    no_nfc: 'This device has no NFC',
    disabled: 'NFC is turned off. Turn it on in your phone settings.',
    too_big: 'The tag is too small, even for the title. Use a bigger tag (NTAG215 or NTAG216).',
    read_only: 'This tag is locked and cannot be written.',
    unsupported: 'This tag cannot store notes.',
    no_note: 'This tag has no EchoNotes note.',
    tag_lost: 'The tag moved away too soon. Hold it steady and try again.',
    no_open: 'Open a note that is not locked first.',
    not_echonotes: 'The other phone is not sending a note. Ask them to choose "Send".',
};
export const errorMessage = (err) => t(ERRORS[err?.code] || 'Could not use the tag. Try again.');

// Etiquetas que abren la app (o que se acercan con la app abierta)
export function initNfc() {
    if (!native) return;
    native.addListener('tag', (event) => {
        const payload = parsePayload(event.payload);
        if (payload) notesApi.openOrImport(payload);
    });
}