// src/js/sidebar-resize.js
// Barra para cambiar el ancho de la sidebar: arrastrar (ratón o táctil), flechas del teclado
// y doble clic para volver al ancho por defecto. El ancho se guarda en el navegador.
// El ancho mínimo se calcula midiendo el logo "EchoNotes" y la fila de botones, así que
// nunca se puede encoger lo suficiente como para cortarlos.

const STORAGE_KEY = 'echonotes-sidebar-width';
const WIDTH_VAR = '--sidebar-width';
const MIN_VAR = '--sidebar-min-width';

function read() {
    try { return Number(localStorage.getItem(STORAGE_KEY)); } catch { return 0; }
}

function write(value) {
    try {
        if (value == null) localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, String(value));
    } catch { /* sin almacenamiento: el ancho dura solo la sesión */ }
}

// Ancho que ocupa un elemento si no se le limita el espacio
// Se mide en una copia oculta: si se cambiara el ancho del elemento real, el navegador
// registraría un salto brusco (a "max-content" y vuelta) y la transición de ancho no se vería.
function naturalWidth(el) {
    const clone = el.cloneNode(true);
    clone.removeAttribute('id');
    clone.style.cssText =
        'position:absolute;visibility:hidden;pointer-events:none;width:max-content;max-width:none;transition:none;';
    el.parentNode.append(clone);
    const measured = clone.getBoundingClientRect().width;
    clone.remove();
    return measured;
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.sidebar  el <aside class="sidebar">
 * @param {number} [opts.min]         ancho mínimo absoluto en px (el real puede ser mayor)
 * @param {number} [opts.max]         ancho máximo en px (nunca más de la mitad de la ventana)
 */
export function initSidebarResize({ sidebar, min = 180, max = 520 }) {
    const root = document.documentElement;
    let minWidth = min;

    const handle = document.createElement('div');
    handle.className = 'sidebar-resizer';
    handle.tabIndex = 0;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize sidebar');
    handle.dataset.tooltip = 'Drag to resize (double-click to reset)';
    handle.dataset.tooltipPos = 'right';
    sidebar.append(handle);

    const currentWidth = () => sidebar.getBoundingClientRect().width;
    const upperLimit = () => Math.max(minWidth, Math.min(max, Math.round(innerWidth * 0.5)));
    const clamp = (px) => Math.min(Math.max(Math.round(px), minWidth), upperLimit());

    // Ancho mínimo = lo que necesita el logo y la fila de botones (lo que sea mayor)
    function measureMin() {
        let needed = min;
        const logo = sidebar.querySelector('.sidebar-logo');
        if (logo) needed = Math.max(needed, naturalWidth(logo)); // el logo ocupa todo el ancho de la sidebar

        const buttons = sidebar.querySelector('.sidebar-btns');
        if (buttons) {
            const cs = getComputedStyle(sidebar);
            const padding = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
            needed = Math.max(needed, naturalWidth(buttons) + padding);
        }
        return Math.ceil(needed) + 4; // pequeño margen de seguridad
    }

    function updateAria() {
        handle.setAttribute('aria-valuemin', String(minWidth));
        handle.setAttribute('aria-valuemax', String(upperLimit()));
        handle.setAttribute('aria-valuenow', String(Math.round(currentWidth())));
    }

    function setWidth(px, save = false) {
        const width = clamp(px);
        root.style.setProperty(WIDTH_VAR, width + 'px');
        if (save) write(width);
        updateAria();
    }

    function resetWidth() {
        root.style.removeProperty(WIDTH_VAR);
        write(null);
        updateAria();
    }

    // Recalcula el mínimo (cambia al cargar la fuente o si cambia el tamaño de letra)
    function refreshMin() {
        // Con la sidebar contraída el logo y los botones están ocultos y no se pueden medir
        if (root.dataset.sidebar === 'collapsed') return;
        minWidth = measureMin();
        root.style.setProperty(MIN_VAR, minWidth + 'px'); // el CSS lo usa para el ancho por defecto
        const value = parseFloat(root.style.getPropertyValue(WIDTH_VAR));
        if (value) setWidth(value);
        else updateAria();
    }

    // Ancho guardado
    refreshMin();
    const saved = read();
    if (saved > 0) setWidth(saved);
    document.fonts?.ready.then(refreshMin);

    // --- Arrastrar (ratón, lápiz y táctil) ---
    let startX = 0;
    let startWidth = 0;

    handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        startX = e.clientX;
        startWidth = currentWidth();
        handle.setPointerCapture(e.pointerId);
        document.body.classList.add('sidebar-resizing');
    });

    handle.addEventListener('pointermove', (e) => {
        if (!handle.hasPointerCapture(e.pointerId)) return;
        setWidth(startWidth + (e.clientX - startX));
    });

    function endDrag(e) {
        if (!handle.hasPointerCapture(e.pointerId)) return;
        handle.releasePointerCapture(e.pointerId);
        document.body.classList.remove('sidebar-resizing');
        write(Math.round(currentWidth()));
    }
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);

    // --- Teclado: flechas (Shift = paso grande), Home / End, Intro para restablecer ---
    handle.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === 'ArrowLeft') setWidth(currentWidth() - step, true);
        else if (e.key === 'ArrowRight') setWidth(currentWidth() + step, true);
        else if (e.key === 'Home') setWidth(minWidth, true);
        else if (e.key === 'End') setWidth(upperLimit(), true);
        else if (e.key === 'Enter') resetWidth();
        else return;
        e.preventDefault();
    });

    handle.addEventListener('dblclick', resetWidth);

    window.addEventListener('resize', refreshMin);
    document.addEventListener('sidebar-toggle', refreshMin); // lo lanza sidebar-toggle.js


    // Al cambiar la fuente de la interfaz el logo cambia de ancho: se vuelve a medir
    document.addEventListener('ui-font-change', () => {
        refreshMin();
        // La fuente nueva puede tardar en cargar: se mide otra vez cuando esté lista
        requestAnimationFrame(() => document.fonts?.ready.then(refreshMin));
    });
}