// src/js/settings/lock.js
// Bloqueo de la app con huella, cara o PIN del móvil (plugin nativo Biometric, ver BiometricPlugin.java).
// Se bloquea al abrir la app y al volver tras GRACE_MS en segundo plano.
// OJO: es una barrera de pantalla; las notas siguen en localStorage sin cifrar.

import { t } from '../i18n/index.js';
import { read, write } from './storage.js';

export const LOCK_KEY = 'echonotes-app-lock'; // "1" = activado (también lo lee el script del <head>)
const GRACE_MS = 30000;

const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.Biometric : null;
export const lockSupported = Boolean(native);
export const isLockOn = () => read(LOCK_KEY) === '1';
const METHOD_KEY = 'echonotes-lock-method'; // "any" (huella o cara) | "strong" (solo huella)
export const getLockMethod = () => (read(METHOD_KEY) === 'strong' ? 'strong' : 'any');
export const setLockMethod = (method) => write(METHOD_KEY, method === 'strong' ? 'strong' : 'any');

export async function canAuthenticate(mode = getLockMethod()) {
    try {
        return Boolean((await native.isAvailable({ mode })).available);
    } catch {
        return false;
    }
}

export async function authenticate(mode = getLockMethod()) {
    try {
        await native.authenticate({ title: t('Unlock EchoNotes'), cancel: t('Cancel'), mode });
        return true;
    } catch (err) {
        console.warn('Authentication failed:', err);
        return false;
    }
}

let screen = null;
let locked = false;
let prompting = false;

function build() {
    screen = document.createElement('div');
    screen.className = 'lock-screen';
    screen.hidden = true;
    screen.dataset.i18nSkip = '';
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-label', t('EchoNotes is locked'));
    screen.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>
        </svg>
        <p class="lock-title"></p>
        <button type="button" class="lock-btn"></button>`;
    document.body.append(screen);
    screen.querySelector('.lock-btn').addEventListener('click', unlock);
}

async function unlock() {
    if (prompting) return;
    prompting = true;
    const ok = await authenticate();
    prompting = false;
    if (ok) {
        locked = false;
        screen.hidden = true;
        document.documentElement.removeAttribute('data-locked');
    }
}

function lock() {
    if (!screen) build();
    locked = true;
    screen.querySelector('.lock-title').textContent = t('EchoNotes is locked');
    screen.querySelector('.lock-btn').textContent = t('Unlock');
    screen.hidden = false;
    document.documentElement.setAttribute('data-locked', '');
    unlock();
}

export function initLock() {
    if (!lockSupported || !isLockOn()) {
        document.documentElement.removeAttribute('data-locked');
        return;
    }
    lock();

    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
        if (!isLockOn()) return;
        if (document.hidden) {
            if (!locked && !prompting) hiddenAt = Date.now();
        } else if (!locked && hiddenAt && Date.now() - hiddenAt > GRACE_MS) {
            lock();
        }
    });
}