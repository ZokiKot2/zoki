// Данные раздела «Финансы». Сумма хранится в копейках/центах той валюты, в которой её ввели,
// рядом — курс доллара на день записи, поэтому старые итоги со временем не меняются.
import * as db from './db.js';
import { uid } from './store.js';
import { toStr, todayNum } from './dates.js';

const BASE = [
  ['food', 'out', 'Продукты'], ['cafe', 'out', 'Кафе'], ['home', 'out', 'Жильё'], ['car', 'out', 'Транспорт'], ['subs', 'out', 'Подписки'],
  ['shop', 'out', 'Покупки'], ['health', 'out', 'Здоровье'], ['fun', 'out', 'Отдых'], ['other', 'out', 'Другое'],
  ['pay', 'in', 'Зарплата'], ['gift', 'in', 'Перевод'], ['inother', 'in', 'Другое'],
].map(([id, type, name], i) => ({ id, type, name, icon: id, order: i }));
export const REST = { out: 'other', in: 'inother' }; // сюда переезжают записи удалённой категории

const STORES = ['money', 'cats', 'subs'];
const recs = new Map(), own = new Map(), subs = new Map(), maps = { money: recs, cats: own, subs };
const listeners = new Set();
export const onChange = (f) => { listeners.add(f); return () => listeners.delete(f); };
const tell = () => listeners.forEach((f) => f());
let onError = () => {}, ready = null, queue = Promise.resolve();
export const onSaveError = (f) => { onError = f; };

export const open = () => ready ??= Promise.all(STORES.map(db.getAll)).then(([m, c, s]) => {
  for (const r of m) recs.set(r.id, r);
  for (const r of c) own.set(r.id, r);
  for (const r of s) subs.set(r.id, r);
}).catch((e) => { ready = null; throw e; });

// Возвращает функцию отмены, как commit в store.js.
export function commit(changes, quiet = false) {
  const now = Date.now(), undo = [], out = [];
  for (const { store = 'money', id, patch } of changes) {
    const prev = maps[store].get(id), record = { deletedAt: null, createdAt: now, ...prev, ...patch, id, updatedAt: now };
    const back = {};
    for (const k of Object.keys(patch)) back[k] = prev?.[k] ?? null;
    if (!prev) back.deletedAt = now;
    undo.push({ store, id, patch: prev ? { deletedAt: prev.deletedAt ?? null, ...back } : { deletedAt: now } });
    maps[store].set(id, record);
    out.push({ store, record });
  }
  queue = queue.then(() => db.put(STORES, out, false)).catch((e) => { console.error(e); onError(e); });
  if (!quiet) tell();
  return () => commit(undo);
}
export const saved = () => queue;

export const get = (id) => recs.get(id);
export const add = (fields) => { const id = uid(); return { id, undo: commit([{ id, patch: { note: '', rate: known(fields.date), ...fields } }]) }; };
export const remove = (id) => commit([{ id, patch: { deletedAt: Date.now() } }]);
// Записи месяца 'ГГГГ-ММ', новые сверху.
export const month = (key) => [...recs.values()].filter((r) => !r.deletedAt && r.date.startsWith(key)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

/* ── категории ── */
export function cats(type) {
  const all = new Map(BASE.map((c) => [c.id, c]));
  for (const c of own.values()) all.set(c.id, { ...all.get(c.id), ...c });
  return [...all.values()].filter((c) => c.type === type && !c.deletedAt).sort((a, b) => a.order - b.order);
}
export const catOf = (r) => { const list = cats(r.type); return list.find((c) => c.id === r.cat) || list.find((c) => c.id === REST[r.type]); };
export function addCat(type, name) { const id = uid(); commit([{ store: 'cats', id, patch: { type, name, icon: null, order: 100 + own.size } }]); return id; }
export const renameCat = (c, name) => commit([{ store: 'cats', id: c.id, patch: { type: c.type, name, icon: c.icon, order: c.order } }]);
export const removeCat = (c) => commit([{ store: 'cats', id: c.id, patch: { type: c.type, name: c.name, icon: c.icon, order: c.order, deletedAt: Date.now() } },
  ...[...recs.values()].filter((r) => r.cat === c.id).map((r) => ({ id: r.id, patch: { cat: REST[c.type] } }))]);

/* ── ежемесячные подписки ──
   { key, name, amount, cur, from, to } — платится каждый месяц с from по to ('ГГГГ-ММ', to = null — до сих пор).
   Когда цена меняется с какого-то месяца, старый отрезок закрывается и начинается новый с тем же key: прошлое не меняется. */
const DAY = 864e5;
const thisMonth = () => today().slice(0, 7);
const before = (m) => { const [y, n] = m.split('-').map(Number); return n > 1 ? `${y}-${String(n - 1).padStart(2, '0')}` : `${y - 1}-12`; };
const live = () => [...subs.values()].filter((s) => !s.deletedAt);
const isNew = (s) => s.createdAt > Date.now() - DAY; // только что внесли — значит, исправляют опечатку, а не меняют цену
export const getSub = (id) => subs.get(id);
export const subsIn = (m) => live().filter((s) => m <= thisMonth() && s.from <= m && (!s.to || s.to >= m)).sort((a, b) => a.order - b.order);
// Подписки месяца в виде обычных трат, чтобы складывать их вместе с остальными.
export const subRecords = (m) => subsIn(m).map((s) => ({ id: `sub-${s.id}`, sub: s.id, type: 'out', amount: s.amount, cur: s.cur, date: `${m}-01`, rate: null, cat: 'subs', note: s.name }));

// Первый список заполняют разом — он действует со всех записанных месяцев. Подписка, добавленная позже, — с месяца m.
export function addSub({ name, amount, cur }, m) {
  const first = live().every(isNew), start = first ? [...recs.values()].filter((r) => !r.deletedAt).reduce((x, r) => (r.date.slice(0, 7) < x ? r.date.slice(0, 7) : x), m) : m;
  const id = uid();
  return { id, later: !first, undo: commit([{ store: 'subs', id, patch: { key: id, name, amount, cur, from: start, to: null, order: Date.now() } }]) };
}
const kin = (s) => live().filter((x) => x.key === s.key);
export const renameSub = (s, name) => commit(kin(s).map((x) => ({ store: 'subs', id: x.id, patch: { name } })));
export const priceEverywhere = (s, price) => commit(kin(s).map((x) => ({ store: 'subs', id: x.id, patch: price })));
// Возвращает true, если цена изменилась только с месяца m, а прошлые остались прежними.
export function priceFrom(s, price, m) {
  if (s.from >= m || isNew(s)) { commit([{ store: 'subs', id: s.id, patch: price }]); return false; }
  const { key, name, to, order } = s;
  commit([{ store: 'subs', id: s.id, patch: { to: before(m) } }, { store: 'subs', id: uid(), patch: { key, name, order, ...price, from: m, to } }]);
  return true;
}
export function removeSub(s, m) {
  const keep = s.from < m && !isNew(s), t = Date.now();
  const undo = commit(kin(s).filter((x) => x.id === s.id || x.from > m || !keep).map((x) => ({ store: 'subs', id: x.id, patch: keep && x.id === s.id ? { to: before(m) } : { deletedAt: t } })));
  return { keep, undo };
}

/* ── курс доллара ── */
const KEY = 'zoki.rates';
let rates = {};
try { rates = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* загрузим заново */ }
const today = () => toStr(todayNum());
const known = (day) => rates[day] ?? null;
function nearest(day) {
  let best = null, gap = Infinity;
  for (const d of Object.keys(rates)) { const g = Math.abs(Date.parse(d) - Date.parse(day)); if (g < gap) { gap = g; best = rates[d]; } }
  return best;
}
export const rateOn = (day) => known(day) ?? nearest(day);
export const hasRates = () => Object.keys(rates).length > 0;

async function fetchRate(day) {
  const tag = day >= today() ? 'latest' : day;
  for (const url of [`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/usd.min.json`, `https://${tag}.currency-api.pages.dev/v1/currencies/usd.min.json`]) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10000), referrerPolicy: 'no-referrer', credentials: 'omit' });
      const v = r.ok && (await r.json()).usd?.rub;
      if (v > 0) return v;
    } catch { /* пробуем запасной адрес */ }
  }
  return null;
}
const asked = new Set();
// Загружает недостающие курсы и дописывает их в записи.
export async function loadRates(days) {
  const t = today(), want = [...new Set([...days, t])].filter((d) => d <= t && !rates[d] && !asked.has(d));
  want.forEach((d) => asked.add(d));
  let got = false;
  const work = async () => { for (let d; (d = want.pop());) { const v = await fetchRate(d); asked.delete(d); if (v) { rates[d] = Math.round(v * 10000) / 10000; got = true; } } };
  await Promise.all([1, 2, 3, 4, 5].map(work));
  if (got) try { localStorage.setItem(KEY, JSON.stringify(rates)); } catch { /* не критично */ }
  const fix = [...recs.values()].filter((r) => !r.deletedAt && !r.rate && rates[r.date]).map((r) => ({ id: r.id, patch: { rate: rates[r.date] } }));
  if (fix.length) commit(fix, true);
  if (got || fix.length) tell();
}
// Сумма записи в нужной валюте, в целых единицах с дробной частью.
export function value(r, cur) {
  const v = r.amount / 100;
  if (r.cur === cur) return v;
  const rate = r.rate || rateOn(r.date);
  return rate ? (cur === 'RUB' ? v * rate : v / rate) : 0;
}
export const sum = (list, cur) => list.reduce((s, r) => s + value(r, cur), 0);

// Понимает записи из банка: «$1,234.56», «-45.20», «12,5».
export function parseAmount(text) {
  let s = text.replace(/[^\d.,]/g, '');
  const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  const v = Math.round(parseFloat(s) * 100);
  return /^\d*\.?\d*$/.test(s) && v > 0 && v < 1e12 ? v : null;
}

/* ── резервная копия ── */
export async function everything() { await open(); await queue; return { records: [...recs.values()], cats: [...own.values()], subs: [...subs.values()] }; }
export function check(d) {
  const str = (v, def = '') => (typeof v === 'string' ? v : def), num = (v, def) => (Number.isFinite(v) ? v : def), type = (v) => (v === 'in' ? 'in' : 'out');
  const common = (r) => ({ id: str(r.id) || uid(), type: type(r.type), createdAt: num(r.createdAt, 0), updatedAt: num(r.updatedAt, 0), deletedAt: num(r.deletedAt, null) });
  const mon = (v) => (/^\d{4}-\d\d$/.test(v) ? v : null);
  return {
    subs: Array.isArray(d.subs) ? d.subs.filter((s) => s && mon(s.from) && Number.isInteger(s.amount) && s.amount > 0)
      .map((s) => { const { type: _, ...c } = common(s); return { ...c, key: str(s.key) || c.id, name: str(s.name, 'Подписка'), amount: s.amount, cur: s.cur === 'RUB' ? 'RUB' : 'USD', from: s.from, to: mon(s.to), order: num(s.order, 0) }; }) : null,
    records: (Array.isArray(d.records) ? d.records : []).filter((r) => r && /^\d{4}-\d\d-\d\d$/.test(r.date) && Number.isInteger(r.amount) && r.amount > 0)
      .map((r) => ({ ...common(r), date: r.date, amount: r.amount, cur: r.cur === 'RUB' ? 'RUB' : 'USD', rate: r.rate > 0 ? r.rate : null, cat: str(r.cat), note: str(r.note) })),
    cats: (Array.isArray(d.cats) ? d.cats : []).filter((c) => c && str(c.name)).map((c) => ({ ...common(c), name: c.name, icon: BASE.some((b) => b.icon === c.icon) ? c.icon : null, order: num(c.order, 100) })),
  };
}
export async function replaceAll({ records, cats: list, subs: plans }) {
  await open().catch(() => {});
  await queue;
  await db.put(plans ? STORES : ['money', 'cats'], [...(plans || []).map((record) => ({ store: 'subs', record })), ...records.map((record) => ({ store: 'money', record })), ...list.map((record) => ({ store: 'cats', record }))], true);
  recs.clear(); own.clear();
  records.forEach((r) => recs.set(r.id, r)); list.forEach((c) => own.set(c.id, c));
  if (plans) { subs.clear(); plans.forEach((s) => subs.set(s.id, s)); } // в копиях постарше подписок не было — нынешние остаются
  ready = Promise.resolve();
  tell();
}
