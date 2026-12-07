// src/js/settings/sensors.js
// Funciones que reaccionan a los sensores / al tacto. Cada una se activa en Ajustes > Sensors.
//   - haptics: vibración corta al pulsar botones (plugin @capacitor/haptics; navigator.vibrate en web)
//   - shake:   agitar el móvil mientras se escribe deshace el último cambio (acelerómetro)
//   - sun:     con mucha luz, más contraste y letra más gruesa (html[data-sun], ver sensors.css)
//   - night:   con muy poca luz, tono cálido y más tenue (html[data-night], ver sensors.css)

import { t } from '../i18n/index.js';
import { read, write } from './storage.js';
import { lightSensorSupported, subscribeLux } from './light-sensor.js';

const root = document.documentElement;
const IS_NATIVE = Boolean(window.Capacitor?.isNativePlatform?.());
const nativeHaptics = IS_NATIVE ? window.Capacitor.Plugins?.Haptics : null;

// ---------- Ajustes finos (cámbialos si algo salta de más o de menos) ----------
const SUN_ON = 8000;      // lux: por encima, modo "sol"
const SUN_OFF = 4000;     // lux: por debajo, vuelve a lo normal
const NIGHT_ON = 5;       // lux: por debajo, modo "noche"
const NIGHT_OFF = 15;     // lux: por encima, vuelve a lo normal
const SHAKE_FORCE = 15;   // m/s² (sin contar la gravedad) para que cuente como sacudida
const SHAKE_HITS = 3;     // sacudidas seguidas necesarias...
const SHAKE_WINDOW = 1000;// ...dentro de este tiempo (ms)
const SHAKE_GAP = 120;    // separación mínima entre dos sacudidas (ms)
const SHAKE_COOLDOWN = 1500;

export const FEATURES = {
    haptics: { key: 'echonotes-haptics', def: true },
    shake: { key: 'echonotes-shake-undo', def: false },
    sun: { key: 'echonotes-sun-contrast', def: false },
    night: { key: 'echonotes-night-warm', def: false },
};

export const hapticsSupported = Boolean(nativeHaptics) || typeof navigator.vibrate === 'function';
export const shakeSupported = 'DeviceMotionEvent' in window && (IS_NATIVE || matchMedia('(pointer: coarse)').matches);
export { lightSensorSupported };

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
let lastBuzz = 0;

/** @param {'light' | 'medium' | 'success'} kind */
export function haptic(kind = 'light') {
    if (!flags.haptics) return;
    const now = performance.now();
    if (now - lastBuzz < 40) return; // un clic en una etiqueta lanza otro en su casilla: solo vibra una vez
    lastBuzz = now;
    try {
        if (nativeHaptics) {
            const call = kind === 'success'
                ? nativeHaptics.notification({ type: 'SUCCESS' })
                : nativeHaptics.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' });
            call?.catch?.(() => {});
        } else {
            navigator.vibrate?.(kind === 'light' ? 10 : kind === 'medium' ? 25 : [15, 40, 15]);
        }
    } catch { /* sin vibración: no pasa nada */ }
}

const TAPPABLE = 'button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], ' +
    '.note, input[type="radio"], input[type="checkbox"], label.settings-option';

function initHaptics() {
    // En captura: así también vibra cuando otro código detiene la propagación del clic
    document.addEventListener('click', (e) => {
        if (!flags.haptics) return;
        const target = e.target instanceof Element ? e.target.closest(TAPPABLE) : null;
        if (!target || target.matches(':disabled, [aria-disabled="true"]')) return;
        haptic(target.classList.contains('confirming') ? 'medium' : 'light');
    }, true);
}

// ---------- Agitar para deshacer ----------
let hits = [];
let lastShake = 0;

function undoLast() {
    // Solo si se está escribiendo (el editor tiene el foco): no se abre el teclado por sorpresa
    if (!editorEl || !editorEl.contains(document.activeElement)) return;
    let done = false;
    try {
        // @ts-ignore
        done = document.queryCommandEnabled('undo') && document.execCommand('undo');
    } catch { /* sin deshacer disponible */ }
    if (done) {
        haptic('success');
        toast(t('Last change undone'));
    }
}

function onMotion(e) {
    let force;
    const a = e.acceleration;
    if (a && a.x != null) {
        force = Math.hypot(a.x, a.y, a.z);
    } else {
        const g = e.accelerationIncludingGravity;
        if (!g || g.x == null) return;
        force = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81);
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

async function startShake() {
    // iOS pide permiso (hay que estar dentro de un gesto del usuario)
    // @ts-ignore
    if (typeof DeviceMotionEvent?.requestPermission === 'function') {
        try {
            // @ts-ignore
            if ((await DeviceMotionEvent.requestPermission()) !== 'granted') return null;
        } catch { return null; }
    }
    hits = [];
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
    haptics: async () => () => {}, // el oyente de clics es global y mira flags.haptics
    shake: startShake,
    sun: () => watchLevel({
        attr: 'data-sun', isOn: (lux) => lux >= SUN_ON, isOff: (lux) => lux < SUN_OFF, hold: 2000, fade: true,
    }),
    night: () => watchLevel({
        attr: 'data-night', isOn: (lux) => lux < NIGHT_ON, isOff: (lux) => lux > NIGHT_OFF, hold: 3000,
    }),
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
    for (const name of Object.keys(FEATURES)) {
        if (!flags[name]) continue;
        activate(name)
            .then((ok) => { if (!ok) flags[name] = false; }) // no se guarda: se vuelve a intentar al abrir
            .catch(() => { flags[name] = false; })
            .finally(() => document.dispatchEvent(new Event('sensors-change')));
    }
}