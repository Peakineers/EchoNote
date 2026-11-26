// src/js/components/color-picker.js
// Genera el selector de color dentro de ".color-grid" y aplica el color al editor.

const THEME = [
  ["#FFFFFF", "#F2F2F2", "#D9D9D9", "#BFBFBF", "#A6A6A6", "#7F7F7F"],
  ["#000000", "#7F7F7F", "#595959", "#404040", "#262626", "#0D0D0D"],
  ["#E7E6E6", "#D0CECE", "#AEAAAA", "#757070", "#3B3838", "#181717"],
  ["#44546A", "#D6DCE4", "#ADB9CA", "#8497B0", "#323F4F", "#222A35"],
  ["#4472C4", "#D9E2F3", "#B4C6E7", "#8EAADB", "#2F5496", "#1F3864"],
  ["#ED7D31", "#FBE5D6", "#F8CBAD", "#F4B183", "#C55A11", "#843C0C"],
  ["#A5A5A5", "#EDEDED", "#DBDBDB", "#C9C9C9", "#7B7B7B", "#525252"],
  ["#FFC000", "#FFF2CC", "#FFE699", "#FFD966", "#BF9000", "#7F6000"],
  ["#5B9BD5", "#DEEBF7", "#BDD7EE", "#9DC3E6", "#2E75B6", "#1F4E79"],
  ["#70AD47", "#E2F0D9", "#C5E0B4", "#A9D18E", "#548235", "#385723"],
];
const STANDARD = ["#C00000", "#FF0000", "#FFC000", "#FFFF00", "#92D050", "#00B050", "#00B0F0", "#0070C0", "#002060", "#7030A0"];
const GRADIENTS = [
  "linear-gradient(90deg,#4472C4,#5B9BD5)", "linear-gradient(90deg,#ED7D31,#FFC000)",
  "linear-gradient(90deg,#70AD47,#FFFF00)", "linear-gradient(90deg,#7030A0,#FF0000)",
  "linear-gradient(90deg,#000000,#7F7F7F)", "linear-gradient(90deg,#002060,#00B0F0)",
  "linear-gradient(90deg,#C00000,#FFC000)", "linear-gradient(135deg,#FFFFFF,#A6A6A6)",
];
// "Automático" en el texto: sigue el color "Editor text" del tema, aunque se cambie después
const AUTO_TEXT = "var(--text-main-color)";
// Color temporal para localizar lo que crea execCommand (que no admite var())
const MARKER = "#010203";
const MARKER_RGB = "rgb(1, 2, 3)";

const TEMPLATE = `
<div class="cp" role="dialog" aria-label="Color picker">
  <button type="button" class="cp-item" data-auto>
    <span class="ico"><span class="auto-box"></span></span><span data-i18n>Automatic</span>
  </button>
  <div class="cp-sep"></div>
  <div class="cp-title" data-i18n>Theme colors</div>
  <div data-theme></div>
  <div class="cp-sep"></div>
  <div class="cp-title tight" data-i18n>Standard colors</div>
  <div class="cp-row cp-std" data-standard></div>
  <div class="cp-sep" style="margin-top:0"></div>
  <button type="button" class="cp-item" data-more>
    <span class="ico">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#444" stroke-width="1.6"><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-1.2-1-1.6-1-2.7 0-1 .8-1.5 1.8-1.5H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7" r="1.2"/></svg>
    </span><span data-i18n>More colors...</span>
  </button>
  <input type="color" data-native hidden>
  <button type="button" class="cp-item" data-grad-btn aria-haspopup="true" aria-expanded="false">
    <span class="ico"><span class="grad-box"></span></span><span data-i18n>Gradient</span><span class="chev">&#10095;</span>
  </button>
  <div class="submenu" data-grad-menu></div>
</div>`;

function swatch(color, label) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "sw";
  b.style.background = color;
  b.title = label || color;
  b.setAttribute("aria-label", label || color);
  b.setAttribute("aria-pressed", "false");
  b.dataset.color = color;
  return b;
}

/**
 * @param {Object}      opts
 * @param {HTMLElement} opts.container  .color-dropdown-container
 * @param {HTMLElement} opts.editor     elemento contenteditable (#main-text)
 * @param {string}      [opts.command]  "foreColor" (texto) o "hiliteColor" (fondo)
 * @param {string}      [opts.initial]  color inicial
 * @param {string}      [opts.auto]     color que aplica "Automático"
 */
export function initColorPicker({
  container,
  editor,
  command = "foreColor",
  initial = "#FF0000",
  auto = "#000000",
  autoLabel = "Automatic",
  autoIcon = "black", // "black" (cuadro negro) o "none" (cuadro vacío, para resaltado)
}) {
  const menu = container.querySelector(".color-grid");
  const mainBtn = container.querySelector(".color-main-btn");
  const caretBtn = container.querySelector(".color-caret-btn");
  const barColor = (v) => (v.startsWith("linear-gradient") || v === "transparent" ? "#888" : v);

  menu.innerHTML = TEMPLATE;
  const picker = menu.querySelector(".cp");

  const autoBtn = picker.querySelector("[data-auto]");
  autoBtn.querySelector("[data-i18n]").dataset.i18n = autoLabel;
  if (autoIcon === "none") autoBtn.querySelector(".auto-box").classList.add("none");
  const native = picker.querySelector("[data-native]");
  const gradBtn = picker.querySelector("[data-grad-btn]");
  const gradMenu = picker.querySelector("[data-grad-menu]");

  // Construir paletas
  const themeEl = picker.querySelector("[data-theme]");
  const base = Object.assign(document.createElement("div"), { className: "cp-row cp-base" });
  THEME.forEach((c) => base.append(swatch(c[0])));
  themeEl.append(base);
  for (let i = 1; i <= 5; i++) {
      const row = Object.assign(document.createElement("div"), { className: "cp-row cp-shades" });
      THEME.forEach((c) => row.append(swatch(c[i])));
      themeEl.append(row);
  }
  STANDARD.forEach((c) => picker.querySelector("[data-standard]").append(swatch(c)));
  GRADIENTS.forEach((g, i) => gradMenu.append(swatch(g, `Gradient ${i + 1}`)));

  // Recordar la selección del editor (los clics en el menú no deben perderla)
  let savedRange = null;
  document.addEventListener("selectionchange", () => {
    const sel = getSelection();
    if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
  });
  container.addEventListener("mousedown", (e) => {
    if (!e.target.closest("input")) e.preventDefault();
  });

  function applyColor(color) {
    editor.focus();
    if (savedRange) {
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }
    const sel = getSelection();
    if (color.startsWith("linear-gradient")) {
      if (!sel.rangeCount || sel.isCollapsed) return;
      const span = document.createElement("span");
      span.style.backgroundImage = color;
      if (command === "foreColor") {
        span.style.webkitBackgroundClip = span.style.backgroundClip = "text";
        span.style.color = "transparent";
      }
      const range = sel.getRangeAt(0);
      span.append(range.extractContents());
      range.insertNode(span);
    } else {
      document.execCommand("styleWithCSS", false, true);
      document.execCommand(command, false, color === AUTO_TEXT ? MARKER : color);
      // Devolverlo a false: applyFontSize() depende de que fontSize genere <font size="7">
      document.execCommand("styleWithCSS", false, false);
      replaceMarker();
    }
  }

  // Cambia el color temporal por la variable del tema
  function replaceMarker() {
    if (command !== "foreColor") return;
    editor.querySelectorAll('[style*="color"], font[color]').forEach((el) => {
      const isFont = el.getAttribute("color")?.toLowerCase() === MARKER;
      if (!isFont && el.style.color !== MARKER_RGB) return;
      if (isFont) el.removeAttribute("color");
      el.style.color = AUTO_TEXT;
    });
  }
  // Sin selección, el elemento no existe hasta que se escribe
  editor.addEventListener("input", replaceMarker);

  let current = initial;
  function choose(color) {
    const value = color || (command === "foreColor" ? AUTO_TEXT : auto);
    current = value;
    mainBtn.style.setProperty("--current-color", barColor(value));
    picker.querySelectorAll(".sw").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.color === color)));
    applyColor(value);
    container.dispatchEvent(new CustomEvent("colorchange", { bubbles: true, detail: { color: value } }));
    closeMenu();
  }

  picker.addEventListener("click", (e) => {
    const sw = e.target.closest(".sw");
    if (sw) return choose(sw.dataset.color);
    if (e.target.closest("[data-auto]")) choose(null);
  });
  picker.querySelector("[data-more]").addEventListener("click", () => native.click());
  native.addEventListener("change", () => choose(native.value.toUpperCase()));

  // Submenú de degradado
  const toggleGrad = (open) => {
    gradMenu.classList.toggle("open", open);
    gradBtn.setAttribute("aria-expanded", String(open));
  };
  gradBtn.addEventListener("click", () => toggleGrad(!gradMenu.classList.contains("open")));
  gradBtn.addEventListener("mouseenter", () => toggleGrad(true));
  picker.addEventListener("mouseleave", () => toggleGrad(false));

  // Abrir / cerrar
  function closeMenu() {
    menu.classList.remove("open");
    caretBtn.setAttribute("aria-expanded", "false");
    toggleGrad(false);
  }
  caretBtn.setAttribute("aria-haspopup", "true");
  caretBtn.setAttribute("aria-expanded", "false");
  caretBtn.addEventListener("click", () => {
    const open = menu.classList.toggle("open");
    caretBtn.setAttribute("aria-expanded", String(open));
  });
  mainBtn.addEventListener("click", () => applyColor(current)); // aplica el último color
  document.addEventListener("click", (e) => { if (!container.contains(e.target)) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

  // Estado inicial
  mainBtn.style.setProperty("--current-color", barColor(initial));
  picker.querySelector(`.sw[data-color="${initial}"]`)?.setAttribute("aria-pressed", "true");
}