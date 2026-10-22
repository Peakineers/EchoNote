/********************toolbar buttons*************************/
//Textarea
const main_text = document.getElementById('main-text');

// Bold button
const bold_btn = document.getElementById('bold-btn');

bold_btn.addEventListener('click', () => {
  const selection = window.getSelection();
    
    if (!selection.rangeCount || !main_text.contains(selection.anchorNode)) return;

    const range = selection.getRangeAt(0);
    
    if (range.collapsed) return;

    const b = document.createElement('b');
    
    try {
        b.appendChild(range.extractContents());
        range.insertNode(b);

        selection.removeAllRanges();
        const newRange = document.createRange();
        newRange.selectNodeContents(b);
        selection.addRange(newRange);
    } catch (e) {
        console.error("No se pudo aplicar la negrita:", e);
    }

    main_text.focus(); 
});