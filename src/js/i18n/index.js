// src/js/i18n/index.js
// Idioma de la interfaz. El inglés es el idioma base: los textos del código son las "claves"
// y cada idioma solo aporta un diccionario { "texto en inglés": "traducción" }.
// Para añadir un idioma: crear locales/xx.js y añadirlo a LANGUAGES.

import de from './locales/de.js';
import es from './locales/es.js';
import fr from './locales/fr.js';
import it from './locales/it.js';
import pl from './locales/pl.js';

const STORAGE_KEY = 'echonotes-language'; // "system" o un código de LANGUAGES

export const LANGUAGES = {
    en: { name: 'English', dict: {} },
    de: { name: 'Deutsch', dict: de },
    es: { name: 'Español', dict: es },
    fr: { name: 'Français', dict: fr },
    it: { name: 'Italiano', dict: it },
    pl: { name: 'Polski', dict: pl },
};

const ATTRS = ['aria-label', 'data-tooltip', 'placeholder', 'title'];
const listeners = new Set();

// Traducción -> clave en inglés. Permite re-traducir un texto que ya estaba traducido
// sin tener que guardar el original (así también sirve para textos creados por JS).
const reverse = new Map();
for (const { dict } of Object.values(LANGUAGES)) {
    for (const [key, value] of Object.entries(dict)) reverse.set(value, key);
}

// ---------- Preferencia e idioma activo ----------
function readPreference() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        return saved && LANGUAGES[saved] ? saved : 'system';
    } catch {
        return 'system';
    }
}

function resolve(pref) {
    if (pref !== 'system' && LANGUAGES[pref]) return pref;
    const base = (navigator.language || 'en').split('-')[0].toLowerCase();
    return LANGUAGES[base] ? base : 'en';
}

let preference = readPreference();
let language = resolve(preference);

export const getPreference = () => preference;
export const getLanguage = () => language;

// ---------- API de traducción ----------
// t('Downloading… {n}%', { n: 40 })
export function t(key, vars = {}) {
    const text = LANGUAGES[language].dict[key] ?? key;
    return text.replace(/\{(\w+)\}/g, (match, name) => vars[name] ?? match);
}

function translate(text) {
    const key = reverse.get(text) ?? text;
    return LANGUAGES[language].dict[key] ?? key;
}

export function onLanguageChange(callback) {
    listeners.add(callback);
    return () => listeners.delete(callback);
}

// ---------- Traducir el DOM ----------
const EDITABLE = '[contenteditable="true"]';

function translateText(node) {
    const parent = node.parentElement;
    // Lo que escribe el usuario (notas, título) nunca se traduce
    if (!parent || parent.closest(`${EDITABLE}, script, style, [data-i18n-skip]`)) return;
    const raw = node.nodeValue;
    const text = raw.trim();
    if (!text) return;
    const out = translate(text);
    if (out !== text) node.nodeValue = raw.replace(text, () => out);
}

function translateAttrs(el) {
    if (el.closest('[data-i18n-skip]') || el.parentElement?.closest(EDITABLE)) return;
    for (const attr of ATTRS) {
        const value = el.getAttribute(attr);
        if (!value) continue;
        const out = translate(value);
        if (out !== value) el.setAttribute(attr, out);
    }
}

function translateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) return translateText(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    translateAttrs(root);
    root.querySelectorAll('*').forEach(translateAttrs);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) translateText(node);
}

// ---------- Cambiar de idioma ----------
export function setLanguage(pref) {
    preference = pref === 'system' || LANGUAGES[pref] ? pref : 'system';
    try { localStorage.setItem(STORAGE_KEY, preference); } catch { /* dura solo la sesión */ }
    language = resolve(preference);
    document.documentElement.lang = language;
    translateTree(document.body);
    listeners.forEach((callback) => callback(language));
}

export function initI18n() {
    document.documentElement.lang = language;
    translateTree(document.body);

    // Lo que JS añada después (listas de temas, de voces...) se traduce al aparecer
    new MutationObserver((records) => {
        for (const record of records) {
            if (record.target.closest?.(EDITABLE)) continue; // escribir en la nota no se toca
            record.addedNodes.forEach(translateTree);
        }
    }).observe(document.body, { childList: true, subtree: true });
}