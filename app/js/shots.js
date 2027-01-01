// «Правки»: ролики (revs) и их кадры (frames). Сами картинки лежат отдельно (pics, thumbs) и грузятся по одной.
// Кадр: { id: 'ролик:номер', name, file, w, h, time, say, ok, text, strokes: [{ c, p }] }, координаты штрихов — в единицах листа (см. geo).
import * as db from './db.js';
import { unzip, zip } from './zip.js';
import { geo, render } from './sketch.js';

const revs = new Map(), frames = new Map();
let ready, onError = () => {}, queue = Promise.resolve();
export const onSaveError = (f) => { onError = f; };
export const open = () => ready ??= Promise.all([db.getAll('revs'), db.getAll('frames')]).then(async ([r, f]) => {
  for (const x of r) if (x.ready) revs.set(x.id, x); else await db.eraseRev(x.id); // загрузка оборвалась на середине
  for (const x of f) if (revs.has(x.rev)) frames.set(x.id, x);
}).catch((e) => { ready = null; throw e; });

export const list = () => [...revs.values()].sort((a, b) => b.createdAt - a.createdAt);
export const framesOf = (rev) => [...frames.values()].filter((f) => f.rev === rev).sort((a, b) => a.order - b.order);
// Одобрен, есть что править или до кадра ещё не дошли.
export const statusOf = (f) => (f.ok ? 'ok' : f.text.trim() || f.strokes.length ? 'fix' : 'new');
export const count = (fs) => fs.reduce((n, f) => { n[statusOf(f)]++; return n; }, { ok: 0, fix: 0, new: 0 });
export const thumbs = (rev) => db.getRange('thumbs', rev);
export const thumb = (id) => db.getOne('thumbs', id);
export const picture = (id) => db.getOne('pics', id).then((p) => decode(new Blob([p.data], { type: p.type })));

const put = (store, record) => {
  queue = queue.then(() => db.put([store], [{ store, record }], false)).catch((e) => { console.error(e); onError(e); });
  return queue;
};
export const save = (f) => { f.updatedAt = Date.now(); return put('frames', { ...f, strokes: f.strokes.slice() }); };
export const saveRev = (r) => put('revs', { ...r });
export const saved = () => queue;
export async function remove(rev) {
  await queue;
  await db.eraseRev(rev);
  revs.delete(rev);
  for (const f of [...frames.values()]) if (f.rev === rev) frames.delete(f.id);
}

/* ── загрузка ── */
async function decode(blob) {
  const img = new Image(), url = URL.createObjectURL(blob);
  img.src = url;
  try { await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
const encode = (img, side, quality) => new Promise((ok, fail) => {
  const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  c.toBlob((b) => { const w = c.width, h = c.height; c.width = c.height = 0; if (b) b.arrayBuffer().then((data) => ok({ data, type: 'image/jpeg', w, h }), fail); else fail(new Error('encode')); }, 'image/jpeg', quality);
});
const PIC = /\.(png|jpe?g|webp|gif|heic|avif)$/i, TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const base = (p) => p.split('/').pop(), bare = (n) => n.replace(/\.[^.]+$/, '');
const order = new Intl.Collator('ru', { numeric: true }).compare;

// Из выбранных файлов: каждый zip — отдельный ролик, просто картинки — один общий.
async function sources(files) {
  const out = [], loose = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name) || /zip/.test(file.type)) {
      const all = (await unzip(file)).filter((e) => !/(^|\/)(__MACOSX|\.)/.test(e.name));
      const note = all.find((e) => base(e.name) === 'zoki.json');
      const info = note ? JSON.parse(new TextDecoder().decode(await note.read())) : {};
      const about = new Map((info.frames || []).map((f, i) => [f.file, { ...f, i }]));
      const pics = all.filter((e) => PIC.test(e.name)).map((e) => ({ file: base(e.name), read: e.read, ...about.get(base(e.name)) }));
      pics.sort((a, b) => (a.i ?? 1e9) - (b.i ?? 1e9) || order(a.file, b.file));
      out.push({ name: info.name || bare(file.name), pics });
    } else if (file.type.startsWith('image/') || PIC.test(file.name)) loose.push({ file: file.name.normalize('NFC'), read: async () => new Uint8Array(await file.arrayBuffer()), type: file.type });
  }
  if (loose.length) out.push({ name: `Кадры ${new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`, pics: loose.sort((a, b) => order(a.file, b.file)) });
  return out.filter((s) => s.pics.length);
}
const fresh = (name) => { const used = new Set(list().map((r) => r.name)); let n = name, i = 2; while (used.has(n)) n = `${name} (${i++})`; return n; };
const uid = () => [...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(16).padStart(2, '0')).join('');

// → { rev, bad } : загруженный ролик и сколько картинок не открылось. null — картинок не нашлось.
export async function load(files, onstep) {
  await open();
  const all = await sources(files), total = all.reduce((n, s) => n + s.pics.length, 0);
  let done = 0, bad = 0, last = null;
  for (const s of all) {
    const rev = { id: uid(), name: fresh(String(s.name).slice(0, 80)), createdAt: Date.now(), at: null, ready: false }, got = [];
    try {
      await db.put(['revs'], [{ store: 'revs', record: rev }], false);
      for (const p of s.pics) {
        onstep(++done, total);
        const id = `${rev.id}:${String(got.length).padStart(5, '0')}`;
        let bytes = await p.read(), img, big, small;
        const type = TYPES[p.file.split('.').pop().toLowerCase()];
        try {
          img = await decode(new Blob([bytes], { type: type || p.type || '' }));
          small = await encode(img, 480, 0.8);
          // Тяжёлые и необычные картинки пережимаем: на глаз не видно, а места в разы меньше.
          big = type && bytes.length < 15e5 && Math.max(img.naturalWidth, img.naturalHeight) <= 2560 ? { data: bytes.buffer.byteLength === bytes.length ? bytes.buffer : bytes.slice().buffer, type, w: img.naturalWidth, h: img.naturalHeight } : await encode(img, 2560, 0.92);
        } catch (e) { console.warn(p.file, e); bad++; continue; }
        await db.put(['pics', 'thumbs'], [{ store: 'pics', record: { id, data: big.data, type: big.type } }, { store: 'thumbs', record: { id, data: small.data } }], false);
        got.push({ id, rev: rev.id, order: got.length, file: p.source || p.file, name: bare(p.source || p.file), w: big.w, h: big.h, time: Number.isFinite(p.time) ? p.time : null, say: typeof p.say === 'string' ? p.say : '', ok: false, text: '', strokes: [], updatedAt: Date.now() });
      }
      if (!got.length) { await db.eraseRev(rev.id); continue; }
      rev.ready = true;
      await db.put(['revs', 'frames'], [{ store: 'revs', record: rev }, ...got.map((record) => ({ store: 'frames', record }))], false);
    } catch (e) { await db.eraseRev(rev.id).catch(() => {}); throw e; }
    revs.set(rev.id, rev);
    for (const f of got) frames.set(f.id, f);
    last = rev;
  }
  return last && { rev: last, bad };
}

/* ── готовый файл с правками ── */
export const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export async function pack(rev, onstep) {
  await queue;
  const fs = framesOf(rev.id), by = { ok: [], fix: [], new: [] }, files = [];
  for (const f of fs) by[statusOf(f)].push(f);
  const shown = fs.filter((f) => f.text.trim() || f.strokes.length), pics = new Map();
  for (const [i, f] of shown.entries()) {
    onstep?.(i + 1, shown.length);
    const path = `кадры с правками/${f.name}.jpg`, img = await picture(f.id);
    files.push({ name: path, data: new Uint8Array(await render(img, geo(f.w, f.h), f.strokes)) });
    pics.set(f, path);
  }
  const now = new Date();
  const entry = (f) => [`### ${f.file}`, [f.time != null && `Время ${clock(f.time)}`, f.say && `Фраза: «${f.say}»`].filter(Boolean).join('. '), `Картинка: \`${pics.get(f)}\`${f.strokes.length ? ' — с рисунком' : ''}`, '', f.text.trim() || '(текста нет, правка показана рисунком)', ''].filter((x, i) => x || i > 1).join('\n');
  const names = (a) => a.map((f) => `- ${f.file}`).join('\n') || '- нет';
  const talk = by.ok.filter((f) => pics.has(f));
  const md = `# Правки: ${rev.name}
Записано в ZOKI ${now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}, ${now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}. Всего кадров ${fs.length}: с правками ${by.fix.length}, одобрено ${by.ok.length}, не просмотрено ${by.new.length}.

**Как читать.** Имя кадра совпадает с именем исходного файла. К каждой правке есть картинка: цветные линии и надписи от руки, на самом кадре и на тёмном поле вокруг него, сделал автор правок. Это указания, а не часть дизайна. Открой каждую картинку, даже если есть текст.
- «Править» — внести правки.
- «Одобрены» — не менять.
- «Не просмотрены» — автор до них не дошёл, одобренными не считать.

## Править (${by.fix.length})

${by.fix.map(entry).join('\n') || 'Нет\n'}
${talk.length ? `## Одобрены, но есть комментарий (${talk.length})\n\n${talk.map(entry).join('\n')}\n` : ''}## Одобрены (${by.ok.length})
${names(by.ok)}

## Не просмотрены (${by.new.length})
${names(by.new)}
`;
  files.unshift({ name: 'правки.md', data: md });
  const day = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}`;
  return new File([zip(files)], `Правки - ${rev.name.replace(/[\\/:*?"<>|]/g, ' ')} - ${day}.zip`, { type: 'application/zip' });
}
