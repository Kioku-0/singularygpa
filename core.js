/* Общее ядро: хранилище, формулы, шкала GPA, модель предметов. */
window.SG = (function () {
  "use strict";

  const EPS = 1e-9;
  const MIN_PASS = 50;
  // Итог = Ср.тек·0,4 + (РК1+РК2)/2·0,2 + Экзамен·0,4
  const W = { tek: 0.4, rk1: 0.1, rk2: 0.1, exam: 0.4 };
  const FIELDS = [
    { id: "tek",  label: "Ср.тек",  short: "Ср.тек" },
    { id: "rk1",  label: "РК 1",    short: "РК1" },
    { id: "rk2",  label: "РК 2",    short: "РК2" },
    { id: "exam", label: "Экзамен", short: "Экз" }
  ];
  const MAX_COURSE = 4;
  // внутри Android-приложения (APK) файлы отдаются с этого адреса
  const IS_APK = location.hostname === "appassets.androidplatform.net";

  const $ = (id) => document.getElementById(id);

  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true; }
      catch (e) { return false; }
    },
    remove(key) { try { localStorage.removeItem(key); } catch (e) {} }
  };

  // ---------- форматирование ----------
  function fmt(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    const r = Math.round(n * 100) / 100;
    if (Number.isInteger(r)) return String(r);
    return (Math.round(r * 10) / 10 === r ? r.toFixed(1) : r.toFixed(2)).replace(".", ",");
  }
  function fmtGpa(g) { return g === null || g === undefined ? "—" : g.toFixed(2); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function parseNum(raw) {
    const s = String(raw === null || raw === undefined ? "" : raw).trim().replace(",", ".");
    if (s === "") return null;
    if (!/^\d{0,3}(\.\d*)?$/.test(s)) return NaN;
    const n = parseFloat(s);
    return isFinite(n) ? n : NaN;
  }
  function normName(s) {
    return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\(.*$/, "").replace(/[^a-zа-я0-9]+/g, "");
  }

  // ---------- оценки ----------
  // Цвет рамки: 100 — золото, 90+ — зелёный, 50+ — синий, ниже — красный
  function gradeClass(v) {
    if (v === null || v === undefined || isNaN(v)) return "";
    if (v >= 100 - EPS) return "g-gold";
    if (v >= 90 - EPS) return "g-green";
    if (v >= MIN_PASS - EPS) return "g-blue";
    return "g-red";
  }

  // Шкала: 95–100 A 4,0 · 90 A- 3,67 · 85 B+ 3,33 · 80 B 3,0 · 75 B- 2,67 · 70 C+ 2,33
  //        65 C 2,0 · 60 C- 1,67 · 55 D+ 1,33 · 50 D 1,0 · 25 FX 0,5 · 0 F 0
  const SCALE = [[95, 4.0], [90, 3.67], [85, 3.33], [80, 3.0], [75, 2.67], [70, 2.33],
                 [65, 2.0], [60, 1.67], [55, 1.33], [50, 1.0], [25, 0.5], [0, 0]];
  function gradePoint(score) {
    const s = Math.round(score);
    for (const [min, gp] of SCALE) if (s >= min) return gp;
    return 0;
  }

  function finalFromValues(v) {
    if (!v) return null;
    for (const f of FIELDS) if (v[f.id] === null || v[f.id] === undefined) return null;
    return FIELDS.reduce((s, f) => s + W[f.id] * v[f.id], 0);
  }
  function subjectScore(s) {
    if (s.final !== null && s.final !== undefined) return s.final;
    return finalFromValues(s.values);
  }
  // GPA = Σ(балл × кредиты) / Σ кредиты, только по предметам с итогом и кредитами
  function gpa(list) {
    let pts = 0, cr = 0, count = 0;
    for (const s of list) {
      const sc = subjectScore(s);
      if (sc === null || !(s.credits > 0)) continue;
      pts += gradePoint(sc) * s.credits;
      cr += s.credits;
      count++;
    }
    return { gpa: cr ? pts / cr : null, credits: cr, count };
  }

  // Кольцо как в Платонусе
  function ring(score, size) {
    const r = 23, c = 2 * Math.PI * r;
    const has = score !== null && score !== undefined;
    const pct = has ? Math.max(0, Math.min(1, score / 100)) : 0;
    return '<svg class="ring ' + gradeClass(score) + '" viewBox="0 0 56 56" width="' + (size || 56) + '" height="' + (size || 56) + '" aria-hidden="true">' +
      '<circle class="ring-track" cx="28" cy="28" r="' + r + '"/>' +
      (has ? '<circle class="ring-arc" cx="28" cy="28" r="' + r + '" stroke-dasharray="' + (c * pct).toFixed(2) + " " + c.toFixed(2) + '" transform="rotate(-90 28 28)"/>' : "") +
      '<text x="28" y="28.5" text-anchor="middle" dominant-baseline="central">' + (has ? fmt(score) : "–") + "</text></svg>";
  }

  // ---------- текущий курс/семестр ----------
  let current = store.get("sg.current", null);
  function getCurrent() { return current || { course: 1, sem: 1 }; }
  function hasCurrent() { return !!current; }
  function setCurrent(c) { current = { course: c.course, sem: c.sem }; store.set("sg.current", current); emit(); }
  function periodOf(course, sem) { return (course - 1) * 2 + sem; }
  function termLabel(course, sem) { return course + " курс · " + sem + " семестр"; }

  // ---------- предметы ----------
  // { id, name, credits, course, sem, values?, final?, summary?, updated }
  let subjects = store.get("sg.subjects", []);
  (function migrate() {
    let changed = false;
    const cur = getCurrent();
    for (const s of subjects) {
      if (!s.course) { s.course = cur.course; s.sem = cur.sem; changed = true; }
      if (s.credits === undefined) { s.credits = null; changed = true; }
      if (s.final === undefined) { s.final = null; changed = true; }
    }
    if (changed) store.set("sg.subjects", subjects);
  })();

  const listeners = [];
  function onChange(fn) { listeners.push(fn); }
  function emit() { for (const fn of listeners) fn(); }

  function all() { return subjects; }
  function byTerm(course, sem) { return subjects.filter((s) => s.course === course && s.sem === sem); }
  function find(id) { return subjects.find((s) => s.id === id) || null; }
  function findByName(course, sem, name) {
    const n = normName(name);
    if (!n) return null;
    return subjects.find((s) => s.course === course && s.sem === sem && normName(s.name) === n) || null;
  }
  function newId() { return "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function save() {
    const ok = store.set("sg.subjects", subjects);
    if (!ok) toast("Не удалось сохранить: память переполнена", true);
    emit();
    return ok;
  }
  function add(s) {
    const item = Object.assign({ id: newId(), credits: null, final: null, values: null, summary: null }, s, { updated: Date.now() });
    subjects.push(item);
    save();
    return item;
  }
  function update(id, patch) {
    const s = find(id);
    if (!s) return null;
    Object.assign(s, patch, { updated: Date.now() });
    save();
    return s;
  }
  function remove(id) { subjects = subjects.filter((s) => s.id !== id); save(); }
  function bulk(fn) { fn(subjects); save(); }

  // ---------- тост ----------
  let toastTimer;
  function toast(msg, bad) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.toggle("bad", !!bad);
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), Math.max(bad ? 4500 : 3000, msg.length * 55));
  }

  return {
    EPS, MIN_PASS, W, FIELDS, MAX_COURSE, IS_APK, $, store,
    fmt, fmtGpa, esc, parseNum, normName,
    gradeClass, gradePoint, finalFromValues, subjectScore, gpa, ring,
    getCurrent, hasCurrent, setCurrent, periodOf, termLabel,
    all, byTerm, find, findByName, add, update, remove, bulk, onChange, emit,
    toast
  };
})();
