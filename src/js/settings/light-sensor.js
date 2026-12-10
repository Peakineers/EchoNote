// src/js/settings/light-sensor.js
// Sensor de luz ambiente, compartido por varias funciones (tema automático, contraste con sol,
// tono cálido de noche). El sensor se enciende al llegar el primer suscriptor y se apaga con el último.
//   - App de Android: plugin nativo LightSensor (ver LightSensorPlugin.java).
//   - Navegador: AmbientLightSensor (solo Chrome con el flag "Generic Sensor Extra Classes").

import { read, write } from './storage.js';

const KEY = 'echonotes-auto-theme'; // "1" = activado

const DARK_BELOW = 20;   // lux: por debajo, tema oscuro
const LIGHT_ABOVE = 60;  // lux: por encima, tema claro (entre medias no cambia nada)
const HOLD_MS = 3000;    // la luz debe mantenerse este tiempo antes de cambiar

const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.LightSensor : null;

export const lightSensorSupported = Boolean(native) || 'AmbientLightSensor' in window;
export const isAutoThemeOn = () => read(KEY) === '1';
export const setAutoThemeOn = (on) => write(KEY, on ? '1' : '0');

// ---------- Sensor compartido ----------
const listeners = new Set();
let stopWatching = null;
let starting = null;

const dispatch = (lux) => listeners.forEach((callback) => callback(lux));

async function watchNative(callback) {
    const handle = await native.addListener('lux', (e) => callback(e.lux));
    try {
        await native.start();
    } catch (err) {
        handle.remove();
        throw err;
    }
    return async () => {
        await native.stop().catch(() => {});
        handle.remove();
    };
}

async function watchWeb(callback) {
    const sensor = new AmbientLightSensor({ frequency: 1 });
    sensor.addEventListener('reading', () => callback(sensor.illuminance));
    return new Promise((resolve, reject) => {
        sensor.addEventListener('error', (e) => reject(e.error), { once: true });
        sensor.addEventListener('activate', () => resolve(() => sensor.stop()), { once: true });
        try { sensor.start(); } catch (err) { reject(err); }
    });
}

function ensureSensor() {
    if (stopWatching) return Promise.resolve(true);
    if (!starting) {
        starting = (native ? watchNative : watchWeb)(dispatch)
            .then((stop) => { stopWatching = stop; return true; })
            .catch((err) => { console.warn('Light sensor failed:', err); return false; })
            .finally(() => { starting = null; });
    }
    return starting;
}

async function releaseSensor() {
    await starting;
    if (listeners.size || !stopWatching) return; // otro suscriptor lo sigue usando
    const stop = stopWatching;
    stopWatching = null;
    await stop();
}

/**
 * Recibe los lux de cada lectura.
 * @returns {Promise<(() => void) | null>} función para dejar de escuchar, o null si no hay sensor
 */
export async function subscribeLux(callback) {
    if (!lightSensorSupported) return null;
    listeners.add(callback);
    if (!(await ensureSensor())) {
        listeners.delete(callback);
        return null;
    }
    return () => {
        listeners.delete(callback);
        releaseSensor();
    };
}

// ---------- Tema automático ----------
let unsubscribe = null;
let current = null;  // último tema aplicado ("light" | "dark")
let pending = null;  // tema que está esperando a mantenerse
let timer = null;

function onLux(lux, onTheme) {
    const want = lux < DARK_BELOW ? 'dark' : lux > LIGHT_ABOVE ? 'light' : null;
    if (!want || want === current) {
        clearTimeout(timer);
        pending = null;
        return;
    }
    if (want === pending) return;
    pending = want;
    clearTimeout(timer);
    // La primera lectura se aplica al momento; las siguientes, tras mantenerse
    timer = setTimeout(() => {
        current = want;
        pending = null;
        onTheme(want);
    }, current === null ? 0 : HOLD_MS);
}

/**
 * onTheme recibe "light" o "dark" cuando toca cambiar.
 * @returns {Promise<boolean>} false si el sensor no está disponible o se denegó
 */
export async function enableAutoTheme(onTheme) {
    await disableAutoTheme();
    const unsub = await subscribeLux((lux) => onLux(lux, onTheme));
    if (!unsub) return false;
    unsubscribe = unsub;
    return true;
}

export async function disableAutoTheme() {
    clearTimeout(timer);
    pending = null;
    current = null;
    const stop = unsubscribe;
    unsubscribe = null;
    stop?.();
}