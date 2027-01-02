import * as db from './db.js';
import * as notes from './notes.js';
import * as money from './money.js';
import * as days from './days.js';

// items.kind: 'pool'  — постоянная задача в правой панели
//             'day'   — задача дня (верхняя строка календаря)
//             'block' — плашка со временем в сетке. Копии одной задачи связаны полем link
export const items = new Map();
export const lists = new Map();
export const INBOX = 'inbox';
export const COLORS = ['#8E8E93', '#FF6B5E', '#FF9F45', '#F2C94C', '#5CC98B', '#4DB6D6', '#5B9BFF', '#9B82F5', '#E67FB8', '#B08968'];

const listeners = new Set();
export const onChange = (f) => listeners.add(f);
let onError = () => {};
export const onSaveError = (f) => { onError = f; };

// crypto.randomUUID недоступен по http (проверка по Wi-Fi), поэтому собираем id сами.
export const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

const maps = { items, lists };
let queue = Promise.resolve();

// Единственный способ изменить данные. Возвращает функцию отмены.
export function commit(changes) {
  const now = Date.now(), undo = [], out = [];
  for (const { store = 'items', id, patch } of changes) {
    const prev = maps[store].get(id);
    const record = { deletedAt: null, ...prev, ...patch, id, updatedAt: now };
    if (!prev) record.createdAt ??= now;
    const back = { deletedAt: null };
    if (prev) for (const k of Object.keys(patch)) back[k] = prev[k];
    else back.deletedAt = now;
    undo.push({ store, id, patch: back });
    maps[store].set(id, record);
    out.push({ store, record });
  }
  queue = queue.then(() => db.write(out)).catch((e) => { console.error(e); onError(e); });
  listeners.forEach((f) => f());
  return () => commit(undo);
}
export const saved = () => queue;

export const alive = (r) => r && !r.deletedAt;
const byOrder = (a, b) => a.order - b.order || a.createdAt - b.createdAt;
export const all = (f) => [...items.values()].filter((i) => !i.deletedAt && f(i));
export const dayItems = (date) => all((i) => i.kind === 'day' && i.date === date).sort(byOrder);
export const blocks = (date) => all((i) => i.kind === 'block' && i.date === date).sort((a, b) => a.start - b.start || b.end - a.end);
export const pool = () => all((i) => i.kind === 'pool').sort((a, b) => a.done - b.done || byOrder(a, b));
export const allLists = () => [...lists.values()].filter(alive).sort(byOrder);
export const listOf = (item) => { const l = lists.get(item.listId); return alive(l) ? l : lists.get(INBOX); };
export const nextOrder = (arr) => arr.reduce((m, i) => Math.max(m, i.order), 0) + 1;

export function make(fields) {
  return { title: '', note: '', tags: [], prio: 0, listId: INBOX, done: false, date: null, start: null, end: null, remind: null, link: null, order: 1, ...fields };
}
export function add(fields) {
  const id = uid();
  const undo = commit([{ id, patch: make(fields) }]);
  return { id, undo };
}
export const content = ({ title, note, tags, prio, listId }) => ({ title, note, tags: [...tags], prio, listId });

// Все копии одной задачи (панель, строка дня, плашки) связаны общим ключом. srcId — связь из самой первой версии.
const key = (i) => i.link || i.srcId || i.id;
const family = (item) => all((i) => key(i) === key(item));
export const twinOn = (item, date) => dayItems(date).find((i) => key(i) === key(item));

// Изменения для копирования задачи в другое место. Копия связана с оригиналом.
// Если из панели берут уже выполненную задачу, начинается новый круг: она снова активна, а прошлые копии остаются зачёркнутыми.
export function copyOf(item, id, fields) {
  const again = item.kind === 'pool' && item.done, link = again ? uid() : key(item);
  const state = again ? { done: false, doneAt: null, link } : { done: item.done, doneAt: item.doneAt ?? null, link };
  const changes = [{ id, patch: make({ ...content(item), ...state, ...fields }) }];
  if (again) changes.push({ id: item.id, patch: state });
  return changes;
}
export function edit(id, patch) {
  const item = items.get(id);
  const shared = {}, own = {};
  for (const [k, v] of Object.entries(patch)) (['title', 'note', 'tags', 'prio', 'listId'].includes(k) ? shared : own)[k] = v;
  const changes = [{ id, patch }];
  if (Object.keys(shared).length) for (const i of family(item)) if (i.id !== id) changes.push({ id: i.id, patch: shared });
  return commit(changes);
}
export function toggle(id) {
  const item = items.get(id), done = !item.done;
  return commit(family(item).map((i) => ({ id: i.id, patch: { done, doneAt: done ? Date.now() : null } })));
}
export const remove = (id) => commit([{ id, patch: { deletedAt: Date.now() } }]);

export function removeList(id) {
  const t = Date.now();
  return commit([{ store: 'lists', id, patch: { deletedAt: t } },
    ...all((i) => i.listId === id).map((i) => ({ id: i.id, patch: { listId: INBOX } }))]);
}

// «Купить хлеб #дом» → название и тег
export function parseTitle(s) {
  const tags = [];
  const title = s.replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (_, sp, t) => { tags.push(t); return sp; }).replace(/\s+/g, ' ').trim();
  return title ? { title, tags: [...new Set(tags)] } : { title: s.trim(), tags: [] };
}

function seed() {
  const L = (id, name, color, order) => ({ store: 'lists', id, patch: { name, color, order } });
  const personal = uid(), work = uid();
  const T = (title, listId, order) => ({ id: uid(), patch: make({ kind: 'pool', title, listId, order }) });
  commit([
    L(INBOX, 'Входящие', '#8E8E93', 0), L(personal, 'Личное', '#5CC98B', 1), L(work, 'Работа', '#5B9BFF', 2),
    T('Перетащи меня на любой день', INBOX, 1), T('Нажми, чтобы изменить', INBOX, 2),
    T('Тренировка', personal, 1), T('Почитать книгу', personal, 2), T('Разобрать почту', work, 1),
  ]);
}

export async function init() {
  const data = await db.loadAll();
  await notes.init();
  await days.init();
  for (const l of data.lists) lists.set(l.id, l);
  for (const i of data.items) items.set(i.id, i);
  if (!lists.has(INBOX)) seed();
  const empty = all((i) => !i.title); // черновики, брошенные при закрытии приложения
  if (empty.length) commit(empty.map((i) => ({ id: i.id, patch: { deletedAt: Date.now() } })));
}

export const exportData = async () => JSON.stringify({ app: 'zoki', version: 3, exportedAt: new Date().toISOString(), lists: [...lists.values()], items: [...items.values()], notes: await notes.everything(), money: await money.everything(), days: await days.everything() });

export function readBackup(text) {
  const d = JSON.parse(text);
  if (d?.app !== 'zoki' || !Array.isArray(d.items) || !Array.isArray(d.lists)) throw new Error('not a backup');
  const str = (v, def = '') => (typeof v === 'string' ? v : def);
  const num = (v, def = 0) => (Number.isFinite(v) ? v : def);
  const base = (r) => ({ id: str(r.id) || uid(), order: num(r.order, 1), createdAt: num(r.createdAt), updatedAt: num(r.updatedAt), deletedAt: num(r.deletedAt, null) });
  const ls = d.lists.map((l) => ({ ...base(l), name: str(l.name, 'Список'), color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : COLORS[0] }));
  if (!ls.some((l) => l.id === INBOX)) ls.push({ ...base({ id: INBOX }), name: 'Входящие', color: COLORS[0] });
  const its = d.items.map((i) => ({
    ...base(i), kind: i.kind, title: str(i.title), note: str(i.note), tags: Array.isArray(i.tags) ? i.tags.filter((t) => typeof t === 'string') : [],
    prio: [0, 1, 2, 3].includes(i.prio) ? i.prio : 0, listId: str(i.listId, INBOX), done: !!i.done, doneAt: num(i.doneAt, null),
    date: /^\d{4}-\d\d-\d\d$/.test(i.date) ? i.date : null, start: num(i.start, null), end: num(i.end, null), remind: [5, 10, 15, 30, 60, 120].includes(i.remind) ? i.remind : null, srcId: str(i.srcId) || null, link: str(i.link) || null,
  })).filter((i) => i.kind === 'pool' || (i.kind === 'day' && i.date)
    || (i.kind === 'block' && i.date && i.start !== null && i.start >= 0 && i.end > i.start && i.end <= 1440));
  return { lists: ls, items: its, notes: Array.isArray(d.notes) ? notes.check(d.notes) : null, money: d.money ? money.check(d.money) : null, days: Array.isArray(d.days) ? days.check(d.days) : null };
}
export async function restore({ lists: ls, items: its, notes: ns, money: ms, days: ds }) {
  await saved();
  await db.write([...ls.map((record) => ({ store: 'lists', record })), ...its.map((record) => ({ store: 'items', record }))], { wipe: true });
  if (ns) await notes.replaceAll(ns); // в старых копиях заметок не было — тогда нынешние остаются
  if (ms) await money.replaceAll(ms);
  if (ds) await days.replaceAll(ds);
  lists.clear(); items.clear();
  ls.forEach((l) => lists.set(l.id, l)); its.forEach((i) => items.set(i.id, i));
  listeners.forEach((f) => f());
}
