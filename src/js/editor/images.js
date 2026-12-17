// src/js/editor/images.js
// Imágenes en el editor: arrastrar y soltar, pegar (Ctrl+V o clic derecho > Pegar) y botón de imagen.
// Cada imagen tiene tres modos: en línea con el texto, delante del texto o detrás del texto.
// Al seleccionarla aparecen asas para cambiar el tamaño y una mini barra con las opciones.
// Las imágenes flotantes (delante / detrás) se pueden mover arrastrándolas.
// Una imagen "detrás" queda tapada por el texto: se selecciona con doble clic o Alt+clic.

const MIN_WIDTH = 40;
const DEFAULT_MAX_WIDTH = 480;
const MODES = ['inline', 'front', 'behind'];

const isImage = (file) => file.type.startsWith('image/');
const isFloating = (wrap) => wrap.dataset.mode !== 'inline';
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);


function readFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

const MAX_SIDE = 1600; // lado máximo en px

// Reduce la foto (respeta la rotación EXIF) y la guarda como WebP: pesa mucho menos
async function readImage(file) {
    if (/gif|svg/.test(file.type)) return readFile(file); // animación / vectorial: se dejan tal cual
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close?.();
        return canvas.toDataURL('image/webp', 0.85);
    } catch {
        return readFile(file);
    }
}

function naturalWidth(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth);
        img.onerror = reject;
        img.src = src;
    });
}

// Posición del cursor bajo un punto de la pantalla (para soltar la imagen donde se suelta)
function rangeFromPoint(x, y) {
    if (document.caretPositionFromPoint) {
        const pos = document.caretPositionFromPoint(x, y);
        if (!pos) return null;
        const range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
        return range;
    }
    return document.caretRangeFromPoint?.(x, y) || null;
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.editor  el contenteditable (#main-text)
 * @param {HTMLElement} [opts.button]  botón "Add picture" (abre el selector de archivos)
 */
export function initImages({ editor, button }) {
    let savedRange = null; // el cursor del editor, por si se pierde al usar el botón
    let selected = null;   // .img-wrap seleccionado

    document.addEventListener('selectionchange', () => {
        const sel = getSelection();
        if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
    });

    // ---------- Marco de selección (asas) y mini barra ----------
    // Viven en <body> con position: fixed: así se ven también con la imagen detrás del texto.
    const frame = document.createElement('div');
    frame.className = 'img-frame';
    frame.hidden = true;
    frame.innerHTML =
        '<div class="img-move"></div>' +
        ['nw', 'ne', 'sw', 'se'].map((c) => `<div class="img-handle" data-corner="${c}"></div>`).join('');

    const bar = document.createElement('div');
    bar.className = 'img-toolbar';
    bar.hidden = true;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Image options');
    const icon = (inner) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    bar.innerHTML = `
        <button type="button" data-mode="inline" aria-label="Inline with text" data-tooltip="Inline with text">
            ${icon('<path d="M3 5h18"/><path d="M3 19h18"/><rect x="8" y="9" width="8" height="6" rx="1"/>')}
        </button>
        <button type="button" data-mode="front" aria-label="In front of text" data-tooltip="In front of text">
            ${icon('<path d="M3 6h18" opacity=".5"/><path d="M3 12h18" opacity=".5"/><path d="M3 18h18" opacity=".5"/><rect x="7" y="8" width="11" height="9" rx="1" fill="var(--main-toolbar-scnd-color)"/>')}
        </button>
        <button type="button" data-mode="behind" aria-label="Behind text" data-tooltip="Behind text">
            ${icon('<rect x="7" y="7" width="11" height="10" rx="1" fill="currentColor" fill-opacity=".35"/><path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>')}
        </button>
        <span class="img-toolbar-sep" aria-hidden="true"></span>
        <button type="button" data-delete aria-label="Delete image" data-tooltip="Delete image">
            ${icon('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>')}
        </button>`;
    document.body.append(frame, bar);
    bar.addEventListener('mousedown', (e) => e.preventDefault()); // no le quita el foco al editor

    // ---------- Selección ----------
    function position() {
        if (!selected || !selected.isConnected) return deselect();
        const r = selected.getBoundingClientRect();
        const er = editor.getBoundingClientRect();
        // Imagen fuera de la parte visible del editor (por el scroll): se oculta el marco
        if (r.bottom < er.top || r.top > er.bottom) {
            frame.hidden = bar.hidden = true;
            return;
        }
        frame.hidden = bar.hidden = false;
        Object.assign(frame.style, {
            left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
        });
        frame.dataset.mode = selected.dataset.mode;
        bar.querySelectorAll('[data-mode]').forEach((b) =>
            b.setAttribute('aria-pressed', String(b.dataset.mode === selected.dataset.mode)));

        const bw = bar.offsetWidth;
        const bh = bar.offsetHeight;
        let top = r.top - bh - 8;
        if (top < 4) top = r.bottom + 8;
        top = clamp(top, 4, Math.max(4, innerHeight - bh - 4));
        const left = clamp(r.left + r.width / 2 - bw / 2, 4, Math.max(4, innerWidth - bw - 4));
        Object.assign(bar.style, { left: left + 'px', top: top + 'px' });
    }

    function select(wrap) {
        selected = wrap;
        position();
    }

    function deselect() {
        selected = null;
        frame.hidden = bar.hidden = true;
    }

    document.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    new ResizeObserver(position).observe(editor);

    // Clic fuera del editor, del marco y de la barra: se deselecciona
    document.addEventListener('pointerdown', (e) => {
        const t = e.target;
        if (!(t instanceof Node)) return;
        if (!editor.contains(t) && !frame.contains(t) && !bar.contains(t)) deselect();
    });

    // Imágenes "detrás": el texto las tapa, así que se buscan por coordenadas
    function behindAt(x, y) {
        const list = editor.querySelectorAll('.img-wrap[data-mode="behind"]');
        return [...list].reverse().find((w) => {
            const r = w.getBoundingClientRect();
            return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        }) || null;
    }

    editor.addEventListener('pointerdown', (e) => {
        let wrap = e.target instanceof Element ? e.target.closest('.img-wrap') : null;
        if (!wrap && e.altKey) wrap = behindAt(e.clientX, e.clientY);
        if (!wrap) return deselect();
        select(wrap);
        // Una imagen flotante se puede arrastrar con el mismo gesto con el que se selecciona
        if (isFloating(wrap) && e.button === 0) startMove(e);
    });

    editor.addEventListener('dblclick', (e) => {
        const wrap = behindAt(e.clientX, e.clientY);
        if (wrap) select(wrap);
    });

    editor.addEventListener('keydown', (e) => {
        if (!selected) return;
        if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            removeSelected();
        } else if (e.key === 'Escape') {
            deselect();
        } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
            deselect(); // al escribir, se sigue con el texto
        }
    });

    editor.addEventListener('dragstart', (e) => {
        if (e.target instanceof Element && e.target.closest('.img-wrap')) e.preventDefault();
    });

    // ---------- Acciones de la mini barra ----------
    function removeSelected() {
        if (!selected) return;
        selected.remove();
        deselect();
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        editor.focus();
    }

    function setMode(mode) {
        const wrap = selected;
        if (!wrap || !MODES.includes(mode) || wrap.dataset.mode === mode) return;
        if (mode === 'inline') {
            wrap.style.left = wrap.style.top = '';
        } else if (!isFloating(wrap)) {
            // Pasa a flotar justo donde está ahora
            const r = wrap.getBoundingClientRect();
            const er = editor.getBoundingClientRect();
            wrap.style.left = Math.max(0, r.left - er.left + editor.scrollLeft) + 'px';
            wrap.style.top = Math.max(0, r.top - er.top + editor.scrollTop) + 'px';
        }
        wrap.dataset.mode = mode;
        position();
    }

    bar.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('button') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-delete')) removeSelected();
        else setMode(btn.dataset.mode);
    });

    // ---------- Mover (solo imágenes flotantes) ----------
    const moveArea = frame.querySelector('.img-move');

    function startMove(e) {
        const wrap = selected;
        if (!wrap || !isFloating(wrap)) return;
        e.preventDefault();
        moveArea.setPointerCapture(e.pointerId);
        const start = {
            x: e.clientX,
            y: e.clientY,
            left: parseFloat(wrap.style.left) || 0,
            top: parseFloat(wrap.style.top) || 0,
        };
        moveArea.onpointermove = (ev) => {
            wrap.style.left = Math.max(0, start.left + ev.clientX - start.x) + 'px';
            wrap.style.top = Math.max(0, start.top + ev.clientY - start.y) + 'px';
            position();
        };
        const end = () => {
            moveArea.onpointermove = null;
            moveArea.onpointerup = moveArea.onpointercancel = null;
        };
        moveArea.onpointerup = moveArea.onpointercancel = end;
    }

    moveArea.addEventListener('pointerdown', (e) => { if (e.button === 0) startMove(e); });

    // ---------- Cambiar tamaño (asas en las esquinas, conserva la proporción) ----------
    frame.addEventListener('pointerdown', (e) => {
        const handle = e.target instanceof Element ? e.target.closest('.img-handle') : null;
        const wrap = selected;
        if (!handle || !wrap || e.button !== 0) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);

        const r = wrap.getBoundingClientRect();
        const ratio = r.height / r.width;
        const dirX = handle.dataset.corner.includes('e') ? 1 : -1;
        const dirY = handle.dataset.corner.includes('s') ? 1 : -1;
        const floating = isFloating(wrap);
        const start = {
            x: e.clientX,
            y: e.clientY,
            w: r.width,
            h: r.height,
            left: parseFloat(wrap.style.left) || 0,
            top: parseFloat(wrap.style.top) || 0,
        };

        handle.onpointermove = (ev) => {
            const dx = ev.clientX - start.x;
            const dy = ev.clientY - start.y;
            // Manda el eje en el que más se ha movido el puntero
            const delta = Math.abs(dx) >= Math.abs(dy / ratio) ? dirX * dx : (dirY * dy) / ratio;
            const width = clamp(start.w + delta, MIN_WIDTH, Math.max(MIN_WIDTH, editor.clientWidth));
            wrap.style.width = Math.round(width) + 'px';
            if (floating) {
                // Las asas de arriba / izquierda mantienen fija la esquina contraria
                if (dirX < 0) wrap.style.left = Math.max(0, start.left + start.w - width) + 'px';
                if (dirY < 0) wrap.style.top = Math.max(0, start.top + start.h - width * ratio) + 'px';
            }
            position();
        };
        const end = () => {
            handle.onpointermove = null;
            handle.onpointerup = handle.onpointercancel = null;
        };
        handle.onpointerup = handle.onpointercancel = end;
    });

    // ---------- Insertar ----------
    function insertImage(src, name, natural, range) {
        const wrap = document.createElement('span');
        wrap.className = 'img-wrap';
        wrap.contentEditable = 'false';
        wrap.dataset.mode = 'inline';
        wrap.dataset.new = '1';
        const width = clamp(natural, MIN_WIDTH, Math.min(DEFAULT_MAX_WIDTH, Math.max(MIN_WIDTH, editor.clientWidth - 8)));
        wrap.style.width = width + 'px';
        const img = document.createElement('img');
        img.src = src;
        img.alt = name.replace(/\.[^.]+$/, '');
        img.draggable = false;
        wrap.append(img);

        editor.focus();
        const sel = getSelection();
        let r = range;
        if (!r && sel.rangeCount && editor.contains(sel.anchorNode)) r = sel.getRangeAt(0);
        if (!r) r = savedRange;
        if (!r || !editor.contains(r.startContainer)) {
            r = document.createRange();
            r.selectNodeContents(editor);
            r.collapse(false); // sin cursor previo: al final de la nota
        }
        sel.removeAllRanges();
        sel.addRange(r.cloneRange());

        // El carácter invisible deja sitio al cursor detrás de la imagen
        // @ts-ignore
        document.execCommand('insertHTML', false, wrap.outerHTML + '&#8203;');

        const inserted = editor.querySelector('.img-wrap[data-new]');
        if (inserted instanceof HTMLElement) {
            delete inserted.dataset.new;
            select(inserted);
        }
    }

    async function addFiles(files, range = null) {
        let target = range;
        for (const file of files.filter(isImage)) {
            try {
                const src = await readImage(file);
                const natural = await naturalWidth(src);
                insertImage(src, file.name, natural, target);
                target = null; // las siguientes se colocan tras la anterior
            } catch (err) {
                console.warn('Could not insert image:', err);
            }
        }
    }

    // Pegar: Ctrl+V o clic derecho > Pegar
    editor.addEventListener('paste', (e) => {
        const files = [...(e.clipboardData?.files || [])].filter(isImage);
        if (!files.length) return;
        e.preventDefault();
        addFiles(files);
    });

    // Arrastrar y soltar archivos
    editor.addEventListener('dragover', (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        editor.classList.add('img-drag-over');
    });

    const clearDrag = (e) => {
        if (e.type === 'dragleave' && e.relatedTarget instanceof Node && editor.contains(e.relatedTarget)) return;
        editor.classList.remove('img-drag-over');
    };
    editor.addEventListener('dragleave', clearDrag);
    editor.addEventListener('dragend', clearDrag);

    editor.addEventListener('drop', (e) => {
        editor.classList.remove('img-drag-over');
        if (!e.dataTransfer?.files.length) return;
        e.preventDefault(); // evita que el navegador abra el archivo
        const files = [...e.dataTransfer.files].filter(isImage);
        if (files.length) {
            const range = rangeFromPoint(e.clientX, e.clientY);
            addFiles(files, range && editor.contains(range.startContainer) ? range : null);
        }
    });

    // Botón de la barra: selector de archivos
    if (button) {
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = 'image/*';
        picker.multiple = true;
        picker.hidden = true;
        document.body.append(picker);

        button.addEventListener('click', () => picker.click());
        picker.addEventListener('change', () => {
            addFiles([...picker.files], savedRange ? savedRange.cloneRange() : null);
            picker.value = '';
        });
    }
}