// src/js/editor/handwriting.js
// Leer letra a mano desde una foto con un modelo de visión de IA y escribir el texto en la nota,
// en la posición del cursor. Dos servicios a elegir en Ajustes > Handwriting:
//   - Google Gemini (tiene nivel gratuito)
//   - Anthropic Claude (de pago)
//   - Local OCR (Tesseract en el dispositivo, sin clave; lee mal la letra a mano)
// OJO con la privacidad: a diferencia del resto de la app, aquí LA FOTO SE ENVÍA al servicio elegido.
// Hace falta una clave de API propia, que se guarda solo en este navegador (localStorage).

import { t } from '../i18n/index.js';
import { getProvider, getApiKey } from '../settings/handwriting-panel.js';
import { recognizeLocal } from './local-ocr.js';

const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_VERSION = '2023-06-01';
const CLAUDE_MODEL = 'claude-sonnet-5-5'; // para algo más barato y rápido: 'claude-haiku-5-5'
const CLAUDE_MAX_TOKENS = 4096;

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
// Se prueban en orden: si el primero está saturado (503) o sin cuota, se usa el siguiente
const GEMINI_MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash'];
const MAX_SIDE = 2000; // la foto se reduce a este lado máximo (px) antes de enviarla

const PROMPT =
    'Transcribe the handwritten text in this image exactly as written, in the language it is written in. ' +
    'Keep the original line breaks, accents and punctuation. ' +
    'Do not translate, correct, summarize, explain or add anything. ' +
    'If a word cannot be read, write [?]. ' +
    'If the image contains no handwritten text, reply only with NO_TEXT.';

// Reduce la foto y la convierte a JPEG en base64: más rápido de enviar y dentro de los límites de la API
async function prepareImage(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // el JPEG no tiene transparencia
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
}

// Error con el código HTTP, para que scan() muestre el aviso adecuado
async function apiError(response) {
    const error = new Error(`API error ${response.status}`);
    error.status = response.status;
    try {
        const body = await response.json();
        const message = body?.error?.message || '';
        error.detail = message;
        // Gemini responde 400 (no 401) cuando la clave no es válida
        error.keyInvalid = /api key/i.test(message);
    } catch { /* sin cuerpo legible */ }
    return error;
}

async function transcribeClaude(base64, key) {
    const response = await fetch(CLAUDE_URL, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'x-api-key': key,
            'anthropic-version': CLAUDE_VERSION,
            // Obligatorio para llamar a la API directamente desde el navegador
            'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
            model: CLAUDE_MODEL,
            max_tokens: CLAUDE_MAX_TOKENS,
            messages: [{
                role: 'user',
                content: [
                    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
                    { type: 'text', text: PROMPT },
                ],
            }],
        }),
    });
    if (!response.ok) throw await apiError(response);

    const data = await response.json();
    return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
}

// Modelos de Gemini que esta clave puede usar para generar texto a partir de imágenes.
// Los nombres de modelo cambian con el tiempo (un 404 suele ser "ese modelo ya no existe"),
// así que se consulta la lista real en vez de fiarse solo de GEMINI_MODELS.
const modelsCache = new Map();

async function usableGeminiModels(key) {
    if (modelsCache.has(key)) return modelsCache.get(key);

    const response = await fetch(`${GEMINI_URL}?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
    if (!response.ok) throw await apiError(response);
    const data = await response.json();

    const available = (data.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => m.name.replace(/^models\//, ''));

    // Primero los preferidos que existan; si ninguno existe, los "flash" de texto más nuevos
    let models = GEMINI_MODELS.filter((m) => available.includes(m));
    if (!models.length) {
        models = available
            .filter((n) => /flash/.test(n) && !/image|tts|live|audio|embed|lite|preview|exp/.test(n))
            .sort()
            .reverse()
            .slice(0, 3);
    }
    modelsCache.set(key, models);
    return models;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function geminiRequest(model, base64, key) {
    const response = await fetch(`${GEMINI_URL}/${model}:generateContent`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'x-goog-api-key': key,
        },
        body: JSON.stringify({
            contents: [{
                parts: [
                    { inline_data: { mime_type: 'image/jpeg', data: base64 } },
                    { text: PROMPT },
                ],
            }],
        }),
    });
    if (!response.ok) throw await apiError(response);

    const data = await response.json();
    const parts = data.candidates?.[0]?.content?.parts;
    if (!parts) {
        // Sin candidatos: el servicio bloqueó la imagen o no devolvió nada
        const error = new Error('Blocked by the service');
        error.blocked = true;
        throw error;
    }
    return parts.map((part) => part.text || '').join('\n');
}

// Gemini a veces responde 503 ("saturado"), sobre todo en el nivel gratuito y con modelos nuevos:
// se reintenta una vez y después se prueba con el modelo alternativo
async function transcribeGemini(base64, key) {
    let models = GEMINI_MODELS;
    try {
        const usable = await usableGeminiModels(key);
        if (usable.length) models = usable;
    } catch (err) {
        // Una clave mala o un fallo de red se avisan ya; otro error de la lista no impide intentarlo
        if (err.keyInvalid || !err.status || err.status === 401 || err.status === 403) throw err;
    }

    let lastError;
    for (const model of models) {
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                return await geminiRequest(model, base64, key);
            } catch (err) {
                lastError = err;
                // Reintentar no arregla una clave mala, una imagen bloqueada ni un fallo de red
                if (err.blocked || err.keyInvalid || !err.status || err.status === 401 || err.status === 403) throw err;
                if (err.status === 503 && attempt === 0) {
                    await sleep(1500);
                    continue;
                }
                break; // pasa al siguiente modelo
            }
        }
    }
    throw lastError;
}

const transcribe = (provider, base64, key) =>
    (provider === 'claude' ? transcribeClaude : transcribeGemini)(base64, key);

// Quita espacios sobrantes y deja como mucho una línea en blanco seguida
function cleanText(text) {
    return text
        .replace(/\r/g, '')
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.editor  el contenteditable (#main-text)
 * @param {HTMLElement} opts.button  botón "Scan handwriting"
 */
export function initHandwriting({ editor, button }) {
    let savedRange = null; // el cursor del editor, por si se pierde al elegir el archivo
    let busy = false;
    let hideTimer = null;

    document.addEventListener('selectionchange', () => {
        const sel = getSelection();
        if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
    });

    // ---------- Aviso de estado (reutiliza los estilos de .ocr-toast) ----------
    const toast = document.createElement('div');
    toast.className = 'ocr-toast';
    toast.hidden = true;
    toast.dataset.i18nSkip = ''; // los textos ya salen traducidos con t()
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.append(toast);

    function positionToast() {
        if (toast.hidden) return;
        const r = button.getBoundingClientRect();
        const w = toast.offsetWidth;
        const h = toast.offsetHeight;
        const top = r.top > innerHeight / 2 ? r.top - h - 10 : r.bottom + 10;
        const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, 8), Math.max(8, innerWidth - w - 8));
        toast.style.top = Math.max(8, top) + 'px';
        toast.style.left = left + 'px';
    }
    window.addEventListener('resize', positionToast);
    document.addEventListener('scroll', positionToast, true);

    function show(message, { sticky = false } = {}) {
        toast.textContent = message;
        toast.hidden = false;
        positionToast();
        clearTimeout(hideTimer);
        if (!sticky) hideTimer = setTimeout(() => { toast.hidden = true; }, 6000);
    }

    function setBusy(on) {
        busy = on;
        button.classList.toggle('ocr-busy', on);
        button.setAttribute('aria-busy', String(on));
    }

    // ---------- Escribir el texto en la nota ----------
    function insertText(text) {
        editor.focus();
        const sel = getSelection();
        sel.removeAllRanges();
        if (savedRange && editor.contains(savedRange.startContainer)) {
            sel.addRange(savedRange.cloneRange());
        } else {
            const end = document.createRange();
            end.selectNodeContents(editor);
            end.collapse(false); // sin cursor previo: al final de la nota
            sel.addRange(end);
        }
        // Línea a línea: así se conserva el deshacer (Ctrl+Z) y los saltos de línea de la foto
        text.split('\n').forEach((line, i) => {
            // @ts-ignore
            if (i) document.execCommand('insertParagraph');
            // @ts-ignore
            if (line) document.execCommand('insertText', false, line);
        });
    }

    // ---------- Leer ----------
    async function scan(file) {
        if (busy || !file.type.startsWith('image/')) return;

        const provider = getProvider();
        const local = provider === 'local'; // OCR en el dispositivo: sin clave y sin enviar la foto
        const key = getApiKey(provider);
        if (!local && !key) return show(t('Add your API key in Settings > Handwriting first'));

        setBusy(true);
        show(t(local ? 'Loading text recognition…' : 'Reading handwriting…'), { sticky: true });

        try {
            if (local) {
                // Tesseract trabaja mejor con la foto original que con la reducida
                const result = await recognizeLocal(file, (n) =>
                    show(t('Reading text… {n}%', { n }), { sticky: true }));
                const found = cleanText(result.text);
                if (!found) return show(t('No handwriting was found in the picture'));
                insertText(found);
                return show(result.confidence < 60
                    ? t('Text added, but the reading may be inaccurate. Please review it.')
                    : t('Text added to the note'));
            }

            let base64;
            try {
                base64 = await prepareImage(file);
            } catch {
                return show(t('Could not open the picture'));
            }

            const text = cleanText(await transcribe(provider, base64, key));
            if (!text || text === 'NO_TEXT') {
                show(t('No handwriting was found in the picture'));
            } else {
                insertText(text);
                show(t('Text added to the note'));
            }
        } catch (err) {
            console.warn('Handwriting recognition failed:', err);
            if (local) return show(t('Could not read the text (check your connection)'));
            if (err.blocked) {
                show(t('The AI service refused to read this picture.'));
            } else if (err.keyInvalid || err.status === 401 || err.status === 403) {
                show(t('The API key was rejected. Check it in Settings > Handwriting.'));
            } else if (err.status === 503) {
                show(t('The AI service is busy. Try again in a moment.'));
            } else if (err.status === 429) {
                show(t('Too many requests. Try again in a moment.'));
            } else if (err.status) {
                const reason = err.detail ? ` ${err.detail.slice(0, 140)}` : '';
                show(t('Could not read the handwriting ({n})', { n: err.status }) + reason);
            } else {
                show(t('Could not connect (check your connection)'));
            }
        } finally {
            setBusy(false);
        }
    }

    // ---------- Botón: selector de imagen ----------
    // Sin "capture": en el móvil el navegador ofrece elegir entre la cámara y la galería
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.hidden = true;
    document.body.append(picker);

    button.addEventListener('click', () => { if (!busy) picker.click(); });
    picker.addEventListener('change', () => {
        const file = picker.files?.[0];
        picker.value = '';
        if (file) scan(file);
    });

    return { scan };
}