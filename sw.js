/* HF-Live Service Worker: hält die App offline verfügbar und lädt Updates im Hintergrund nach */
const CACHE = "hf-live-v6";
const FILES = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== "hf-live-share").map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", e => {
  const req = e.request;
  /* Android-Teilen-Menü: geteilte Datenbankdatei zwischenspeichern und die App öffnen */
  if (req.method === "POST" && new URL(req.url).pathname.endsWith("/share-target")) {
    e.respondWith((async () => {
      try {
        const f = (await req.formData()).get("db");
        if (f) await (await caches.open("hf-live-share")).put("shared-file", new Response(f));
      } catch (err) {}
      return Response.redirect(new URL("./?shared=1", location.href).href, 303);
    })());
    return;
  }
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  /* alle Seitenaufrufe (auch mit ?shared=1) teilen sich einen Cache-Eintrag */
  const key = req.mode === "navigate" ? new URL("./", location.href).href : req;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(key, { ignoreSearch: true });
    const net = fetch(req).then(res => { if (res.ok) cache.put(key, res.clone()); return res; }).catch(() => hit);
    if (hit) { e.waitUntil(net); return hit; }
    return net;
  }));
});
