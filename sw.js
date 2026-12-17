/* Service worker: приложение работает без интернета после первого открытия.
   Оболочка кэшируется сразу, тяжёлые файлы распознавания (~12 МБ) — в фоне после установки. */
// При каждой новой версии сайта меняйте VERSION — иначе телефоны останутся на старых файлах из кэша.
// Новые файлы приложения добавляйте в SHELL или HEAVY.
const VERSION = "sg-4.3";
const SHELL = [
  "./", "./index.html", "./styles.css", "./manifest.webmanifest",
  "./core.js", "./ocr.js", "./bg.js", "./look.js", "./pdfimport.js", "./calc.js", "./transcript.js", "./main.js",
  "./img/singularity.webp", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png"
];
const HEAVY = [
  "./vendor/tesseract.min.js", "./vendor/worker.min.js",
  "./vendor/core/tesseract-core-simd-lstm.wasm.js", "./vendor/core/tesseract-core-lstm.wasm.js",
  "./vendor/lang/rus.traineddata",
  "./vendor/pdf/pdf.min.js", "./vendor/pdf/pdf.worker.min.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
    // тяжёлое докачиваем по одному, ошибки не страшны — догрузится при первом использовании
    const c = await caches.open(VERSION);
    for (const url of HEAVY) {
      try { if (!(await c.match(url))) await c.add(url); } catch (err) { /* нет сети — позже */ }
    }
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    // страница приложения: всегда отдаём закэшированную index.html
    const key = req.mode === "navigate" ? "./index.html" : req;
    const hit = await c.match(key, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === "basic") c.put(req, res.clone());
    return res;
  })());
});
