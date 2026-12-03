// src/js/notes/notes.js
// Notas y carpetas de la sidebar: crear, cambiar el nombre, eliminar y guardar.
//   - Cada nota guarda su título y su contenido (HTML del editor). Al tocar una nota se carga en el editor.
//   - El título de la nota se puede cambiar desde la sidebar (botón del lápiz) o escribiendo
//     en el título del editor: los dos se mantienen sincronizados.
//   - Renombrar y eliminar están en el menú del clic derecho (o Shift+F10 con el teclado). En
//     pantallas táctiles, donde no hay ratón, se ven además los botones de lápiz y papelera.
//     Borrar pide una segunda pulsación para confirmar.
//   - Una nota nueva se crea en la carpeta de la nota activa (o de la última carpeta tocada).
//   - Las notas se arrastran a una carpeta, o fuera de ella para dejarlas sin carpeta.
//   - Los datos se guardan en localStorage (clave echonotes-notes).
//   - Esta sección es la dueña de contraer / expandir carpetas (ya no se usa folder-toggle.js).

import { t, onLanguageChange } from '../i18n/index.js';
import { read, parse, newId } from '../settings/storage.js';

const STORAGE_KEY = 'echonotes-notes';
const SAVE_DELAY = 400;   // ms tras la última edición antes de guardar
const CONFIRM_MS = 3000;  // tiempo para confirmar un borrado
const MAX_NAME = 60;

const svg = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

const PENCIL = svg('<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>');
const TRASH = svg('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>' +
    '<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>');
const CHECK = svg('<path d="M20 6 9 17l-5-5"/>');

const icon = (name, cls) =>
    `<img class="sb-icon${cls ? ' ' + cls : ''}" src="assets/${name}.png" alt="" ` +
    `style="-webkit-mask-image: url('assets/${name}.png'); mask-image: url('assets/${name}.png');">`;

const el = (tag, cls = '') => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
};

const cleanName = (value) => String(value ?? '').replace(/\s+/g, ' ').slice(0, MAX_NAME);
const displayName = (value) => value.trim() || t('Untitled');
const formatTime = (seconds) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// El contenido guardado vuelve al editor como HTML: se quitan scripts y manejadores de eventos
function sanitize(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll('script, iframe, object, embed, link, meta, style').forEach((n) => n.remove());
    tpl.content.querySelectorAll('*').forEach((node) => {
        for (const attr of [...node.attributes]) {
            if (/^on/i.test(attr.name) || /^\s*javascript:/i.test(attr.value)) node.removeAttribute(attr.name);
        }
    });
    return tpl.innerHTML;
}

function blankNote(folderId) {
    return { id: newId(), folderId, title: t('New note'), html: '', updated: Date.now() };
}

function loadData() {
    const saved = parse(read(STORAGE_KEY), null);

    const folders = (Array.isArray(saved?.folders) ? saved.folders : [])
        .filter((f) => f && typeof f.id === 'string')
        .map((f) => ({ id: f.id, name: cleanName(f.name), collapsed: Boolean(f.collapsed) }));
    const folderIds = new Set(folders.map((f) => f.id));

    const notes = (Array.isArray(saved?.notes) ? saved.notes : [])
        .filter((n) => n && typeof n.id === 'string')
        .map((n) => ({
            id: n.id,
            folderId: folderIds.has(n.folderId) ? n.folderId : null,
            title: cleanName(n.title),
            html: typeof n.html === 'string' ? n.html : '',
            updated: Number(n.updated) || 0,
        }));

    if (!notes.length) notes.push(blankNote(null)); // siempre hay al menos una nota
    const active = notes.some((n) => n.id === saved?.active) ? saved.active : notes[0].id;
    return { folders, notes, active };
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.tree          contenedor de la lista (#notes-tree)
 * @param {HTMLElement} opts.editor        el contenteditable (#main-text)
 * @param {HTMLElement} opts.title         el título editable de la nota (h1)
 * @param {HTMLElement} opts.addNoteBtn    botón "Add note"
 * @param {HTMLElement} opts.addFolderBtn  botón "Add folder"
 */
export function initNotes({ tree, editor, title, addNoteBtn, addFolderBtn }) {
    const data = loadData();
    let target = null;        // carpeta donde se crea la próxima nota (null = sin carpeta)
    let renaming = null;      // { type, id, value, fresh } mientras se edita un nombre
    let confirming = null;    // { type, id } mientras se espera la segunda pulsación de borrar
    let confirmTimer = null;
    let pendingFocus = null;  // selector del elemento que recupera el foco tras pintar
    let saveTimer = null;
    let dirty = false;

    const currentNote = () => data.notes.find((n) => n.id === data.active);
    const findNote = (id) => data.notes.find((n) => n.id === id);
    const findFolder = (id) => data.folders.find((f) => f.id === id);
    const notesIn = (folderId) => data.notes.filter((n) => n.folderId === folderId);

    // ---------- Aviso (solo si no se puede guardar) ----------
    const toast = el('div', 'notes-toast');
    toast.hidden = true;
    toast.dataset.i18nSkip = '';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.append(toast);
    let toastTimer = null;

    function notify(message) {
        toast.textContent = message;
        toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
    }

    // ---------- Guardar ----------
    // El reproductor de audio cambia clases y textos al sonar: se dejan en reposo antes de guardar
    function editorHtml() {
        const clone = editor.cloneNode(true);
        clone.querySelectorAll('.audio-wrap').forEach((wrap) => {
            wrap.classList.remove('playing', 'moving');
            wrap.querySelectorAll('.audio-bar.played').forEach((bar) => bar.classList.remove('played'));
            const time = wrap.querySelector('.audio-time');
            if (time) time.textContent = formatTime(Number(wrap.dataset.duration) || 0);
            const speed = wrap.querySelector('.audio-speed');
            if (speed) speed.textContent = '1×';
            const play = wrap.querySelector('.audio-play');
            if (play) {
                play.setAttribute('aria-pressed', 'false');
                play.setAttribute('aria-label', t('Play'));
            }
            const wave = wrap.querySelector('.audio-wave');
            if (wave) wave.setAttribute('aria-valuenow', '0');
        });
        clone.querySelectorAll('audio[data-fixing]').forEach((a) => a.removeAttribute('data-fixing'));
        return clone.innerHTML;
    }

    // Copia lo que hay en el editor a la nota activa
    function capture() {
        const note = currentNote();
        if (!note) return;
        note.html = editorHtml();
        note.title = cleanName(title.textContent);
        note.updated = Date.now();
    }

    function persist() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            return true;
        } catch (err) {
            console.warn('Could not save notes:', err);
            notify(t('Storage is full: the latest changes could not be saved'));
            return false;
        }
    }

    function flush() {
        clearTimeout(saveTimer);
        if (dirty) capture();
        dirty = false;
        persist();
    }

    function scheduleSave() {
        dirty = true;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(flush, SAVE_DELAY);
    }

    // ---------- Mostrar una nota en el editor ----------
    function showNote(note) {
        editor.querySelectorAll('audio').forEach((a) => a.pause());
        window.speechSynthesis?.cancel();
        title.textContent = note.title;
        editor.innerHTML = sanitize(note.html);
        editor.scrollTop = 0;
        target = note.folderId;
        // images.js reposiciona (o quita) el marco de selección con estos eventos
        window.dispatchEvent(new Event('resize'));
    }

    function selectNote(id) {
        if (id === data.active) return;
        const note = findNote(id);
        if (!note) return;
        capture();
        data.active = id;
        showNote(note);
        persist();
        render();
    }

    // ---------- Pintar la lista ----------
    function renameInput(current) {
        const input = el('input', 'rename-input');
        input.type = 'text';
        input.maxLength = MAX_NAME;
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.value = renaming.value ?? current;
        input.setAttribute('aria-label', t(renaming.type === 'folder' ? 'Rename folder' : 'Rename note'));
        return input;
    }

    function nameSpan(text) {
        const span = el('span', 'item-name');
        span.dataset.i18nSkip = ''; // lo que escribe el usuario nunca se traduce
        span.textContent = text;
        return span;
    }

    function actionButton(action, type, id, label, tip, svgIcon, confirm = false) {
        const btn = el('button', confirm ? 'confirming' : '');
        btn.type = 'button';
        btn.dataset.action = action;
        btn.dataset.type = type;
        btn.dataset.id = id;
        btn.setAttribute('aria-label', label);
        btn.dataset.tooltip = tip;
        btn.innerHTML = svgIcon;
        return btn;
    }

    function actions(type, id, name, count = 0) {
        const box = el('div', 'item-actions');
        const rename = t(type === 'folder' ? 'Rename folder' : 'Rename note');
        const sure = confirming?.type === type && confirming.id === id;
        const del = sure
            ? t(count ? 'Click again to delete the folder and its notes' : 'Click again to delete')
            : t(type === 'folder' ? 'Delete folder' : 'Delete note');
        box.append(
            actionButton('rename', type, id, `${rename}: ${name}`, rename, PENCIL),
            actionButton('delete', type, id, sure ? del : `${del}: ${name}`, del, sure ? CHECK : TRASH, sure),
        );
        return box;
    }

    function noteRow(note) {
        const active = note.id === data.active;
        const row = el('div', 'note' + (active ? ' active' : ''));
        row.dataset.noteId = note.id;

        if (renaming?.type === 'note' && renaming.id === note.id) {
            row.append(renameInput(note.title));
            return row;
        }

        row.draggable = true;
        const name = displayName(note.title);
        // Un div con role="button" y no un <button>: Firefox no deja arrastrar una fila que contiene uno
        const open = el('div', 'note-open');
        open.setAttribute('role', 'button');
        open.tabIndex = 0;
        if (active) open.setAttribute('aria-current', 'true');
        open.append(nameSpan(name));
        row.append(open, actions('note', note.id, name));
        return row;
    }

    function folderBlock(folder) {
        const box = el('div', 'folder' + (folder.collapsed ? ' collapsed' : ''));
        box.dataset.folderId = folder.id;

        const head = el('div', 'folder-head');
        const isRenaming = renaming?.type === 'folder' && renaming.id === folder.id;
        const name = displayName(folder.name);

        // Mientras se renombra no es un botón (un campo de texto dentro de un botón no es válido)
        const heading = el(isRenaming ? 'div' : 'button', 'folder-title' + (isRenaming ? ' renaming' : ''));
        if (!isRenaming) {
            heading.type = 'button';
            heading.setAttribute('aria-expanded', String(!folder.collapsed));
        }
        heading.insertAdjacentHTML('beforeend', icon('CaretDown'));
        heading.append(isRenaming ? renameInput(folder.name) : nameSpan(name));
        heading.insertAdjacentHTML('beforeend', icon('Folder', 'folder-img'));

        head.append(heading);
        if (!isRenaming) head.append(actions('folder', folder.id, name, notesIn(folder.id).length));
        box.append(head, ...notesIn(folder.id).map(noteRow));
        return box;
    }

    function render() {
        // Si se estaba escribiendo un nombre, no se pierde lo escrito al repintar
        const typing = tree.querySelector('.rename-input');
        if (typing && renaming) renaming.value = typing.value;

        const children = [];
        // La zona de notas sin carpeta se pinta siempre: vacía, solo se ve mientras se arrastra
        const rootBox = el('div', 'notes-root');
        rootBox.dataset.label = t('Drop here to take it out of the folder');
        rootBox.append(...notesIn(null).map(noteRow));
        children.push(rootBox);
        children.push(...data.folders.map(folderBlock));
        tree.replaceChildren(...children);

        const input = tree.querySelector('.rename-input');
        if (renaming && input) {
            input.focus({ preventScroll: true });
            if (renaming.fresh) {
                input.select();
                renaming.fresh = false;
            } else {
                input.setSelectionRange(input.value.length, input.value.length);
            }
        } else if (pendingFocus) {
            tree.querySelector(pendingFocus)?.focus({ preventScroll: true });
        }
        pendingFocus = null;
    }

    // ---------- Crear ----------
    function addFolder() {
        capture();
        const folder = { id: newId(), name: t('New folder'), collapsed: false };
        data.folders.push(folder);
        target = folder.id;
        renaming = { type: 'folder', id: folder.id, value: undefined, fresh: true };
        persist();
        render();
    }

    function addNote() {
        capture();
        const folder = findFolder(target);
        const note = blankNote(folder ? folder.id : null);
        if (folder) folder.collapsed = false;
        data.notes.push(note);
        data.active = note.id;
        showNote(note);
        persist();
        render();
    }

    // ---------- Cambiar el nombre ----------
    function commitRename(save) {
        if (!renaming) return;
        const { type, id } = renaming;
        const input = tree.querySelector('.rename-input');
        const value = cleanName(input ? input.value : renaming.value).trim();
        renaming = null;

        if (save && value) {
            if (type === 'note') {
                const note = findNote(id);
                if (note) {
                    note.title = value;
                    if (note.id === data.active) title.textContent = value;
                }
            } else {
                const folder = findFolder(id);
                if (folder) folder.name = value;
            }
            persist();
        }
        pendingFocus = type === 'note'
            ? `[data-note-id="${id}"] .note-open`
            : `[data-folder-id="${id}"] .folder-title`;
        render();
    }

    // ---------- Eliminar ----------
    function deleteNote(id) {
        const index = data.notes.findIndex((n) => n.id === id);
        if (index < 0) return;
        const removed = data.notes[index];
        const wasActive = id === data.active;
        if (!wasActive) capture();
        data.notes.splice(index, 1);
        if (!data.notes.length) data.notes.push(blankNote(removed.folderId));
        if (wasActive) {
            const next = data.notes[Math.min(index, data.notes.length - 1)];
            data.active = next.id;
            showNote(next);
        }
        persist();
        render();
    }

    function deleteFolder(id) {
        const doomed = new Set(notesIn(id).map((n) => n.id));
        const activeGone = doomed.has(data.active);
        if (!activeGone) capture();
        data.folders = data.folders.filter((f) => f.id !== id);
        data.notes = data.notes.filter((n) => !doomed.has(n.id));
        if (target === id) target = null;
        if (!data.notes.length) data.notes.push(blankNote(null));
        if (activeGone) {
            data.active = data.notes[0].id;
            showNote(data.notes[0]);
        }
        persist();
        render();
    }

    function askConfirm(type, id) {
        confirming = { type, id };
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => {
            confirming = null;
            if (!renaming) render();
        }, CONFIRM_MS);
        pendingFocus = `[data-action="delete"][data-id="${id}"]`;
        render();
    }

    function cancelConfirm() {
        if (!confirming) return;
        confirming = null;
        clearTimeout(confirmTimer);
        render();
    }

    // ---------- Eventos de la lista ----------
    tree.addEventListener('click', (e) => {
        const node = e.target instanceof Element ? e.target : null;
        if (!node) return;

        // Los botones de lápiz y papelera no deben abrir la nota (ni la vista móvil, ver mobile.js)
        const btn = node.closest('[data-action]');
        if (btn instanceof HTMLElement) {
            e.stopPropagation();
            const { action, type, id } = btn.dataset;
            if (action === 'rename') {
                cancelConfirm();
                renaming = { type, id, value: undefined, fresh: true };
                render();
            } else if (confirming?.type === type && confirming.id === id) {
                confirming = null;
                clearTimeout(confirmTimer);
                if (type === 'folder') deleteFolder(id);
                else deleteNote(id);
            } else {
                askConfirm(type, id);
            }
            return;
        }

        if (node.closest('.rename-input')) {
            e.stopPropagation();
            return;
        }

        const heading = node.closest('button.folder-title');
        if (heading) {
            const box = heading.closest('.folder');
            const folder = box instanceof HTMLElement ? findFolder(box.dataset.folderId) : null;
            if (!box || !folder) return;
            folder.collapsed = !folder.collapsed;
            target = folder.id;
            box.classList.toggle('collapsed', folder.collapsed);
            heading.setAttribute('aria-expanded', String(!folder.collapsed));
            persist();
            return;
        }

        const row = node.closest('.note');
        if (row instanceof HTMLElement) selectNote(row.dataset.noteId);
    });

    tree.addEventListener('keydown', (e) => {
        // La fila de la nota es un div (no un botón): se abre con Intro o Espacio
        if (e.target instanceof HTMLElement && e.target.classList.contains('note-open')
            && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            e.target.click();
            return;
        }
        if (!(e.target instanceof HTMLInputElement) || !e.target.classList.contains('rename-input')) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            commitRename(true);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            commitRename(false);
        }
    });

    tree.addEventListener('focusout', (e) => {
        if (e.target instanceof HTMLInputElement && e.target.classList.contains('rename-input')) commitRename(true);
    });

    // Tocar cualquier otro sitio cancela la confirmación de borrado
    document.addEventListener('click', (e) => {
        if (!confirming) return;
        const node = e.target instanceof Element ? e.target : null;
        if (!node?.closest('[data-action="delete"].confirming')) cancelConfirm();
    });

    // ---------- Menú del clic derecho ----------
    // Sobre una nota o una carpeta: Renombrar y Eliminar. Con el teclado, Shift+F10 o la tecla de menú.
    const menu = el('div', 'ctx-menu');
    menu.hidden = true;
    menu.dataset.i18nSkip = ''; // los textos ya salen traducidos con t()
    menu.setAttribute('role', 'menu');
    document.body.append(menu);

    let menuItem = null;    // { type, id } del elemento sobre el que se abrió
    let menuOpener = null;  // elemento que recupera el foco al cerrar con el teclado
    let menuSure = false;   // Eliminar ya se pulsó una vez

    function menuButton(action, label, svgIcon, sure = false) {
        const btn = el('button', 'ctx-item' + (sure ? ' confirming' : ''));
        btn.type = 'button';
        btn.setAttribute('role', 'menuitem');
        btn.dataset.action = action;
        btn.insertAdjacentHTML('beforeend', svgIcon);
        const text = el('span');
        text.textContent = label;
        btn.append(text);
        return btn;
    }

    function buildMenu() {
        const { type, id } = menuItem;
        const count = type === 'folder' ? notesIn(id).length : 0;
        const rename = menuButton('rename', t(type === 'folder' ? 'Rename folder' : 'Rename note'), PENCIL);
        const del = menuSure
            ? menuButton('delete', t(count ? 'Click again to delete the folder and its notes' : 'Click again to delete'), CHECK, true)
            : menuButton('delete', t(type === 'folder' ? 'Delete folder' : 'Delete note'), TRASH);
        menu.replaceChildren(rename, del);
    }

    function closeMenu(restoreFocus = false) {
        if (menu.hidden) return;
        menu.hidden = true;
        tree.querySelectorAll('.ctx-target').forEach((n) => n.classList.remove('ctx-target'));
        if (restoreFocus) menuOpener?.focus({ preventScroll: true });
        menuItem = null;
        menuOpener = null;
        menuSure = false;
    }

    function openMenu(x, y, item, opener) {
        menuItem = item;
        menuOpener = opener;
        menuSure = false;
        buildMenu();
        menu.hidden = false;

        // Se marca sobre qué elemento actúa el menú
        const marked = item.type === 'note'
            ? tree.querySelector(`[data-note-id="${item.id}"]`)
            : tree.querySelector(`[data-folder-id="${item.id}"] > .folder-head`);
        marked?.classList.add('ctx-target');

        // Dentro de la ventana
        const w = menu.offsetWidth;
        const h = menu.offsetHeight;
        menu.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + 'px';
        menu.style.top = Math.max(4, Math.min(y, innerHeight - h - 4)) + 'px';
        menu.querySelector('button')?.focus({ preventScroll: true });
    }

    tree.addEventListener('contextmenu', (e) => {
        const node = e.target instanceof Element ? e.target : null;
        if (!node || node.closest('.rename-input')) return; // en el campo de texto, el menú normal (copiar / pegar)

        const row = node.closest('.note');
        const head = node.closest('.folder-head');
        let item = null;
        let opener = null;
        if (row instanceof HTMLElement && row.dataset.noteId) {
            item = { type: 'note', id: row.dataset.noteId };
            opener = row.querySelector('.note-open');
        } else if (head) {
            const box = head.closest('.folder');
            if (box instanceof HTMLElement) {
                item = { type: 'folder', id: box.dataset.folderId };
                opener = head.querySelector('.folder-title');
            }
        }
        if (!item) return; // fuera de las notas y carpetas, el menú normal del navegador

        e.preventDefault();
        cancelConfirm();
        closeMenu();
        let x = e.clientX;
        let y = e.clientY;
        if (!x && !y) {
            // Abierto con el teclado (Shift+F10): el navegador no da posición, se usa la del elemento
            const rect = (opener ?? row ?? head).getBoundingClientRect();
            x = rect.left + 16;
            y = rect.bottom;
        }
        openMenu(x, y, item, opener);
    });

    menu.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-action]') : null;
        if (!btn || !menuItem) return;
        const { type, id } = menuItem;

        if (btn.dataset.action === 'rename') {
            closeMenu();
            renaming = { type, id, value: undefined, fresh: true };
            render();
        } else if (!menuSure) {
            // Primera pulsación de Eliminar: se pide confirmar sin cerrar el menú
            menuSure = true;
            buildMenu();
            menu.querySelector('[data-action="delete"]')?.focus({ preventScroll: true });
        } else {
            closeMenu();
            if (type === 'folder') deleteFolder(id);
            else deleteNote(id);
        }
    });

    menu.addEventListener('keydown', (e) => {
        const items = [...menu.querySelectorAll('button')];
        const i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
        else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length].focus();
        else if (e.key === 'Home') items[0].focus();
        else if (e.key === 'End') items[items.length - 1].focus();
        else if (e.key === 'Escape') closeMenu(true);
        else if (e.key === 'Tab') closeMenu();
        else return;
        if (e.key !== 'Tab') e.preventDefault();
    });

    // Se cierra al tocar fuera, al hacer scroll o al cambiar el tamaño de la ventana
    document.addEventListener('pointerdown', (e) => {
        if (!menu.hidden && !(e.target instanceof Node && menu.contains(e.target))) closeMenu();
    }, true);
    document.addEventListener('scroll', () => closeMenu(), true);
    window.addEventListener('resize', () => closeMenu());
    window.addEventListener('blur', () => closeMenu());

    // ---------- Arrastrar notas entre carpetas ----------
    // Soltar sobre una carpeta (cabecera o sus notas) la mete en ella; soltar en cualquier otro sitio
    // de la lista la deja sin carpeta. Solo se arrastran notas, no carpetas.
    const DRAG_TYPE = 'application/x-echonotes-note'; // tipo propio: así no se puede soltar en el editor
    let dragId = null;
    let dropEl = null;

    function highlight(zone) {
        if (dropEl === zone) return;
        dropEl?.classList.remove('drop-target');
        dropEl = zone;
        dropEl?.classList.add('drop-target');
    }

    function endDrag() {
        dragId = null;
        highlight(null);
        tree.classList.remove('dragging', 'dragging-out');
        tree.querySelector('.note.dragging')?.classList.remove('dragging');
    }

    // La carpeta bajo un elemento (null = fuera de cualquier carpeta)
    function folderOf(node) {
        const box = node instanceof Element ? node.closest('.folder') : null;
        return box instanceof HTMLElement ? box : null;
    }

    function moveNote(id, folderId) {
        const index = data.notes.findIndex((n) => n.id === id);
        if (index < 0) return;
        const note = data.notes[index];
        if (note.folderId === folderId) return;

        capture();
        note.folderId = folderId;
        data.notes.splice(index, 1);
        data.notes.push(note); // queda al final de su nueva carpeta
        const folder = findFolder(folderId);
        if (folder) folder.collapsed = false;
        if (id === data.active) target = folderId;
        pendingFocus = `[data-note-id="${id}"] .note-open`;
        persist();
        render();
    }

    tree.addEventListener('dragstart', (e) => {
        const row = e.target instanceof Element ? e.target.closest('.note') : null;
        if (!(row instanceof HTMLElement) || !row.dataset.noteId || !e.dataTransfer) {
            e.preventDefault(); // por ejemplo, los iconos de las carpetas
            return;
        }
        dragId = row.dataset.noteId;
        e.dataTransfer.setData(DRAG_TYPE, dragId);
        e.dataTransfer.effectAllowed = 'move';
        row.classList.add('dragging');
        tree.classList.add('dragging');
        if (findNote(dragId)?.folderId) tree.classList.add('dragging-out');
    });

    tree.addEventListener('dragover', (e) => {
        const note = dragId ? findNote(dragId) : null;
        if (!note || !e.dataTransfer) return;
        const box = folderOf(e.target);
        const folderId = box ? box.dataset.folderId : null;
        if (folderId === note.folderId) return highlight(null); // ya está ahí: no se permite soltar
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        highlight(box ?? tree.querySelector('.notes-root'));
    });

    tree.addEventListener('dragleave', (e) => {
        if (!(e.relatedTarget instanceof Node) || !tree.contains(e.relatedTarget)) highlight(null);
    });

    tree.addEventListener('drop', (e) => {
        if (!dragId) return;
        e.preventDefault();
        const id = dragId;
        const box = folderOf(e.target);
        endDrag(); // antes de repintar: el elemento arrastrado desaparece y su "dragend" no llegaría
        moveNote(id, box ? box.dataset.folderId : null);
    });

    tree.addEventListener('dragend', endDrag);

    addFolderBtn.addEventListener('click', addFolder);
    addNoteBtn.addEventListener('click', addNote);

    // ---------- Título y contenido del editor ----------
    title.addEventListener('input', () => {
        const note = currentNote();
        if (!note) return;
        note.title = cleanName(title.textContent);
        const label = tree.querySelector(`[data-note-id="${note.id}"] .item-name`);
        if (label) label.textContent = displayName(note.title);
        scheduleSave();
    });

    title.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); // el título es de una sola línea: Intro pasa al texto
        editor.focus();
    });

    title.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = (e.clipboardData?.getData('text/plain') || '').replace(/\s+/g, ' ');
        // @ts-ignore
        document.execCommand('insertText', false, text);
    });

    editor.addEventListener('input', scheduleSave);
    // Mover o cambiar el tamaño de una imagen o un audio no lanza "input"
    new MutationObserver(scheduleSave).observe(editor, {
        attributes: true,
        attributeFilter: ['style', 'data-mode'],
        subtree: true,
    });

    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', flush);

    onLanguageChange(() => {
        closeMenu();
        render();
    });

    // ---------- Inicio ----------
    showNote(currentNote());
    target = currentNote().folderId;
    persist();
    render();
}