// src/js/notes/notes.js
// Notas y carpetas de la sidebar: crear, cambiar el nombre, eliminar y guardar.
//   - Cada nota guarda su título y su contenido (HTML del editor). Al tocar una nota se carga en el editor.
//   - El título de la nota se puede cambiar desde la sidebar o escribiendo en el título del editor.
//   - Renombrar, bloquear y eliminar están en el menú del clic derecho (o Shift+F10 con el teclado)
//     y, en pantallas táctiles, en el mismo menú al mantener pulsada la nota o la carpeta.
//     Borrar pide una segunda pulsación para confirmar.
//   - Una nota nueva se crea en la carpeta de la nota activa (o de la última carpeta tocada).
//   - Las notas se arrastran a una carpeta, o fuera de ella para dejarlas sin carpeta (con ratón).
//   - Botón de ordenar y papelera: lo que se elimina va a la papelera, donde se puede restaurar.
//   - Bloqueo por nota: huella, cara o PIN del móvil (ver settings/lock.js). No cifra: es una barrera de pantalla.
//   - NFC: notesApi deja a Ajustes > NFC leer la nota abierta y abrir o importar una nota.
//   - Los datos se guardan en localStorage (clave echonotes-notes).

import { t, onLanguageChange, getLanguage } from '../i18n/index.js';
import { read, parse, newId } from '../settings/storage.js';
import { stopSpeaking } from '../voice/tts.js';
import { resetUndoHistory, haptic } from '../settings/sensors.js';
import { lockSupported, canAuthenticate, authenticate } from '../settings/lock.js';

const STORAGE_KEY = 'echonotes-notes';
const SAVE_DELAY = 400;   // ms tras la última edición antes de guardar
const CONFIRM_MS = 3000;  // tiempo para confirmar un borrado
const GRACE_MS = 30000;   // tiempo en segundo plano tras el cual las notas desbloqueadas se vuelven a bloquear
const MAX_NAME = 60;
const MAX_TRASH = 50;     // la papelera guarda como mucho las 50 últimas notas eliminadas
const SORTS = ['manual', 'name-asc', 'name-desc', 'edited-desc', 'edited-asc'];

const svg = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

const PENCIL = svg('<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>');
const TRASH = svg('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>' +
    '<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>');
const CHECK = svg('<path d="M20 6 9 17l-5-5"/>');
const UNDO = svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>');
const LOCK = svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>');
const UNLOCK = svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>');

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
    return { id: newId(), folderId, title: t('New note'), html: '', updated: Date.now(), locked: false };
}

// Puente para otros módulos (Ajustes > NFC): initNotes rellena estas funciones
export const notesApi = {
    current: () => null,
    openOrImport: () => null,
    importNote: () => null,
};

// Texto plano de la nota (sin audios ni imágenes), con saltos de línea
function plainText(root) {
    const clone = root.cloneNode(true);
    clone.querySelectorAll('.audio-wrap, .img-wrap, audio, script, style').forEach((n) => n.remove());
    clone.querySelectorAll('br').forEach((n) => n.replaceWith('\n'));
    clone.querySelectorAll('div, p, li, h1, h2, h3').forEach((n) => n.append('\n'));
    return clone.textContent
        .replace(/\u200B/g, '')
        .replace(/\u00A0/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function textToHtml(text) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return text.split('\n').map((line) => `<div>${line ? esc(line) : '<br>'}</div>`).join('');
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
            locked: Boolean(n.locked),
        }));

    if (!notes.length) notes.push(blankNote(null)); // siempre hay al menos una nota
    const active = notes.some((n) => n.id === saved?.active) ? saved.active : notes[0].id;
    const trash = (Array.isArray(saved?.trash) ? saved.trash : [])
        .filter((n) => n && typeof n.id === 'string')
        .slice(0, MAX_TRASH)
        .map((n) => ({
            id: n.id,
            folderId: typeof n.folderId === 'string' ? n.folderId : null,
            folderName: cleanName(n.folderName),
            title: cleanName(n.title),
            html: typeof n.html === 'string' ? n.html : '',
            deletedAt: Number(n.deletedAt) || 0,
            locked: Boolean(n.locked),
        }));
    const sort = SORTS.includes(saved?.sort) ? saved.sort : 'manual';
    return { folders, notes, active, trash, sort };
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.tree          contenedor de la lista (#notes-tree)
 * @param {HTMLElement} opts.editor        el contenteditable (#main-text)
 * @param {HTMLElement} opts.title         el título editable de la nota (h1)
 * @param {HTMLElement} opts.addNoteBtn    botón "Add note"
 * @param {HTMLElement} opts.addFolderBtn  botón "Add folder"
 * @param {HTMLElement} opts.sortBtn       botón "Sort notes"
 * @param {HTMLElement} opts.trashBtn      botón "Trash"
 */
export function initNotes({ tree, editor, title, addNoteBtn, addFolderBtn, sortBtn, trashBtn }) {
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

    // ---------- Notas bloqueadas ----------
    const unlocked = new Set(); // notas desbloqueadas en esta sesión (se vuelven a bloquear al salir)
    let viewLocked = false;     // el editor está oculto porque la nota abierta está bloqueada
    let shownId = null;
    let prompting = false;
    let hiddenAt = 0;

    const mainEl = editor.closest('main');
    const lockPanel = el('div', 'note-lock');
    lockPanel.hidden = true;
    lockPanel.dataset.i18nSkip = '';
    lockPanel.innerHTML = `${LOCK}<p class="note-lock-title"></p><button type="button" class="note-lock-btn"></button>`;
    editor.after(lockPanel);

    function labelLockPanel() {
        lockPanel.querySelector('.note-lock-title').textContent = t('This note is locked');
        lockPanel.querySelector('.note-lock-btn').textContent = t('Unlock');
    }
    labelLockPanel();

    function setViewLocked(on) {
        viewLocked = on;
        editor.hidden = on;
        lockPanel.hidden = !on;
        mainEl?.classList.toggle('note-locked', on);
    }

    async function promptUnlock() {
        const note = currentNote();
        if (!note || !note.locked || unlocked.has(note.id) || prompting) return;
        prompting = true;
        const ok = await authenticate();
        prompting = false;
        if (ok && currentNote()?.id === note.id) {
            unlocked.add(note.id);
            showNote(note);
        }
    }
    lockPanel.querySelector('button').addEventListener('click', promptUnlock);

    async function toggleLock(id) {
        const note = findNote(id);
        if (!note || prompting) return;
        prompting = true;
        try {
            if (note.locked) {
                if (!(await authenticate())) return;
                note.locked = false;
                unlocked.delete(id);
                persist();
                render();
                if (id === data.active) showNote(note);
            } else {
                if (!(await canAuthenticate())) {
                    notify(t('Set up a fingerprint, face or PIN on your phone first'));
                    return;
                }
                if (!(await authenticate())) return;
                if (id === data.active) capture();
                note.locked = true;
                unlocked.add(id); // sigue abierta hasta que salgas de ella
                persist();
                render();
            }
        } finally {
            prompting = false;
        }
    }

    // Tras un rato en segundo plano, las notas desbloqueadas vuelven a bloquearse
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { hiddenAt = Date.now(); return; }
        if (!hiddenAt || prompting || Date.now() - hiddenAt < GRACE_MS) return;
        hiddenAt = 0;
        unlocked.clear();
        const note = currentNote();
        if (note?.locked) showNote(note);
    });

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

    // Copia lo que hay en el editor a la nota activa (con el editor oculto no se pisa el contenido)
    function capture() {
        const note = currentNote();
        if (!note) return;
        if (!viewLocked) note.html = editorHtml();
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

    // ---------- Papelera y orden (ayudas) ----------
    // Lo que se elimina no desaparece: pasa a la papelera con su carpeta de origen
    function toTrash(note) {
        const folder = findFolder(note.folderId);
        data.trash.unshift({
            id: note.id,
            folderId: note.folderId,
            folderName: folder ? folder.name : '',
            title: note.title,
            html: note.html,
            deletedAt: Date.now(),
            locked: Boolean(note.locked),
        });
        data.trash.length = Math.min(data.trash.length, MAX_TRASH);
    }

    function sortedNotes(list) {
        const arr = [...list];
        const collator = new Intl.Collator(getLanguage(), { numeric: true, sensitivity: 'base' });
        const byName = (a, b) => collator.compare(displayName(a.title), displayName(b.title));
        switch (data.sort) {
            case 'name-asc': return arr.sort(byName);
            case 'name-desc': return arr.sort((a, b) => byName(b, a));
            case 'edited-desc': return arr.sort((a, b) => b.updated - a.updated);
            case 'edited-asc': return arr.sort((a, b) => a.updated - b.updated);
            default: return arr; // orden en que se crearon o movieron
        }
    }

    // Las carpetas siguen el mismo criterio: por nombre, o por su nota editada más recientemente
    function sortedFolders() {
        const arr = [...data.folders];
        const collator = new Intl.Collator(getLanguage(), { numeric: true, sensitivity: 'base' });
        const byName = (a, b) => collator.compare(displayName(a.name), displayName(b.name));
        const stamp = (f) => Math.max(0, ...notesIn(f.id).map((n) => n.updated));
        switch (data.sort) {
            case 'name-asc': return arr.sort(byName);
            case 'name-desc': return arr.sort((a, b) => byName(b, a));
            case 'edited-desc': return arr.sort((a, b) => stamp(b) - stamp(a));
            case 'edited-asc': return arr.sort((a, b) => stamp(a) - stamp(b));
            default: return arr;
        }
    }

    // Botón de ordenar marcado si hay un orden activo; botón de papelera con el número de notas
    trashBtn.dataset.i18nSkip = ''; // este botón gestiona sus propios textos: el traductor no lo toca
    function syncButtons() {
        sortBtn.toggleAttribute('data-active', data.sort !== 'manual');
        const count = data.trash.length;
        const label = count ? `${t('Trash')} (${count})` : t('Trash');
        trashBtn.setAttribute('aria-label', label);
        trashBtn.dataset.tooltip = label;
        if (count) trashBtn.dataset.count = count > 99 ? '99+' : String(count);
        else delete trashBtn.dataset.count;
    }

    // ---------- Mostrar una nota en el editor ----------
    function showNote(note) {
        editor.querySelectorAll('audio').forEach((a) => a.pause());
        stopSpeaking();
        if (shownId && shownId !== note.id) unlocked.delete(shownId); // al salir, se vuelve a bloquear
        shownId = note.id;
        title.textContent = note.title;
        const hidden = Boolean(note.locked) && !unlocked.has(note.id);
        setViewLocked(hidden);
        editor.innerHTML = hidden ? '' : sanitize(note.html);
        editor.scrollTop = 0;
        target = note.folderId;
        // images.js reposiciona (o quita) el marco de selección con estos eventos
        window.dispatchEvent(new Event('resize'));
        resetUndoHistory(); // el historial de "agitar para deshacer" no mezcla notas
        if (hidden) setTimeout(promptUnlock, 150); // el diálogo biométrico sale solo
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

        const isLocked = type === 'note' && Boolean(findNote(id)?.locked);
        const lockBtn = (type === 'note' && lockSupported)
            ? actionButton('lock', type, id,
                `${t(isLocked ? 'Remove lock' : 'Lock note')}: ${name}`,
                t(isLocked ? 'Remove lock' : 'Lock note'),
                isLocked ? UNLOCK : LOCK)
            : null;

        box.append(
            actionButton('rename', type, id, `${rename}: ${name}`, rename, PENCIL),
            ...(lockBtn ? [lockBtn] : []),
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

        row.draggable = !matchMedia('(hover: none)').matches; // en táctil, la pulsación larga abre el menú
        const name = displayName(note.title);
        // Un div con role="button" y no un <button>: Firefox no deja arrastrar una fila que contiene uno
        const open = el('div', 'note-open');
        open.setAttribute('role', 'button');
        open.tabIndex = 0;
        if (active) open.setAttribute('aria-current', 'true');
        if (note.locked) {
            const badge = el('span', 'note-badge');
            badge.innerHTML = LOCK;
            open.append(badge);
        }
        open.append(nameSpan(name));
        row.append(open, actions('note', note.id, name));
        return row;
    }

    function folderBlock(folder) {
        // Una carpeta sin notas no se despliega: no tiene flecha y siempre se ve "abierta"
        const count = notesIn(folder.id).length;
        const collapsed = folder.collapsed && count > 0;
        const box = el('div', 'folder' + (collapsed ? ' collapsed' : '') + (count ? '' : ' empty'));
        box.dataset.folderId = folder.id;

        const head = el('div', 'folder-head');
        const isRenaming = renaming?.type === 'folder' && renaming.id === folder.id;
        const name = displayName(folder.name);

        // Mientras se renombra no es un botón (un campo de texto dentro de un botón no es válido)
        const heading = el(isRenaming ? 'div' : 'button', 'folder-title' + (isRenaming ? ' renaming' : ''));
        if (!isRenaming) {
            heading.type = 'button';
            if (count) heading.setAttribute('aria-expanded', String(!collapsed));
        }
        heading.insertAdjacentHTML('beforeend', icon('CaretDown'));
        heading.append(isRenaming ? renameInput(folder.name) : nameSpan(name));
        heading.insertAdjacentHTML('beforeend', icon('Folder', 'folder-img'));

        head.append(heading);
        if (!isRenaming) head.append(actions('folder', folder.id, name, notesIn(folder.id).length));
        box.append(head, ...sortedNotes(notesIn(folder.id)).map(noteRow));
        return box;
    }

    function render() {
        syncButtons();
        // Si se estaba escribiendo un nombre, no se pierde lo escrito al repintar
        const typing = tree.querySelector('.rename-input');
        if (typing && renaming) renaming.value = typing.value;

        const children = [];
        // La zona de notas sin carpeta se pinta siempre: vacía, solo se ve mientras se arrastra
        const rootBox = el('div', 'notes-root');
        rootBox.dataset.label = t('Drop here to take it out of the folder');
        rootBox.append(...sortedNotes(notesIn(null)).map(noteRow));
        children.push(rootBox);
        children.push(...sortedFolders().map(folderBlock));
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
        capture(); // la nota activa puede tener cambios sin guardar: se copian antes de enviarla a la papelera
        toTrash(removed);
        data.notes.splice(index, 1);
        unlocked.delete(id);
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
        capture();
        notesIn(id).forEach(toTrash); // antes de quitar la carpeta: así se guarda su nombre
        data.folders = data.folders.filter((f) => f.id !== id);
        data.notes = data.notes.filter((n) => !doomed.has(n.id));
        doomed.forEach((noteId) => unlocked.delete(noteId));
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

        // Los botones de lápiz, candado y papelera no deben abrir la nota (ni la vista móvil, ver mobile.js)
        const btn = node.closest('[data-action]');
        if (btn instanceof HTMLElement) {
            e.stopPropagation();
            const { action, type, id } = btn.dataset;
            if (action === 'rename') {
                cancelConfirm();
                renaming = { type, id, value: undefined, fresh: true };
                render();
            } else if (action === 'lock') {
                cancelConfirm();
                toggleLock(id);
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
            target = folder.id;
            if (!notesIn(folder.id).length) return; // carpeta vacía: no hay nada que desplegar
            folder.collapsed = !folder.collapsed;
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

    // ---------- Menú del clic derecho / pulsación larga ----------
    // Sobre una nota o una carpeta: Renombrar, Bloquear (solo notas) y Eliminar.
    // Con el teclado, Shift+F10 o la tecla de menú.
    const menu = el('div', 'ctx-menu');
    menu.hidden = true;
    menu.dataset.i18nSkip = ''; // los textos ya salen traducidos con t()
    menu.setAttribute('role', 'menu');
    document.body.append(menu);

    let menuItem = null;    // { type, id } del elemento sobre el que se abrió
    let menuOpener = null;  // elemento que recupera el foco al cerrar con el teclado
    let menuSure = false;   // Eliminar ya se pulsó una vez
    let lastLongPress = 0;  // hora de la última pulsación larga (protege el menú recién abierto)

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
        const isLocked = type === 'note' && Boolean(findNote(id)?.locked);
        const lockItem = (type === 'note' && lockSupported)
            ? menuButton('lock', t(isLocked ? 'Remove lock' : 'Lock note'), isLocked ? UNLOCK : LOCK)
            : null;
        const del = menuSure
            ? menuButton('delete', t(count ? 'Click again to delete the folder and its notes' : 'Click again to delete'), CHECK, true)
            : menuButton('delete', t(type === 'folder' ? 'Delete folder' : 'Delete note'), TRASH);
        menu.replaceChildren(rename, ...(lockItem ? [lockItem] : []), del);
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
        // El menú nativo de Android puede saltar justo después de una pulsación larga
        if (Date.now() - lastLongPress < 800) { e.preventDefault(); return; }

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
        closeSortMenu();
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

    // ---------- Pulsación larga (táctil): abre el menú; si sigues arrastrando, mueve la nota ----------
    const LONG_PRESS_MS = 450;
    const MOVE_TOLERANCE = 10; // px: antes de la pulsación larga, moverse es scroll
    const DRAG_START = 6;      // px: después de la pulsación larga, moverse es arrastrar
    let pressTimer = null;
    let pressStart = null;
    let longItem = null;       // elemento de la pulsación larga mientras el dedo sigue apoyado
    let touchDrag = null;      // { id, ghost } mientras se arrastra una nota con el dedo

    function cancelPress() {
        clearTimeout(pressTimer);
        pressTimer = null;
        pressStart = null;
    }

    function itemFrom(targetNode) {
        const node = targetNode instanceof Element ? targetNode : null;
        if (!node || node.closest('.rename-input')) return null;
        const row = node.closest('.note');
        if (row instanceof HTMLElement && row.dataset.noteId) {
            return { item: { type: 'note', id: row.dataset.noteId }, opener: row.querySelector('.note-open') };
        }
        const head = node.closest('.folder-head');
        const box = head?.closest('.folder');
        if (head && box instanceof HTMLElement) {
            return { item: { type: 'folder', id: box.dataset.folderId }, opener: head.querySelector('.folder-title') };
        }
        return null;
    }

    // Carpeta de destino bajo el dedo: undefined = fuera de la lista, null = sin carpeta
    function dropTargetAt(x, y) {
        const under = document.elementFromPoint(x, y);
        if (!under || !tree.contains(under)) return undefined;
        const box = folderOf(under);
        return box ? box.dataset.folderId : null;
    }

    function startTouchDrag(id, touch) {
        closeMenu();
        const note = findNote(id);
        if (!note) return;
        const ghost = el('div', 'drag-ghost');
        ghost.dataset.i18nSkip = '';
        ghost.textContent = displayName(note.title);
        document.body.append(ghost);
        touchDrag = { id, ghost };
        dragId = id;
        tree.classList.add('dragging');
        if (note.folderId) tree.classList.add('dragging-out');
        tree.querySelector(`[data-note-id="${id}"]`)?.classList.add('dragging');
        haptic();
        moveTouchDrag(touch);
    }

    function moveTouchDrag(touch) {
        const { ghost, id } = touchDrag;
        ghost.style.left = touch.clientX + 14 + 'px';
        ghost.style.top = touch.clientY - 18 + 'px';
        const folderId = dropTargetAt(touch.clientX, touch.clientY);
        const note = findNote(id);
        if (folderId === undefined || !note || folderId === note.folderId) return highlight(null);
        const box = folderId ? tree.querySelector(`[data-folder-id="${folderId}"]`) : null;
        highlight(box ?? tree.querySelector('.notes-root'));
    }

    function finishTouchDrag(touch, drop) {
        const { ghost, id } = touchDrag;
        const folderId = drop && touch ? dropTargetAt(touch.clientX, touch.clientY) : undefined;
        ghost.remove();
        touchDrag = null;
        longItem = null;
        lastLongPress = Date.now(); // evita el clic fantasma al soltar
        endDrag();
        if (folderId !== undefined) moveNote(id, folderId);
    }

    tree.addEventListener('touchstart', (e) => {
        cancelPress();
        if (e.touches.length !== 1 || touchDrag) return;
        const found = itemFrom(e.target);
        if (!found) return;
        const { clientX: x, clientY: y } = e.touches[0];
        pressStart = { x, y };
        pressTimer = setTimeout(() => {
            pressTimer = null;
            lastLongPress = Date.now();
            longItem = { ...found.item, x, y };
            cancelConfirm();
            closeMenu();
            closeSortMenu();
            haptic();
            // Un poco desplazado, para que no quede justo bajo el dedo
            openMenu(x + 12, y + 12, found.item, found.opener);
        }, LONG_PRESS_MS);
    }, { passive: true });

    // No pasivo: arrastrando una nota se evita que la lista haga scroll
    tree.addEventListener('touchmove', (e) => {
        const t0 = e.touches[0];
        if (touchDrag) {
            if (e.cancelable) e.preventDefault();
            moveTouchDrag(t0);
            return;
        }
        if (longItem?.type === 'note'
            && Math.hypot(t0.clientX - longItem.x, t0.clientY - longItem.y) > DRAG_START) {
            if (e.cancelable) e.preventDefault();
            startTouchDrag(longItem.id, t0);
            return;
        }
        if (!pressStart) return;
        if (Math.hypot(t0.clientX - pressStart.x, t0.clientY - pressStart.y) > MOVE_TOLERANCE) cancelPress();
    }, { passive: false });

    // No pasivo: tras una pulsación larga se evita el clic que Android genera al soltar
    tree.addEventListener('touchend', (e) => {
        cancelPress();
        if (touchDrag) {
            if (e.cancelable) e.preventDefault();
            finishTouchDrag(e.changedTouches[0], true);
            return;
        }
        longItem = null;
        if (Date.now() - lastLongPress < 700 && e.cancelable) e.preventDefault();
    }, { passive: false });

    tree.addEventListener('touchcancel', () => {
        cancelPress();
        longItem = null;
        if (touchDrag) finishTouchDrag(null, false);
    }, { passive: true });
    menu.addEventListener('click', (e) => {
        if (Date.now() - lastLongPress < 500) return; // el toque de soltar no cuenta como elegir
        const btn = e.target instanceof Element ? e.target.closest('[data-action]') : null;
        if (!btn || !menuItem) return;
        const { type, id } = menuItem;

        if (btn.dataset.action === 'lock') {
            closeMenu();
            toggleLock(id);
            return;
        }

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
    document.addEventListener('scroll', () => { if (Date.now() - lastLongPress > 700) closeMenu(); }, true);
    window.addEventListener('resize', () => { if (Date.now() - lastLongPress > 700) closeMenu(); });
    window.addEventListener('blur', () => { if (Date.now() - lastLongPress > 700) closeMenu(); });

    // ---------- Botón de ordenar ----------
    const SORT_LABELS = [
        ['manual', 'Default order'],
        ['name-asc', 'Name (A to Z)'],
        ['name-desc', 'Name (Z to A)'],
        ['edited-desc', 'Last edited (newest first)'],
        ['edited-asc', 'Last edited (oldest first)'],
    ];

    const sortMenu = el('div', 'ctx-menu');
    sortMenu.hidden = true;
    sortMenu.dataset.i18nSkip = ''; // los textos ya salen traducidos con t()
    sortMenu.setAttribute('role', 'menu');
    document.body.append(sortMenu);
    sortBtn.setAttribute('aria-haspopup', 'menu');
    sortBtn.setAttribute('aria-expanded', 'false');

    function buildSortMenu() {
        sortMenu.replaceChildren(...SORT_LABELS.map(([value, label]) => {
            const on = data.sort === value;
            const btn = el('button', 'ctx-item');
            btn.type = 'button';
            btn.setAttribute('role', 'menuitemradio');
            btn.setAttribute('aria-checked', String(on));
            btn.dataset.sort = value;
            const mark = el('span', 'ctx-check'); // el elegido se ve por el check, no solo por el color
            mark.innerHTML = on ? CHECK : '';
            const text = el('span');
            text.textContent = t(label);
            btn.append(mark, text);
            return btn;
        }));
    }

    function closeSortMenu(restoreFocus = false) {
        if (sortMenu.hidden) return;
        sortMenu.hidden = true;
        sortBtn.setAttribute('aria-expanded', 'false');
        if (restoreFocus) sortBtn.focus({ preventScroll: true });
    }

    function openSortMenu() {
        closeMenu();
        buildSortMenu();
        sortMenu.hidden = false;
        sortBtn.setAttribute('aria-expanded', 'true');
        const r = sortBtn.getBoundingClientRect();
        const w = sortMenu.offsetWidth;
        const h = sortMenu.offsetHeight;
        sortMenu.style.left = Math.max(4, Math.min(r.left, innerWidth - w - 4)) + 'px';
        sortMenu.style.top = Math.max(4, Math.min(r.bottom + 6, innerHeight - h - 4)) + 'px';
        sortMenu.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
    }

    sortBtn.addEventListener('click', () => (sortMenu.hidden ? openSortMenu() : closeSortMenu()));

    sortMenu.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-sort]') : null;
        if (!(btn instanceof HTMLElement)) return;
        data.sort = btn.dataset.sort;
        closeSortMenu(true);
        persist();
        render();
    });

    sortMenu.addEventListener('keydown', (e) => {
        const items = [...sortMenu.querySelectorAll('button')];
        const i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
        else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length].focus();
        else if (e.key === 'Home') items[0].focus();
        else if (e.key === 'End') items[items.length - 1].focus();
        else if (e.key === 'Escape') closeSortMenu(true);
        else if (e.key === 'Tab') closeSortMenu();
        else return;
        if (e.key !== 'Tab') e.preventDefault();
    });

    document.addEventListener('pointerdown', (e) => {
        const node = e.target instanceof Node ? e.target : null;
        if (!sortMenu.hidden && node && !sortMenu.contains(node) && !sortBtn.contains(node)) closeSortMenu();
    }, true);
    document.addEventListener('scroll', () => closeSortMenu(), true);
    window.addEventListener('resize', () => closeSortMenu());
    window.addEventListener('blur', () => closeSortMenu());

    // ---------- Papelera ----------
    // Ventana (modal de Bootstrap, como la de ajustes) con las notas eliminadas: restaurar,
    // eliminar para siempre o vaciar. Las dos acciones destructivas piden una segunda pulsación.
    let trashModal = null;
    let trashEl = null;
    let trashList = null;
    let trashEmptyBtn = null;
    let trashSure = null;  // id de la fila (o "all") que espera la segunda pulsación
    let trashTimer = null;

    const TRASH_HTML = `
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable trash-dialog">
          <div class="modal-content settings-menu">
            <div class="modal-body trash-body">
              <div class="trash-head">
                <h2 class="trash-title" id="trash-title">Trash</h2>
                <button type="button" class="btn-close trash-close" data-bs-dismiss="modal" aria-label="Close"></button>
              </div>
              <p class="settings-help">Deleted notes stay here until you delete them forever.</p>
              <div class="trash-list" data-list></div>
              <button type="button" class="btn btn-secondary w-100 mt-2" data-empty>Empty trash</button>
            </div>
          </div>
        </div>`;

    function trashDate(timestamp) {
        try {
            return new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
        } catch {
            return '';
        }
    }

    function resetTrashConfirm() {
        trashSure = null;
        clearTimeout(trashTimer);
    }

    function askTrash(key) {
        trashSure = key;
        clearTimeout(trashTimer);
        trashTimer = setTimeout(() => {
            trashSure = null;
            renderTrash();
        }, CONFIRM_MS);
        renderTrash();
        if (key !== 'all') trashList.querySelector(`[data-trash="delete"][data-id="${key}"]`)?.focus();
    }

    function trashButton(action, id, label, tip, svgIcon, sure = false) {
        const btn = el('button', sure ? 'confirming' : '');
        btn.type = 'button';
        btn.dataset.trash = action;
        btn.dataset.id = id;
        btn.setAttribute('aria-label', label);
        btn.dataset.tooltip = tip;
        btn.innerHTML = svgIcon;
        return btn;
    }

    function trashRow(item) {
        const name = displayName(item.title);
        const row = el('div', 'trash-row');

        const info = el('div', 'trash-info');
        const label = el('span', 'trash-name');
        label.dataset.i18nSkip = '';
        label.textContent = name;
        const meta = el('span', 'trash-meta');
        meta.dataset.i18nSkip = '';
        meta.textContent = [trashDate(item.deletedAt), item.folderName].filter(Boolean).join(' · ');
        info.append(label, meta);

        const sure = trashSure === item.id;
        const del = t(sure ? 'Click again to delete' : 'Delete forever');
        row.append(
            info,
            trashButton('restore', item.id, `${t('Restore')}: ${name}`, t('Restore'), UNDO),
            trashButton('delete', item.id, sure ? del : `${del}: ${name}`, del, sure ? CHECK : TRASH, sure),
        );
        return row;
    }

    function renderTrash() {
        const rows = data.trash.map(trashRow);
        if (!rows.length) {
            const empty = el('p', 'settings-help');
            empty.textContent = t('Trash is empty');
            rows.push(empty);
        }
        trashList.replaceChildren(...rows);
        trashEmptyBtn.disabled = !data.trash.length;
        trashEmptyBtn.classList.toggle('confirming', trashSure === 'all');
        trashEmptyBtn.textContent = t(trashSure === 'all' ? 'Click again to empty the trash' : 'Empty trash');
    }

    function restoreFromTrash(id) {
        const index = data.trash.findIndex((n) => n.id === id);
        if (index < 0) return;
        const [item] = data.trash.splice(index, 1);
        capture();
        data.notes.push({
            id: item.id,
            folderId: findFolder(item.folderId) ? item.folderId : null, // si su carpeta ya no existe, vuelve sin carpeta
            title: item.title,
            html: item.html,
            updated: Date.now(),
            locked: Boolean(item.locked),
        });
        persist();
        render();
        renderTrash();
    }

    function removeFromTrash(id) {
        data.trash = data.trash.filter((n) => n.id !== id);
        resetTrashConfirm();
        persist();
        syncButtons();
        renderTrash();
    }

    function ensureTrash() {
        if (trashEl) return;
        trashEl = el('div', 'modal fade');
        trashEl.tabIndex = -1;
        trashEl.setAttribute('aria-labelledby', 'trash-title');
        trashEl.innerHTML = TRASH_HTML;
        document.body.append(trashEl);
        trashList = trashEl.querySelector('[data-list]');
        trashEmptyBtn = trashEl.querySelector('[data-empty]');
        trashModal = new window.bootstrap.Modal(trashEl);

        trashEl.addEventListener('click', (e) => {
            const btn = e.target instanceof Element ? e.target.closest('[data-trash]') : null;
            if (!(btn instanceof HTMLElement)) return;
            const { trash: action, id } = btn.dataset;
            if (action === 'restore') restoreFromTrash(id);
            else if (trashSure === id) removeFromTrash(id);
            else askTrash(id);
        });

        trashEmptyBtn.addEventListener('click', () => {
            if (trashSure !== 'all') return askTrash('all');
            data.trash = [];
            resetTrashConfirm();
            persist();
            syncButtons();
            renderTrash();
        });

        trashEl.addEventListener('show.bs.modal', () => {
            resetTrashConfirm();
            renderTrash();
        });
        trashEl.addEventListener('hidden.bs.modal', () => {
            resetTrashConfirm();
            trashBtn.focus();
        });
    }

    trashBtn.setAttribute('aria-haspopup', 'dialog');
    trashBtn.addEventListener('click', () => {
        closeMenu();
        closeSortMenu();
        ensureTrash();
        trashModal.show();
    });

    // ---------- Arrastrar notas entre carpetas (con ratón) ----------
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
        closeSortMenu();
        labelLockPanel();
        render();
        if (trashEl) renderTrash();
    });

    // ---------- NFC: la etiqueta guarda la nota (ver settings/nfc.js) ----------
    notesApi.current = () => {
        const note = currentNote();
        if (!note) return null;
        if (note.locked) return null; // una nota bloqueada no se escribe en una etiqueta
        capture();
        return { id: note.id, title: displayName(note.title), text: plainText(editor) };
    };

    notesApi.openOrImport = (payload) => {
        let note = payload.id ? findNote(payload.id) : null;
        if (note) {
            selectNote(note.id); // la nota original, con todo su contenido
        } else {
            capture();
            note = blankNote(null);
            if (payload.id) note.id = payload.id; // así, al volver a leer la etiqueta se abre en vez de duplicarse
            note.title = cleanName(payload.title).trim() || t('New note');
            note.html = textToHtml(payload.text);
            data.notes.push(note);
            data.active = note.id;
            showNote(note);
            persist();
            render();
        }
        // En el móvil, abre el editor (mobile.js escucha los clics en la lista)
        tree.querySelector(`[data-note-id="${note.id}"] .note-open`)?.click();
        return note;
    };

    // Una nota recibida de otro móvil siempre entra como nota nueva: nunca pisa una existente
    notesApi.importNote = (payload) => {
        capture();
        const note = blankNote(null);
        note.title = cleanName(payload.title).trim() || t('New note');
        note.html = textToHtml(payload.text);
        data.notes.push(note);
        data.active = note.id;
        showNote(note);
        persist();
        render();
        tree.querySelector(`[data-note-id="${note.id}"] .note-open`)?.click();
        return note;
    };

    // ---------- Inicio ----------
    showNote(currentNote());
    target = currentNote().folderId;
    persist();
    render();
}