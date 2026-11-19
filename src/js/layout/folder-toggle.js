// src/js/layout/folder-toggle.js
// Contraer / expandir carpetas al pulsar su título. Usa delegación de eventos,
// así que también funciona con las carpetas que se creen más adelante.
// Los estilos (.folder.collapsed) ya están en sidebar.css.

function syncState(title, folder) {
    title.setAttribute('aria-expanded', String(!folder.classList.contains('collapsed')));
}

export function initFolderToggle() {
    // Estado inicial para lectores de pantalla
    document.querySelectorAll('.folder').forEach((folder) => {
        const title = folder.querySelector('.folder-title');
        if (title) syncState(title, folder);
    });

    document.addEventListener('click', (e) => {
        const title = e.target instanceof Element ? e.target.closest('.folder-title') : null;
        const folder = title?.closest('.folder');
        if (!title || !folder) return;

        folder.classList.toggle('collapsed');
        syncState(title, folder);
    });
}