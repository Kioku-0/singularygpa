/* Фоны: стандартная сингулярность + свои фото (хранятся в IndexedDB, можно удалять). */
(function () {
  "use strict";
  const { $, store, toast } = SG;

  // ---------- IndexedDB ----------
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        let req;
        try { req = indexedDB.open("singulary", 1); } catch (e) { reject(e); return; }
        req.onupgradeneeded = () => req.result.createObjectStore("bgs", { keyPath: "id" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }
  function tx(mode, fn) {
    return db().then((d) => new Promise((resolve, reject) => {
      const t = d.transaction("bgs", mode);
      const result = fn(t.objectStore("bgs"));
      t.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
      t.onerror = () => reject(t.error);
    }));
  }
  const listBgs = () => tx("readonly", (s) => s.getAll());
  const putBg = (rec) => tx("readwrite", (s) => s.put(rec));
  const deleteBg = (id) => tx("readwrite", (s) => s.delete(id));

  // ---------- состояние ----------
  let items = [];            // [{ id, blob, created, url }]
  let selected = store.get("sg.bgSel", "default");
  let dim = store.get("sg.dim", 45);
  let confirmId = null;
  // масштаб и сдвиг — свои для каждого фона
  let views = store.get("sg.bgView", {});
  const viewKey = () => (items.find((x) => x.id === selected) ? selected : "default");
  function view() {
    const key = viewKey();
    return Object.assign({ zoom: 100, x: 50, y: key === "default" ? 38 : 50 }, views[key] || {});
  }

  function applyBg() {
    const bg = document.querySelector(".bg");
    const img = $("bgImage");
    const item = items.find((x) => x.id === selected);
    if (item) {
      bg.classList.add("custom");
      img.style.backgroundImage = 'url("' + item.url + '")';
    } else {
      bg.classList.remove("custom");
      img.style.backgroundImage = "";
    }
    const v = view();
    img.style.setProperty("--zoom", String(v.zoom / 100));
    img.style.setProperty("--px", v.x + "%");
    img.style.setProperty("--py", v.y + "%");
    $("zoomRange").value = v.zoom; $("zoomValue").textContent = v.zoom + "%";
    $("posXRange").value = v.x;    $("posXValue").textContent = v.x + "%";
    $("posYRange").value = v.y;    $("posYValue").textContent = v.y + "%";
    document.documentElement.style.setProperty("--dim", String(dim / 100));
    $("dimRange").value = dim;
    $("dimValue").textContent = dim + "%";
  }

  for (const [id, prop] of [["zoomRange", "zoom"], ["posXRange", "x"], ["posYRange", "y"]]) {
    $(id).addEventListener("input", () => {
      const key = viewKey();
      views[key] = Object.assign(view(), { [prop]: Number($(id).value) });
      store.set("sg.bgView", views);
      applyBg();
    });
  }

  function renderGrid() {
    let html =
      '<button class="bg-opt' + (selected === "default" || !items.find((x) => x.id === selected) ? " on" : "") + '" data-bg="default" type="button">' +
      '<span class="bg-thumb bg-thumb-default"></span><span class="bg-cap">Сингулярность</span></button>';
    for (const it of items) {
      html += '<div class="bg-opt' + (it.id === selected ? " on" : "") + '">' +
        '<button class="bg-pick" data-bg="' + it.id + '" type="button" aria-label="Выбрать фон">' +
        '<span class="bg-thumb" style="background-image:url(&quot;' + it.url + '&quot;)"></span></button>' +
        (confirmId === it.id
          ? '<button class="bg-del confirm" data-del="' + it.id + '" type="button">Удалить?</button>'
          : '<button class="bg-x" data-ask="' + it.id + '" type="button" aria-label="Удалить фон">×</button>') +
        "</div>";
    }
    html += '<button class="bg-opt bg-add" id="bgAdd" type="button"><span class="bg-thumb">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span><span class="bg-cap">Своё фото</span></button>';
    $("bgGrid").innerHTML = html;
  }

  function select(id) {
    selected = id;
    store.set("sg.bgSel", id);
    applyBg();
    renderGrid();
  }

  $("bgGrid").addEventListener("click", async (e) => {
    const pick = e.target.closest("[data-bg]");
    const ask = e.target.closest("[data-ask]");
    const del = e.target.closest("[data-del]");
    if (e.target.closest("#bgAdd")) { $("bgFile").value = ""; $("bgFile").click(); return; }
    if (ask) { confirmId = ask.dataset.ask; renderGrid(); return; }
    if (del) {
      const id = del.dataset.del;
      try { await deleteBg(id); } catch (err) { toast("Не удалось удалить фон", true); return; }
      const it = items.find((x) => x.id === id);
      if (it) URL.revokeObjectURL(it.url);
      items = items.filter((x) => x.id !== id);
      if (views[id]) { delete views[id]; store.set("sg.bgView", views); }
      confirmId = null;
      if (selected === id) select("default"); else renderGrid();
      toast("Фон удалён");
      return;
    }
    if (pick) { confirmId = null; select(pick.dataset.bg); }
  });

  $("bgFile").addEventListener("change", async () => {
    const file = $("bgFile").files && $("bgFile").files[0];
    if (!file) return;
    try {
      const blob = await shrink(file, 1800, 0.86);
      const rec = { id: "bg" + Date.now().toString(36), blob, created: Date.now() };
      await putBg(rec);
      items.push(Object.assign({}, rec, { url: URL.createObjectURL(blob) }));
      select(rec.id);
      toast("Фон добавлен");
    } catch (err) {
      console.error(err);
      toast("Не удалось поставить это фото", true);
    }
  });

  $("dimRange").addEventListener("input", () => {
    dim = Number($("dimRange").value);
    store.set("sg.dim", dim);
    applyBg();
  });

  function shrink(file, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/jpeg", quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
      img.src = url;
    });
  }

  // ---------- шторка ----------
  function openSheet() { confirmId = null; renderGrid(); $("bgSheet").hidden = false; $("sheetBackdrop").hidden = false; }
  function closeSheet() { $("bgSheet").hidden = true; $("sheetBackdrop").hidden = true; }
  $("openBgSheet").addEventListener("click", openSheet);
  $("closeSheet").addEventListener("click", closeSheet);
  $("sheetBackdrop").addEventListener("click", closeSheet);

  SG.bg = {
    back() {
      if ($("bgSheet").hidden) return false;
      if (confirmId) { confirmId = null; renderGrid(); return true; }
      closeSheet();
      return true;
    }
  };

  // ---------- старт ----------
  applyBg();
  (async () => {
    try {
      // перенос фона из версии 2.0 (хранился в localStorage)
      const old = store.get("sg.bg", null);
      if (old) {
        const blob = await (await fetch(old)).blob();
        const rec = { id: "bg" + Date.now().toString(36), blob, created: Date.now() };
        await putBg(rec);
        store.remove("sg.bg");
        selected = rec.id;
        store.set("sg.bgSel", selected);
      }
      const recs = await listBgs();
      recs.sort((a, b) => a.created - b.created);
      items = recs.map((r) => Object.assign({}, r, { url: URL.createObjectURL(r.blob) }));
    } catch (e) {
      console.warn("IndexedDB недоступна", e);
      items = [];
    }
    applyBg();
    renderGrid();
  })();
})();
