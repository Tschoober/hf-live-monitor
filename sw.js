/* HF-Live Service Worker
   - Die App-Seite kommt immer zuerst frisch aus dem Netz, damit neue Versionen sofort ankommen.
     Ohne Netz (oder wenn das Netz länger als 4 Sekunden braucht) kommt die zuletzt gespeicherte Seite.
   - Symbole und Manifest kommen sofort aus dem Speicher und werden im Hintergrund erneuert.
   - Nimmt Datenbank-Dateien an, die über „Teilen“ an die App geschickt werden. */
const CACHE = "hf-live-v14";
const SHARE = "hf-live-share";
const FILES = ["./", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"];
const ROOT = new URL("./", self.location.href);
const KEY = ROOT.href;
const WAIT = 4000;

const isApp = u => { const p = new URL(u).pathname; return p === ROOT.pathname || p === ROOT.pathname + "index.html"; };

/* Antworten nach Weiterleitungen dürfen nicht für Seitenaufrufe benutzt werden, deshalb neu verpacken */
async function plain(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(FILES.map(async u => {
      try {
        /* cache:"reload" umgeht den Browser-Zwischenspeicher, sonst landet evtl. die alte Seite im neuen Speicher */
        const res = await fetch(new Request(u, { cache: "reload" }));
        if (res.ok) await c.put(new URL(u, ROOT).href, await plain(res));
        else if (u === "./") throw new Error("App-Seite fehlt");
      } catch (err) { if (u === "./") throw err; }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    /* nur eigene alte Speicher löschen: unter derselben Adresse (z. B. name.github.io) können andere Apps
       wie TriCloud eigene Speicher haben */
    for (const k of await caches.keys()) if (k.startsWith("hf-live-") && k !== CACHE && k !== SHARE) await caches.delete(k);
    await self.clients.claim();
  })());
});

/* Seitenaufruf: zuerst Netz (ohne veralteten Browser-Zwischenspeicher), sonst gespeicherte Seite */
async function page(e) {
  const req = e.request, cache = await caches.open(CACHE);
  const net = fetch(req.url, { cache: "no-cache" }).then(async res => {
    if (res.ok && isApp(req.url)) await cache.put(KEY, await plain(res.clone()));
    return res;
  });
  e.waitUntil(net.then(() => {}, () => {}));
  let res = null;
  try { res = await Promise.race([net, new Promise(r => setTimeout(r, WAIT, null))]); } catch (err) { res = null; }
  if (!res || (!res.ok && isApp(req.url))) {
    const hit = await cache.match(KEY);
    if (hit) return hit;
    try { res = res || await net; } catch (err) {
      return new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><h1>Keine Verbindung</h1><p>HF-Live konnte nicht geladen werden. Bitte einmal mit Internet öffnen.</p>",
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
  }
  return res.redirected ? Response.redirect(res.url, 302) : res;
}

/* Symbole und Manifest: sofort aus dem Speicher, im Hintergrund erneuern */
async function asset(e) {
  const req = e.request, cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  const net = fetch(req, { cache: "no-cache" }).then(async res => {
    if (res.ok && res.type === "basic") await cache.put(req, await plain(res.clone()));
    return res;
  });
  if (hit) { e.waitUntil(net.then(() => {}, () => {})); return hit; }
  return net;
}

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  /* Android-Teilen-Menü: geteilte Datenbankdatei zwischenspeichern und die App öffnen */
  if (req.method === "POST" && url.pathname.endsWith("/share-target")) {
    e.respondWith((async () => {
      try {
        const f = (await req.formData()).get("db");
        if (f) await (await caches.open(SHARE)).put("shared-file", new Response(f));
      } catch (err) {}
      return Response.redirect(new URL("./?shared=1", ROOT).href, 303);
    })());
    return;
  }
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (req.mode === "navigate") { e.respondWith(page(e)); return; }
  if (req.cache === "no-store" || req.cache === "reload") return; /* ausdrücklich frisch angefordert: direkt ins Netz */
  e.respondWith(asset(e));
});
