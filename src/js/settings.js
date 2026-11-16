// src/js/settings.js
// Menú de configuración: temas predefinidos, varios temas personalizados y voz de lectura (TTS).

import { ttsSupported, onVoicesChanged, loadVoiceURI, saveVoiceURI } from './tts.js';

const THEME_KEY = 'echonotes-theme';           // tema activo: "system", "dark", "custom:<id>"...
const THEMES_KEY = 'echonotes-custom-themes';  // lista de temas personalizados
const CUSTOM_CSS_KEY = 'echonotes-custom-css'; // variables del tema activo; las lee el script del <head>
const LEGACY_CUSTOM_KEY = 'echonotes-custom';  // versión anterior con un único tema
const CUSTOM_PREFIX = 'custom:';
const MAX_CUSTOM = 10;

// [valor guardado en data-theme, etiqueta]. Los valores deben existir en base.css
const BUILTIN_THEMES = [
    ['system', 'System'],
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['cb-redgreen', 'Ocean'],
    ['cb-blueyellow', 'Rose'],
    ['cb-blueyellow-light', 'Rose Light'],
    ['cb-mono', 'Monochrome'],
];

// Colores que el usuario puede cambiar. El resto de tonos se calculan en base.css
const FIELDS = [
    ['bg', 'Page background'],
    ['main', 'Editor background'],
    ['text', 'Editor text'],
    ['sidebar', 'Sidebar background'],
    ['sidebarText', 'Sidebar text'],
    ['accent', 'Accent (title, logo)'],
];

const DEFAULT_COLORS = {
    bg: '#10151f',
    main: '#1e1e1e',
    text: '#ffffff',
    sidebar: '#1b2741',
    sidebarText: '#ffffff',
    accent: '#738dae',
};

// Variable de base.css de la que se parte al crear un tema nuevo
const SOURCE_VARS = {
    bg: '--background-color',
    main: '--main-color',
    text: '--text-main-color',
    sidebar: '--sidebar-main-color',
    sidebarText: '--text-sidebar-color',
    accent: '--accent-color',
};

// =============== Almacenamiento =============== //
function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}

function write(key, value) {
    try { localStorage.setItem(key, value); } catch { /* sin almacenamiento: dura solo la sesión */ }
}

function parse(json, fallback) {
    try { return JSON.parse(json) ?? fallback; } catch { return fallback; }
}

function newId() {
    return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}

function normalizeColors(raw) {
    const colors = { ...DEFAULT_COLORS };
    for (const key of Object.keys(DEFAULT_COLORS)) {
        if (/^#[0-9a-f]{6}$/i.test(raw?.[key])) colors[key] = raw[key].toLowerCase();
    }
    return colors;
}

function loadThemes() {
    const saved = parse(read(THEMES_KEY), null);
    if (Array.isArray(saved)) {
        return saved
            .filter((t) => t && typeof t.id === 'string')
            .slice(0, MAX_CUSTOM)
            .map((t) => ({ id: t.id, name: String(t.name ?? '').slice(0, 24), colors: normalizeColors(t.colors) }));
    }
    // Migrar el tema único de la versión anterior
    const legacy = read(LEGACY_CUSTOM_KEY);
    if (legacy) return [{ id: newId(), name: 'Custom', colors: normalizeColors(parse(legacy, {})) }];
    return [];
}

function loadActive(themes) {
    const saved = read(THEME_KEY);
    if (saved === 'custom') return themes[0] ? CUSTOM_PREFIX + themes[0].id : 'system'; // versión anterior
    if (BUILTIN_THEMES.some(([value]) => value === saved)) return saved;
    if (saved?.startsWith(CUSTOM_PREFIX) && themes.some((t) => CUSTOM_PREFIX + t.id === saved)) return saved;
    return 'system';
}

// =============== Color =============== //
// Convierte cualquier color CSS ("white", "rgb(...)") a #rrggbb
function toHex(cssColor, fallback) {
    if (!cssColor || !cssColor.trim()) return fallback;
    const probe = document.createElement('span');
    probe.style.color = cssColor.trim();
    document.body.append(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    const nums = rgb.match(/[\d.]+/g);
    if (!nums || nums.length < 3) return fallback;
    return '#' + nums.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('');
}

function luminance(hex) {
    const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

function contrastWarnings(c) {
    const warnings = [];
    const checks = [
        [c.text, c.main, 4.5, 'Editor text is hard to read'],
        [c.sidebarText, c.sidebar, 4.5, 'Sidebar text is hard to read'],
        [c.accent, c.main, 3, 'The accent color is hard to see on the editor'],
    ];
    for (const [fg, bg, min, message] of checks) {
        const ratio = contrast(fg, bg);
        if (ratio < min) warnings.push(`${message} (${ratio.toFixed(1)}:1, aim for ${min}:1 or more).`);
    }
    return warnings;
}

// =============== Voces (TTS) =============== //
function langLabel(tag) {
    try {
        return new Intl.DisplayNames([navigator.language], { type: 'language', languageDisplay: 'standard' }).of(tag) || tag;
    } catch {
        return tag;
    }
}

// Rellena el menú desplegable personalizado con las voces disponibles
function fillVoices(menuContainer, voices, selectCallback) {
    const mine = navigator.language.split('-')[0].toLowerCase();
    const google = voices
        .filter((v) => /^google/i.test(v.name))
        .map((voice) => {
            const tag = voice.lang.replace('_', '-');
            return { voice, label: langLabel(tag), mine: tag.toLowerCase().startsWith(mine) };
        })
        .sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label));

    const total = new Map();
    google.forEach(({ label }) => total.set(label, (total.get(label) || 0) + 1));
    const seen = new Map();

    const saved = loadVoiceURI();

    // Create default option
    let html = `<button type="button" class="font-option ${!saved ? 'selected' : ''}" data-uri="">System default</button>`;

    google.forEach(({ voice, label }) => {
        let text = label;
        if (total.get(label) > 1) {
            const n = (seen.get(label) || 0) + 1;
            seen.set(label, n);
            text = `${label} (${n})`;
        }
        const isSelected = voice.voiceURI === saved ? 'selected' : '';
        html += `<button type="button" class="font-option ${isSelected}" data-uri="${voice.voiceURI}">${text}</button>`;
    });

    menuContainer.innerHTML = html;

    // Attach click events to options
    menuContainer.querySelectorAll('.font-option').forEach((opt) => {
        opt.addEventListener('click', () => {
            const uri = opt.getAttribute('data-uri');
            saveVoiceURI(uri);
            selectCallback(opt.textContent);
            menuContainer.querySelectorAll('.font-option').forEach((o) => o.classList.remove('selected'));
            opt.classList.add('selected');
            menuContainer.closest('.font-dropdown-container')?.classList.remove('open');
        });
    });
}

// =============== Aplicar temas =============== //
// Variables que se escriben en <html> cuando el tema es personalizado
function customVars(c) {
    const dark = luminance(c.main) < 0.18; // decide si los iconos del toolbar van claros u oscuros
    return {
        '--custom-bg': c.bg,
        '--custom-main': c.main,
        '--custom-text': c.text,
        '--custom-sidebar': c.sidebar,
        '--custom-sidebar-text': c.sidebarText,
        '--custom-accent': c.accent,
        '--main-toolbar-btn-color': dark ? 'invert(1)' : 'none',
        '--main-toolbar-font': dark ? 'none' : 'invert(1)',
        'color-scheme': dark ? 'dark' : 'light',
    };
}

function clearCustom() {
    const style = document.documentElement.style;
    for (const name of Object.keys(customVars(DEFAULT_COLORS))) style.removeProperty(name);
}

function applyCustom(colors) {
    const vars = customVars(colors);
    const style = document.documentElement.style;
    for (const [name, value] of Object.entries(vars)) style.setProperty(name, value);
    write(CUSTOM_CSS_KEY, Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';'));
}

function applyTheme(active, themes) {
    const root = document.documentElement;
    clearCustom();
    if (active === 'system') {
        delete root.dataset.theme;
    } else if (active.startsWith(CUSTOM_PREFIX)) {
        root.dataset.theme = 'custom';
        const theme = themes.find((t) => CUSTOM_PREFIX + t.id === active);
        if (theme) applyCustom(theme.colors);
    } else {
        root.dataset.theme = active;
    }
}

// Colores del tema que se está viendo ahora, para empezar un tema nuevo desde ahí
function readCurrentColors() {
    const computed = getComputedStyle(document.documentElement);
    const colors = {};
    for (const [key, variable] of Object.entries(SOURCE_VARS)) {
        colors[key] = toHex(computed.getPropertyValue(variable), DEFAULT_COLORS[key]);
    }
    return colors;
}
// =============== Menú =============== //
/**
 * @param {Object} opts
 * @param {HTMLElement} opts.button  botón que abre el menú (#settings-btn)
 */
export function initSettings({ button }) {
    let themes = loadThemes();
    let active = loadActive(themes);
    write(THEMES_KEY, JSON.stringify(themes)); // guarda también la migración
    write(THEME_KEY, active);
    applyTheme(active, themes);

    // `menu` es la capa oscura que cubre la pantalla; el popup vive dentro
    const menu = document.createElement('div');
    menu.className = 'settings-overlay';
    menu.innerHTML = `
    <div class="settings-menu" role="dialog" aria-modal="true" aria-label="Settings">

        <nav class="settings-nav" role="tablist" aria-orientation="vertical" aria-label="Settings sections">
            <p class="settings-nav-title">Settings</p>
            <button type="button" role="tab" class="settings-tab" id="settings-tab-theme"
                    aria-controls="settings-panel-theme" aria-selected="true" data-tab="theme">Theme</button>
            ${ttsSupported ? `
            <button type="button" role="tab" class="settings-tab" id="settings-tab-tts"
                    aria-controls="settings-panel-tts" aria-selected="false" tabindex="-1" data-tab="tts">Text to speech</button>` : ''}
        </nav>

        <div class="settings-content">
            <button type="button" class="settings-close" aria-label="Close settings" data-close>&#10005;</button>

            <!-- ===== Theme ===== -->
            <section class="settings-panel" role="tabpanel" id="settings-panel-theme"
                     aria-labelledby="settings-tab-theme" data-panel="theme">
                <h2>Theme</h2>
                <div role="group" aria-label="Theme" data-list></div>

                <button type="button" class="settings-link" data-new>New custom theme</button>

                <div class="settings-custom" id="settings-editor" data-editor hidden>
                    <label class="settings-field">
                        <span>Theme name</span>
                        <input type="text" class="settings-name" data-name maxlength="24" autocomplete="off">
                    </label>
                    ${FIELDS.map(([key, label]) => `
                        <label class="settings-color">
                            <span>${label}</span>
                            <input type="color" data-key="${key}">
                        </label>`).join('')}
                    <p class="settings-warning" role="status" aria-live="polite" hidden></p>
                    <div class="settings-actions">
                        <button type="button" class="settings-link" data-duplicate>Duplicate</button>
                        <button type="button" class="settings-link" data-delete>Delete</button>
                    </div>
                    <button type="button" class="settings-link" data-done>Done</button>
                </div>
            </section>

            ${ttsSupported ? `
            <!-- ===== Text to speech ===== -->
            <section class="settings-panel" role="tabpanel" id="settings-panel-tts"
                     aria-labelledby="settings-tab-tts" data-panel="tts" hidden>
                <h2>Text to speech</h2>
                <p class="settings-help">Voice used by the "Read aloud" button in the toolbar.</p>
                <div class="font-dropdown-container settings-tts-container">
                    <button type="button" class="font-type-btn settings-tts-btn" aria-label="TTS Voice">
                        <span id="tts-voice-label">System default</span>
                        <img src="assets/CaretDown.png" alt="">
                    </button>
                    <div class="font-menu" id="tts-voice-menu"></div>
                </div>
            </section>` : ''}
        </div>
    </div>`;
    document.body.append(menu);

    const list = menu.querySelector('[data-list]');
    const newBtn = menu.querySelector('[data-new]');
    const editor = menu.querySelector('[data-editor]');
    const nameInput = menu.querySelector('[data-name]');
    const colorInputs = menu.querySelectorAll('input[type="color"]');
    const warning = menu.querySelector('.settings-warning');
    const duplicateBtn = menu.querySelector('[data-duplicate]');
    const deleteBtn = menu.querySelector('[data-delete]');
    let deleteTimer = null;
    let editingId = null; // id del tema personalizado cuyo editor está abierto (null = cerrado)

    // --- Desplegable de voz (TTS) ---
    const ttsContainer = menu.querySelector('.settings-tts-container');
    const ttsBtn = menu.querySelector('.settings-tts-btn');
    const ttsVoiceMenu = menu.querySelector('#tts-voice-menu');
    const ttsVoiceLabel = menu.querySelector('#tts-voice-label');

    if (ttsBtn && ttsContainer) {
        ttsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            ttsContainer.classList.toggle('open');
        });
    }

    // Cierra el desplegable al pulsar en otra parte del popup
    menu.addEventListener('click', (e) => {
        if (ttsContainer && !(e.target instanceof Element && e.target.closest('.font-dropdown-container'))) {
            ttsContainer.classList.remove('open');
        }
    });

    if (ttsVoiceMenu) {
        onVoicesChanged((voices) => {
            fillVoices(ttsVoiceMenu, voices, (label) => {
                if (ttsVoiceLabel) ttsVoiceLabel.textContent = label;
            });
            const currentSelected = ttsVoiceMenu.querySelector('.font-option.selected');
            if (currentSelected && ttsVoiceLabel) {
                ttsVoiceLabel.textContent = currentSelected.textContent;
            }
        });
    }

    // --- Secciones de la barra lateral ---
    const tabs = [...menu.querySelectorAll('[data-tab]')];
    const panels = [...menu.querySelectorAll('[data-panel]')];

    function showTab(name, { focus = false } = {}) {
        tabs.forEach((tab) => {
            const on = tab.dataset.tab === name;
            tab.setAttribute('aria-selected', String(on));
            tab.tabIndex = on ? 0 : -1;
            if (on && focus) tab.focus();
        });
        panels.forEach((panel) => { panel.hidden = panel.dataset.panel !== name; });
        ttsContainer?.classList.remove('open');
    }

    tabs.forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.tab)));

    // Flechas arriba/abajo, Home y End para moverse entre secciones
    menu.querySelector('.settings-nav').addEventListener('keydown', (e) => {
        const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
        let next = -1;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % tabs.length;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = tabs.length - 1;
        if (next < 0) return;
        e.preventDefault();
        showTab(tabs[next].dataset.tab, { focus: true });
    });

    const activeCustom = () => themes.find((t) => CUSTOM_PREFIX + t.id === active) || null;
    // El editor solo se abre para el tema activo y cuando el usuario lo pide
    const editingTheme = () => {
        const theme = activeCustom();
        return theme && theme.id === editingId ? theme : null;
    };
    const saveThemes = () => write(THEMES_KEY, JSON.stringify(themes));

    // --- Lista de temas (los nombres se insertan como texto, nunca como HTML) ---
    function radioRow(value, label) {
        const row = document.createElement('label');
        row.className = 'settings-option';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'theme';
        input.value = value;
        input.checked = value === active;
        const text = document.createElement('span');
        text.textContent = label;
        row.append(input, text);
        return row;
    }

    // Tema personalizado: el radio lo aplica y el botón "Edit" abre su editor.
    // El botón va fuera del <label> para que pulsarlo no cambie de tema.
    function customRow(theme) {
        const name = theme.name.trim() || 'Untitled';
        const isEditing = theme.id === editingId;

        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'settings-edit';
        edit.dataset.editId = theme.id;
        edit.textContent = isEditing ? 'Close' : 'Edit';
        edit.setAttribute('aria-label', `${isEditing ? 'Close editor for' : 'Edit'} ${name}`);
        edit.setAttribute('aria-expanded', String(isEditing));
        edit.setAttribute('aria-controls', 'settings-editor');

        const row = document.createElement('div');
        row.className = 'settings-row';
        row.append(radioRow(CUSTOM_PREFIX + theme.id, name), edit);
        return row;
    }

    function renderList() {
        list.replaceChildren(
            ...BUILTIN_THEMES.map(([value, label]) => radioRow(value, label)),
            ...themes.map(customRow),
        );
        const full = themes.length >= MAX_CUSTOM;
        newBtn.disabled = full;
        newBtn.textContent = full ? `Limit reached (${MAX_CUSTOM} custom themes)` : 'New custom theme';
    }

    // --- Editor del tema personalizado activo ---
    function resetDeleteButton() {
        clearTimeout(deleteTimer);
        deleteBtn.textContent = 'Delete';
        deleteBtn.classList.remove('confirming');
    }

    function showWarnings(colors) {
        const warnings = contrastWarnings(colors);
        warning.textContent = warnings.join('\n');
        warning.hidden = warnings.length === 0;
    }

    function renderEditor() {
        const theme = editingTheme();
        editor.hidden = !theme;
        resetDeleteButton();
        if (!theme) return;
        nameInput.value = theme.name;
        colorInputs.forEach((input) => { input.value = theme.colors[input.dataset.key]; });
        duplicateBtn.disabled = themes.length >= MAX_CUSTOM;
        showWarnings(theme.colors);
    }

    function selectTheme(value, { edit = false } = {}) {
        active = value;
        editingId = edit && value.startsWith(CUSTOM_PREFIX) ? value.slice(CUSTOM_PREFIX.length) : null;
        write(THEME_KEY, active);
        applyTheme(active, themes);
        renderList();
        renderEditor();
    }

    function addTheme(name, colors) {
        const theme = { id: newId(), name, colors };
        themes.push(theme);
        saveThemes();
        selectTheme(CUSTOM_PREFIX + theme.id, { edit: true });
        nameInput.focus();
        nameInput.select();
    }

    // --- Eventos ---
    menu.addEventListener('change', (e) => {
        if (e.target instanceof HTMLInputElement && e.target.name === 'theme') selectTheme(e.target.value);
    });

    // Cambiar un color: se ve en directo
    menu.addEventListener('input', (e) => {
        const theme = editingTheme();
        if (!theme || !(e.target instanceof HTMLInputElement)) return;
        if (e.target.dataset.key) {
            theme.colors[e.target.dataset.key] = e.target.value.toLowerCase();
            saveThemes();
            applyCustom(theme.colors);
            showWarnings(theme.colors);
        } else if (e.target === nameInput) {
            theme.name = nameInput.value.slice(0, 24);
            saveThemes();
            renderList();
        }
    });

    // Un tema nuevo parte de los colores del tema que se está viendo
    newBtn.addEventListener('click', () => {
        if (themes.length < MAX_CUSTOM) addTheme(`My theme ${themes.length + 1}`, readCurrentColors());
    });

    duplicateBtn.addEventListener('click', () => {
        const theme = activeCustom();
        if (theme && themes.length < MAX_CUSTOM) {
            addTheme(`${theme.name.trim() || 'Untitled'} copy`.slice(0, 24), { ...theme.colors });
        }
    });

    // Borrar pide una segunda pulsación para confirmar (sin diálogos del navegador)
    deleteBtn.addEventListener('click', () => {
        const theme = activeCustom();
        if (!theme) return;
        if (!deleteBtn.classList.contains('confirming')) {
            deleteBtn.textContent = 'Click again to delete';
            deleteBtn.classList.add('confirming');
            deleteTimer = setTimeout(resetDeleteButton, 3000);
            return;
        }
        themes = themes.filter((t) => t !== theme);
        saveThemes();
        selectTheme('system');
    });

    // Botón "Edit" / "Close" de cada tema personalizado
    list.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-edit-id]') : null;
        if (!(btn instanceof HTMLElement)) return;
        const id = btn.dataset.editId;

        if (id === editingId) {
            editingId = null; // ya estaba abierto: se cierra
            renderList();
            renderEditor();
        } else if (active === CUSTOM_PREFIX + id) {
            editingId = id; // ya es el tema activo: solo se abre el editor
            renderList();
            renderEditor();
        } else {
            selectTheme(CUSTOM_PREFIX + id, { edit: true }); // se activa y se abre
        }
        list.querySelector(`[data-edit-id="${id}"]`)?.focus();
    });

    menu.querySelector('[data-done]').addEventListener('click', () => {
        const id = editingId;
        editingId = null;
        renderList();
        renderEditor();
        list.querySelector(`[data-edit-id="${id}"]`)?.focus();
    });

    renderList();
    renderEditor();

    // --- Abrir / cerrar el popup ---
    function setOpen(open) {
        menu.classList.toggle('open', open);
        button.setAttribute('aria-expanded', String(open));
        if (open) {
            ttsContainer?.classList.remove('open');
            menu.querySelector('.settings-tab[aria-selected="true"]')?.focus();
        }
    }

    const isOpen = () => menu.classList.contains('open');

    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');

    button.addEventListener('click', () => setOpen(!isOpen()));

    menu.querySelector('[data-close]').addEventListener('click', () => {
        setOpen(false);
        button.focus();
    });

    // Pulsar en la capa oscura (fuera del popup) lo cierra
    menu.addEventListener('mousedown', (e) => {
        if (e.target === menu) setOpen(false);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isOpen()) {
            setOpen(false);
            button.focus();
        }
    });
}