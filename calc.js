/* Вкладка «Калькулятор»: сколько нужно набрать. */
(function () {
  "use strict";
  const { $, store, fmt, esc, parseNum, toast, FIELDS, W, EPS, MIN_PASS } = SG;
  const STEP = 5;
  const ALL_IDS = ["tek", "rk1", "rk2", "exam", "target"];

  let currentId = null;      // открытый сохранённый предмет
  let lastSummary = null;
  let editingId = null;
  let confirmDeleteId = null;

  function joinLabels(list) {
    const n = list.map((f) => f.label);
    return n.length <= 1 ? n.join("") : n.slice(0, -1).join(", ") + " и " + n[n.length - 1];
  }

  // ---------- поля ----------
  function readValues() {
    const vals = {};
    let error = false;
    for (const id of ALL_IDS) {
      const n = parseNum($(id).value);
      const tile = $(id).closest(".tile");
      tile.classList.remove("err", "g-gold", "g-green", "g-blue", "g-red");
      if (n === null) { vals[id] = null; continue; }
      if (isNaN(n) || n < 0 || n > 100) { vals[id] = null; error = true; tile.classList.add("err"); continue; }
      vals[id] = n;
      if (id !== "target") { const g = SG.gradeClass(n); if (g) tile.classList.add(g); }
    }
    return { vals, error };
  }

  function rating(vals) {
    if (vals.tek === null || vals.rk1 === null || vals.rk2 === null) return null;
    return (W.tek * vals.tek + W.rk1 * vals.rk1 + W.rk2 * vals.rk2) / 0.6;
  }

  // ---------- расчёт ----------
  function compute(vals) {
    const known = FIELDS.filter((f) => vals[f.id] !== null);
    const unknown = FIELDS.filter((f) => vals[f.id] === null);
    const base = known.reduce((s, f) => s + W[f.id] * vals[f.id], 0);
    const target = vals.target;

    if (known.length === 0 && target === null) return null;
    if (unknown.length === 0) {
      return { kind: "final", final: base, reached: target === null ? null : base >= target - EPS, target };
    }
    if (target === null) return { kind: "needTarget", unknown };

    const wUnknown = unknown.reduce((s, f) => s + W[f.id], 0);
    const maxScore = base + wUnknown * 100;
    const minScore = base + wUnknown * MIN_PASS;
    if (maxScore < target - EPS) return { kind: "impossible", maxScore, unknown, target };
    if (minScore >= target - EPS) return { kind: "easy", minScore, unknown, target };

    const solve = unknown.find((f) => f.id === "exam") || unknown[unknown.length - 1];
    const others = unknown.filter((f) => f !== solve);
    const wSolve = W[solve.id];
    if (others.length === 0) {
      const need = Math.max(MIN_PASS, Math.ceil((target - base) / wSolve - EPS));
      return { kind: "single", solve, need, result: base + wSolve * need, target };
    }
    const uniform = Math.max(MIN_PASS, Math.ceil((target - base) / wUnknown - EPS));
    const wOthers = others.reduce((s, f) => s + W[f.id], 0);
    const rows = [];
    let x = Math.max(MIN_PASS, Math.ceil((target - base - wSolve * 100) / wOthers - EPS));
    while (x <= 100) {
      const need = Math.ceil((target - base - wOthers * x) / wSolve - EPS);
      if (need <= 100) {
        rows.push({ x, need: Math.max(MIN_PASS, need), easy: need <= MIN_PASS });
        if (need <= MIN_PASS) break;
      }
      x = x % STEP === 0 ? x + STEP : Math.ceil(x / STEP) * STEP;
    }
    return { kind: "combos", solve, others, rows, uniform, unknown, target };
  }

  // ---------- вывод ----------
  function render() {
    const { vals, error } = readValues();
    store.set("sg.draft", vals);

    const r = rating(vals);
    const row = $("ratingRow");
    row.hidden = r === null;
    if (r !== null) {
      $("ratingValue").textContent = fmt(r);
      row.classList.toggle("low", r < MIN_PASS - EPS);
    }
    for (const b of $("chips").querySelectorAll("button")) {
      b.classList.toggle("on", vals.target !== null && Number(b.dataset.t) === vals.target);
    }

    const panel = $("resultPanel");
    const box = $("result");
    if (error) {
      panel.hidden = false;
      box.innerHTML = '<div class="res bad"><div class="res-title">Оценки должны быть числами от 0 до 100</div></div>';
      lastSummary = null;
      return;
    }
    const res = compute(vals);
    if (!res) { panel.hidden = true; box.innerHTML = ""; lastSummary = null; return; }
    panel.hidden = false;

    let html = "", summary = null;
    if (res.kind === "final") {
      const cls = res.reached === false ? "warn" : res.reached ? "ok" : "info";
      html += '<div class="res ' + cls + '"><div class="res-label">Итоговая оценка</div>' +
              '<div class="res-big ' + SG.gradeClass(res.final) + '">' + fmt(res.final) + "</div>";
      if (res.reached === true) html += "<p>Цель " + fmt(res.target) + " достигнута</p>";
      if (res.reached === false) html += "<p>До " + fmt(res.target) + " не хватает " + fmt(res.target - res.final) + "</p>";
      html += "</div>";
      if (vals.exam < MIN_PASS) html += '<div class="note bad">Экзамен ниже ' + MIN_PASS + " — экзамен не сдан.</div>";
      else if (res.final < MIN_PASS - EPS) html += '<div class="note bad">Итог ниже ' + MIN_PASS + " — предмет не засчитан.</div>";
      summary = { cls: cls === "warn" ? "bad" : cls, text: "Итог " + fmt(res.final) };
    } else if (res.kind === "needTarget") {
      html += '<div class="res info"><div class="res-title">Укажите желаемую оценку</div>' +
              '<p class="muted">Посчитаю, сколько нужно набрать за ' + esc(joinLabels(res.unknown)) + ".</p></div>";
    } else if (res.kind === "impossible") {
      html += '<div class="res bad"><div class="res-label">Не получится</div>' +
              '<div class="res-title">Невозможно набрать ' + fmt(res.target) + " при таких значениях</div>" +
              "<p>Даже если получить 100 за " + esc(joinLabels(res.unknown)) + ", вы получите <b>" +
              fmt(res.maxScore) + "</b> баллов — это максимум.</p></div>";
      summary = { cls: "bad", text: "Невозможно, максимум " + fmt(res.maxScore) };
    } else if (res.kind === "easy") {
      html += '<div class="res ok"><div class="res-label">Хватит минимума</div>' +
              '<div class="res-big">' + MIN_PASS + "</div>" +
              "<p>Сдайте " + esc(joinLabels(res.unknown)) + " хотя бы на " + MIN_PASS +
              " — выйдет " + fmt(res.minScore) + ", а нужно " + fmt(res.target) + ".</p></div>";
      summary = { cls: "ok", text: "Хватит " + MIN_PASS };
    } else if (res.kind === "single") {
      html += '<div class="res info"><div class="res-label">' + esc(res.solve.label) + " — нужно минимум</div>" +
              '<div class="res-big">' + res.need + "</div>" +
              "<p>Тогда итог будет " + fmt(res.result) + ".</p></div>";
      summary = { cls: "info", text: res.solve.label + ": нужно " + res.need };
    } else if (res.kind === "combos") {
      const othersLabel = res.others.length > 1 ? joinLabels(res.others) + " (каждый)" : res.others[0].label;
      html += '<div class="res info"><div class="res-label">Сдайте всё оставшееся минимум на</div>' +
              '<div class="res-big">' + res.uniform + "</div>" +
              '<p class="muted">' + esc(joinLabels(res.unknown)) + " — по " + res.uniform + " каждый</p></div>";
      html += '<div class="variants"><div class="variants-head"><span>Если ' + esc(othersLabel) +
              "</span><span>" + esc(res.solve.label) + " минимум</span></div>";
      for (const rw of res.rows) {
        html += '<div class="variant' + (rw.easy ? " easy" : "") + '"><b>' + rw.x + "</b><b>" + rw.need + "</b></div>";
      }
      html += "</div>";
      summary = { cls: "info", text: "Нужно по " + res.uniform };
    }
    if (r !== null && r < MIN_PASS - EPS && vals.exam === null) {
      html += '<div class="note bad">Рейтинг допуска ниже ' + MIN_PASS + " — к экзамену могут не допустить.</div>";
    }
    box.innerHTML = html;
    lastSummary = summary;
    $("saveBtn").textContent = currentId ? "Обновить" : "Сохранить";
  }

  // ---------- предметы текущего семестра ----------
  function valueChips(v) {
    v = v || {};
    const parts = FIELDS.map((f) => {
      const x = v[f.id];
      return '<span class="' + SG.gradeClass(x) + '">' + f.short + " <b>" + (x === null || x === undefined ? "—" : fmt(x)) + "</b></span>";
    });
    if (v.target !== null && v.target !== undefined) parts.push("<span>цель <b>" + fmt(v.target) + "</b></span>");
    return parts.join("");
  }

  function renderSubjects() {
    const cur = SG.getCurrent();
    $("termLabel").textContent = SG.termLabel(cur.course, cur.sem);
    const list = SG.byTerm(cur.course, cur.sem).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const box = $("subjects");
    $("subjCount").textContent = list.length ? String(list.length) : "";
    if (!list.length) {
      box.innerHTML = '<div class="empty">Пока пусто. Посчитайте предмет и нажмите «Сохранить».</div>';
      return;
    }
    box.innerHTML = list.map((s) => {
      const name = editingId === s.id
        ? '<input data-rename="' + s.id + '" value="' + esc(s.name) + '" maxlength="80">'
        : esc(s.name);
      const actions = editingId === s.id
        ? '<button class="ok" data-act="rename-ok" data-id="' + s.id + '">Готово</button>'
        : confirmDeleteId === s.id
          ? '<button class="danger" data-act="del-yes" data-id="' + s.id + '">Да, удалить</button>' +
            '<button data-act="del-no" data-id="' + s.id + '">Отмена</button>'
          : '<button class="open" data-act="open" data-id="' + s.id + '">Открыть</button>' +
            '<button data-act="rename" data-id="' + s.id + '">Переименовать</button>' +
            '<button data-act="del" data-id="' + s.id + '">Удалить</button>';
      const score = SG.subjectScore(s);
      return '<div class="subj' + (s.id === currentId ? " active" : "") + '">' +
        '<div class="subj-top"><div class="subj-name">' + name + "</div>" +
        (score !== null ? SG.ring(score, 46) : "") + "</div>" +
        '<div class="subj-vals">' + valueChips(s.values) +
        (s.credits ? "<span>кредиты <b>" + s.credits + "</b></span>" : "") + "</div>" +
        (s.summary ? '<div class="subj-need ' + s.summary.cls + '">' + esc(s.summary.text) + "</div>" : "") +
        '<div class="subj-actions">' + actions + "</div></div>";
    }).join("");
    if (editingId) {
      const inp = box.querySelector("[data-rename]");
      if (inp) { inp.focus(); inp.select(); }
    }
  }

  function setInputs(v) {
    for (const id of ALL_IDS) {
      const val = v ? v[id] : null;
      $(id).value = val === null || val === undefined ? "" : String(val).replace(".", ",");
    }
  }

  function open(id) {
    const s = SG.find(id);
    if (!s) return;
    currentId = id;
    setInputs(s.values || {});
    $("subjName").value = s.name;
    $("subjCredits").value = s.credits || "";
    render();
    renderSubjects();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function saveCurrent() {
    const { vals, error } = readValues();
    if (error) { toast("Исправьте оценки: числа от 0 до 100", true); return; }
    const cur = SG.getCurrent();
    let name = $("subjName").value.trim();
    if (!name) name = "Предмет " + (SG.byTerm(cur.course, cur.sem).length + 1);
    const cr = parseInt($("subjCredits").value, 10);
    const credits = cr > 0 && cr < 100 ? cr : null;
    const values = { tek: vals.tek, rk1: vals.rk1, rk2: vals.rk2, exam: vals.exam, target: vals.target };

    // уже открыт, или в этом семестре есть предмет с таким же названием (например, из транскрипта)
    let existing = currentId ? SG.find(currentId) : null;
    if (!existing) existing = SG.findByName(cur.course, cur.sem, name);
    if (existing) {
      // если все 4 оценки введены — итог считается из них, иначе сохраняем записанный итог (например, из транскрипта)
      const final = SG.finalFromValues(values) !== null ? null : existing.final;
      SG.update(existing.id, { name, values, summary: lastSummary, credits: credits || existing.credits, final });
      currentId = existing.id;
      toast("Обновлено: " + name);
    } else {
      const s = SG.add({ name, values, summary: lastSummary, credits, course: cur.course, sem: cur.sem });
      currentId = s.id;
      toast("Сохранено в " + SG.termLabel(cur.course, cur.sem) + ": " + name);
    }
    $("subjName").value = name;
    render();
  }

  function finishRename(id) {
    const inp = document.querySelector('[data-rename="' + id + '"]');
    editingId = null;
    if (inp && inp.value.trim()) {
      SG.update(id, { name: inp.value.trim() });
      if (id === currentId) $("subjName").value = inp.value.trim();
    } else renderSubjects();
  }

  $("subjects").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const id = btn.dataset.id;
    const s = SG.find(id);
    if (!s) return;
    switch (btn.dataset.act) {
      case "open": open(id); break;
      case "rename": editingId = id; confirmDeleteId = null; renderSubjects(); break;
      case "rename-ok": finishRename(id); break;
      case "del": confirmDeleteId = id; renderSubjects(); break;
      case "del-no": confirmDeleteId = null; renderSubjects(); break;
      case "del-yes":
        confirmDeleteId = null;
        if (currentId === id) { currentId = null; $("subjName").value = ""; $("subjCredits").value = ""; }
        SG.remove(id);
        render();
        toast("Удалено: " + s.name);
        break;
    }
  });
  $("subjects").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset && e.target.dataset.rename) finishRename(e.target.dataset.rename);
  });

  // ---------- поля и кнопки ----------
  for (const id of ALL_IDS) {
    $(id).addEventListener("input", render);
    $(id).addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const next = ALL_IDS[ALL_IDS.indexOf(id) + 1];
      if (next) $(next).focus(); else e.target.blur();
    });
  }
  $("chips").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-t]");
    if (!b) return;
    $("target").value = b.dataset.t;
    render();
  });
  $("saveBtn").addEventListener("click", saveCurrent);
  $("subjName").addEventListener("keydown", (e) => { if (e.key === "Enter") saveCurrent(); });
  $("clearBtn").addEventListener("click", () => {
    setInputs({}); currentId = null; $("subjName").value = ""; $("subjCredits").value = "";
    render(); renderSubjects();
  });
  $("changeTerm").addEventListener("click", () => SG.showTab("transcript"));

  // ---------- свернуть / развернуть «Мои предметы» ----------
  let folded = store.get("sg.subjFolded", false);
  function applyFold() {
    $("subjects").hidden = folded;
    $("subjects").closest(".panel").classList.toggle("is-folded", folded);
    $("foldSubjects").classList.toggle("folded", folded);
    $("foldSubjects").setAttribute("aria-expanded", String(!folded));
    $("foldLabel").textContent = folded ? "Показать" : "Свернуть";
  }
  $("foldSubjects").addEventListener("click", () => {
    folded = !folded;
    store.set("sg.subjFolded", folded);
    applyFold();
  });
  applyFold();

  // ---------- импорт карточки предмета ----------
  function flash(id) {
    const tile = $(id).closest(".tile");
    tile.classList.remove("flash"); void tile.offsetWidth; tile.classList.add("flash");
  }
  const IDLE = ["Загрузить скрин из Платонуса", "Оценки и название предмета заполнятся сами"];
  function setImportState(busy, title, sub, pct) {
    $("importBtn").classList.toggle("busy", busy);
    $("importTitle").textContent = title;
    $("importSub").textContent = sub;
    $("importProgress").style.width = busy ? Math.round((pct || 0) * 100) + "%" : "0";
  }

  $("importBtn").addEventListener("click", () => { $("importFile").value = ""; $("importFile").click(); });
  $("importFile").addEventListener("change", async () => {
    const file = $("importFile").files && $("importFile").files[0];
    if (!file) return;
    setImportState(true, "Читаю скрин…", "Первый раз может занять несколько секунд", 0.05);
    try {
      const res = await PlatonusOCR.read(file, (stage, p) => {
        setImportState(true, stage === "load" ? "Загружаю распознавание…" : "Распознаю оценки…",
          "Первый раз может занять несколько секунд", p);
      });
      applyImport(res);
    } catch (err) {
      console.error(err);
      toast("Не получилось прочитать скрин. Попробуйте обрезать его по карточке предмета.", true);
    } finally {
      setImportState(false, IDLE[0], IDLE[1]);
    }
  });

  function applyImport(res) {
    const got = ["tek", "rk1", "rk2", "exam"].filter((id) => res.values[id] !== undefined && res.values[id] !== null);
    if (!got.length) {
      toast("Оценки на скрине не нашлись. Нужен скрин карточки предмета из Платонуса.", true);
      return;
    }
    for (const id of ["tek", "rk1", "rk2", "exam"]) {
      const v = res.values[id];
      $(id).value = v === undefined || v === null ? "" : String(v).replace(".", ",");
      if (got.includes(id)) flash(id);
    }
    currentId = null;
    if (res.name) {
      $("subjName").value = res.name;
      // если предмет уже есть в семестре (из транскрипта) — подтянем кредиты
      const cur = SG.getCurrent();
      const ex = SG.findByName(cur.course, cur.sem, res.name);
      if (ex) {
        currentId = ex.id;
        $("subjCredits").value = ex.credits || "";
        if (ex.values && ex.values.target !== null && ex.values.target !== undefined && !$("target").value) {
          $("target").value = String(ex.values.target).replace(".", ",");
        }
      }
    }
    render(); renderSubjects();

    const vals = readValues().vals;
    const calc = rating(vals);
    let msg = "Заполнено: " + got.map((id) => FIELDS.find((f) => f.id === id).short + " " + fmt(res.values[id])).join(", ");
    if (res.values.exam === null || res.values.exam === undefined) msg += ". Экзамена пока нет";
    if (res.rating !== null && calc !== null && Math.abs(calc - res.rating) > 1.01) {
      toast(msg + ". Рейтинг на скрине (" + fmt(res.rating) + ") не сходится — проверьте цифры.", true);
    } else toast(msg);
    if (vals.target === null) setTimeout(() => $("target").focus(), 300);
  }

  SG.calc = {
    open,
    back() {
      if (editingId || confirmDeleteId) { editingId = null; confirmDeleteId = null; renderSubjects(); return true; }
      return false;
    }
  };
  SG.onChange(renderSubjects);

  // ---------- старт ----------
  setInputs(store.get("sg.draft", {}));
  render();
  renderSubjects();
})();
