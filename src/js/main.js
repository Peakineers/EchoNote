// =============== imports =============== //
import { initKeyboard } from './keyboard.js';

// =============== DOM References =============== //
const main_text = document.getElementById('main-text'); // Editor (contenteditable)
const bold_btn = document.getElementById('bold-btn');
const italic_btn = document.getElementById('italic-btn');
const underline_btn = document.getElementById('underline-btn');
const bulletPoint_btn = document.getElementById('bulletPoint-btn');
const numPoints_btn = document.getElementById('numPoints-btn');
const fontBtn = document.getElementById('font-type-btn');
const fontMenu = document.getElementById('font-menu');
const fontLabel = fontBtn.querySelector('span');

// =============== Helpers =============== //
function format(command, value = null) {
    // @ts-ignore
    document.execCommand(command, false, value);
    main_text.focus();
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

// =============== Font menu =============== //
fontBtn.addEventListener('click', () => {
    fontMenu.classList.toggle('open');
});

document.querySelectorAll('.font-option').forEach((option) => {
    option.addEventListener('click', () => {
        const fontFamily = option.style.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
        format('fontName', fontFamily);
        fontLabel.textContent = option.textContent;
        fontMenu.classList.remove('open');
    });
});

document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.font-dropdown-container')) {
        fontMenu.classList.remove('open');
    }
});

// =============== Init =============== //
initKeyboard(main_text);