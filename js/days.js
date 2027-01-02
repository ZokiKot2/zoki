// Главное на день и отметка «день удался». Запись: { id: 'ГГГГ-ММ-ДД', goal, done }.
import * as db from './db.js';

const days = new Map(), listeners = new Set();
let onError = () => {}, queue = Promise.resolve();
export const onChange = (f) => listeners.add(f);
export const onSaveError = (f) => { onError = f; };
export const of = (date) => days.get(date) || { id: date, goal: '', done: false };

export async function init() { for (const d of await db.getAll('days')) days.set(d.id, d); }
export function set(date, patch) {
  const record = { ...of(date), ...patch, updatedAt: Date.now() };
  days.set(date, record);
  listeners.forEach((f) => f(date));
  queue = queue.then(() => db.put(['days'], [{ store: 'days', record }], false)).catch((e) => { console.error(e); onError(e); });
  return queue;
}
export const saved = () => queue;
export async function everything() { await queue; return [...days.values()]; }
export const check = (list) => list.filter((d) => /^\d{4}-\d\d-\d\d$/.test(d?.id)).map((d) => ({ id: d.id, goal: typeof d.goal === 'string' ? d.goal.slice(0, 120) : '', done: d.done === true, updatedAt: Number.isFinite(d.updatedAt) ? d.updatedAt : 0 }));
export async function replaceAll(list) {
  await queue;
  await db.put(['days'], list.map((record) => ({ store: 'days', record })), true);
  days.clear();
  for (const d of list) days.set(d.id, d);
  listeners.forEach((f) => f());
}
