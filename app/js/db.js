// Тонкий слой над IndexedDB. Если появится сервер, синхронизация подключается здесь:
// у каждой записи есть постоянный id, updatedAt и deletedAt (удалённое помечается, а не стирается).
let dbp;
const open = () => dbp ??= new Promise((ok, fail) => {
  const r = indexedDB.open('zoki', 6);
  r.onupgradeneeded = () => {
    // Обновление только добавляет недостающее, существующие записи не трогает.
    const has = r.result.objectStoreNames;
    if (!has.contains('items')) r.result.createObjectStore('items', { keyPath: 'id' });
    if (!has.contains('lists')) r.result.createObjectStore('lists', { keyPath: 'id' });
    if (!has.contains('notes')) r.result.createObjectStore('notes', { keyPath: 'id' }).createIndex('filled', 'filled');
    for (const s of ['money', 'cats', 'subs', 'revs', 'frames', 'thumbs', 'pics', 'days']) if (!has.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' });
  };
  r.onsuccess = () => {
    // iOS может закрыть базу, пока приложение в фоне, — тогда откроем заново.
    r.result.onclose = () => { dbp = null; };
    r.result.onversionchange = () => { r.result.close(); dbp = null; };
    ok(r.result);
  };
  r.onerror = () => { dbp = null; fail(r.error); };
});

export async function loadAll() {
  const db = await open();
  const get = (s) => new Promise((ok, fail) => {
    const q = db.transaction(s).objectStore(s).getAll();
    q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error);
  });
  const [items, lists] = await Promise.all([get('items'), get('lists')]);
  return { items, lists };
}

const ask = async (make, store = 'notes', retry = true) => {
  try {
    const db = await open();
    return await new Promise((ok, fail) => { const q = make(db.transaction(store).objectStore(store)); q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error); });
  } catch (e) { if (!retry) throw e; dbp = null; return ask(make, store, false); }
};
export const readNote = (id) => ask((s) => s.get(id));
export const getAll = (store) => ask((s) => s.getAll(), store);
export const getOne = (store, id) => ask((s) => s.get(id), store);
// У кадров id вида «ролик:номер», поэтому всё по одному ролику берётся и стирается диапазоном.
const all = (rev) => IDBKeyRange.bound(`${rev}:`, `${rev}:\uffff`);
export const getRange = (store, rev) => ask((s) => s.getAll(all(rev)), store);
export async function eraseRev(rev) {
  const db = await open();
  await new Promise((ok, fail) => {
    const tx = db.transaction(['revs', 'frames', 'thumbs', 'pics'], 'readwrite');
    tx.objectStore('revs').delete(rev);
    for (const s of ['frames', 'thumbs', 'pics']) tx.objectStore(s).delete(all(rev));
    tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
export const allNotes = () => ask((s) => s.getAll());
export const filledNotes = () => ask((s) => s.index('filled').getAllKeys());
export const writeNotes = (list, wipe = false) => put(['notes'], list.map((record) => ({ store: 'notes', record })), wipe);
export const write = (changes, { wipe = false } = {}) => put(['items', 'lists'], changes, wipe);

export async function put(stores, changes, wipe, retry = true) {
  try {
    const db = await open();
    await new Promise((ok, fail) => {
      const tx = db.transaction(stores, 'readwrite');
      if (wipe) for (const s of stores) tx.objectStore(s).clear();
      for (const { store, record } of changes) tx.objectStore(store).put(record);
      tx.oncomplete = ok;
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  } catch (e) {
    if (!retry) throw e;
    dbp = null;
    return put(stores, changes, wipe, false);
  }
}
