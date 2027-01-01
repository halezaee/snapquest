// SnapQuest service worker: cache the app shell; never cache API / storage traffic.
// v1.0.18: the shell is served CACHE-FIRST (instant start, works offline). Every release bumps V, so the browser
// installs the new worker, which precaches the new files (bypassing the HTTP cache) and then takes over;
// the next start runs the new version. Files outside the shell: network first, cache as fallback.
// v1.0.19: the Wedding theme's CSS + art module are precached (small); its fonts (~65 KB) are NOT precached for everyone:
// LAZY files are cache-first once a wedding event has fetched them (then they work offline).
// v1.0.25: same for the Polaroid theme (css + art precached, Caveat font lazy).
const V = "sq-v1.0.31"; // v1.0.31: Darkroom shell texture + bold per-screen art (grain, light leaks, string lights, prints, film strip). v1.0.30: new app icon (Hale's artwork) + favicons. v1.0.29: app shell in its own Darkroom look (+ Darkroom loading screen). v1.0.28: loading screen always Pixel. v1.0.27: body fills screen (no blue strip under short pages). v1.0.26: app moved to /snapquest/ (repo renamed). v1.0.25: fourth theme "Polaroid". v1.0.24: simpler on-screen text. v1.0.21: Vivid v2 look (filters.js + preview.js soft passes). v1.0.20: photo auto-delete banners + guest "save all photos"
const SHELL = ["./", "index.html", "manifest.webmanifest", "css/base.css", "css/themes/pixel.css", "css/themes/digicam.css", "css/themes/wedding.css", "css/themes/polaroid.css", "css/themes/darkroom.css",
  "js/app.js", "js/api.js", "js/camera.js", "js/config.js", "js/filters.js", "js/preview.js", "js/i18n.js", "js/queue.js", "js/theme.js", "js/install.js", "js/themes/pixel.js", "js/themes/digicam.js", "js/themes/wedding.js", "js/themes/polaroid.js", "js/themes/darkroom.js",
  "vendor/supabase.js", "vendor/qrcode.js", "fonts/pixel.woff2", "fonts/nunito-700.woff2", "fonts/nunito-800.woff2", "fonts/nunito-900.woff2", "fonts/dseg14.woff2", "fonts/sharetechmono.woff2", "fonts/exo2.woff2", "fonts/inter.woff2", "fonts/jbmono.woff2",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png", "icons/favicon-16.png",
  "img/install/ios-1-share.webp", "img/install/ios-2-more.webp", "img/install/ios-3-home.webp"];
const LAZY = ["fonts/cormorant.woff2", "fonts/greatvibes.woff2", "fonts/caveat.woff2"]; // v1.0.25: Polaroid marker font, lazy like Wedding's
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
const SCOPE = new URL(self.registration.scope).pathname;
const SHELL_PATHS = new Set(SHELL.map((u) => new URL(u, self.registration.scope).pathname));
const LAZY_PATHS = new Set(LAZY.map((u) => new URL(u, self.registration.scope).pathname));
self.addEventListener("fetch", (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== location.origin) return;
  const page = req.mode === "navigate" && (u.pathname === SCOPE || u.pathname === SCOPE + "index.html");
  if (page || (req.mode !== "navigate" && (SHELL_PATHS.has(u.pathname) || LAZY_PATHS.has(u.pathname)))) {
    // cache first; the page (index.html) is matched without its ?e=CODE / ?code= query
    const key = page ? "index.html" : req;
    e.respondWith(caches.open(V).then((c) => c.match(key, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok && !page) c.put(req, r.clone());
      return r;
    }))).catch(() => fetch(req)));
    return;
  }
  // everything else on this origin: network first (fresh deploys), fall back to cache when offline
  e.respondWith(fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((ca) => ca.put(req, c)); } return r; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))));
});
