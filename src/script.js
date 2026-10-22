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
});
