/********************toolbar buttons*************************/
//Textarea
const main_text = document.getElementById('main-text');

// Bold button
const bold_btn = document.getElementById('bold-btn');

bold_btn.addEventListener('click', () => {
    const start = main_text.selectionStart;
    const end = main_text.selectionEnd;

    const text = main_text.value;

    const before = text.substring(0, start);
    const selected = text.substring(start, end);
    const after = text.substring(end);

    main_text.value = `${before}<b>${selected}</b>${after}`;

    main_text.focus();
    main_text.setSelectionRange(start, end + 7);
});

const folder_btn = document.getElementById('folder-btn');

folder_btn.addEventListener('click', () => {
    const folder = folder_btn.closest('.folder');
    folder.classList.toggle('collapsed');

    const folderImg = folder_btn.querySelector('.folder-img');
    folderImg.classList.remove('folder-bounce');
    void folderImg.offsetWidth; // Forces browser reflow to restart animation
    folderImg.classList.add('folder-bounce');
});

const settings_btn = document.getElementById('settings-btn');

settings_btn.addEventListener('click', () => {
    settings_btn.classList.toggle('rotate');
});

const fontContainer = document.querySelector('.font-dropdown-container');
const fontTypeBtn = document.getElementById('font-type-btn');
const fontLabel = fontTypeBtn.querySelector('span');
const fontOptions = document.querySelectorAll('.font-option');

fontTypeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fontContainer.classList.toggle('open');
});

fontOptions.forEach(option => {
    option.addEventListener('click', () => {
        fontOptions.forEach(opt => opt.classList.remove('selected'));
        option.classList.add('selected');

        const selectedFont = option.style.fontFamily;
        fontLabel.textContent = option.textContent.trim();
        
        fontLabel.style.fontFamily = selectedFont;
        main_text.style.fontFamily = selectedFont;

        fontContainer.classList.remove('open');
    });
});

document.addEventListener('click', (e) => {
    if (!fontContainer.contains(e.target)) {
        fontContainer.classList.remove('open');
    }
});