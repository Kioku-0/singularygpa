/* Вкладка «Транскрипт»: оценки по курсам и семестрам, GPA. */
(function () {
  "use strict";
  const { $, store, fmt, fmtGpa, esc, parseNum, toast, MAX_COURSE } = SG;

  let viewCourse = store.get("sg.viewCourse", SG.getCurrent().course);
  let editing = null;        // id предмета или "new:<course>:<sem>"
  let confirmDel = null;

  function render() {
    const cur = SG.getCurrent();

    // сводка
    const total = SG.gpa(SG.all());
    $("sumGpa").textContent = fmtGpa(total.gpa);
    $("sumGpa").className = "sum-gpa" + (total.gpa === null ? " empty" : "");
    $("sumCredits").textContent = total.credits;
    $("sumCount").textContent = total.count;
    $("curCourse").value = String(cur.course);
    $("curSem").value = String(cur.sem);
    $("nowHint").hidden = SG.hasCurrent();

    // вкладки курсов
    let tabs = "";
    for (let c = 1; c <= MAX_COURSE; c++) {
      const g = SG.gpa(SG.all().filter((s) => s.course === c));
      tabs += '<button type="button" data-course="' + c + '" class="' + (c === viewCourse ? "on" : "") + '">' +
        "<b>" + c + " курс</b><small>" + (g.gpa === null ? "—" : fmtGpa(g.gpa)) + "</small></button>";
    }
    $("courseTabs").innerHTML = tabs;

    // курс
    const courseList = SG.all().filter((s) => s.course === viewCourse);
    const cg = SG.gpa(courseList);
    let html = '<div class="course-gpa"><span>' + viewCourse + " курс GPA</span><b>" + fmtGpa(cg.gpa) + "</b></div>";
    for (const sem of [1, 2]) html += termHtml(viewCourse, sem, cur);
    $("courseView").innerHTML = html;

    const inp = $("courseView").querySelector(".tr-edit input");
    if (inp && !inp.dataset.focused) { inp.dataset.focused = "1"; inp.focus(); }
  }

  function termHtml(course, sem, cur) {
    const list = SG.byTerm(course, sem);
    const g = SG.gpa(list);
    const isNow = cur.course === course && cur.sem === sem && SG.hasCurrent();
    let html = '<section class="term' + (isNow ? " now" : "") + '">' +
      '<div class="term-head"><div><b>' + sem + " семестр</b>" + (isNow ? '<span class="now-tag">сейчас</span>' : "") +
      "<small>Академический период " + SG.periodOf(course, sem) + "</small></div>" +
      '<div class="term-gpa"><small>GPA</small><b>' + fmtGpa(g.gpa) + "</b></div></div>";
    for (const s of list) html += editing === s.id ? editHtml(s, course, sem) : cardHtml(s);
    const newKey = "new:" + course + ":" + sem;
    html += editing === newKey ? editHtml(null, course, sem)
      : '<button class="add-subj" type="button" data-add="' + course + ":" + sem + '">+ Добавить предмет</button>';
    return html + "</section>";
  }

  function cardHtml(s) {
    const score = SG.subjectScore(s);
    return '<button class="tr-card" type="button" data-edit="' + s.id + '">' +
      '<div class="tr-info"><div class="tr-name">' + esc(s.name) + "</div>" +
      '<div class="tr-meta">Кредиты: ' + (s.credits || "—") + "</div>" +
      (s.values && s.final === null && score === null && s.summary
        ? '<div class="tr-need">' + esc(s.summary.text) + "</div>" : "") +
      "</div>" + SG.ring(score, 58) + "</button>";
  }

  function editHtml(s, course, sem) {
    const computed = s ? SG.finalFromValues(s.values) : null;
    const finalVal = s && s.final !== null && s.final !== undefined ? String(s.final).replace(".", ",") : "";
    const id = s ? s.id : "";
    return '<div class="tr-edit" data-id="' + id + '" data-course="' + course + '" data-sem="' + sem + '">' +
      '<input class="tr-in-name" type="text" maxlength="80" placeholder="Название предмета" value="' + (s ? esc(s.name) : "") + '">' +
      '<div class="tr-row">' +
        '<label><span>Кредиты</span><input class="tr-in-cr" type="text" inputmode="numeric" placeholder="—" value="' + (s && s.credits ? s.credits : "") + '"></label>' +
        '<label><span>Итоговая оценка</span><input class="tr-in-final" type="text" inputmode="decimal" placeholder="' +
          (computed !== null ? fmt(computed) : "—") + '" value="' + finalVal + '"></label>' +
      "</div>" +
      '<label class="tr-term"><span>Семестр</span><select class="tr-in-term">' + termOptions(course, sem) + "</select></label>" +
      (s && s.values ? '<p class="tr-note">Есть расчёт в калькуляторе' + (computed !== null ? ": итог " + fmt(computed) : "") + ". Итоговую оценку можно оставить пустой.</p>" : "") +
      '<div class="tr-actions">' +
        '<button class="ok" type="button" data-save="1">Сохранить</button>' +
        (s ? '<button type="button" data-calc="' + id + '">В калькулятор</button>' : "") +
        (s ? (confirmDel === id
          ? '<button class="danger" type="button" data-del="' + id + '">Да, удалить</button>'
          : '<button type="button" data-ask="' + id + '">Удалить</button>') : "") +
        '<button type="button" data-cancel="1">Отмена</button>' +
      "</div></div>";
  }

  function termOptions(course, sem) {
    let html = "";
    for (let c = 1; c <= MAX_COURSE; c++) {
      for (const s of [1, 2]) {
        html += '<option value="' + c + ":" + s + '"' + (c === course && s === sem ? " selected" : "") + ">" + SG.termLabel(c, s) + "</option>";
      }
    }
    return html;
  }

  function saveEdit(box) {
    const name = box.querySelector(".tr-in-name").value.trim();
    const cr = parseInt(box.querySelector(".tr-in-cr").value, 10);
    const fin = parseNum(box.querySelector(".tr-in-final").value);
    if (!name) { toast("Введите название предмета", true); return; }
    if (isNaN(fin) || (fin !== null && (fin < 0 || fin > 100))) { toast("Итоговая оценка — число от 0 до 100", true); return; }
    const credits = cr > 0 && cr < 100 ? cr : null;
    const [course, sem] = box.querySelector(".tr-in-term").value.split(":").map(Number);
    const id = box.dataset.id;
    editing = null; confirmDel = null;
    if (course !== viewCourse) { viewCourse = course; store.set("sg.viewCourse", viewCourse); }
    if (id) SG.update(id, { name, credits, final: fin, course, sem });
    else SG.add({ name, credits, final: fin, course, sem });
  }

  // ---------- события ----------
  $("courseTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-course]");
    if (!b) return;
    viewCourse = Number(b.dataset.course);
    store.set("sg.viewCourse", viewCourse);
    editing = null; confirmDel = null;
    render();
  });

  $("courseView").addEventListener("click", (e) => {
    const t = e.target;
    const edit = t.closest("[data-edit]");
    const add = t.closest("[data-add]");
    const box = t.closest(".tr-edit");
    if (edit) { editing = edit.dataset.edit; confirmDel = null; render(); return; }
    if (add) { editing = "new:" + add.dataset.add; confirmDel = null; render(); return; }
    if (!box) return;
    if (t.closest("[data-save]")) saveEdit(box);
    else if (t.closest("[data-cancel]")) { editing = null; confirmDel = null; render(); }
    else if (t.closest("[data-ask]")) { confirmDel = t.closest("[data-ask]").dataset.ask; render(); }
    else if (t.closest("[data-del]")) {
      const id = t.closest("[data-del]").dataset.del;
      const s = SG.find(id);
      editing = null; confirmDel = null;
      SG.remove(id);
      if (s) toast("Удалено: " + s.name);
    } else if (t.closest("[data-calc]")) {
      const s = SG.find(t.closest("[data-calc]").dataset.calc);
      editing = null; confirmDel = null;
      if (!s) return;
      if (s.course !== SG.getCurrent().course || s.sem !== SG.getCurrent().sem) {
        SG.setCurrent({ course: s.course, sem: s.sem });
        toast("Текущий семестр: " + SG.termLabel(s.course, s.sem));
      }
      SG.showTab("calc");
      SG.calc.open(s.id);
    }
  });
  $("courseView").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.closest(".tr-edit")) saveEdit(e.target.closest(".tr-edit"));
  });

  function onTermChange() {
    SG.setCurrent({ course: Number($("curCourse").value), sem: Number($("curSem").value) });
    viewCourse = Number($("curCourse").value);
    store.set("sg.viewCourse", viewCourse);
    render();
  }
  $("curCourse").addEventListener("change", onTermChange);
  $("curSem").addEventListener("change", onTermChange);

  // ---------- импорт скринов транскрипта ----------
  const IDLE = ["Загрузить транскрипт", "PDF из Платонуса или скрины — можно сразу несколько"];
  function setState(busy, title, sub, pct) {
    $("trImportBtn").classList.toggle("busy", busy);
    $("trImportTitle").textContent = title;
    $("trImportSub").textContent = sub;
    $("trImportProgress").style.width = busy ? Math.round((pct || 0) * 100) + "%" : "0";
  }

  $("trImportBtn").addEventListener("click", () => { $("trImportFile").value = ""; $("trImportFile").click(); });
  $("trImportFile").addEventListener("change", async () => {
    const all = Array.from($("trImportFile").files || []);
    if (!all.length) return;
    const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    const pdf = all.find(isPdf);
    if (pdf) { await importPdf(pdf); return; }
    const files = all;
    files.sort((a, b) => (a.lastModified - b.lastModified) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const texts = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const label = "Скрин " + (i + 1) + " из " + files.length;
        setState(true, "Читаю транскрипт…", label, i / files.length);
        // текст транскрипта крупный: ширины 1000px хватает, и это втрое быстрее
        texts.push(await PlatonusOCR.recognize(files[i], (stage, p) => {
          setState(true, stage === "load" ? "Загружаю распознавание…" : "Читаю транскрипт…", label, (i + p) / files.length);
        }, 1000));
      }
      const cur = SG.getCurrent();
      const res = PlatonusOCR.parseTranscript(texts, SG.periodOf(cur.course, cur.sem));
      merge(res);
    } catch (err) {
      console.error(err);
      toast("Не получилось прочитать скрины транскрипта", true);
    } finally {
      setState(false, IDLE[0], IDLE[1]);
    }
  });

  function merge(res) {
    if (!res.cards.length) {
      toast("Предметы на скринах не нашлись. Нужны скрины раздела «Транскрипт» в Платонусе.", true);
      return;
    }
    let added = 0, updated = 0, maxPeriod = 0;
    SG.bulk((list) => {
      for (const c of res.cards) {
        const course = Math.ceil(c.period / 2), sem = c.period % 2 === 1 ? 1 : 2;
        maxPeriod = Math.max(maxPeriod, c.period);
        const n = SG.normName(c.name);
        const ex = list.find((s) => s.course === course && s.sem === sem && SG.normName(s.name) === n);
        if (ex) {
          if (c.credits) ex.credits = c.credits;
          if (c.score !== null) ex.final = c.score;
          ex.updated = Date.now();
          updated++;
        } else {
          list.push({ id: "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            name: c.name, credits: c.credits, final: c.score, values: null, summary: null,
            course, sem, updated: Date.now() });
          added++;
        }
      }
    });
    // последний период из транскрипта — обычно текущий семестр
    if (!SG.hasCurrent() && maxPeriod) {
      SG.setCurrent({ course: Math.ceil(maxPeriod / 2), sem: maxPeriod % 2 === 1 ? 1 : 2 });
    }
    viewCourse = Math.ceil(maxPeriod / 2) || viewCourse;
    store.set("sg.viewCourse", viewCourse);
    render();
    const total = SG.gpa(SG.all());
    let msg = "Добавлено предметов: " + added + (updated ? ", обновлено: " + updated : "") + ". GPA " + fmtGpa(total.gpa);
    if (res.platonusGpa !== null) {
      msg += Math.abs(res.platonusGpa - (total.gpa || 0)) < 0.006
        ? " — совпадает с Платонусом"
        : " (в Платонусе " + fmtGpa(res.platonusGpa) + " — проверьте, все ли предметы попали на скрины)";
    }
    toast(msg, res.platonusGpa !== null && Math.abs(res.platonusGpa - (total.gpa || 0)) >= 0.006);
  }

  // ---------- импорт PDF ----------
  let busy = false;
  async function importPdf(file) {
    if (busy) return;
    busy = true;
    setState(true, "Читаю PDF…", "Первый раз может занять несколько секунд", 0.02);
    try {
      const res = await PdfTranscript.read(file, (p, page, pages) => {
        setState(true, "Читаю PDF…", "Страница " + page + " из " + pages, p);
      });
      if (!res.subjects.length) {
        toast("В PDF не нашлась таблица дисциплин. Нужен «Транскрипт» из Платонуса, сохранённый в PDF.", true);
        return;
      }
      mergePdf(res);
    } catch (err) {
      console.error(err);
      toast("Не получилось прочитать PDF", true);
    } finally {
      busy = false;
      setState(false, IDLE[0], IDLE[1]);
    }
  }

  // Похожие названия: одинаковое начало (ошибки распознавания обычно в конце, «Linux» -> «Шпих»)
  function similar(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i >= 8 || (i >= 5 && (a.startsWith(b) || b.startsWith(a)));
  }

  // Строка PDF -> предмет, который уже есть в транскрипте (например, из скринов)
  function findExisting(row, list, used) {
    const n = SG.normName(row.name);
    const free = list.filter((s) => !used.has(s.id));
    const sameScore = (s) => { const sc = SG.subjectScore(s); return sc !== null && Math.abs(sc - row.score) < 0.51; };
    return free.find((s) => SG.normName(s.name) === n && sameScore(s))
      || free.find((s) => similar(SG.normName(s.name), n) && sameScore(s) && s.credits === row.credits)
      || free.find((s) => SG.normName(s.name) === n && SG.subjectScore(s) === null)
      || null;
  }

  // В PDF нет семестров. Порядок строк — по семестрам, первая цифра кода — год обучения.
  // Делим каждый год пополам: первая половина — 1 семестр, вторая — 2 семестр.
  function guessPeriods(rows) {
    const ys = rows.map((r) => (!r.retake && r.year >= 1 && r.year <= MAX_COURSE ? r.year : null));
    const years = [];
    let cur = ys.find((y) => y !== null) || 1;
    rows.forEach((r, i) => {
      let y = ys[i];
      if (y === null || y < cur || y > cur + 1) {
        const next = ys.slice(i + 1).find((v) => v !== null && v >= cur && v <= cur + 1);
        y = r.retake && next ? next : cur;       // пересданный предмет — в год следующей строки
      }
      cur = y; years.push(y);
    });
    const out = [];
    for (let i = 0; i < rows.length;) {
      let j = i;
      while (j < rows.length && years[j] === years[i]) j++;
      const n = j - i, half = Math.ceil(n / 2);
      for (let k = 0; k < n; k++) out.push(SG.periodOf(years[i], k < half ? 1 : 2));
      i = j;
    }
    return out;
  }

  function mergePdf(res) {
    const rows = res.subjects;
    const used = new Set();
    let added = 0, updated = 0, guessed = 0;
    const guess = guessPeriods(rows);
    SG.bulk((list) => {
      const ordered = list.slice().sort((a, b) => SG.periodOf(a.course, a.sem) - SG.periodOf(b.course, b.sem));
      const matches = rows.map((r) => {
        const ex = findExisting(r, ordered, used);
        if (ex) used.add(ex.id);
        return ex;
      });
      // семестр строки: у найденного предмета — его семестр; иначе по соседям, иначе по догадке
      const periods = matches.map((ex) => (ex ? SG.periodOf(ex.course, ex.sem) : null));
      const course = (p) => Math.ceil(p / 2);
      rows.forEach((r, i) => {
        if (periods[i] !== null) return;
        let prev = null, next = null;
        for (let k = i - 1; k >= 0; k--) if (matches[k]) { prev = periods[k]; break; }
        for (let k = i + 1; k < rows.length; k++) if (matches[k]) { next = periods[k]; break; }
        const g = guess[i];
        if (prev !== null && next !== null && prev === next) periods[i] = prev;
        else if (prev !== null && next !== null) periods[i] = g >= prev && g <= next ? g : prev;
        else if (prev !== null) periods[i] = course(g) === course(prev) ? Math.max(prev, g) : g;
        else if (next !== null) periods[i] = course(g) === course(next) ? Math.min(next, g) : g;
        else { periods[i] = g; guessed++; }
      });

      const now = Date.now();
      rows.forEach((r, i) => {
        const ex = matches[i];
        if (ex) {
          ex.credits = r.credits; ex.final = r.score; ex.updated = now;
          updated++;
        } else {
          const p = periods[i];
          list.push({ id: "s" + now.toString(36) + Math.random().toString(36).slice(2, 6),
            name: r.name, credits: r.credits, final: r.score, values: null, summary: null,
            course: course(p), sem: p % 2 === 1 ? 1 : 2, updated: now });
          added++;
        }
      });

      // практика: учебная — после 1 курса, производственная — после 2-го (2 семестр соответствующего курса)
      const maxCourse = Math.max(1, ...periods.map(course));
      res.practices.forEach((pr, i) => {
        const c = Math.min(i + 1, maxCourse);
        const n = SG.normName(pr.name);
        const ex = list.find((s) => SG.normName(s.name) === n);
        if (ex) { ex.credits = pr.credits; ex.final = pr.score; ex.updated = now; updated++; }
        else {
          list.push({ id: "s" + now.toString(36) + Math.random().toString(36).slice(2, 6),
            name: pr.name, credits: pr.credits, final: pr.score, values: null, summary: null,
            course: c, sem: 2, updated: now });
          added++;
        }
      });

      // текущий семестр — следующий после последнего в PDF
      if (!SG.hasCurrent()) {
        const last = Math.max(...periods) + 1;
        const c = Math.min(MAX_COURSE, course(last));
        setTimeout(() => SG.setCurrent({ course: c, sem: last % 2 === 1 ? 1 : 2 }), 0);
      }
      viewCourse = course(periods[0]);
      store.set("sg.viewCourse", viewCourse);
    });
    render();
    const total = SG.gpa(SG.all());
    let msg = "Из PDF: добавлено " + added + (updated ? ", обновлено " + updated : "") +
      (res.practices.length ? " (вместе с практикой)" : "") + ". GPA " + fmtGpa(total.gpa);
    if (guessed) msg += ". Семестры расставлены по порядку строк — если какой-то предмет не там, нажмите на него и смените семестр.";
    toast(msg);
  }

  SG.transcript = {
    render,
    back() {
      if (editing || confirmDel) { editing = null; confirmDel = null; render(); return true; }
      return false;
    }
  };
  SG.onChange(render);
  render();
})();
