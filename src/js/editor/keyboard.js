//Tab key
export function initKeyboard(main_text){
    main_text.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab') return;

        e.preventDefault(); // Tab nunca saca el foco del editor

        const selection = window.getSelection();
        if (!selection.rangeCount) return;

        const node = selection.anchorNode;
        const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        const enLista = element.closest('li');

        if (enLista) {
            // Dentro de una lista: crear / deshacer sub-listas
            // @ts-ignore
            document.execCommand(e.shiftKey ? 'outdent' : 'indent');
        } else if (e.shiftKey) {
            // Shift+Tab fuera de lista: quitar hasta 4 espacios antes del cursor
            quitIndentation(selection);
        } else {
            // Tab fuera de lista: insertar sangría de 4 espacios
            // @ts-ignore
            document.execCommand('insertText', false, '\u00A0\u00A0\u00A0\u00A0');
        }
    });
}

// Quita hasta 4 espacios no separables justo antes del cursor
function quitIndentation(selection) {
    if (!selection.isCollapsed) return;

    const node = selection.anchorNode;
    if (node.nodeType !== Node.TEXT_NODE) return;

    const offset = selection.anchorOffset;
    const antes = node.textContent.slice(0, offset);
    const match = antes.match(/[\u00A0 ]{1,4}$/);
    if (!match) return;

    const range = document.createRange();
    range.setStart(node, offset - match[0].length);
    range.setEnd(node, offset);
    range.deleteContents();
}