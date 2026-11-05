// src/js/tooltip.js
// Tooltip universal: funciona con cualquier elemento que tenga data-tooltip.
// Opcional: data-tooltip-pos="top | bottom | left | right" (por defecto, bottom).

const OPPOSITE = { bottom: "top", top: "bottom", left: "right", right: "left" };

export function initTooltips({ delay = 500, gap = 8 } = {}) {
    const tip = document.createElement("div");
    tip.className = "tooltip";
    tip.id = "app-tooltip";
    tip.setAttribute("role", "tooltip");
    document.body.append(tip);

    let current = null;
    let timer = null;

    function place(target) {
        tip.textContent = target.dataset.tooltip;
        tip.style.left = "0px";
        tip.style.top = "0px";

        const r = target.getBoundingClientRect();
        const t = tip.getBoundingClientRect();
        const fits = {
            bottom: r.bottom + gap + t.height <= innerHeight,
            top: r.top - gap - t.height >= 0,
            right: r.right + gap + t.width <= innerWidth,
            left: r.left - gap - t.width >= 0,
        };

        let pos = target.dataset.tooltipPos || "bottom";
        if (!fits[pos] && fits[OPPOSITE[pos]]) pos = OPPOSITE[pos];

        let x, y;
        if (pos === "bottom" || pos === "top") {
            x = r.left + r.width / 2 - t.width / 2;
            y = pos === "bottom" ? r.bottom + gap : r.top - gap - t.height;
        } else {
            y = r.top + r.height / 2 - t.height / 2;
            x = pos === "right" ? r.right + gap : r.left - gap - t.width;
        }

        // Mantenerlo dentro de la ventana
        x = Math.min(Math.max(x, 4), innerWidth - t.width - 4);
        y = Math.min(Math.max(y, 4), innerHeight - t.height - 4);
        tip.style.left = x + "px";
        tip.style.top = y + "px";
    }

    function show(target) {
        clearTimeout(timer);
        timer = setTimeout(() => {
            // No mostrarlo si el elemento tiene un menú abierto
            if (target.getAttribute("aria-expanded") === "true") return;
            current = target;
            place(target);
            target.setAttribute("aria-describedby", tip.id);
            tip.classList.add("show");
        }, delay);
    }

    function hide() {
        clearTimeout(timer);
        tip.classList.remove("show");
        current?.removeAttribute("aria-describedby");
        current = null;
    }

    const find = (e) => (e.target instanceof Element ? e.target.closest("[data-tooltip]") : null);

    // Ratón / lápiz (en pantallas táctiles no hay hover)
    document.addEventListener("pointerover", (e) => {
        if (e.pointerType === "touch") return;
        const target = find(e);
        if (target && target !== current) show(target);
    });
    document.addEventListener("pointerout", (e) => {
        const target = find(e);
        if (!target) return;
        const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
        if (!to || !target.contains(to)) hide();
    });

    // Teclado
    document.addEventListener("focusin", (e) => {
        const target = find(e);
        if (target && target.matches(":focus-visible")) show(target);
    });
    document.addEventListener("focusout", hide);

    // Cerrar al pulsar, hacer scroll o con Escape
    document.addEventListener("pointerdown", hide);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
}