// SnapQuest service worker: cache the app shell; never cache API / storage traffic.
const V = "sq-v1.0.17";
const SHELL = ["./", "index.html", "manifest.webmanifest", "css/base.css", "css/themes/pixel.css", "css/themes/digicam.css",
  "js/app.js", "js/api.js", "js/camera.js", "js/config.js", "js/filters.js", "js/preview.js", "js/i18n.js", "js/queue.js", "js/theme.js", "js/install.js", "js/themes/pixel.js", "js/themes/digicam.js",
  "vendor/supabase.js", "vendor/qrcode.js", "fonts/pixel.woff2", "fonts/nunito-700.woff2", "fonts/nunito-800.woff2", "fonts/nunito-900.woff2", "fonts/dseg14.woff2", "fonts/sharetechmono.woff2", "fonts/exo2.woff2",
  "icons/icon-192.png", "icons/apple-touch-icon.png",
  "img/install/ios-1-share.webp", "img/install/ios-2-more.webp", "img/install/ios-3-home.webp"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // network first (fresh deploys), fall back to cache when offline
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((ca) => ca.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))));
});
