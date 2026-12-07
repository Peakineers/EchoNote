// src/js/editor/audio.js
// Notas de voz, como en WhatsApp: se pulsa el botón del audio, se graba con el micrófono
// y al terminar se inserta en la nota un reproductor propio con la forma de onda de la grabación.
//   - Botón "Add audio": empieza a grabar; pulsarlo otra vez termina y añade el audio.
//   - Mientras graba aparece una barra con el tiempo, "cancelar" (papelera) y "añadir" (check).
//   - Esc cancela. Las grabaciones de menos de 1 segundo se descartan (pulsación accidental).
// Reproductor: botón de play / pausa, onda que se rellena al avanzar (clic o arrastre para moverse,
// flechas del teclado ±5 s), tiempo, velocidad (1× / 1,5× / 2×) y papelera.
// La grabación se guarda como data: URL dentro del contenido de la nota.
// Necesita micrófono y localhost o HTTPS.

import { t, onLanguageChange } from '../i18n/index.js';

const MAX_SECONDS = 300; // 5 minutos: al llegar se termina solo
const MIN_SECONDS = 1;
const BARS = 40;         // barras de la onda
const SEEK_STEP = 5;     // segundos que mueven las flechas
const SPEEDS = [1, 1.5, 2];
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

const svg = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

const TRASH = svg('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>' +
    '<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>');
const CHECK = svg('<path d="M20 6 9 17l-5-5"/>');
const GRIP = svg('<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/>' +
    '<circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/>' +
    '<circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></g>');
const ANCHOR = svg('<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>');
// Play y pausa en UN solo SVG: con dos SVG el botón los reparte uno al lado del otro y el play se descentra
const PLAY_PAUSE = svg('<path class="i-play" d="M8 5v14l11-7z" fill="currentColor"/>' +
    '<g class="i-pause" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></g>');

const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

const formatTime = (seconds) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function readFile(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

// Altura de cada barra (0-100) según el volumen real de la grabación.
// Si el navegador no puede decodificarla, se usa una onda de relleno.
async function computePeaks(blob) {
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
        ctx.close?.();
        const data = buffer.getChannelData(0);
        const size = Math.max(1, Math.floor(data.length / BARS));
        const raw = [];
        for (let i = 0; i < BARS; i++) {
            let max = 0;
            for (let j = i * size; j < Math.min((i + 1) * size, data.length); j += 8) {
                max = Math.max(max, Math.abs(data[j]));
            }
            raw.push(max);
        }
        const top = Math.max(...raw) || 1;
        return raw.map((v) => Math.round(Math.sqrt(v / top) * 100)); // la raíz realza los sonidos suaves
    } catch {
        return Array.from({ length: BARS }, (_, i) =>
            Math.round(30 + 55 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.63))));
    }
}

/**
 * @param {Object} opts
 * @param {HTMLElement} opts.editor  el contenteditable (#main-text)
 * @param {HTMLElement} opts.button  botón "Add audio" (graba)
 */
export function initAudio({ editor, button }) {
    let savedRange = null;   // el cursor del editor, por si se pierde al grabar
    let recorder = null;
    let stream = null;
    let chunks = [];
    let startedAt = 0;
    let elapsed = 0;
    let ticker = null;
    let discard = false;
    let insertAt = null;     // dónde se insertará la grabación
    let tipTimer = null;
    let message = '';        // aviso temporal en el tooltip del botón

    document.addEventListener('selectionchange', () => {
        const sel = getSelection();
        if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
    });

    // ---------- Botón: texto, tooltip y estado ----------
    button.dataset.i18nSkip = ''; // este botón gestiona sus propios textos: el traductor no lo toca
    button.setAttribute('aria-pressed', 'false');

    function syncButton() {
        const recording = Boolean(recorder);
        const label = t(recording ? 'Stop recording' : 'Add audio');
        button.classList.toggle('listening', recording);
        button.setAttribute('aria-pressed', String(recording));
        button.setAttribute('aria-label', label);
        button.dataset.tooltip = message || label;
    }

    function notify(text) {
        message = text;
        syncButton();
        clearTimeout(tipTimer);
        tipTimer = setTimeout(() => { message = ''; syncButton(); }, 4000);
    }

    onLanguageChange(syncButton);
    syncButton();

    // ---------- Barra de grabación ----------
    const pill = document.createElement('div');
    pill.className = 'rec-pill';
    pill.hidden = true;
    pill.innerHTML = `
        <span class="rec-dot" aria-hidden="true"></span>
        <span class="rec-label" role="status">Recording</span>
        <span class="rec-time" aria-hidden="true">0:00</span>
        <button type="button" class="rec-cancel" aria-label="Cancel recording" data-tooltip="Cancel recording">${TRASH}</button>
        <button type="button" class="rec-done" aria-label="Stop and add" data-tooltip="Stop and add">${CHECK}</button>`;
    document.body.append(pill);

    const timeEl = pill.querySelector('.rec-time');
    pill.addEventListener('mousedown', (e) => e.preventDefault()); // no le quita el foco al editor
    pill.querySelector('.rec-cancel').addEventListener('click', () => stop(false));
    pill.querySelector('.rec-done').addEventListener('click', () => stop(true));

    // Junto al botón: debajo si está en la mitad superior de la pantalla, encima si está abajo (móvil)
    function positionPill() {
        if (pill.hidden) return;
        const r = button.getBoundingClientRect();
        const w = pill.offsetWidth;
        const h = pill.offsetHeight;
        const top = r.top > innerHeight / 2 ? r.top - h - 10 : r.bottom + 10;
        const left = clamp(r.left + r.width / 2 - w / 2, 8, Math.max(8, innerWidth - w - 8));
        pill.style.top = Math.max(8, top) + 'px';
        pill.style.left = left + 'px';
    }
    window.addEventListener('resize', positionPill);
    document.addEventListener('scroll', positionPill, true);

    // ---------- Grabar ----------
    function currentRange() {
        const sel = getSelection();
        if (sel.rangeCount && editor.contains(sel.anchorNode)) return sel.getRangeAt(0).cloneRange();
        return savedRange ? savedRange.cloneRange() : null;
    }

    async function start() {
        if (recorder) return;
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            return notify(t('Recording is not supported in this browser'));
        }
        insertAt = currentRange();
        // Se pausa lo que esté sonando para que no se cuele en la grabación
        editor.querySelectorAll('audio').forEach((a) => a.pause());

        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
            console.warn('Audio recording failed:', err);
            const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
            const missing = err?.name === 'NotFoundError';
            return notify(t(
                denied ? 'Microphone access was denied'
                : missing ? 'No microphone was found'
                : 'Could not start recording'
            ));
        }

        const mimeType = MIME_TYPES.find((m) => MediaRecorder.isTypeSupported?.(m));
        try {
            recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        } catch {
            releaseStream();
            return notify(t('Could not start recording'));
        }

        chunks = [];
        discard = false;
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = onStopped;
        recorder.start();

        startedAt = Date.now();
        timeEl.textContent = formatTime(0);
        pill.hidden = false;
        positionPill();
        ticker = setInterval(() => {
            const seconds = (Date.now() - startedAt) / 1000;
            timeEl.textContent = formatTime(seconds);
            if (seconds >= MAX_SECONDS) stop(true);
        }, 250);
        syncButton();
    }

    function stop(save) {
        if (!recorder || recorder.state === 'inactive') return;
        elapsed = (Date.now() - startedAt) / 1000;
        discard = !save || elapsed < MIN_SECONDS;
        recorder.stop(); // onStopped se encarga del resto
    }

    function releaseStream() {
        stream?.getTracks().forEach((track) => track.stop());
        stream = null;
    }

    async function onStopped() {
        clearInterval(ticker);
        ticker = null;
        releaseStream();
        pill.hidden = true;

        const type = recorder?.mimeType || chunks[0]?.type || 'audio/webm';
        recorder = null;
        syncButton();
        if (discard || !chunks.length) return;

        try {
            const blob = new Blob(chunks, { type });
            const [src, peaks] = await Promise.all([readFile(blob), computePeaks(blob)]);
            insertBlock(src, Math.round(elapsed), peaks, insertAt);
        } catch (err) {
            console.warn('Could not insert audio:', err);
            notify(t('Could not start recording'));
        }
        chunks = [];
    }

    button.addEventListener('click', () => (recorder ? stop(true) : start()));
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && recorder) stop(false);
    });

    // ---------- Insertar la grabación en la nota ----------
    // Los textos se crean con t() porque dentro del editor el traductor del DOM no actúa
    function buildBlock(src, seconds, peaks) {
        const wrap = document.createElement('div');
        wrap.className = 'audio-wrap';
        wrap.contentEditable = 'false';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', t('Voice note'));
        wrap.dataset.duration = String(seconds);

        const bars = peaks
            .map((v) => `<span class="audio-bar" style="height:${Math.round(15 + v * 0.85)}%"></span>`)
            .join('');

        wrap.innerHTML = `
            <span class="audio-grip" role="button" tabindex="0" aria-label="${t('Move audio')}"
                  data-tooltip="${t('Move audio')}">${GRIP}</span>
            <button type="button" class="audio-play" aria-label="${t('Play')}" aria-pressed="false">${PLAY_PAUSE}</button>
            <div class="audio-wave" role="slider" tabindex="0" aria-label="${t('Seek')}"
                 aria-valuemin="0" aria-valuemax="${seconds}" aria-valuenow="0">${bars}</div>
            <span class="audio-time">${formatTime(seconds)}</span>
            <button type="button" class="audio-speed" aria-label="${t('Playback speed')}"
                    data-tooltip="${t('Playback speed')}">1×</button>
            <button type="button" class="audio-dock" aria-label="${t('Anchor to text')}"
                    data-tooltip="${t('Anchor to text')}">${ANCHOR}</button>
            <button type="button" class="audio-delete" aria-label="${t('Delete audio')}"
                    data-tooltip="${t('Delete audio')}">${TRASH}</button>
            <audio preload="metadata"></audio>`;
        wrap.querySelector('audio').src = src;
        return wrap;
    }

    function insertBlock(src, seconds, peaks, range) {
        const wrap = buildBlock(src, seconds, peaks);
        const after = document.createElement('div'); // línea vacía para seguir escribiendo
        after.append(document.createElement('br'));

        editor.focus();
        const sel = getSelection();
        let r = range;
        if (!r || !editor.contains(r.startContainer)) {
            r = document.createRange();
            r.selectNodeContents(editor);
            r.collapse(false); // sin cursor previo: al final de la nota
        }
        r = r.cloneRange();
        r.deleteContents();
        r.insertNode(after);
        r.insertNode(wrap);

        // El cursor queda en la línea de debajo del audio
        const caret = document.createRange();
        caret.setStart(after, 0);
        caret.collapse(true);
        sel.removeAllRanges();
        sel.addRange(caret);
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // ---------- Reproductor ----------
    const audioOf = (wrap) => wrap.querySelector('audio');

    // Chrome graba en WebM sin duración: se usa la que se midió al grabar
    function durationOf(wrap) {
        const audio = audioOf(wrap);
        return Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : Number(wrap.dataset.duration) || 0;
    }

    // Refresca la onda, el tiempo y los botones según el estado del <audio>
    function sync(wrap) {
        const audio = audioOf(wrap);
        if (audio.dataset.fixing) return; // se está corrigiendo la duración: no se refleja
        const total = durationOf(wrap);
        const ratio = total ? clamp(audio.currentTime / total, 0, 1) : 0;
        const playing = !audio.paused;

        wrap.querySelectorAll('.audio-bar').forEach((bar, i, all) => {
            bar.classList.toggle('played', i / all.length < ratio);
        });

        // En reposo se ve la duración total; al reproducir, el tiempo transcurrido
        wrap.querySelector('.audio-time').textContent =
            formatTime(playing || audio.currentTime > 0 ? audio.currentTime : total);

        wrap.classList.toggle('playing', playing);
        const play = wrap.querySelector('.audio-play');
        play.setAttribute('aria-pressed', String(playing));
        play.setAttribute('aria-label', t(playing ? 'Pause' : 'Play'));

        wrap.querySelector('.audio-wave').setAttribute('aria-valuenow', String(Math.round(audio.currentTime)));
    }

    function togglePlay(wrap) {
        const audio = audioOf(wrap);
        if (audio.paused) audio.play().catch((err) => console.warn('Could not play audio:', err));
        else audio.pause();
    }

    function seekTo(wrap, seconds) {
        const total = durationOf(wrap);
        if (!total) return;
        audioOf(wrap).currentTime = clamp(seconds, 0, total);
        sync(wrap);
    }

    function seekFromPointer(wave, clientX) {
        const wrap = wave.closest('.audio-wrap');
        const r = wave.getBoundingClientRect();
        seekTo(wrap, clamp((clientX - r.left) / r.width, 0, 1) * durationOf(wrap));
    }

    editor.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target : null;
        const wrap = target?.closest('.audio-wrap');
        if (!target || !wrap) return;

        if (target.closest('.audio-play')) {
            togglePlay(wrap);
        } else if (target.closest('.audio-speed')) {
            const audio = audioOf(wrap);
            const next = SPEEDS[(SPEEDS.indexOf(audio.playbackRate) + 1) % SPEEDS.length];
            audio.playbackRate = next;
            target.closest('.audio-speed').textContent = `${next}×`;
        } else if (target.closest('.audio-dock')) {
            dockWrap(wrap);
        } else if (target.closest('.audio-delete')) {
            audioOf(wrap).pause();
            wrap.remove();
            editor.dispatchEvent(new Event('input', { bubbles: true }));
            editor.focus();
        }
    });

    // ---------- Mover el audio por la nota (como una imagen) ----------
    // Al arrastrar el asa, el audio deja de seguir el texto y flota donde se suelte.
    // El botón de la chincheta lo devuelve a su sitio dentro del texto.
    const isFloating = (wrap) => wrap.dataset.mode === 'float';

    function floatWrap(wrap) {
        if (isFloating(wrap)) return;
        const r = wrap.getBoundingClientRect();
        const er = editor.getBoundingClientRect();
        wrap.style.left = Math.max(0, r.left - er.left + editor.scrollLeft - editor.clientLeft) + 'px';
        wrap.style.top = Math.max(0, r.top - er.top + editor.scrollTop - editor.clientTop) + 'px';
        wrap.dataset.mode = 'float'; // aparece el botón de anclar...
        // ...y se le suma su ancho, si no la onda se aprieta y se monta sobre el tiempo
        const dock = wrap.querySelector('.audio-dock');
        const gap = parseFloat(getComputedStyle(wrap).columnGap) || 0;
        wrap.style.width = Math.min(r.width + dock.offsetWidth + gap, editor.clientWidth) + 'px';
    }

    function dockWrap(wrap) {
        delete wrap.dataset.mode;
        wrap.style.left = wrap.style.top = wrap.style.width = '';
    }

    function moveWrap(wrap, left, top) {
        const maxLeft = Math.max(0, editor.clientWidth - 60); // siempre queda visible un trozo
        wrap.style.left = clamp(left, 0, maxLeft) + 'px';
        wrap.style.top = Math.max(0, top) + 'px';
    }

    // Android: la pulsación larga abre el menú / selección y cancela el arrastre
    editor.addEventListener('contextmenu', (e) => {
        if (e.target instanceof Element && e.target.closest('.audio-grip')) e.preventDefault();
    });
    // touchstart no pasivo: impide que el navegador empiece a hacer scroll o seleccionar
    editor.addEventListener('touchstart', (e) => {
        if (e.target instanceof Element && e.target.closest('.audio-grip')) e.preventDefault();
    }, { passive: false });
    editor.addEventListener('pointerdown', (e) => {
        const grip = e.target instanceof Element ? e.target.closest('.audio-grip') : null;
        const wrap = grip?.closest('.audio-wrap');
        if (!grip || !wrap || e.button !== 0) return;
        e.preventDefault();
        floatWrap(wrap);
        grip.setPointerCapture(e.pointerId);
        wrap.classList.add('moving');
        const start = {
            x: e.clientX,
            y: e.clientY,
            left: parseFloat(wrap.style.left) || 0,
            top: parseFloat(wrap.style.top) || 0,
        };
        grip.onpointermove = (ev) => moveWrap(wrap, start.left + ev.clientX - start.x, start.top + ev.clientY - start.y);
        const end = () => {
            grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
            wrap.classList.remove('moving');
        };
        grip.onpointerup = grip.onpointercancel = end;
    });

    // Teclado en el asa: flechas mueven 10 px (Mayús: 40 px)
    editor.addEventListener('keydown', (e) => {
        const grip = e.target instanceof Element ? e.target.closest('.audio-grip') : null;
        const wrap = grip?.closest('.audio-wrap');
        if (!grip || !wrap) return;
        const step = e.shiftKey ? 40 : 10;
        const dx = { ArrowLeft: -step, ArrowRight: step }[e.key] ?? 0;
        const dy = { ArrowUp: -step, ArrowDown: step }[e.key] ?? 0;
        if (!dx && !dy) return;
        e.preventDefault();
        floatWrap(wrap);
        moveWrap(wrap, (parseFloat(wrap.style.left) || 0) + dx, (parseFloat(wrap.style.top) || 0) + dy);
    });

    // Moverse por la onda: clic o arrastre
    editor.addEventListener('pointerdown', (e) => {
        const wave = e.target instanceof Element ? e.target.closest('.audio-wave') : null;
        if (!wave || e.button !== 0) return;
        e.preventDefault();
        wave.setPointerCapture(e.pointerId);
        seekFromPointer(wave, e.clientX);
        wave.onpointermove = (ev) => seekFromPointer(wave, ev.clientX);
        const end = () => { wave.onpointermove = wave.onpointerup = wave.onpointercancel = null; };
        wave.onpointerup = wave.onpointercancel = end;
    });

    // Teclado en la onda: flechas ±5 s, Inicio / Fin, Espacio o Intro para reproducir
    editor.addEventListener('keydown', (e) => {
        const wave = e.target instanceof Element ? e.target.closest('.audio-wave') : null;
        const wrap = wave?.closest('.audio-wrap');
        if (!wave || !wrap) return;
        const audio = audioOf(wrap);
        if (e.key === 'ArrowLeft') seekTo(wrap, audio.currentTime - SEEK_STEP);
        else if (e.key === 'ArrowRight') seekTo(wrap, audio.currentTime + SEEK_STEP);
        else if (e.key === 'Home') seekTo(wrap, 0);
        else if (e.key === 'End') seekTo(wrap, durationOf(wrap));
        else if (e.key === ' ' || e.key === 'Enter') togglePlay(wrap);
        else return;
        e.preventDefault();
    });

    // Los eventos de medios no burbujean: se escuchan en captura
    for (const type of ['timeupdate', 'pause', 'ended', 'seeked']) {
        editor.addEventListener(type, (e) => {
            const wrap = e.target instanceof Element ? e.target.closest('.audio-wrap') : null;
            if (!wrap) return;
            if (type === 'ended') audioOf(wrap).currentTime = 0; // vuelve al principio
            sync(wrap);
        }, true);
    }

    // Solo suena un audio a la vez
    editor.addEventListener('play', (e) => {
        editor.querySelectorAll('audio').forEach((a) => { if (a !== e.target) a.pause(); });
        const wrap = e.target instanceof Element ? e.target.closest('.audio-wrap') : null;
        if (wrap) sync(wrap);
    }, true);

    // Chrome graba en WebM sin duración: sin esto no se puede mover por la onda
    editor.addEventListener('loadedmetadata', (e) => {
        const audio = e.target;
        if (!(audio instanceof HTMLAudioElement) || audio.duration !== Infinity) return;
        audio.dataset.fixing = '1';
        audio.currentTime = 1e101;
        audio.addEventListener('timeupdate', () => {
            audio.currentTime = 0;
            delete audio.dataset.fixing;
        }, { once: true });
    }, true);
}