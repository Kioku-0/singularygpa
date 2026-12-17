/* Оформление: цвет интерфейса, цвет надписей, плотность плашек, режим «Акценты».
   Если надписи тёмные — плашки и подсветка фона автоматически становятся светлыми. */
(function () {
  "use strict";
  const { $, store, toast } = SG;

  // тон (hue) и насыщенность интерфейса
  const ACCENTS = [
    { id: "violet", name: "Фиолетовый", h: 271, sat: 1 },
    { id: "pink",   name: "Розовый",    h: 322, sat: 1 },
    { id: "red",    name: "Красный",    h: 350, sat: 1 },
    { id: "orange", name: "Оранжевый",  h: 24,  sat: 1 },
    { id: "gold",   name: "Золотой",    h: 42,  sat: 1 },
    { id: "green",  name: "Зелёный",    h: 152, sat: 0.9 },
    { id: "cyan",   name: "Бирюзовый",  h: 186, sat: 1 },
    { id: "blue",   name: "Синий",      h: 222, sat: 1 },
    { id: "silver", name: "Серебро",    h: 240, sat: 0.12 }
  ];
  // цвет надписей: светлые — для тёмного фона, тёмные — для светлого
  const TEXTS = [
    ["#f4eefe", "Лавандовый"], ["#ffffff", "Белый"], ["#fde68a", "Золотистый"], ["#fdba74", "Персиковый"],
    ["#fbcfe8", "Розовый"], ["#c4b5fd", "Сиреневый"], ["#a7f3d0", "Мятный"], ["#bae6fd", "Голубой"],
    ["#0f0a1a", "Чёрный"], ["#1e1b4b", "Тёмно-синий"], ["#3b0764", "Тёмно-фиолетовый"],
    ["#064e3b", "Тёмно-зелёный"], ["#4c0519", "Бордовый"]
  ];
  const OLD_TEXT_IDS = { lavender: "#f4eefe", white: "#ffffff", mint: "#a7f3d0", sky: "#bae6fd", rose: "#fbcfe8", cream: "#fde68a" };
  const DEFAULTS = { accent: "violet", text: "#f4eefe", mode: "glass", opacity: 66, blur: 18 };
  let look = Object.assign({}, DEFAULTS, store.get("sg.look", {}));
  if (OLD_TEXT_IDS[look.text]) look.text = OLD_TEXT_IDS[look.text];
  if (!/^#[0-9a-f]{6}$/i.test(look.text)) look.text = DEFAULTS.text;

  // ---------- цвет ----------
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
  function luminance(h) {
    const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const isDark = (h) => luminance(h) < 0.18;

  function apply() {
    const root = document.documentElement;
    const a = ACCENTS.find((x) => x.id === look.accent) || ACCENTS[0];
    const dark = isDark(look.text);
    const base = dark ? "#f7f4fc" : "#140a24";      // плашка, на которой читается текст
    const clear = look.mode === "clear";
    root.style.setProperty("--h", String(a.h));
    root.style.setProperty("--sat", String(a.sat));
    root.style.setProperty("--text", look.text);
    // приглушённые оттенки — тот же цвет, слегка растворённый в плашке; в «Акцентах» поярче
    root.style.setProperty("--muted", mix(look.text, base, clear ? 0.12 : 0.3));
    root.style.setProperty("--faint", mix(look.text, base, clear ? 0.25 : 0.48));
    root.style.setProperty("--op", String(look.opacity / 100));
    root.style.setProperty("--blur", look.blur + "px");
    root.classList.toggle("clear", clear);
    root.classList.toggle("light", dark);
    $("dimLabel").textContent = dark ? "Осветление фона" : "Затемнение фона";
  }

  function render() {
    $("accentSwatches").innerHTML = ACCENTS.map((a) =>
      '<button type="button" data-accent="' + a.id + '" class="' + (a.id === look.accent ? "on" : "") + '" title="' + a.name +
      '" aria-label="' + a.name + '" style="--sw: hsl(' + a.h + " " + Math.round(a.sat * 85) + '% 62%)"></button>').join("");
    const known = TEXTS.some(([c]) => c === look.text.toLowerCase());
    $("textSwatches").innerHTML = TEXTS.map(([c, name]) =>
      '<button type="button" data-text="' + c + '" class="' + (c === look.text.toLowerCase() ? "on" : "") + '" title="' + name +
      '" aria-label="' + name + '" style="--sw: ' + c + '"></button>').join("") +
      '<label class="sw-custom' + (known ? "" : " on") + '" title="Свой цвет" style="--sw: ' + look.text + '">' +
      '<input type="color" id="textCustom" value="' + look.text + '" aria-label="Свой цвет надписей"></label>';
    for (const b of $("cardMode").querySelectorAll("button")) b.classList.toggle("on", b.dataset.mode === look.mode);
    $("modeHint").textContent = look.mode === "clear"
      ? "Фон виден целиком, плашки только у оценок, итога, кнопок и предметов."
      : "Всё лежит на стеклянных карточках.";
    $("opacityRange").value = look.opacity; $("opacityValue").textContent = look.opacity + "%";
    $("blurRange").value = look.blur;       $("blurValue").textContent = look.blur ? look.blur + " px" : "нет";
  }

  function set(patch, rerender) {
    look = Object.assign(look, patch);
    store.set("sg.look", look);
    apply();
    if (rerender !== false) render();
  }

  $("accentSwatches").addEventListener("click", (e) => { const b = e.target.closest("[data-accent]"); if (b) set({ accent: b.dataset.accent }); });
  $("textSwatches").addEventListener("click", (e) => { const b = e.target.closest("[data-text]"); if (b) set({ text: b.dataset.text }); });
  // своя палитра: пока тянем — только применяем, перерисовываем по отпусканию
  $("textSwatches").addEventListener("input", (e) => { if (e.target.id === "textCustom") set({ text: e.target.value }, false); });
  $("textSwatches").addEventListener("change", (e) => { if (e.target.id === "textCustom") set({ text: e.target.value }); });
  $("cardMode").addEventListener("click", (e) => { const b = e.target.closest("[data-mode]"); if (b) set({ mode: b.dataset.mode }); });
  $("opacityRange").addEventListener("input", () => set({ opacity: Number($("opacityRange").value) }));
  $("blurRange").addEventListener("input", () => set({ blur: Number($("blurRange").value) }));
  $("resetLook").addEventListener("click", () => { set(Object.assign({}, DEFAULTS)); toast("Оформление сброшено"); });

  apply();
  render();
})();
