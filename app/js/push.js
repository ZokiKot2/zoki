// Уведомления. На сервер уходят только случайный номер задачи и время сигнала, без названия.
import { all } from './store.js';
import { hm } from './dates.js';
import { PUSH_SERVER, PUSH_KEY } from './config.js';

export const REMIND = [[5, '5 минут'], [10, '10 минут'], [15, '15 минут'], [30, '30 минут'], [60, '1 час'], [120, '2 часа']];
const STORE = 'zoki.push', MAX = 400;
let mem = {};
try { mem = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* начнём заново */ }
const keep = (patch) => { Object.assign(mem, patch); try { localStorage.setItem(STORE, JSON.stringify(mem)); } catch { /* не критично */ } };
const deviceId = () => { if (!mem.id) keep({ id: [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('') }); return mem.id; };

export let offline = false; // последняя отправка на сервер не удалась
const watchers = new Set();
export const onStatus = (f) => { watchers.add(f); return () => watchers.delete(f); };
const tell = () => watchers.forEach((f) => f());

export function status() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && mem.on ? 'on' : 'off';
}

export const startOf = (i) => { const [y, m, d] = i.date.split('-').map(Number); return new Date(y, m - 1, d, 0, i.start).getTime(); };
export const signalAt = (i) => startOf(i) - i.remind * 60000;
const upcoming = () => all((i) => i.kind === 'block' && i.remind && !i.done)
  .map((i) => ({ id: i.id, at: signalAt(i), until: startOf(i) }))
  .filter((r) => r.at > Date.now() - 60000).sort((a, b) => a.at - b.at).slice(0, MAX);

const post = (path, body) => fetch(PUSH_SERVER + path, { method: 'POST', keepalive: true, body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${deviceId()}`, 'Content-Type': 'application/json' } });

async function subscription() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg?.active) throw new Error('no worker');
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUSH_KEY });
  const { endpoint, keys } = sub.toJSON();
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

// Вызывать только из нажатия на кнопку: иначе айпад не покажет запрос.
export async function enable() {
  if (await Notification.requestPermission() !== 'granted') { tell(); return false; }
  await subscription();
  keep({ on: true });
  await sync(true);
  return !offline;
}

let timer, busy = null, again = false;
export function sync(force = false) {
  clearTimeout(timer);
  if (status() !== 'on') return Promise.resolve();
  if (busy) { again = true; return busy; }
  busy = (async () => {
    try {
      const body = { sub: await subscription(), list: upcoming() }, print = JSON.stringify(body);
      if (force || offline || print !== mem.sent) {
        const res = await post('/sync', body);
        if (!res.ok) throw new Error(`sync ${res.status}`);
        keep({ sent: print });
      }
      offline = false;
    } catch (e) {
      console.warn(e);
      offline = true;
      timer = setTimeout(sync, 30000);
    }
  })().finally(() => { busy = null; tell(); if (again) { again = false; sync(); } });
  return busy;
}

export async function test() {
  await sync(true);
  if (offline) return false;
  try { const r = await (await post('/test')).json(); return r.status >= 200 && r.status < 300; } catch { return false; }
}

export function init() {
  addEventListener('online', () => sync());
  // Свернули приложение сразу после правки — отправляем не дожидаясь паузы.
  document.addEventListener('visibilitychange', () => sync());
}
export function later() { clearTimeout(timer); timer = setTimeout(sync, 1200); }

export const when = (i) => { const t = new Date(signalAt(i)); return hm(t.getHours() * 60 + t.getMinutes()); };
