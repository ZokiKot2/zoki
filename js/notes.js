// «Мысли» — одна заметка на день: текст и рисунок. Сами записи грузятся только при открытии, в памяти лежит лишь список заполненных дней.
// strokes: [{ c: номер цвета, p: [x, y, x, y, …] }], координаты целые, ширина листа всегда 10000.
import * as db from './db.js';

const filled = new Set(), listeners = new Set();
export const onChange = (f) => listeners.add(f);
export const has = (date) => filled.has(date);
let onError = () => {};
export const onSaveError = (f) => { onError = f; };

const empty = (date) => ({ id: date, text: '', strokes: [], mode: null });
const isFull = (n) => !!n.text.trim() || n.strokes.length > 0;

export async function init() { for (const d of await db.filledNotes()) filled.add(d); }
export const load = async (date) => (has(date) && await db.readNote(date)) || empty(date);
export const blank = empty;

let queue = Promise.resolve();
export function save(note) {
  const record = { id: note.id, text: note.text, strokes: note.strokes.slice(), mode: note.mode, updatedAt: Date.now() };
  if (isFull(note)) record.filled = 1; // без этого поля запись не попадает в список заполненных
  if (isFull(note) !== has(note.id)) { filled[isFull(note) ? 'add' : 'delete'](note.id); listeners.forEach((f) => f(note.id)); }
  queue = queue.then(() => db.writeNotes([record])).catch((e) => { console.error(e); onError(e); });
  return queue;
}
export const saved = () => queue;

export async function everything() { await queue; return db.allNotes(); }
export function check(list) {
  return list.filter((n) => /^\d{4}-\d\d-\d\d$/.test(n?.id)).map((n) => {
    const strokes = (Array.isArray(n.strokes) ? n.strokes : []).filter((s) => Array.isArray(s?.p) && s.p.length > 1 && s.p.length % 2 === 0 && s.p.every(Number.isFinite)).map((s) => ({ c: [0, 1, 2, 3].includes(s.c) ? s.c : 0, p: s.p }));
    const r = { id: n.id, text: typeof n.text === 'string' ? n.text : '', strokes, mode: n.mode === 'draw' ? 'draw' : 'text', updatedAt: Number.isFinite(n.updatedAt) ? n.updatedAt : 0 };
    if (isFull(r)) r.filled = 1;
    return r;
  });
}
export async function replaceAll(list) {
  await queue;
  await db.writeNotes(list, true);
  filled.clear();
  for (const n of list) if (n.filled) filled.add(n.id);
  listeners.forEach((f) => f());
}
