# EchoNotes

A note-taking web app with a rich text editor, voice dictation and read-aloud. Built with plain JavaScript (ES modules), CSS and Bootstrap 5, with no framework.

## Features

**Editor**
- Bold, italic and underline.
- Font family and size (dropdown or typed in).
- Text and highlight color, with a palette, standard colors, a free color picker and gradients.
- Bulleted and numbered lists, with nested lists via `Tab` / `Shift+Tab`.
- 4-space indentation with `Tab` outside lists.

**Voice**
- **Dictation**: uses the Web Speech API when the browser supports it. If it doesn't (Firefox, Brave...) or if it fails, it switches automatically to **local Whisper** (`Xenova/whisper-tiny` via transformers.js), so audio never leaves the device. The model is downloaded the first time and then cached. Works in the editor and in the search bar.
- **Read aloud**: reads the current selection or, if there is none, the whole note. The voice is chosen in Settings.

**Interface**
- Resizable sidebar (drag, keyboard, or double-click to reset) that can be collapsed with the hamburger button.
- Folders that can be minimized.
- Custom tooltips with keyboard support.
- Accessibility in mind: ARIA roles, visible focus, `prefers-reduced-motion`, and states that don't rely on color alone.

**Settings**
- **Theme**: System, Light, Dark, Ocean, Rose, Rose Light and Monochrome (designed for different types of color blindness), plus up to 10 custom themes with contrast warnings.
- **Language**: English and Spanish (or the system language).
- **Text to speech**: choose the read-aloud voice.
- **About**: app information.

## Project status

Work in progress. The following is **not** implemented yet:
- Creating, saving, searching, sorting or deleting notes. The notes and the folder in the sidebar are placeholders.
- The add folder, add note, sort, trash, widgets, audio and picture buttons.

Editor content is not saved when the page is reloaded.

## Requirements

- Node.js and npm (only to install Bootstrap).
- A modern browser. Native dictation works in Chrome, Edge and Safari. Everywhere else, local Whisper is used, which needs a connection the first time to download the model and microphone permission.

## Getting started

```bash
npm install
```

Serve the **project root** with any static server (for example Vite or the VS Code Live Server extension) and open `src/index.html`. The paths to `/node_modules/...` and `/src/...` are absolute, so the server must start from the root.

```bash
npx vite
# then open http://localhost:5173/src/index.html
```

> The microphone and speech synthesis require `localhost` or HTTPS.

## Structure

```
├── package.json
└── src
    ├── index.html
    ├── css
    │   ├── style.css              # entry point (the order of the @imports matters)
    │   ├── base.css               # variables and themes
    │   ├── bootstrap-bridge.css   # makes Bootstrap use the theme variables
    │   ├── layout/                # editor, sidebar, resizing, folder tree
    │   ├── components/            # toolbar, color picker, tooltip, dictation
    │   └── settings/              # styles for each settings panel
    └── js
        ├── main.js                # startup and formatting buttons
        ├── editor/                # keyboard (Tab)
        ├── components/            # color picker, tooltips
        ├── voice/                 # speech-to-text, whisper-engine, tts
        ├── layout/                # sidebar-resize, sidebar-toggle, folder-toggle
        ├── settings/              # settings popup and one file per section
        └── i18n/                  # interface translation and locales/
```

## Storage

Everything is stored in `localStorage`. If it isn't available, settings last only for the session.

| Key | Contents |
|---|---|
| `echonotes-theme` | Active theme |
| `echonotes-custom-themes` | List of custom themes |
| `echonotes-custom-css` | Variables of the active theme (read by the `<head>` script to avoid flashing) |
| `echonotes-language` | Interface language |
| `echonotes-tts-voice` | Read-aloud voice (`voiceURI`) |
| `echonotes-sidebar-width` | Sidebar width |
| `echonotes-sidebar-collapsed` | Whether the sidebar is collapsed |

## Extending

**Add a language**
1. Create `src/js/i18n/locales/xx.js` with a `{ 'English text': 'translation' }` dictionary.
2. Import it and add it to `LANGUAGES` in `src/js/i18n/index.js`.

English is the base language: the strings in the code are the keys. Don't reuse the same translation for different keys, because the translator wouldn't know how to map it back to English.

**Add a settings section**
1. Create a file in `src/js/settings/` that exports `{ id, label, html(), init(root) }`.
2. Add it to `PANELS` in `src/js/settings/index.js`.
3. If it needs styles, create its CSS file and import it in `src/css/settings/index.css`.

**Add a theme**
1. Define its variables in `src/css/base.css` under `:root[data-theme="..."]`.
2. Add it to `BUILTIN_THEMES` in `src/js/settings/theme-panel.js`.
3. Add its name to `es.js`.

## Built with

- JavaScript (ES modules), HTML and CSS
- [Bootstrap](https://getbootstrap.com/) 5.3
- Web Speech API (recognition and synthesis)
- [transformers.js](https://github.com/huggingface/transformers.js) with Whisper (local dictation)
- `document.execCommand` for editor formatting