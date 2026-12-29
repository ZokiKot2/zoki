// Тонкий слой над IndexedDB. Если появится сервер, синхронизация подключается здесь:
// у каждой записи есть постоянный id, updatedAt и deletedAt (удалённое помечается, а не стирается).
let dbp;
const open = () => dbp ??= new Promise((ok, fail) => {
  const r = indexedDB.open('zoki', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('items', { keyPath: 'id' });
    r.result.createObjectStore('lists', { keyPath: 'id' });
  };
  r.onsuccess = () => {
    // iOS может закрыть базу, пока приложение в фоне, — тогда откроем заново.
    r.result.onclose = () => { dbp = null; };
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

export async function write(changes, { wipe = false } = {}, retry = true) {
  try {
    const db = await open();
    await new Promise((ok, fail) => {
      const tx = db.transaction(['items', 'lists'], 'readwrite');
      if (wipe) { tx.objectStore('items').clear(); tx.objectStore('lists').clear(); }
      for (const { store, record } of changes) tx.objectStore(store).put(record);
      tx.oncomplete = ok;
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  } catch (e) {
    if (!retry) throw e;
    dbp = null;
    return write(changes, { wipe }, false);
  }
}
