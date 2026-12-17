/* Импорт транскрипта из PDF Платонуса («Транскрипт» → печать в PDF).
   PDF из Платонуса — это картинка без текста, поэтому: рисуем страницу (pdf.js),
   находим линии таблицы, вырезаем нужные ячейки и распознаём каждую отдельно. */
window.PdfTranscript = (function () {
  "use strict";

  const abs = (p) => new URL(p, location.href).href;
  const RENDER_W = 2400;     // ширина страницы в пикселях: шрифт ≈ 35px, Tesseract читает уверенно

  let libPromise = null;
  function lib() {
    if (!libPromise) {
      libPromise = new Promise((resolve, reject) => {
        if (window.pdfjsLib) { resolve(window.pdfjsLib); return; }
        const s = document.createElement("script");
        s.src = "vendor/pdf/pdf.min.js";
        s.onload = () => {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = abs("vendor/pdf/pdf.worker.min.js");
          resolve(window.pdfjsLib);
        };
        s.onerror = () => reject(new Error("pdf.js не загрузился"));
        document.head.appendChild(s);
      });
      libPromise.catch(() => { libPromise = null; });
    }
    return libPromise;
  }

  async function renderPage(page) {
    const vp = page.getViewport({ scale: RENDER_W / page.getViewport({ scale: 1 }).width });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    // intent "print" — рисует сразу, без requestAnimationFrame (иначе в фоне рендер замирает)
    await page.render({ canvasContext: ctx, viewport: vp, intent: "print" }).promise;
    return c;
  }

  // ---------- сетка таблиц ----------
  function darkMap(canvas) {
    const { width: W, height: H } = canvas;
    const px = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const d = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) d[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) < 150 ? 1 : 0;
    return { d, W, H };
  }

  // Горизонтальные линии: длинная сплошная тёмная полоса
  function hLines({ d, W, H }) {
    const raw = [];
    for (let y = 0; y < H; y++) {
      let best = 0, bestStart = 0, run = 0, start = 0;
      for (let x = 0; x < W; x++) {
        if (d[y * W + x]) { if (!run) start = x; run++; if (run > best) { best = run; bestStart = start; } }
        else run = 0;
      }
      if (best > W * 0.2) raw.push({ y, x0: bestStart, x1: bestStart + best - 1 });
    }
    const lines = [];
    for (const r of raw) {
      const last = lines[lines.length - 1];
      if (last && r.y - last.y1 <= 2) { last.y1 = r.y; last.x0 = Math.min(last.x0, r.x0); last.x1 = Math.max(last.x1, r.x1); }
      else lines.push({ y0: r.y, y1: r.y, x0: r.x0, x1: r.x1 });
    }
    return lines;
  }

  // Строки таблиц: полоса между двумя линиями, пересечённая вертикальными линиями сверху донизу
  function rows(map) {
    const { d, W } = map;
    const hl = hLines(map);
    const out = [];
    for (let i = 0; i + 1 < hl.length; i++) {
      const a = hl[i], b = hl[i + 1];
      const top = a.y1 + 1, bottom = b.y0 - 1, h = bottom - top + 1;
      if (h < 14) continue;
      const x0 = Math.max(a.x0, b.x0), x1 = Math.min(a.x1, b.x1);
      if (x1 - x0 < W * 0.2) continue;
      const seps = [];
      for (let x = x0; x <= x1; x++) {
        let n = 0;
        for (let y = top; y <= bottom; y++) n += d[y * W + x];
        if (n >= h * 0.92) {
          const last = seps[seps.length - 1];
          if (last && x - last.x1 <= 2) last.x1 = x; else seps.push({ x0: x, x1: x });
        }
      }
      if (seps.length < 3) continue;
      const cells = [];
      for (let k = 0; k + 1 < seps.length; k++) cells.push({ x0: seps[k].x1 + 1, x1: seps[k + 1].x0 - 1, y0: top, y1: bottom });
      out.push({ cells: cells.filter((c) => c.x1 - c.x0 > 6) });
    }
    return out;
  }

  function cellCanvas(src, c) {
    const pad = 16, inset = 3;
    const w = c.x1 - c.x0 + 1 - inset * 2, h = c.y1 - c.y0 + 1 - inset * 2;
    const out = document.createElement("canvas");
    out.width = w + pad * 2; out.height = h + pad * 2;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, c.x0 + inset, c.y0 + inset, w, h, pad, pad, w, h);
    return out;
  }

  // ---------- распознавание ячеек ----------
  const NUM = { tessedit_pageseg_mode: "7", tessedit_char_whitelist: "0123456789." };
  const CODE = { tessedit_pageseg_mode: "6", tessedit_char_whitelist: "0123456789*" };
  const TEXT = { tessedit_pageseg_mode: "6" };
  const ocr = (canvas, params) => PlatonusOCR.recognizeCanvas(canvas, params);

  function toCredits(s) {
    const m = s.replace(/\s/g, "").match(/^(\d{1,2})$/);
    const n = m ? parseInt(m[1], 10) : NaN;
    return n >= 1 && n <= 30 ? n : null;
  }
  function toScore(s) {
    const t = s.replace(/\s/g, "");
    let m = t.match(/^(\d{1,3})\.(\d)\d?$/);
    let v = m ? parseFloat(m[1] + "." + m[2]) : NaN;
    if (!m && /^\d{3}$/.test(t)) v = parseInt(t, 10) / 10;           // «920» = 92.0
    if (!m && /^\d{2}$/.test(t)) v = parseInt(t, 10);
    return v >= 0 && v <= 100 ? v : null;
  }
  function cleanName(text) {
    const lines = text.split(/\n+/)
      .map((l) => l.trim()
        // римские цифры в конце строки: «Физика |», «Физика !!» -> «Физика I», «Физика II»
        .replace(/\s[|!lI1]{3}$/, " III").replace(/\s[|!lI1]{2}$/, " II").replace(/\s[|!lI1]$/, " I")
        .replace(/[|_\[\]{}]/g, " ").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    let s = "";
    for (const l of lines) s += !s ? l : (/[-‑]$/.test(s) ? l : " " + l);
    s = s.replace(/\(([^()]*,[^()]*)\)?/g, " ")          // «(Социология, политология, …)»
      .replace(/\s+[хx*]\s*$/i, "")                        // пометка «х» после модуля
      .replace(/(^|\s)([А-ЯЁ]{4,})(?=\s|$|\))/g, (m, sp, w) => sp + w.toLowerCase())   // «ЯЗЫК» -> «язык»
      .replace(/[^А-Яа-яЁёA-Za-z0-9\s\-.,+#()]/g, " ")
      .replace(/\s+/g, " ").trim()
      .replace(/[\s.,\-]+$/, "");
    s = s.charAt(0).toUpperCase() + s.slice(1);
    return /[А-Яа-яЁёA-Za-z]{3,}/.test(s) ? s : "";
  }

  async function read(file, onProgress) {
    const pdfjs = await lib();
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const subjects = [], practices = [];
    try {
      for (let p = 1; p <= doc.numPages; p++) {
        const step = (x) => onProgress && onProgress((p - 1 + x) / doc.numPages, p, doc.numPages);
        step(0.02);
        const canvas = await renderPage(await doc.getPage(p));
        const found = rows(darkMap(canvas));
        // 8 колонок — дисциплины (№, название, код, кредиты, %, буква, балл, трад.)
        // 7 колонок — практика (вид, период, кредиты, %, буква, балл, трад.)
        const cand = found.filter((r) => r.cells.length === 8 || r.cells.length === 7);
        for (let i = 0; i < cand.length; i++) {
          step(0.1 + 0.9 * (i / cand.length));
          const r = cand[i], main = r.cells.length === 8;
          const crCell = r.cells[main ? 3 : 2], scCell = r.cells[main ? 4 : 3];
          const credits = toCredits(await ocr(cellCanvas(canvas, crCell), NUM));
          if (credits === null) continue;
          const score = toScore(await ocr(cellCanvas(canvas, scCell), NUM));
          if (score === null) continue;
          const name = cleanName(await ocr(cellCanvas(canvas, r.cells[main ? 1 : 0]), TEXT));
          if (!name) continue;
          if (main) {
            // код «IKT 1106»: первая цифра номера — обычно год обучения (буквы кода читаются мусором, берём 4 последние цифры)
            const code = await ocr(cellCanvas(canvas, r.cells[2]), CODE);
            const digits = code.replace(/[^\d]/g, "");
            const year = digits.length >= 4 ? parseInt(digits.slice(-4)[0], 10) : null;
            subjects.push({ name, credits, score, year: year >= 1 && year <= 6 ? year : null, retake: code.includes("*") });
          } else if (/практик/i.test(name) || practices.length < 4) {
            practices.push({ name, credits, score });
          }
        }
        canvas.width = canvas.height = 0;     // iPhone: освобождаем память под холст страницы
        step(1);
      }
    } finally {
      await PlatonusOCR.resetParams();
      doc.destroy();
    }
    return { subjects, practices };
  }

  return { read };
})();
