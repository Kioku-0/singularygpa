/* Распознавание скрина карточки предмета из Платонуса.
   Работает офлайн: Tesseract OCR (WebAssembly) и русская модель лежат в vendor/. */
window.PlatonusOCR = (function () {
  "use strict";

  let workerPromise = null;
  let progressCb = null;

  const abs = (p) => new URL(p, location.href).href;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Не загрузился " + src));
      document.head.appendChild(s);
    });
  }

  function getWorker() {
    if (!workerPromise) {
      workerPromise = (async () => {
        if (!window.Tesseract) await loadScript("vendor/tesseract.min.js");
        const worker = await window.Tesseract.createWorker("rus", 1, {
          workerPath: abs("vendor/worker.min.js"),
          // в браузере/PWA — обычный адрес, чтобы service worker отдал файлы без интернета;
          // в APK оставляем blob-воркер (так WebView проверенно подхватывает файлы из приложения)
          workerBlobURL: !!(window.SG && window.SG.IS_APK),
          corePath: abs("vendor/core"),
          langPath: abs("vendor/lang"),
          gzip: false,               // модель лежит распакованной (APK и так её сжимает)
          cacheMethod: "none",       // модель уже внутри приложения, кэш не нужен
          logger: (m) => {
            if (!progressCb) return;
            if (m.status === "recognizing text") progressCb("ocr", 0.35 + 0.65 * (m.progress || 0));
            else progressCb("load", 0.05 + 0.3 * (m.progress || 0));
          }
        });
        await worker.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
        return worker;
      })();
      workerPromise.catch(() => { workerPromise = null; });
    }
    return workerPromise;
  }

  // ---------- подготовка картинки ----------
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
      img.src = url;
    });
  }

  // Серый, светлый фон, тёмный текст, растянутый контраст
  function prepare(img, targetW) {
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    targetW = targetW || 2000;
    let k = 1;
    // Tesseract лучше всего читает текст высотой ~40–60px: увеличиваем мелкие скрины
    if (w0 < targetW * 0.7) k = Math.min(3, targetW / w0);
    else if (w0 > targetW * 1.3) k = (targetW * 1.3) / w0;
    const c = document.createElement("canvas");
    c.width = Math.round(w0 * k);
    c.height = Math.round(h0 * k);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);

    const data = ctx.getImageData(0, 0, c.width, c.height);
    const px = data.data;
    const n = px.length / 4;
    const gray = new Uint8ClampedArray(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const g = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
      gray[i] = g; sum += g;
    }
    const invert = sum / n < 128; // тёмная тема Платонуса
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) { if (invert) gray[i] = 255 - gray[i]; hist[gray[i]]++; }
    // растягиваем контраст по 1% и 99% перцентилям
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.01) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.01) { hi = v; break; } }
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < n; i++) {
      const v = Math.max(0, Math.min(255, ((gray[i] - lo) * 255) / span));
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
      px[i * 4 + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    return c;
  }

  // ---------- разбор текста ----------
  function cleanLine(line) {
    return line
      .replace(/[|]/g, " ")
      .replace(/(\d)\s*[.,]\s*(\d)/g, "$1.$2")             // 85 . 58 -> 85.58
      .replace(/(?<=\d)[OoОо]|[OoОо](?=\d)/g, "0")          // буква О рядом с цифрами
      .replace(/\s[(\[{]?[OoОоDQ][)\]}]?\s*$/, " 0")        // одиночный «О» в конце строки = 0
      .replace(/\s+/g, " ")
      .trim();
  }

  // 9786 -> 97.86, 858 -> 85.8
  function fixNumber(s) {
    let v = parseFloat(s);
    if (!isFinite(v)) return null;
    if (!s.includes(".")) {
      if (s.length === 4) v = v / 100;
      else if (s.length === 3 && v > 100) v = v / 10;
    }
    if (v < 0 || v > 100) return null;
    return Math.round(v * 100) / 100;
  }

  function fieldFor(label) {
    const l = label.toLowerCase().replace(/ё/g, "е");
    if (/тек/.test(l)) return "tek";
    if (/рейт/.test(l)) return "rating";
    if (/экз|экэ|зкз/.test(l)) return "exam";
    if (/руб|конт|рк|модул/.test(l)) {
      const m = l.match(/([12lIі|!])\s*\.?\s*$/);
      if (m) return /2/.test(m[1]) ? "rk2" : "rk1";
      return "rk?";
    }
    return null;
  }

  // На скрине может быть видно несколько карточек (хвост предыдущей, начало следующей).
  // Делим текст по строкам «Итоговая оценка» и берём самую полную карточку.
  function parse(text) {
    const lines = text.split(/\n+/);
    const itog = [];
    lines.forEach((l, i) => { if (/итог/i.test(l)) itog.push(i); });
    if (itog.length < 2) return parseCard(text);
    const isName = (l) => /[А-Яа-яЁё]{3,}/.test(l) && !/\d\s*\S{0,2}\s*$/.test(l.trim()) && !/итог/i.test(l);
    const nameStart = (k) => {
      let s = itog[k];
      while (s - 1 > (k ? itog[k - 1] : -1) && itog[k] - (s - 1) <= 3 && isName(lines[s - 1])) s--;
      return s;
    };
    let best = null, bestQ = -1;
    for (let k = 0; k < itog.length; k++) {
      const end = k + 1 < itog.length ? nameStart(k + 1) : lines.length;
      const r = parseCard(lines.slice(nameStart(k), end).join("\n"));
      const q = quality(r);
      if (q > bestQ) { best = r; bestQ = q; }
    }
    best.raw = text;
    return best;
  }

  function parseCard(text) {
    const lines = text.split(/\n+/).map(cleanLine).filter(Boolean);
    const found = {};
    const numbersInOrder = [];
    let firstFieldLine = -1;

    lines.forEach((line, idx) => {
      const m = line.match(/(\d{1,4}(?:\.\d{1,2})?)\s*[^\dA-Za-zА-Яа-я]*$/);
      if (!m) return;
      let value = fixNumber(m[1]);
      // В Платонусе либо 0 (ещё не сдавали), либо число от 10 с копейками; «4» и «9» — мусор распознавания
      if (value !== null && value > 0 && value < 10 && !m[1].includes(".")) value = null;
      const label = line.slice(0, m.index).trim();
      let field = fieldFor(label);
      if (field === "rk?") field = found.rk1 === undefined ? "rk1" : "rk2";
      if (value !== null && /[А-Яа-яA-Za-z]{3,}/.test(label)) numbersInOrder.push(value);
      if (field && value !== null && found[field] === undefined) {
        found[field] = value;
        if (firstFieldLine < 0) firstFieldLine = idx;
      }
    });

    // Подписи не распознались, но есть ровно 5 чисел — порядок как в Платонусе
    const keys = ["tek", "rk1", "rk2", "rating", "exam"];
    if (Object.keys(found).length < 2 && numbersInOrder.length === 5) {
      keys.forEach((k, i) => { found[k] = numbersInOrder[i]; });
    }

    // 0 в Платонусе = ещё не сдавали
    const values = {};
    for (const k of ["tek", "rk1", "rk2", "exam"]) {
      if (found[k] !== undefined) values[k] = found[k] === 0 ? null : found[k];
    }

    // Название: строки над оценками, без «Итоговая оценка» и кода в скобках
    let name = "";
    const head = firstFieldLine > 0 ? lines.slice(0, firstFieldLine) : [];
    const parts = [];
    for (const line of head) {
      if (/итог/i.test(line)) break;
      parts.push(line);
    }
    name = parts.join(" ")
      .replace(/\(.*$/, "")
      .replace(/[^А-Яа-яЁёA-Za-z0-9\s\-.,]/g, " ")
      .replace(/\s[-–—.]+\s*$/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (name.length < 3 || !/[А-Яа-яЁё]{3,}/.test(name)) name = "";
    name = name.replace(/\s*[-–—]\s*$/, "");

    return { values, rating: found.rating === undefined ? null : found.rating, name, raw: text };
  }

  // ---------- транскрипт ----------
  // Карточка: «Название (КОД)» → «92.0» → «Кредиты: 5» → «Пересдачи: 0»
  function cleanName(lines) {
    let s = lines.join(" ")
      .replace(/\s*\([^()]*\d[^()]*\)?\s*$/, "")  // код дисциплины в последних скобках: «(IKT 1106)»
      .replace(/\s*\([^()]*$/, "")                // обрезанный хвост: «(Социология, политология...»
      .replace(/\s[|!lI]{3}(?=\s|$)/g, " III")    // римские цифры: «Физика ||», «Физика |!» -> «Физика II»
      .replace(/\s[|!lI]{2}(?=\s|$)/g, " II")
      .replace(/\s[|!l](?=\s|$)/g, " I")
      .replace(/[^А-Яа-яЁёA-Za-z0-9\s\-.,+#()]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[\s.,\-]+$/, "");
    return /[А-Яа-яЁёA-Za-z]{3,}/.test(s) ? s : "";
  }

  function parseTranscript(texts, fallbackPeriod) {
    const cards = [];
    const seen = new Set();
    let platonusGpa = null;
    let period = null;

    for (const text of texts) {
      let nameLines = [];
      let score = null;          // число из кольца
      let last = null;           // последняя карточка этого скрина
      const lines = text.split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);

      for (const raw of lines) {
        const line = raw.replace(/(\d)\s*[.,]\s*(\d)/g, "$1.$2");
        const low = line.toLowerCase();

        let m = low.match(/весь период[^:]*:\s*(\d)[.,](\d{1,2})/);
        if (m) { platonusGpa = parseFloat(m[1] + "." + m[2]); nameLines = []; continue; }
        m = low.match(/академическ\S*\s+период\S*\s*(\d{1,2})/);
        if (m) { period = parseInt(m[1], 10); nameLines = []; score = null; continue; }
        if (/\d\s*курс\s*(gpa|сра|срд|сра)/i.test(low) || /курс\s*\S*:\s*\d/.test(low)) { nameLines = []; score = null; continue; }
        if (/транскрипт|дисциплины|аттестац|сервисы|главная|лента|^\d{1,2}:\d{2}/.test(low)) { nameLines = []; score = null; continue; }

        m = line.match(/^\(?(\d{2,3})\.(\d)\)?$/);           // «92.0»
        if (m) { const v = parseFloat(m[1] + "." + m[2]); if (v <= 100) score = v; continue; }

        m = low.match(/^кредит\S*\s*[:;.,]?\s*(\d{1,2})\b(.*)$/);
        if (m) {
          const tail = m[2].match(/(\d{2,3})\.(\d)/);
          if (score === null && tail) score = parseFloat(tail[1] + "." + tail[2]);
          const name = cleanName(nameLines);
          const p = period || fallbackPeriod;
          if (name && p) {
            const key = p + "|" + name.toLowerCase().replace(/[^a-zа-яё0-9]/g, "");
            const card = { period: p, name, credits: parseInt(m[1], 10), score: score !== null && score <= 100 ? score : null };
            if (!seen.has(key)) { seen.add(key); cards.push(card); last = card; }
            else {
              last = cards.find((c) => c.period + "|" + c.name.toLowerCase().replace(/[^a-zа-яё0-9]/g, "") === key) || null;
              if (last && last.score === null && card.score !== null) last.score = card.score;
            }
          }
          nameLines = []; score = null;
          continue;
        }
        if (/^пересдач/.test(low)) {
          const t = line.match(/(\d{2,3})\.(\d)/);
          if (t && last && last.score === null) last.score = parseFloat(t[1] + "." + t[2]);
          nameLines = []; score = null;
          continue;
        }
        // строка названия (в ней может оказаться и число из кольца)
        const tail = line.match(/\s\(?(\d{2,3})\.(\d)\)?$/);
        let text2 = line;
        if (tail) { score = parseFloat(tail[1] + "." + tail[2]); text2 = line.slice(0, tail.index); }
        if (/[А-Яа-яЁё]{3,}|^\(/.test(text2)) nameLines.push(text2);
        else if (!/[A-Za-zА-Яа-я]{2,}/.test(text2) && nameLines.length === 0) { /* мусор от иконок */ }
      }
    }
    return { cards, platonusGpa };
  }

  async function recognize(file, onProgress, targetW) {
    await resetParams();
    progressCb = onProgress || null;
    try {
      const img = await loadImage(file);
      const canvas = prepare(img, targetW);
      const worker = await getWorker();
      if (progressCb) progressCb("ocr", 0.35);
      const { data } = await worker.recognize(canvas);
      canvas.width = canvas.height = 0;   // iPhone: память под холсты ограничена, освобождаем сразу
      return data.text || "";
    } finally {
      progressCb = null;
    }
  }

  // Распознать готовый холст (ячейку таблицы) с временными параметрами
  const DEFAULT_PARAMS = { tessedit_pageseg_mode: "6", tessedit_char_whitelist: "" };
  let paramsKey = JSON.stringify(DEFAULT_PARAMS);
  async function recognizeCanvas(canvas, params) {
    const worker = await getWorker();
    const want = Object.assign({}, DEFAULT_PARAMS, params || {});
    const key = JSON.stringify(want);
    if (key !== paramsKey) { await worker.setParameters(want); paramsKey = key; }
    const { data } = await worker.recognize(canvas);
    return data.text || "";
  }
  async function resetParams() {
    if (paramsKey === JSON.stringify(DEFAULT_PARAMS)) return;
    const worker = await getWorker();
    await worker.setParameters(DEFAULT_PARAMS);
    paramsKey = JSON.stringify(DEFAULT_PARAMS);
  }

  async function read(file, onProgress) {
    await resetParams();
    progressCb = onProgress || null;
    try {
      const img = await loadImage(file);
      const worker = await getWorker();
      const tryAt = async (w) => {
        if (progressCb) progressCb("ocr", 0.35);
        const cv = prepare(img, w);
        const { data } = await worker.recognize(cv);
        cv.width = cv.height = 0;
        return parse(data.text || "");
      };
      // Первый проход. Если чего-то не хватает или числа не сходятся с рейтингом —
      // пробуем другой масштаб и берём лучший результат (помогает со сжатыми скринами).
      let best = await tryAt(2000);
      if (quality(best) < 3) {
        for (const w of [1400, 2600]) {
          const alt = await tryAt(w);
          best = mergeReads(best, alt);
          if (quality(best) >= 3) break;
        }
      }
      return best;
    } finally {
      progressCb = null;
    }
  }

  // 3 = есть Ср.тек, РК1, РК2 и они сходятся с рейтингом (если он есть на скрине)
  function quality(r) {
    const v = r.values;
    const have = ["tek", "rk1", "rk2"].filter((k) => v[k] !== undefined && v[k] !== null).length;
    if (have === 3 && r.rating !== null && r.rating !== undefined) {
      const calc = (v.tek * 0.4 + (v.rk1 + v.rk2) / 2 * 0.2) / 0.6;
      if (Math.abs(calc - r.rating) > 1.01) return 2;
    }
    return have;
  }
  function mergeReads(a, b) {
    const qa = quality(a), qb = quality(b);
    const base = qb > qa ? b : a, other = base === a ? b : a;
    const values = Object.assign({}, base.values);
    for (const k of ["tek", "rk1", "rk2", "exam"]) {
      if ((values[k] === undefined || values[k] === null) && other.values[k] !== undefined && other.values[k] !== null) values[k] = other.values[k];
    }
    const merged = Object.assign({}, base, { values, name: base.name || other.name,
      rating: base.rating !== null && base.rating !== undefined ? base.rating : other.rating });
    return quality(merged) >= quality(base) ? merged : base;
  }

  return { read, recognize, recognizeCanvas, resetParams, parse, parseTranscript, prepare };
})();
