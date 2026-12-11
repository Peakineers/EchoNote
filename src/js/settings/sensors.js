// src/js/settings/sensors.js
// Funciones que reaccionan a los sensores / al tacto. Cada una se activa en Ajustes > Sensors.
//   - haptics: vibración corta al tocar botones (plugin @capacitor/haptics; navigator.vibrate en web)
//   - shake:   agitar el móvil deshace el último cambio (plugin nativo Shake o devicemotion)
//   - sun:     con mucha luz, más contraste y letra más gruesa (html[data-sun], ver sensors.css)
//   - night:   con muy poca luz, tono cálido y más tenue (html[data-night], ver sensors.css)
//   - lock:    bloqueo de la app con huella o cara (ver lock.js)

import { t } from '../i18n/index.js';
import { read, write } from './storage.js';
import { lightSensorSupported, subscribeLux } from './light-sensor.js';
import { lockSupported, canAuthenticate, authenticate, getLockMethod, setLockMethod } from './lock.js';

const root = document.documentElement;
const IS_NATIVE = Boolean(window.Capacitor?.isNativePlatform?.());
const nativeHaptics = IS_NATIVE ? window.Capacitor.Plugins?.Haptics : null;
const nativeShake = IS_NATIVE ? window.Capacitor.Plugins?.Shake : null;

// ---------- Ajustes finos (cámbialos si algo salta de más o de menos) ----------
const SUN_ON = 8000;         // lux: por encima, modo "sol"
const SUN_OFF = 4000;        // lux: por debajo, vuelve a lo normal
const NIGHT_ON = 5;          // lux: por debajo, modo "noche"
const NIGHT_OFF = 15;        // lux: por encima, vuelve a lo normal
const SHAKE_FORCE = 15;       // una sola sacudida que supere esta fuerza deshace
const SHAKE_HITS = 1;        // basta con un golpe
const SHAKE_WINDOW = 2500;
const SHAKE_GAP = 200;
const SHAKE_COOLDOWN = 1500; // tras deshacer, espera 1,5 s antes de volver a detectar
const DEBUG = false;         // true: avisos en pantalla con la fuerza de cada sacudida

export const FEATURES = {
    haptics: { key: 'echonotes-haptics', def: true },
    shake: { key: 'echonotes-shake-undo', def: false },
    sun: { key: 'echonotes-sun-contrast', def: false },
    night: { key: 'echonotes-night-warm', def: false },
    lock: { key: 'echonotes-app-lock', def: false },
};

export const hapticsSupported = IS_NATIVE || typeof navigator.vibrate === 'function';
export const shakeSupported = Boolean(nativeShake) || 'DeviceMotionEvent' in window;
export { lightSensorSupported, lockSupported, getLockMethod };

const flags = Object.fromEntries(Object.entries(FEATURES).map(([name, f]) => {
    const saved = read(f.key);
    return [name, saved === null ? f.def : saved === '1'];
}));
export const isOn = (name) => flags[name];

let editorEl = null;

// ---------- Aviso breve ----------
let toastEl = null;
let toastTimer = null;

function toast(message) {
    if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.className = 'notes-toast sensor-toast';
        toastEl.hidden = true;
        toastEl.dataset.i18nSkip = '';
        toastEl.setAttribute('role', 'status');
        toastEl.setAttribute('aria-live', 'polite');
        document.body.append(toastEl);
    }
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2000);
}

// ---------- Vibración ----------
/** @param {'light' | 'medium' | 'success'} kind */
export function haptic(kind = 'light') {
    if (!flags.haptics) return;
    const ms = kind === 'light' ? 15 : kind === 'medium' ? 35 : 60;
    try {
        if (nativeHaptics?.vibrate) {
            nativeHaptics.vibrate({ duration: ms }).catch(() => navigator.vibrate?.(ms));
        } else {
            navigator.vibrate?.(ms);
        }
    } catch { /* sin vibración: no pasa nada */ }
}

const TAPPABLE = 'button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], ' +
    '.note, input[type="radio"], input[type="checkbox"], label.settings-option';

let hapticsReady = false;

function initHaptics() {
    if (hapticsReady) return;
    hapticsReady = true;

    let lastDown = 0;
    const onTap = (e) => {
        if (!flags.haptics) return;
        if (e.pointerType === 'mouse') return; // en PC no hay vibración
        const target = e.target instanceof Element ? e.target.closest(TAPPABLE) : null;
        if (!target || target.matches(':disabled, [aria-disabled="true"]')) return;

        const now = performance.now();
        if (e.type === 'click') {
            // El click llega tras un pointerdown/touchstart del mismo toque: ya vibró
            if (now - lastDown < 800) return;
        } else {
            if (now - lastDown < 100) return; // pointerdown y touchstart del mismo toque
            lastDown = now;
        }
        haptic(target.classList.contains('confirming') ? 'medium' : 'light');
    };
    document.addEventListener('pointerdown', onTap, true);
    document.addEventListener('touchstart', onTap, { capture: true, passive: true });
    document.addEventListener('click', onTap, true);
}

// Se registra al cargar el módulo: no depende de que main.js llame a initSensors
initHaptics();

// ---------- Historial propio (el de execCommand no es fiable en Android) ----------
const HISTORY_MAX = 20;
let history = [];
let snapTimer = null;

function pushSnapshot() {
    if (!editorEl) return;
    const html = editorEl.innerHTML;
    if (html === history[history.length - 1]) return;
    history.push(html);
    if (history.length > HISTORY_MAX) history.shift();
}

/** Vacía el historial y parte del contenido actual (se llama al cambiar de nota). */
export function resetUndoHistory() {
    clearTimeout(snapTimer);
    history = editorEl ? [editorEl.innerHTML] : [];
}

// ---------- Agitar para deshacer ----------
let hits = [];
let lastShake = 0;
let gotData = false;
let lastDebug = 0;

function undoLast() {
    if (!editorEl) return;
    clearTimeout(snapTimer);
    pushSnapshot(); // incluye lo último escrito, aunque no se haya guardado aún
    let done = false;
    if (history.length >= 2) {
        history.pop();
        editorEl.innerHTML = history[history.length - 1];
        // Cursor al final y guardado de la nota
        editorEl.focus({ preventScroll: true });
        const range = document.createRange();
        range.selectNodeContents(editorEl);
        range.collapse(false);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        editorEl.dispatchEvent(new Event('input', { bubbles: true }));
        done = true;
    }
    haptic('success');
    toast(t(done ? 'Last change undone' : 'Nothing to undo'));
}

function onForce(force) {
    gotData = true;
    if (DEBUG && force > 2 && performance.now() - lastDebug > 150) {
        lastDebug = performance.now();
        toast(`Shake force: ${force.toFixed(1)} (needs ${SHAKE_FORCE})`);
    }
    if (force < SHAKE_FORCE) return;
    const now = performance.now();
    if (now - lastShake < SHAKE_COOLDOWN) return;
    if (hits.length && now - hits[hits.length - 1] < SHAKE_GAP) return; // la misma sacudida, medida varias veces
    hits = hits.filter((time) => now - time < SHAKE_WINDOW);
    hits.push(now);
    if (hits.length >= SHAKE_HITS) {
        hits = [];
        lastShake = now;
        undoLast();
    }
}

function onMotion(e) {
    const a = e.acceleration;
    if (a && a.x != null) return onForce(Math.hypot(a.x, a.y, a.z));
    const g = e.accelerationIncludingGravity;
    if (g && g.x != null) onForce(Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81));
}

async function startShake() {
    hits = [];
    gotData = false;

    // App de Android: sensor nativo (ShakePlugin.java)
    if (nativeShake) {
        const handle = await nativeShake.addListener('motion', (e) => onForce(e.force));
        try {
            await nativeShake.start();
        } catch (err) {
            console.warn('Shake sensor failed:', err);
            handle.remove();
            return null;
        }
        return () => {
            nativeShake.stop().catch(() => {});
            handle.remove();
        };
    }

    // Navegador: iOS pide permiso (hay que estar dentro de un gesto del usuario)
    // @ts-ignore
    if (typeof DeviceMotionEvent?.requestPermission === 'function') {
        try {
            // @ts-ignore
            if ((await DeviceMotionEvent.requestPermission()) !== 'granted') return null;
        } catch { return null; }
    }
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
}

// ---------- Efectos según la luz ----------
let fadeTimer = null;
function fadeColors() {
    root.classList.add('theme-fading'); // la transición de color ya existe (base.css)
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => root.classList.remove('theme-fading'), 1000);
}

// Pone un atributo en <html> cuando la luz cruza un umbral y se mantiene (con histéresis)
async function watchLevel({ attr, isOn: wantOn, isOff: wantOff, hold, fade = false }) {
    let state = false;
    let pending = null;
    let timer = null;
    const set = (on) => {
        if (fade) fadeColors();
        root.toggleAttribute(attr, on);
    };

    const unsub = await subscribeLux((lux) => {
        const want = !state && wantOn(lux) ? true : state && wantOff(lux) ? false : null;
        if (want === null) {
            clearTimeout(timer);
            pending = null;
            return;
        }
        if (want === pending) return;
        pending = want;
        clearTimeout(timer);
        timer = setTimeout(() => { state = want; pending = null; set(want); }, hold);
    });
    if (!unsub) return null;
    return () => {
        clearTimeout(timer);
        unsub();
        if (state) set(false);
    };
}

// ---------- Activar y desactivar ----------
const START = {
    haptics: async () => () => {}, // el oyente de toques es global y mira flags.haptics
    shake: startShake,
    sun: () => watchLevel({
        attr: 'data-sun', isOn: (lux) => lux >= SUN_ON, isOff: (lux) => lux < SUN_OFF, hold: 2000, fade: true,
    }),
    night: () => watchLevel({
        attr: 'data-night', isOn: (lux) => lux < NIGHT_ON, isOff: (lux) => lux > NIGHT_OFF, hold: 3000,
    }),
    lock: async () => () => {}, // lo gestiona lock.js
};

const stoppers = {};

async function activate(name) {
    stoppers[name]?.();
    stoppers[name] = null;
    const stop = await START[name]();
    stoppers[name] = stop;
    return Boolean(stop);
}

/** Activa o desactiva una función y guarda la elección. @returns {Promise<boolean>} si queda activada */
export async function setFeature(name, on) {
    let ok = false;

    if (name === 'lock') {
        // Para activarlo o desactivarlo hay que autenticarse
        if (on) ok = (await canAuthenticate()) && (await authenticate());
        else ok = !(await authenticate()); // si falla, el bloqueo sigue activo
        flags.lock = on ? ok : !ok;
        write(FEATURES.lock.key, flags.lock ? '1' : '0');
        return flags.lock;
    }

    if (on) {
        ok = await activate(name);
    } else {
        stoppers[name]?.();
        stoppers[name] = null;
    }
    flags[name] = on && ok;
    write(FEATURES[name].key, flags[name] ? '1' : '0');
    return flags[name];
}

/** @param {{ editor: HTMLElement }} opts */
export function initSensors({ editor }) {
    editorEl = editor;
    initHaptics();
    resetUndoHistory();
    // Una copia 0,6 s después de dejar de escribir: cada sacudida deshace un "bloque" de escritura
    editor.addEventListener('input', () => {
        clearTimeout(snapTimer);
        snapTimer = setTimeout(pushSnapshot, 600);
    });

    for (const name of Object.keys(FEATURES)) {
        if (!flags[name] || name === 'lock') continue;
        activate(name)
            .then((ok) => { if (!ok) flags[name] = false; }) // no se guarda: se vuelve a intentar al abrir
            .catch(() => { flags[name] = false; })
            .finally(() => document.dispatchEvent(new Event('sensors-change')));
    }
}

/** Cambia el método de desbloqueo; solo se aplica si funciona con el método nuevo. */
export async function changeLockMethod(method) {
    if (!(await canAuthenticate(method))) return false;
    if (!(await authenticate(method))) return false;
    setLockMethod(method);
    return true;
}