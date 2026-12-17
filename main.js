/* Вкладки и кнопка «Назад». */
(function () {
  "use strict";
  const { $, store } = SG;
  const SUB = { calc: "сколько нужно набрать", transcript: "оценки по курсам и GPA" };

  function showTab(name) {
    const isCalc = name !== "transcript";
    $("viewCalc").hidden = !isCalc;
    $("viewTranscript").hidden = isCalc;
    $("tabCalc").classList.toggle("on", isCalc);
    $("tabTranscript").classList.toggle("on", !isCalc);
    $("tabCalc").setAttribute("aria-selected", String(isCalc));
    $("tabTranscript").setAttribute("aria-selected", String(!isCalc));
    $("brandSub").textContent = SUB[isCalc ? "calc" : "transcript"];
    store.set("sg.tab", isCalc ? "calc" : "transcript");
    if (!isCalc) SG.transcript.render();
    window.scrollTo(0, 0);
  }
  SG.showTab = showTab;

  document.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) showTab(b.dataset.tab);
  });

  // Android: «Назад» сначала закрывает шторку/формы, потом возвращает на калькулятор
  window.__back = function () {
    if (SG.bg.back()) return true;
    if (SG.calc.back()) return true;
    if (SG.transcript.back()) return true;
    if (!$("viewTranscript").hidden) { showTab("calc"); return true; }
    return false;
  };

  showTab(store.get("sg.tab", "calc"));

  // в APK показываем ссылку на сайт-версию (откроется в браузере телефона)
  $("siteLink").hidden = !SG.IS_APK;

  // Сайт-приложение (iPhone, браузер): работа без интернета и защита данных от автоочистки.
  // В APK файлы и так внутри приложения — там service worker не нужен.
  if (!SG.IS_APK && "serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch((e) => console.warn("service worker", e));
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    });
  }
})();
