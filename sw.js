// Хранит само приложение на устройстве, чтобы оно открывалось без интернета.
// VERSION и FILES заполняет tools/release.py — руками не править.
const VERSION = '2026.12.29-5dddac';
const FILES = ["./", "css/app.css", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/app.js", "js/calendar.js", "js/dates.js", "js/db.js", "js/drag.js", "js/editor.js", "js/items.js", "js/motion.js", "js/panel.js", "js/settings.js", "js/store.js", "js/ui.js", "manifest.webmanifest"];
const CACHE = `zoki-${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('zoki-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
