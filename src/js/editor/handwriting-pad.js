// src/js/editor/handwriting-pad.js
// Lienzo para escribir a mano (dedo, lápiz o ratón). Al terminar, recorta el dibujo, lo convierte
// en una imagen y se la pasa a onSubmit (el lector de handwriting.js), que la transcribe a texto.

import { t } from '../i18n/index.js';

const INK = '#111111';
const LINE_WIDTH = 3.5;
const CROP_PADDING = 24; // margen alrededor de lo escrito, en px

const svg = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const UNDO = svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>');
const TRASH = svg('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>' +
    '<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>');
const CLOSE = svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button                  botón "Write by hand" de la barra
 * @param {(file: File) => void} opts.onSubmit       recibe la imagen para transcribirla
 */
export function initHandwritingPad({ button, onSubmit }) {
    let strokes = [];      // cada trazo es un array de {x, y} en px de la pantalla
    let current = null;
    let penSeen = false;   // con un lápiz, se ignoran los dedos (la palma de la mano)
    let dpr = 1;
    let width = 0;
    let height = 0;

    // ---------- Estructura ----------
    const overlay = document.createElement('div');
    overlay.className = 'hw-pad';
    overlay.hidden = true;
    overlay.dataset.i18nSkip = ''; // los textos ya salen traducidos con t()
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', t('Write by hand'));
    overlay.innerHTML = `
        <div class="hw-sheet">
            <div class="hw-bar">
                <button type="button" class="hw-icon" data-act="close">${CLOSE}</button>
                <span class="hw-hint"></span>
                <button type="button" class="hw-icon" data-act="undo">${UNDO}</button>
                <button type="button" class="hw-icon" data-act="clear">${TRASH}</button>
                <button type="button" class="hw-submit" data-act="submit"></button>
            </div>
            <div class="hw-area"><canvas class="hw-canvas"></canvas></div>
        </div>`;
    document.body.append(overlay);

    const canvas = overlay.querySelector('canvas');
    const area = overlay.querySelector('.hw-area');
    const ctx = canvas.getContext('2d');
    const undoBtn = overlay.querySelector('[data-act="undo"]');
    const clearBtn = overlay.querySelector('[data-act="clear"]');
    const submitBtn = overlay.querySelector('[data-act="submit"]');
    const hint = overlay.querySelector('.hw-hint');

    // Los textos se rellenan al abrir, así siguen el idioma activo
    function labels() {
        const set = (el, text) => {
            el.setAttribute('aria-label', text);
            el.dataset.tooltip = text;
        };
        set(overlay.querySelector('[data-act="close"]'), t('Cancel'));
        set(undoBtn, t('Undo'));
        set(clearBtn, t('Clear'));
        submitBtn.textContent = t('Transcribe');
        hint.textContent = t('Write here with your finger or a pen');
        overlay.setAttribute('aria-label', t('Write by hand'));
    }

    // ---------- Dibujo ----------
    function style() {
        ctx.strokeStyle = INK;
        ctx.fillStyle = INK;
        ctx.lineWidth = LINE_WIDTH;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
    }

    function redraw() {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        style();
        for (const stroke of strokes) {
            if (stroke.length === 1) {
                ctx.beginPath();
                ctx.arc(stroke[0].x, stroke[0].y, LINE_WIDTH / 2, 0, Math.PI * 2);
                ctx.fill();
                continue;
            }
            ctx.beginPath();
            ctx.moveTo(stroke[0].x, stroke[0].y);
            for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x, stroke[i].y);
            ctx.stroke();
        }
    }

    function resize() {
        const rect = area.getBoundingClientRect();
        width = Math.max(1, Math.round(rect.width));
        height = Math.max(1, Math.round(rect.height));
        dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
        redraw();
    }

    function syncButtons() {
        const empty = strokes.length === 0;
        undoBtn.disabled = empty;
        clearBtn.disabled = empty;
        submitBtn.disabled = empty;
    }

    const point = (e) => {
        const r = canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.pointerType === 'pen') penSeen = true;
        if (penSeen && e.pointerType === 'touch') return; // palma apoyada
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        current = [point(e)];
        strokes.push(current);
        redraw();
        syncButtons();
    });

    canvas.addEventListener('pointermove', (e) => {
        if (!current || !canvas.hasPointerCapture(e.pointerId)) return;
        const events = e.getCoalescedEvents?.() || [e];
        for (const ev of events) {
            const p = point(ev);
            const last = current[current.length - 1];
            ctx.beginPath();
            ctx.moveTo(last.x, last.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            current.push(p);
        }
    });

    function endStroke(e) {
        if (!current) return;
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
        current = null;
    }
    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---------- Imagen para transcribir ----------
    // Se recorta a lo escrito (más un margen): así el modelo ve la letra más grande
    function exportFile() {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const stroke of strokes) {
            for (const p of stroke) {
                minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
                minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
            }
        }
        const x = Math.max(0, minX - CROP_PADDING);
        const y = Math.max(0, minY - CROP_PADDING);
        const w = Math.min(width, maxX + CROP_PADDING) - x;
        const h = Math.min(height, maxY + CROP_PADDING) - y;

        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(w * dpr));
        out.height = Math.max(1, Math.round(h * dpr));
        const octx = out.getContext('2d');
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, out.width, out.height);
        octx.drawImage(canvas, x * dpr, y * dpr, w * dpr, h * dpr, 0, 0, out.width, out.height);

        return new Promise((resolve) => {
            out.toBlob((blob) => resolve(blob ? new File([blob], 'handwriting.png', { type: 'image/png' }) : null), 'image/png');
        });
    }

    // ---------- Abrir y cerrar ----------
    function open() {
        labels();
        strokes = [];
        current = null;
        overlay.hidden = false;
        document.body.classList.add('hw-open');
        resize(); // hay que medir con el lienzo ya visible
        syncButtons();
        overlay.querySelector('[data-act="close"]').focus({ preventScroll: true });
    }

    function close() {
        overlay.hidden = true;
        document.body.classList.remove('hw-open');
        button.focus({ preventScroll: true });
    }

    async function submit() {
        if (!strokes.length) return;
        const file = await exportFile();
        close();
        if (file) onSubmit(file);
    }

    overlay.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
        if (!btn || btn.disabled) return;
        const act = btn.dataset.act;
        if (act === 'close') close();
        else if (act === 'undo') { strokes.pop(); redraw(); syncButtons(); }
        else if (act === 'clear') { strokes = []; redraw(); syncButtons(); }
        else if (act === 'submit') submit();
    });

    document.addEventListener('keydown', (e) => {
        if (overlay.hidden) return;
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            strokes.pop(); redraw(); syncButtons();
        }
    });

    window.addEventListener('resize', () => { if (!overlay.hidden) resize(); });
    button.addEventListener('click', open);
}