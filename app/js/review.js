// Экран «Правки»: ролики → сетка кадров → один кадр с рисунком и текстом.
import { h, icon, iconBtn, popover, closePopover, popoverOpen, segmented, toast, confirmBox, shareFile } from './ui.js';
import { anim, SPRING } from './motion.js';
import * as shots from './shots.js';
import { sketch, PENS } from './sketch.js';
import { prefs, setPref } from './settings.js';

const COLORS = ['Красный', 'Жёлтый', 'Синий', 'Белый'];
let root, onrail, rev = null, mode = 'list', filter = 'all', urls = [], busy = false;
const nice = (name) => name.replace(/_/g, ' ');
const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 12 || b > 14) ? few : many; };
const link = (data) => { const u = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })); urls.push(u); return u; };

export function mount(o) {
  onrail = o.onrail;
  root = h('section', { class: 'review', 'aria-label': 'Правки', hidden: true });
  shots.onSaveError(() => toast('Не удалось сохранить правку. Возможно, на айпаде кончилось место', '', null, 9000));
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  addEventListener('pagehide', flush);
  addEventListener('keydown', (e) => {
    if (root.hidden || mode !== 'frame' || popoverOpen() || e.target.matches?.('input,textarea')) return;
    if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1);
  });
  return root;
}
export async function show() {
  root.hidden = false;
  anim(root, [{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: 340 });
  try { await shots.open(); } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'fempty' }, 'Кадры не открылись. Закрой приложение полностью и открой снова.')); return; }
  if (!root.childElementCount) list();
}
export function hide() { flush(); root.hidden = true; }
export function home() { if (!busy && mode !== 'list') { flush(); list(); } }
export const saved = () => { flush(); return shots.saved(); };

function screen(name, ...kids) {
  mode = name;
  for (const u of urls) URL.revokeObjectURL(u);
  urls = [];
  root.replaceChildren(...kids);
}

/* ── ролики ── */
function list() {
  rev = null;
  const all = shots.list(), grid = h('div', { class: 'vgrid' });
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { const f = [...input.files]; input.value = ''; if (f.length) take(f); } });
  const label = h('b', {}, 'Добавить кадры'), sub = h('small', {}, 'zip-файл или картинки');
  const add = h('button', { class: 'vadd', type: 'button', onclick: () => input.click() }, icon('plus', 26), label, sub);
  async function take(files) {
    busy = true; add.disabled = true; label.textContent = 'Открываю…'; sub.textContent = 'Не закрывай приложение';
    try {
      const r = await shots.load(files, (i, n) => { label.textContent = `Загружаю ${i} из ${n}`; });
      busy = false;
      if (!r) { toast('В этом файле нет картинок'); return list(); }
      if (r.bad) toast(`Не открылось картинок: ${r.bad}`, '', null, 8000);
      if (!root.hidden) { rev = r.rev; filter = 'all'; grid_(); } else list();
    } catch (e) {
      console.error(e); busy = false;
      toast(e.name === 'QuotaExceededError' ? 'На айпаде не хватает места' : 'Не получилось открыть файл. Попробуй скачать его ещё раз', '', null, 8000);
      list();
    }
  }
  grid.append(add, ...all.map((r) => {
    const fs = shots.framesOf(r.id), c = shots.count(fs), seen = c.ok + c.fix, img = h('img', { alt: '', draggable: 'false' });
    shots.thumb(fs[0].id).then((t) => { if (t && mode === 'list') img.src = link(t.data); });
    return h('div', { class: 'vcard' }, h('button', { class: 'vopen', type: 'button', onclick: () => { rev = r; filter = 'all'; grid_(); } },
      h('span', { class: 'cover' }, img), h('b', {}, r.name), h('small', {}, seen === fs.length ? `Готово · правок ${c.fix}` : `${seen} из ${fs.length}${c.fix ? ` · правок ${c.fix}` : ''}`),
      h('i', { class: 'vbar', style: { '--p': seen / fs.length } })),
      iconBtn('more', `Меню: ${r.name}`, (e) => menu(r, e.currentTarget), 'mini'));
  }));
  screen('list', h('div', { class: 'topbar' }, iconBtn('rail', 'Показать или скрыть меню', onrail), h('h2', {}, 'Правки'), input),
    h('div', { class: 'vscroll' }, grid, !all.length && h('div', { class: 'fempty' }, h('b', {}, 'Как это работает'), h('span', {}, '1. Нажми «Добавить кадры» и выбери zip из «Файлов» или картинки.'), h('span', {}, '2. Листай кадры пальцем, рисуй стилусом, пиши текст сбоку.'), h('span', {}, '3. Нажми «Отдать правки»: получится один файл для нейросети.'))));
}
function menu(r, btn) {
  const name = h('input', { class: 'field', type: 'text', maxlength: '80', value: r.name, 'aria-label': 'Название ролика' });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); closePopover(); } });
  popover(btn.getBoundingClientRect(), h('div', { class: 'form' }, name,
    h('button', { class: 'act red', type: 'button', onclick: () => {
      closePopover();
      const c = shots.count(shots.framesOf(r.id));
      confirmBox('Удалить ролик?', `«${r.name}», ${c.ok + c.fix + c.new} ${plural(c.ok + c.fix + c.new, 'кадр', 'кадра', 'кадров')}${c.fix ? ` и правок: ${c.fix}` : ''}. Вернуть будет нельзя. Отданный файл с правками и кадры в облаке останутся.`, 'Удалить', () => shots.remove(r.id).then(list, () => toast('Не получилось удалить')));
    } }, icon('trash', 18), 'Удалить с айпада')), { width: 280, label: 'Ролик', onclose() { const v = name.value.trim(); if (v && v !== r.name) { r.name = v; shots.saveRev(r); list(); } } });
}

/* ── сетка кадров ── */
const LABEL = { ok: 'одобрен', fix: 'есть правки', new: 'не просмотрен' };
const badge = (s) => (s === 'new' ? null : h('i', { class: `mark ${s}` }, icon(s === 'ok' ? 'check' : 'pencil', 15)));
async function grid_() {
  const all = shots.framesOf(rev.id), c = shots.count(all), cells = h('div', { class: 'sgrid' }), mine = rev;
  const some = filter === 'all' ? all : all.filter((f) => shots.statusOf(f) === filter);
  const items = new Map(some.map((f) => {
    const s = shots.statusOf(f), img = h('img', { alt: '', draggable: 'false' });
    return [f.id, { img, el: h('button', { class: `shot${f.id === rev.at ? ' last' : ''}`, type: 'button', 'aria-label': `${nice(f.name)}, ${LABEL[s]}`, onclick: () => frame(some, some.indexOf(f)) }, h('span', { class: 'cover' }, img, badge(s)), h('small', {}, nice(f.name))) }];
  }));
  cells.append(...[...items.values()].map((x) => x.el));
  const seg = segmented([['all', `Все ${all.length}`], ['new', `Новые ${c.new}`], ['fix', `Правки ${c.fix}`], ['ok', `Ок ${c.ok}`]], filter, (v) => { filter = v; grid_(); }, 'Какие кадры показать');
  const scroll = h('div', { class: 'vscroll' }, cells, !some.length && h('div', { class: 'fempty' }, h('b', {}, filter === 'new' ? 'Все кадры просмотрены' : 'Здесь пока пусто')));
  screen('grid', h('div', { class: 'topbar' }, iconBtn('left', 'К роликам', list), h('h2', {}, rev.name), h('span', { class: 'gap' }), seg, h('button', { class: 'small', type: 'button', onclick: (e) => give(e.currentTarget) }, 'Отдать правки')), scroll);
  const last = items.get(rev.at)?.el;
  if (last) scroll.scrollTop = last.offsetTop - scroll.clientHeight / 2 + 60;
  const t = await shots.thumbs(rev.id);
  if (mode === 'grid' && rev === mine && cells.isConnected) for (const x of t) { const i = items.get(x.id); if (i) i.img.src = link(x.data); }
}

/* ── один кадр ── */
let ui, set = [], at = 0, f = null, dirty = false, timer, tick = 0;
const near = new Map(); // соседние картинки уже открыты, чтобы листалось без ожидания
const pic = (x) => { if (!near.has(x.id)) near.set(x.id, shots.picture(x.id)); return near.get(x.id); };
function flush() { clearTimeout(timer); if (dirty && f) { dirty = false; shots.save(f); } }
function changed(content) {
  if (content) f.ok = false; // после одобрения появилась правка — кадр снова не готов
  dirty = true; clearTimeout(timer); timer = setTimeout(flush, 400);
  status();
}
function status() {
  const s = shots.statusOf(f);
  ui.state.className = `state ${s}`; ui.state.textContent = { ok: 'Одобрен', fix: 'Есть правки', new: 'Не просмотрен' }[s];
  ui.ok.setAttribute('aria-pressed', String(f.ok));
  ui.undo.disabled = !ui.page.canUndo(); ui.clear.disabled = !f.strokes.length;
}
function frame(list_, i) {
  set = list_;
  const page = sketch({ onchange: () => changed(true), onswipe: step });
  const pick = (b) => tools.querySelectorAll('[role=radio]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  const color = prefs.pen ?? 0;
  const undo = iconBtn('undo', 'Отменить', () => page.undo()), clear = iconBtn('trash', 'Стереть весь рисунок', () => {
    const was = f, restore = page.clear(); // «Вернуть» работает, даже если уже перелистнули дальше
    toast('Рисунок стёрт', 'Вернуть', () => { restore(); was.ok = false; shots.save(was); if (f === was) status(); });
  });
  const tools = h('div', { class: 'tools', role: 'radiogroup', 'aria-label': 'Инструменты' },
    PENS.map((c, n) => h('button', { class: 'nib', type: 'button', role: 'radio', 'aria-checked': String(n === color), 'aria-label': COLORS[n], style: { '--c': c }, onclick: (e) => { page.setColor(n); setPref({ pen: n }); pick(e.currentTarget); } })),
    h('button', { class: 'ib', type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': 'Ластик', onclick: (e) => { page.setEraser(); pick(e.currentTarget); } }, icon('eraser')), undo, clear);
  page.setColor(color);
  const text = h('textarea', { class: 'field', placeholder: 'Что поправить на этом кадре', 'aria-label': 'Правка текстом', oninput: () => { f.text = text.value; changed(true); } });
  ui = { page, undo, clear, text, name: h('h2'), num: h('b', { class: 'num' }), say: h('p', { class: 'say' }), state: h('span'),
    prev: iconBtn('left', 'Предыдущий кадр', () => step(-1)), next: iconBtn('right', 'Следующий кадр', () => step(1)),
    ok: h('button', { class: 'btn okb', type: 'button', onclick: approve }, icon('check', 19), 'Ок') };
  screen('frame', h('div', { class: 'topbar' }, iconBtn('left', 'К кадрам', back), ui.name, h('span', { class: 'gap' }), tools, h('div', { class: 'pillset fnav' }, ui.prev, ui.num, ui.next)),
    h('div', { class: 'vbody' }, page.el, h('aside', { class: 'vside' }, h('div', { class: 'vinfo' }, ui.state, ui.say), text, h('div', { class: 'row2' }, ui.ok, h('button', { class: 'btn', type: 'button', onclick: () => step(1) }, 'Дальше', icon('right', 18))))));
  near.clear(); f = null;
  open(i, 0);
}
async function open(i, dir) {
  const mine = ++tick, x = set[i];
  let img;
  try { img = await pic(x); } catch (e) { console.error(e); near.delete(x.id); if (mine === tick) toast('Картинка не открылась'); return; }
  if (mine !== tick || mode !== 'frame') return;
  ui.page.finish(); flush();
  at = i; f = x; rev.at = x.id;
  ui.name.textContent = nice(x.name); ui.num.textContent = `${i + 1} / ${set.length}`;
  ui.say.textContent = [x.time != null && shots.clock(x.time), x.say && `«${x.say}»`].filter(Boolean).join(' · ');
  ui.text.value = x.text;
  ui.prev.disabled = !i; ui.next.disabled = i === set.length - 1;
  ui.page.show(x, img, dir);
  status();
  const keep = set.slice(Math.max(0, i - 1), i + 3);
  for (const id of near.keys()) if (!keep.some((k) => k.id === id)) near.delete(id);
  for (const k of keep) pic(k).catch(() => near.delete(k.id));
}
// Возвращает false, если дальше листать некуда.
function step(d) {
  const to = at + d;
  if (!f || to < 0) return false;
  if (to >= set.length) { flush(); toast('Это последний кадр', 'К списку', back); return false; }
  open(to, d);
  return true;
}
function approve() {
  if (!f) return;
  f.ok = !f.ok;
  dirty = true; flush(); status();
  if (!f.ok) return;
  anim(ui.ok, [{ scale: 0.9 }, { scale: 1 }], { duration: 420, easing: SPRING });
  const was = f;
  setTimeout(() => { if (mode === 'frame' && f === was && f.ok) step(1); }, 220);
}
function back() {
  if (mode !== 'frame') return;
  tick++; ui.page.finish(); flush(); shots.saveRev(rev); near.clear(); f = null; grid_();
}

/* ── отдать правки ── */
function give(btn) {
  const c = shots.count(shots.framesOf(rev.id)), line = h('p', { class: 'hint' }, 'Готовлю файл…');
  let file = null;
  const go = h('button', { class: 'btn main', type: 'button', disabled: true, onclick: () => shareFile(file).then((done) => { if (done) closePopover(); }, () => toast('Не получилось отдать файл')) }, 'Отправить или сохранить');
  popover(btn.getBoundingClientRect(), h('div', { class: 'form' }, h('h3', {}, 'Отдать правки'),
    h('div', { class: 'tally' }, h('span', {}, h('b', {}, String(c.fix)), 'с правками'), h('span', {}, h('b', {}, String(c.ok)), 'одобрено'), h('span', {}, h('b', {}, String(c.new)), 'не смотрел')), line, go), { width: 330, label: 'Отдать правки' });
  // Файл готовим заранее: айпад даёт «Поделиться» только сразу после нажатия.
  shots.pack(rev, (i, n) => { line.textContent = `Готовлю картинки: ${i} из ${n}`; }).then((x) => {
    file = x; go.disabled = false;
    line.textContent = `Один файл, ${(x.size / 1048576).toFixed(1).replace('.', ',')} МБ: список правок и картинки с рисунками.${c.new ? ' Непросмотренные кадры в нём так и отмечены.' : ''}`;
  }, (e) => { console.error(e); line.textContent = 'Файл не собрался. Закрой приложение полностью, открой и попробуй ещё раз. Правки не пропали.'; });
}
