// =============== imports =============== //
import { initKeyboard } from './editor/keyboard.js';
import { initColorPicker } from './components/color-picker.js';
import { initTooltips } from './components/tooltip.js';
import { initSettings } from './settings/index.js';
import { initTTS } from './voice/tts.js';
import { initSpeech } from './voice/speech-to-text.js';
import { initSidebarResize } from './layout/sidebar-resize.js';
import { initSidebarToggle } from './layout/sidebar-toggle.js';
import { initI18n } from './i18n/index.js';
import { initMobile } from './layout/mobile.js';
import { initImages } from './editor/images.js';
import { initAudio } from './editor/audio.js';
import { initHandwriting } from './editor/handwriting.js';
import { initNotes } from './notes/notes.js';
import { initHandwritingPad } from './editor/handwriting-pad.js';
import { initSensors } from './settings/sensors.js';
import { initLock } from './settings/lock.js';
import { initNfc } from './settings/nfc.js';

const safe = (name, fn) => {
    try { fn(); } catch (err) { console.error(`Init failed: ${name}`, err); }
};

// =============== DOM References =============== //
const main_text = document.getElementById('main-text');
const bold_btn = document.getElementById('bold-btn');
const italic_btn = document.getElementById('italic-btn');
const underline_btn = document.getElementById('underline-btn');
const bulletPoint_btn = document.getElementById('bulletPoint-btn');
const numPoints_btn = document.getElementById('numPoints-btn');
const fontType_btn = document.getElementById('font-type-btn');

const fontLabel = fontType_btn.querySelector('span');
const sizeInput = document.getElementById('font-size-input');
const sizeOptions = document.querySelectorAll('.size-option');

const DEFAULT_SIZE = 11;

// =============== Selection helpers =============== //
// El input de tamaño le quita el foco al editor, así que guardamos la selección
let savedRange = null;


document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (sel.rangeCount && main_text.contains(sel.anchorNode)) {
        savedRange = sel.getRangeAt(0).cloneRange();
    }
});

function restoreSelection() {
    if (!savedRange) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
}

// =============== Helpers =============== //
function format(command, value = null) {
    // @ts-ignore
    document.execCommand(command, false, value);
    main_text.focus();
}

// execCommand('fontSize') solo admite 1-7: se usa 7 como marca
// y luego se sustituye por el tamaño real en px
function applyFontSize(px) {
    // @ts-ignore
    document.execCommand('fontSize', false, '7');
    main_text.querySelectorAll('font[size="7"]').forEach((el) => {
        el.removeAttribute('size');
        el.style.fontSize = px + 'px';
    });
    main_text.focus();
}

function closeAllDropdowns(except = null) {
    document.querySelectorAll('.font-dropdown-container.open').forEach((c) => {
        if (c !== except) c.classList.remove('open');
    });
}

// Evita que los botones roben la selección del editor
document.querySelectorAll('.toolitems button').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
});

// =============== Formatting buttons =============== //
bold_btn.addEventListener('click', () => format('bold'));
italic_btn.addEventListener('click', () => format('italic'));
underline_btn.addEventListener('click', () => format('underline'));
bulletPoint_btn.addEventListener('click', () => format('insertUnorderedList'));
numPoints_btn.addEventListener('click', () => format('insertOrderedList'));

// =============== Dropdowns (abrir / cerrar) =============== //
document.querySelectorAll('.font-dropdown-container').forEach((container) => {
    const btn = container.querySelector('button');
    btn.addEventListener('click', () => {
        closeAllDropdowns(container);
        container.classList.toggle('open');
    });
});

document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.font-dropdown-container')) {
        closeAllDropdowns();
    }
});

// =============== Font family =============== //
const fontOptions = document.querySelectorAll('#font-menu .font-option');

fontOptions.forEach((option) => {
    option.addEventListener('click', () => {
        const fontFamily = option.style.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
        format('fontName', fontFamily);

        fontLabel.textContent = option.textContent;
        fontLabel.style.fontFamily = option.style.fontFamily; // <-- nuevo
        fontOptions.forEach((o) => o.classList.remove('selected'));
        option.classList.add('selected');

        closeAllDropdowns();
    });
});
// =============== Font size =============== //
function markSelectedSize(size) {
    sizeOptions.forEach((opt) => {
        opt.classList.toggle('selected', opt.dataset.size === String(size));
    });
}

function setSize(value) {
    const size = Math.min(Math.max(parseInt(value, 10) || DEFAULT_SIZE, 1), 200);
    sizeInput.value = size;
    markSelectedSize(size);
    restoreSelection();
    applyFontSize(size+5);
}

// Elegir desde el desplegable
sizeOptions.forEach((option) => {
    option.addEventListener('click', () => {
        setSize(option.dataset.size);
        closeAllDropdowns();
    });
});

// Escribir a mano: solo números, y aplicar con Enter
sizeInput.addEventListener('input', () => {
    sizeInput.value = sizeInput.value.replace(/\D/g, '');
});

sizeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        setSize(sizeInput.value);
    }
});

// Si se sale del campo vacío, restaurar el valor por defecto
sizeInput.addEventListener('blur', () => {
    if (!sizeInput.value) sizeInput.value = DEFAULT_SIZE;
});

// Marcar el tamaño por defecto al cargar
markSelectedSize(DEFAULT_SIZE);

const initialFont = [...fontOptions].find((o) => o.textContent.trim() === fontLabel.textContent.trim());
if (initialFont) {
    fontLabel.style.fontFamily = initialFont.style.fontFamily;
    initialFont.classList.add('selected');
}
// =============== Init =============== //
safe('lock', () => initLock()); // primero, para tapar las notas cuanto antes

safe('keyboard', () => initKeyboard(main_text));
safe('textColor', () => initColorPicker({
    container: document.getElementById('text-color-dropdown'),
    editor: main_text,
}));
safe('highlightColor', () => initColorPicker({
    container: document.getElementById('highlight-color-dropdown'),
    editor: main_text,
    command: 'hiliteColor',
    initial: '#FFFF00',
    auto: 'transparent',
    autoLabel: 'No color',
    autoIcon: 'none',
}));
safe('tooltips', () => initTooltips());
safe('settings', () => initSettings({ button: document.getElementById('settings-btn') }));
safe('tts', () => initTTS({ button: document.getElementById('tts-btn'), source: main_text }));
safe('dictation', () => initSpeech({ button: document.getElementById('mic2-btn'), target: main_text }));
safe('searchDictation', () => initSpeech({
    button: document.querySelector('.mic'),
    target: document.querySelector('.search-bar input'),
}));
safe('sidebarResize', () => initSidebarResize({ sidebar: document.querySelector('.sidebar') }));
safe('sidebarToggle', () => initSidebarToggle({
    button: document.querySelector('.btn-menu'),
    sidebar: document.querySelector('.sidebar'),
}));
safe('i18n', () => initI18n());
safe('mobile', () => initMobile({
    sidebar: document.querySelector('.sidebar'),
    backBtn: document.querySelector('.btn-back'),
    toolbar: document.querySelector('.main-toolbar'),
    moreBtn: document.getElementById('toolbar-more-btn'),
}));
safe('images', () => initImages({ editor: main_text }));
safe('audio', () => initAudio({ editor: main_text, button: document.getElementById('music-btn') }));

let handwriting = null;
safe('handwriting', () => {
    handwriting = initHandwriting({ editor: main_text, button: document.getElementById('handwriting-btn') });
});
safe('handwritingPad', () => initHandwritingPad({
    button: document.getElementById('handwriting-pad-btn'),
    onSubmit: (file) => handwriting?.scan(file),
}));

safe('notes', () => initNotes({
    tree: document.getElementById('notes-tree'),
    editor: main_text,
    title: document.querySelector('main > h1'),
    addNoteBtn: document.getElementById('add-note-btn'),
    addFolderBtn: document.getElementById('add-folder-btn'),
    sortBtn: document.getElementById('sort-btn'),
    trashBtn: document.getElementById('trash-btn'),
}));
safe('sensors', () => initSensors({ editor: main_text }));

safe('nfc', () => initNfc());