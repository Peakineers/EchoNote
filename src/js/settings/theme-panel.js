// src/js/settings/theme-panel.js
// Sección "Theme": temas predefinidos y varios temas personalizados.
// init() también aplica el tema guardado al arrancar la app.

import { read, write, parse, newId } from './storage.js';
import {
    lightSensorSupported, isAutoThemeOn, setAutoThemeOn, enableAutoTheme, disableAutoTheme,
} from './light-sensor.js';

let autoTheme = null; // "light" | "dark" mientras el tema automático manda; null = el elegido por el usuario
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

// =============== Datos =============== //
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

// =============== Logo =============== //
const LOGO_NAVY = '#13316b'; // color original de la "E"

function toHsl(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    const l = max - d / 2;
    if (!d) return [0, 0, l];
    const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}

function fromHsl(h, s, l) {
    const channel = (n) => {
        const k = (n + h / 30) % 12;
        const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(v * 255).toString(16).padStart(2, '0');
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const clamp = (v) => Math.min(1, Math.max(0, v));

// Aplica al acento el mismo cambio de tono que convierte el acento por defecto en el azul original
function logoMark(accent, reference) {
    if (accent === reference) return LOGO_NAVY;
    const [h, s, l] = toHsl(accent);
    const [refH, refS, refL] = toHsl(reference);
    const [navyH, navyS, navyL] = toHsl(LOGO_NAVY);
    const hue = (h + navyH - refH + 360) % 360;
    const sat = s === 0 ? 0 : clamp(s + navyS - refS); // los grises siguen siendo grises
    const light = clamp((l * navyL) / Math.max(refL, 0.01)); // proporcional: no llega a negro
    return fromHsl(hue, sat, light);
}

// Acento del tema por defecto, leído de base.css
function readDefaultAccent() {
    const root = document.documentElement;
    const theme = root.dataset.theme;
    delete root.dataset.theme;
    const { accent } = readCurrentColors();
    if (theme !== undefined) root.dataset.theme = theme;
    return accent;
}

function updateLogo() {
    const { accent, sidebarText } = readCurrentColors();
    const style = document.documentElement.style;
    style.setProperty('--logo-bg', sidebarText);
    style.setProperty('--logo-mark', logoMark(accent, readDefaultAccent()));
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
    updateLogo();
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

// =============== Sección =============== //
export const themePanel = {
    id: 'theme',
    label: 'Theme',

    html() {
        return `
        <h2>Theme</h2>
                <label class="form-check settings-option d-flex align-items-center gap-2 mb-1 ps-2">
            <input class="form-check-input m-0 float-none flex-shrink-0" type="checkbox" data-auto-light>
            <span>Change theme with ambient light</span>
        </label>
        <p class="settings-help px-2" data-auto-help>Light theme in bright places, dark theme in dim ones.</p>
        <div role="group" aria-label="Theme" data-list></div>

        <button type="button" class="btn btn-secondary w-100 text-start mt-2" data-new>New custom theme</button>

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
            <div class="d-flex gap-2">
                <button type="button" class="btn btn-secondary flex-fill mt-2" data-duplicate>Duplicate</button>
                <button type="button" class="btn btn-secondary flex-fill mt-2" data-delete>Delete</button>
            </div>
            <button type="button" class="btn btn-secondary w-100 text-center mt-2" data-done>Done</button>
        </div>`;
    },

    /** @param {HTMLElement} root  el <section> de esta sección */
    init(root) {
        let themes = loadThemes();
        let active = loadActive(themes);
        write(THEMES_KEY, JSON.stringify(themes)); // guarda también la migración
        write(THEME_KEY, active);
        applyTheme(active, themes);
        // El tema System cambia con el modo claro/oscuro del sistema operativo
        matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateLogo);

        const list = root.querySelector('[data-list]');
        const newBtn = root.querySelector('[data-new]');
        const editor = root.querySelector('[data-editor]');
        const nameInput = root.querySelector('[data-name]');
        const colorInputs = root.querySelectorAll('input[type="color"]');
        const warning = root.querySelector('.settings-warning');
        const duplicateBtn = root.querySelector('[data-duplicate]');
        const deleteBtn = root.querySelector('[data-delete]');
                const autoBox = root.querySelector('[data-auto-light]');
        const autoHelp = root.querySelector('[data-auto-help]');
        const AUTO_HELP = autoHelp.textContent;

        let fadeTimer = null;
        const onAuto = (name) => {
            const root = document.documentElement;
            // Se activa la transición justo antes de cambiar y se quita al terminar
            root.classList.add('theme-fading');
            clearTimeout(fadeTimer);
            fadeTimer = setTimeout(() => root.classList.remove('theme-fading'), 1000);
            autoTheme = name;
            applyTheme(active, themes);
        };
        async function turnAutoOn() {
            const ok = await enableAutoTheme(onAuto);
            autoBox.checked = ok;
            setAutoThemeOn(ok);
            autoHelp.textContent = ok ? AUTO_HELP : 'Could not read the light sensor';
            return ok;
        }

        if (!lightSensorSupported) {
            autoBox.disabled = true;
            autoHelp.textContent = 'Not available on this device';
        } else if (isAutoThemeOn()) {
            autoBox.checked = true;
            turnAutoOn();
        }

        autoBox.addEventListener('change', async () => {
            if (autoBox.checked) {
                await turnAutoOn();
            } else {
                setAutoThemeOn(false);
                autoHelp.textContent = AUTO_HELP;
                await disableAutoTheme();
                autoTheme = null;
                applyTheme(active, themes);
            }
        });
        let deleteTimer = null;
        let editingId = null; // id del tema personalizado cuyo editor está abierto (null = cerrado)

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
            row.className = 'form-check settings-option d-flex align-items-center gap-2 mb-0 ps-2';
            const input = document.createElement('input');
            input.className = 'form-check-input m-0 float-none flex-shrink-0';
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
            edit.className = 'btn btn-secondary btn-sm settings-edit';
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
        root.addEventListener('change', (e) => {
            if (e.target instanceof HTMLInputElement && e.target.name === 'theme') selectTheme(e.target.value);
        });

        // Cambiar un color o el nombre: se ve en directo
        root.addEventListener('input', (e) => {
            const theme = editingTheme();
            if (!theme || !(e.target instanceof HTMLInputElement)) return;
            if (e.target.dataset.key) {
                theme.colors[e.target.dataset.key] = e.target.value.toLowerCase();
                saveThemes();
                if (!autoTheme) applyCustom(theme.colors);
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

        root.querySelector('[data-done]').addEventListener('click', () => {
            const id = editingId;
            editingId = null;
            renderList();
            renderEditor();
            list.querySelector(`[data-edit-id="${id}"]`)?.focus();
        });

        renderList();
        renderEditor();

        return {
            // Al cambiar de sección o cerrar el popup se cancela la confirmación de borrado
            reset: resetDeleteButton,
        };
    },
};
function applyTheme(active, themes) {
    const root = document.documentElement;
    const effective = autoTheme ?? active;
    clearCustom();
    if (effective === 'system') {
        delete root.dataset.theme;
    } else if (effective.startsWith(CUSTOM_PREFIX)) {
        root.dataset.theme = 'custom';
        const theme = themes.find((t) => CUSTOM_PREFIX + t.id === effective);
        if (theme) applyCustom(theme.colors);
    } else {
        root.dataset.theme = effective;
    }
    updateLogo();
}