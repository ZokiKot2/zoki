// Хранит само приложение на устройстве, чтобы оно открывалось без интернета.
// VERSION и FILES заполняет tools/release.py — руками не править.
const VERSION = '2027.01.02-a2e16c';
const FILES = ["./", "css/app.css", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/app.js", "js/calendar.js", "js/config.js", "js/dates.js", "js/days.js", "js/db.js", "js/drag.js", "js/editor.js", "js/finance.js", "js/goal.js", "js/ink.js", "js/items.js", "js/journal.js", "js/money.js", "js/motion.js", "js/notes.js", "js/panel.js", "js/push.js", "js/review.js", "js/settings.js", "js/shots.js", "js/sketch.js", "js/store.js", "js/stroke.js", "js/ui.js", "js/zip.js", "manifest.webmanifest"];
const CACHE = `zoki-${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('zoki-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });

/* ── уведомления: сервер присылает только номер задачи, название берём из памяти устройства ── */
const readItem = (id) => new Promise((ok, fail) => {
  const r = indexedDB.open('zoki');
  r.onupgradeneeded = () => r.transaction.abort(); // базы ещё нет — не создаём пустую
  r.onerror = () => fail(r.error);
  r.onsuccess = () => {
    const q = r.result.transaction('items').objectStore('items').get(id);
    q.onsuccess = () => { ok(q.result); r.result.close(); };
    q.onerror = () => { fail(q.error); r.result.close(); };
  };
});
function wording(i) {
  if (!i || i.deletedAt || i.start == null) return ['ZOKI', 'Задача, о которой ты просил напомнить, уже удалена'];
  if (i.done) return [i.title, 'Уже выполнено'];
  const [y, m, d] = i.date.split('-').map(Number), start = new Date(y, m - 1, d, 0, i.start), left = Math.round((start - Date.now()) / 60000);
  const at = start.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (left <= 0) return [i.title, `Начало было в ${at}`];
  const hours = Math.floor(left / 60), mins = left % 60;
  return [i.title, `Через ${[hours && `${hours} ч`, mins && `${mins} мин`].filter(Boolean).join(' ')}, в ${at}`];
}
self.addEventListener('push', (e) => e.waitUntil((async () => {
  let msg = {};
  try { msg = e.data.json(); } catch { /* пустой сигнал */ }
  let text = ['ZOKI', 'Скоро начнётся задача'];
  if (msg.test) text = ['ZOKI', 'Уведомления работают'];
  else if (msg.id) try { text = wording(await readItem(msg.id)); } catch { /* покажем общий текст */ }
  // Показать нужно обязательно: за «молчаливые» сигналы айпад отключает уведомления.
  await self.registration.showNotification(text[0], { body: text[1], tag: msg.id || 'zoki', icon: 'icons/icon-192.png', data: { id: msg.id } });
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data?.id;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
    if (!list.length) return self.clients.openWindow(id ? `./#task=${id}` : './');
    await list[0].focus();
    if (id) list[0].postMessage({ open: id });
  }));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
