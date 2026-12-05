// electron/main.js
// Proceso principal de la app de escritorio. Abre EchoNotes en una ventana.
//
// La app sirve los archivos del proyecto con un protocolo propio (app://echonotes/...) en vez de
// file://, por tres motivos:
//   - index.html usa rutas absolutas (/node_modules/..., /src/...): con app://echonotes la raíz es
//     la raíz del proyecto, igual que con el servidor estático del navegador.
//   - Los módulos ES (<script type="module">) no cargan desde file://.
//   - El origen es siempre el mismo, así que localStorage (notas y ajustes) y la caché del modelo
//     de dictado se conservan entre sesiones. Un servidor local con puerto aleatorio los perdería.

const { app, BrowserWindow, Menu, protocol, net, session, shell, screen, systemPreferences } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const SCHEME = 'app';
const ORIGIN = `${SCHEME}://echonotes`;
const ROOT = path.join(__dirname, '..'); // raíz del proyecto (dentro de app.asar al empaquetar)

// Solo se sirve lo que la app necesita (no package.json, .git, etc.)
const SERVED = ['src/', 'node_modules/bootstrap/dist/'];

// Debe llamarse antes de que la app esté lista
protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// ---------- Protocolo app:// ----------
function registerAppProtocol() {
    protocol.handle(SCHEME, (request) => {
        const { pathname } = new URL(request.url);
        const relative = decodeURIComponent(pathname).replace(/^\/+/, '') || 'src/index.html';
        const file = path.normalize(path.join(ROOT, relative));

        const inside = file.startsWith(ROOT + path.sep);
        const allowed = SERVED.some((prefix) => path.relative(ROOT, file).split(path.sep).join('/').startsWith(prefix));
        if (!inside || !allowed) return new Response('Forbidden', { status: 403 });

        return net.fetch(pathToFileURL(file).toString()).catch(() => new Response('Not found', { status: 404 }));
    });
}

// ---------- Permisos (micrófono para el dictado y las notas de voz) ----------
function setupPermissions() {
    const ses = session.defaultSession;
    const allowed = (permission) => permission === 'media' || permission === 'clipboard-sanitized-write';

    ses.setPermissionCheckHandler((_wc, permission, origin) => origin.startsWith(ORIGIN) && allowed(permission));

    ses.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
        if (!details.requestingUrl.startsWith(ORIGIN) || !allowed(permission)) return callback(false);
        // macOS pide además su propio permiso del sistema para el micrófono
        if (permission === 'media' && process.platform === 'darwin' && details.mediaTypes?.includes('audio')) {
            try {
                return callback(await systemPreferences.askForMediaAccess('microphone'));
            } catch {
                return callback(false);
            }
        }
        callback(true);
    });
}

// ---------- Tamaño y posición de la ventana ----------
const STATE_FILE = path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
    const fallback = { width: 1200, height: 800, maximized: false };
    try {
        const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        const state = {
            width: Math.max(360, Number(saved.width) || fallback.width),
            height: Math.max(500, Number(saved.height) || fallback.height),
            maximized: Boolean(saved.maximized),
        };
        // La posición solo se usa si sigue cayendo dentro de alguna pantalla (por si se quitó un monitor)
        const visible = screen.getAllDisplays().some(({ workArea: a }) =>
            saved.x >= a.x && saved.y >= a.y && saved.x < a.x + a.width && saved.y < a.y + a.height);
        if (visible) Object.assign(state, { x: saved.x, y: saved.y });
        return state;
    } catch {
        return fallback;
    }
}

function saveWindowState(win) {
    try {
        const maximized = win.isMaximized();
        const bounds = maximized ? win.getNormalBounds() : win.getBounds();
        fs.writeFileSync(STATE_FILE, JSON.stringify({ ...bounds, maximized }));
    } catch { /* no es grave: la próxima vez se abre con el tamaño por defecto */ }
}

// ---------- Ventana ----------
function createWindow() {
    const state = loadWindowState();
    const iconFile = path.join(ROOT, 'src/assets/favicon.ico');

    const win = new BrowserWindow({
        width: state.width,
        height: state.height,
        x: state.x,
        y: state.y,
        minWidth: 360, // la interfaz móvil entra por debajo de 640 px de ancho
        minHeight: 500,
        show: false, // se muestra al estar lista, sin pantalla en blanco
        backgroundColor: '#10151f',
        autoHideMenuBar: true, // en Windows y Linux el menú aparece con Alt
        icon: fs.existsSync(iconFile) ? iconFile : undefined,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            spellcheck: true,
        },
    });

    if (state.maximized) win.maximize();
    win.once('ready-to-show', () => win.show());
    win.on('close', () => saveWindowState(win));

    // Los enlaces externos (por ejemplo, "Get an API key") se abren en el navegador, no en la app
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/i.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });

    // La ventana nunca sale de la app (por ejemplo, al soltar un archivo fuera del editor)
    win.webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith(ORIGIN + '/')) event.preventDefault();
    });

    // Electron no trae menú contextual: se crea el de copiar / pegar y el de corrección ortográfica.
    // (El de las notas y carpetas lo pinta la propia app y no pasa por aquí.)
    win.webContents.on('context-menu', (_event, params) => {
        const template = [];
        if (params.misspelledWord) {
            for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
                template.push({ label: suggestion, click: () => win.webContents.replaceMisspelling(suggestion) });
            }
            if (template.length) template.push({ type: 'separator' });
        }
        if (params.isEditable) {
            template.push(
                { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
                { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
            );
        } else if (params.selectionText) {
            template.push({ role: 'copy' });
        }
        if (template.length) Menu.buildFromTemplate(template).popup({ window: win });
    });

    win.loadURL(`${ORIGIN}/src/index.html`);
    return win;
}

// ---------- Menú de la aplicación ----------
// En macOS hace falta un menú con "Edición" para que funcionen Cmd+C, Cmd+V, etc.
function buildMenu() {
    const isMac = process.platform === 'darwin';
    const template = [
        ...(isMac ? [{ role: 'appMenu' }] : []),
        { role: 'editMenu' },
        {
            label: 'View',
            submenu: [
                { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
                { type: 'separator' },
                { role: 'togglefullscreen' },
                // Recargar y las herramientas de desarrollo solo al ejecutar con "npm start"
                ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
            ],
        },
        { role: 'windowMenu' },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Arranque ----------
// Solo una ventana de la app a la vez: dos instancias compartirían (y pisarían) el mismo localStorage
if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        const [win] = BrowserWindow.getAllWindows();
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.focus();
    });

    if (process.platform === 'win32') app.setAppUserModelId('com.echonotes.app');

    app.whenReady().then(() => {
        registerAppProtocol();
        setupPermissions();
        buildMenu();
        createWindow();

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
}