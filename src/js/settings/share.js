// src/js/settings/share.js
// Intercambiar una nota con otro móvil acercándolos (NFC con emulación de tarjeta, HCE).
// Plugin nativo NoteShare (ver NoteSharePlugin.java y NoteApduService.java).
// Solo viaja texto: título y contenido, hasta MAX_BYTES.

import { parsePayload } from './nfc.js';

const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.NoteShare : null;
export const shareSupported = Boolean(native);

const MAX_BYTES = 30000;
const encoder = new TextEncoder();

export async function shareState() {
    try {
        return await native.isAvailable();
    } catch {
        return { available: false, enabled: false, hce: false };
    }
}

/** Prepara el texto de la nota; si no cabe, se recorta. */
export function buildPayload(note) {
    let text = note.text;
    let truncated = false;
    const make = () => JSON.stringify({ v: 1, i: note.id, t: note.title.slice(0, 60), x: text });
    let json = make();
    while (encoder.encode(json).length > MAX_BYTES) {
        truncated = true;
        text = text.slice(0, Math.floor(text.length * 0.9));
        json = make();
    }
    return { payload: json, truncated, kb: Math.round(encoder.encode(json).length / 1024) };
}

export const sendNote = (payload) => native.send({ payload });

export async function receiveNote() {
    const { payload } = await native.receive();
    const note = parsePayload(payload);
    if (!note) throw { code: 'not_echonotes' };
    return note;
}

export const cancelShare = () => native.cancel().catch(() => {});