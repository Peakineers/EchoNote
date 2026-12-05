// electron/preload.js
// Avisa a la página de que se ejecuta dentro de la app de escritorio (window.desktop).
// Lo usa speech-to-text.js: el reconocimiento de voz nativo de Chromium no funciona en Electron
// (necesita claves de Google), así que se usa directamente Whisper en local.

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('desktop', { platform: process.platform });