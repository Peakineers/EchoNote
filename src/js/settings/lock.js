// src/js/settings/lock.js
// Autenticación con huella, cara o PIN del móvil (plugin nativo Biometric, ver BiometricPlugin.java).
// La usa notes.js para bloquear notas individuales.

import { t } from '../i18n/index.js';
import { read, write } from './storage.js';

const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.Biometric : null;
export const lockSupported = Boolean(native);

const METHOD_KEY = 'echonotes-lock-method'; // "any" (huella o cara) | "strong" (solo huella)
export const getLockMethod = () => (read(METHOD_KEY) === 'strong' ? 'strong' : 'any');
export const setLockMethod = (method) => write(METHOD_KEY, method === 'strong' ? 'strong' : 'any');

export async function canAuthenticate(mode = getLockMethod()) {
    if (!native) return false;
    try {
        return Boolean((await native.isAvailable({ mode })).available);
    } catch {
        return false;
    }
}

export async function authenticate(mode = getLockMethod()) {
    if (!native) return false;
    try {
        await native.authenticate({ title: t('Unlock note'), cancel: t('Cancel'), mode });
        return true;
    } catch (err) {
        console.warn('Authentication failed:', err);
        return false;
    }
}