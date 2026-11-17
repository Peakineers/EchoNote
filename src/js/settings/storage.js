// src/js/settings/storage.js
// Utilidades de almacenamiento compartidas por las secciones de ajustes.

export function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}

export function write(key, value) {
    try { localStorage.setItem(key, value); } catch { /* sin almacenamiento: dura solo la sesión */ }
}

export function parse(json, fallback) {
    try { return JSON.parse(json) ?? fallback; } catch { return fallback; }
}

export function newId() {
    return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}