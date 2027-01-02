import { h, icon } from './ui.js';
import { reconcile, anim, tween, SPRING } from './motion.js';
import { DOW, MONTHS, dow, parts, toStr, todayNum, nowMin, weekNo, hm } from './dates.js';
import { dayItems, blocks } from './store.js';
import * as notes from './notes.js';
import * as days from './days.js';
import { createItem, updateItem } from './items.js';
import { prefs, setPref } from './settings.js';

const SPAN = 400, COUNT = SPAN * 2 + 1; // сколько дней доступно в одной прокрутке; дальше лента пересобирается
export const AXIS = 50;
let base = todayNum() - SPAN;
let colW = 160, visible = 5, today = todayNum();
let scroller, canvas, head, body, daysHead, daysBody, axis, nowTag, pill;
const cols = new Map();
export const view = { hold: false, hideId: null, onMonth: () => {} };

export function mount(gestures) {
  daysHead = h('div', { class: 'days' });
  daysBody = h('div', { class: 'days' });
  nowTag = h('span', { class: 'now-tag' });
  pill = h('span', { class: 'axis-pill', hidden: true });
  axis = h('div', { class: 'axis' }, ...Array.from({ length: 23 }, (_, i) => h('span', { style: { '--h': i + 1 } }, hm((i + 1) * 60))), nowTag, pill);
  const snaps = h('div', { class: 'snaps', 'aria-hidden': 'true' }, ...Array.from({ length: COUNT }, (_, i) => h('i', { style: { '--i': i } })));
  head = h('div', { class: 'head' }, h('div', { class: 'corner' }), daysHead, h('div', { class: 'all-resize', role: 'separator', 'aria-label': 'Высота списка дня' }, h('i')));
  body = h('div', { class: 'grid' }, axis, daysBody);
  canvas = h('div', { class: 'canvas', style: { '--count': COUNT } }, snaps, head, body);
  scroller = h('div', { class: 'scroller' }, canvas);
  for (const e of ['pointerdown', 'wheel']) scroller.addEventListener(e, () => stopGlide?.(), { passive: true });
  let queued = false;
  scroller.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; sync(); });
  }, { passive: true });
  setHour(bound(prefs.hour, MIN_HOUR, MAX_HOUR)); setAllday(prefs.allday);
  pinchable(gestures);
  setInterval(tick, 20000);
  return scroller;
}

/* ── размеры ── */
export const getColW = () => colW;
export const effectiveDays = (width, days) => Math.max(1, Math.min(days, Math.floor((width - AXIS) / 92)));
export function setColW(w, count, firstFloat) {
  stopGlide?.();
  colW = w; visible = count;
  scroller.style.setProperty('--col-w', `${w}px`);
  scroller.scrollLeft = (firstFloat - base) * w;
  sync();
}
export const firstFloat = () => base + scroller.scrollLeft / colW;
export const first = () => Math.round(firstFloat());
export const snapping = (on) => scroller.classList.toggle('free', !on);
// Высота часа. Если передать точку экрана и время, это время останется под этой точкой.
function setHour(px, y, min) {
  prefs.hour = px;
  scroller.style.setProperty('--hour', `${px}px`);
  if (y == null) return;
  for (const c of cols.values()) for (const el of c.col.querySelectorAll('.block')) markTiny(el, +el.style.getPropertyValue('--l'));
  scroller.scrollTop = scroller.getBoundingClientRect().top + head.offsetHeight + (min / 60) * px - y;
}

/* ── масштаб двумя пальцами: по сетке меняется высота часа, по дням сверху — количество дней ── */
const MIN_HOUR = 32, MAX_HOUR = 160, MAX_DAYS = 7;
const bound = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const soft = (v, lo, hi) => bound(v, lo, hi) + (v - bound(v, lo, hi)) * 0.22; // за пределом тянется туго и потом пружинит назад
let pinch = null, stopSettle = null;

const hourPinch = {
  start: ({ y }) => ({ hour: prefs.hour, min: minuteAt(y) }),
  move(s, k, { y }) { s.y = y; setHour(soft(s.hour * k, MIN_HOUR, MAX_HOUR), y, s.min); },
  end(s) {
    const { y = 0, min } = s, from = prefs.hour, to = Math.round(bound(from, MIN_HOUR, MAX_HOUR));
    const done = () => { stopSettle = null; release(); setPref({ hour: to }); };
    if (s.y == null) return done();
    const stop = tween(Math.abs(to - from) < 1 ? 1 : 360, (p) => setHour(from + (to - from) * p, y, min), done);
    if (scroller.classList.contains('zooming')) stopSettle = () => { stop(); done(); };
  },
};
const dayPinch = {
  start: ({ x }) => {
    const width = scroller.clientWidth - AXIS;
    return { w: colW, width, max: effectiveDays(width + AXIS, MAX_DAYS), day: firstFloat() + x / colW, x };
  },
  move(s, k, { x }) {
    const w = soft(s.w * k, s.width / s.max, s.width);
    s.x = x;
    setColW(w, Math.ceil(s.width / w) + 1, s.day - x / w); // день под пальцами остаётся под пальцами
  },
  end(s, ondays) {
    const n = bound(Math.round(s.width / colW), 1, s.max);
    release();
    ondays(n, Math.round(s.day - s.x / (s.width / n)), colW);
  },
};
function release() { view.hold = false; scroller.classList.remove('zooming'); }

function pinchable({ onpinch, ondays }) {
  const read = (e) => {
    const [a, b] = e.touches, r = scroller.getBoundingClientRect(), floor = head.getBoundingClientRect().bottom, y = (a.clientY + b.clientY) / 2;
    return { d: Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), y: Math.max(floor, y), x: Math.max(0, (a.clientX + b.clientX) / 2 - r.left - AXIS), above: y < floor };
  };
  scroller.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2 || !scroller.contains(e.touches[0].target) || !onpinch()) return;
    if (e.cancelable) e.preventDefault();
    stopGlide?.(); stopSettle?.();
    const at = read(e), kind = at.above ? dayPinch : hourPinch;
    pinch = { kind, d: at.d, s: kind.start(at) };
    view.hold = true;
    scroller.classList.add('zooming'); // заодно останавливает обычную прокрутку, если она уже началась
  }, { passive: false });
  scroller.addEventListener('touchmove', (e) => {
    if (!pinch) return;
    if (e.cancelable) e.preventDefault();
    if (e.touches.length < 2) return;
    const at = read(e);
    pinch.kind.move(pinch.s, at.d / pinch.d, at);
  }, { passive: false });
  const end = (e) => {
    if (!pinch || e.touches.length > 1) return;
    const { kind, s } = pinch;
    pinch = null;
    kind.end(s, ondays);
  };
  scroller.addEventListener('touchend', end);
  scroller.addEventListener('touchcancel', end);
  // то же на компьютере: щипок по тачпаду или Ctrl + колесо
  let turn = 0;
  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const floor = head.getBoundingClientRect().bottom;
    if (e.clientY < floor) {
      turn += e.deltaY;
      if (Math.abs(turn) < 60) return;
      const width = scroller.clientWidth - AXIS, was = Math.round(width / colW), n = bound(was + Math.sign(turn), 1, effectiveDays(width + AXIS, MAX_DAYS));
      turn = 0;
      const x = Math.max(0, e.clientX - scroller.getBoundingClientRect().left - AXIS);
      if (n !== was) ondays(n, Math.round(firstFloat() + x / colW - x / (width / n)), colW);
      return;
    }
    const px = bound(prefs.hour * Math.exp(-e.deltaY / 300), MIN_HOUR, MAX_HOUR);
    scroller.classList.add('zooming');
    setHour(px, e.clientY, minuteAt(e.clientY));
    setPref({ hour: px });
    requestAnimationFrame(() => scroller.classList.remove('zooming'));
  }, { passive: false });
}
export function setAllday(px) {
  const v = Math.round(Math.max(64, Math.min(px, innerHeight * 0.5)));
  scroller.style.setProperty('--allday', `${v}px`);
  return v;
}

/* ── прокрутка ── */
// Своя анимация вместо scrollTo({behavior:'smooth'}): Safari обрывает встроенную, если в это время меняется содержимое.
let stopGlide = null, goal = {};
function glide(to, smooth) {
  goal = { ...(stopGlide ? goal : {}), ...to }; // незаконченное движение по другой оси сохраняем
  stopGlide?.();
  const y = goal.top == null ? null : Math.max(0, Math.min(goal.top, scroller.scrollHeight - scroller.clientHeight));
  const x0 = scroller.scrollLeft, y0 = scroller.scrollTop, { left } = goal;
  const put = (p) => {
    if (left != null) scroller.scrollLeft = x0 + (left - x0) * p;
    if (y != null) scroller.scrollTop = y0 + (y - y0) * p;
  };
  const end = () => { stopGlide = null; if (!view.hold) snapping(true); };
  snapping(false);
  if (!smooth) { put(1); return end(); }
  const stop = tween(520, put, end);
  stopGlide = () => { stop(); end(); };
}
export function goTo(num, smooth = true) {
  if (num - base < 5 || num - base > COUNT - 15) {
    base = num - SPAN;
    for (const c of cols.values()) c.remove();
    cols.clear();
    smooth = false;
  }
  const left = (num - base) * colW;
  // далёкий прыжок: сначала вплотную, потом плавно
  const far = left - scroller.scrollLeft, near = colW * visible;
  if (smooth && Math.abs(far) > near * 3) { snapping(false); scroller.scrollLeft = left - Math.sign(far) * near; }
  glide({ left }, smooth);
  sync();
}
export function goToday(smooth = true) {
  const t = todayNum();
  goTo(visible >= 7 ? t - dow(t) : visible >= 4 ? t - 1 : t, smooth);
  scrollToTime(nowMin(), smooth);
}
export function scrollToTime(min, smooth = true) {
  const space = scroller.clientHeight - head.offsetHeight;
  glide({ top: (min / 60) * prefs.hour - space * 0.35 }, smooth);
}
export function step(dir) { glide({ left: (first() + dir - base) * colW }, true); }
export const nudgeY = (dy) => { scroller.scrollTop += dy; };
export const isVisible = (num) => num >= first() && num < first() + visible;

/* ── столбцы дней: в DOM живут только видимые и соседние ── */
function sync() {
  const f = Math.floor(firstFloat()), from = f - 3, to = f + visible + 3;
  if (!view.hold) for (const [n, c] of cols) if (n < from - 2 || n > to + 2) { c.remove(); cols.delete(n); }
  for (let n = Math.max(from, base); n <= Math.min(to, base + COUNT - 1); n++) if (!cols.has(n)) { cols.set(n, makeCol(n)); renderDay(n, false); }
  view.onMonth(parts(first() + (visible > 2 ? 1 : 0)));
  head.querySelector('.corner').textContent = `${weekNo(first())} нед`;
}
function makeCol(num) {
  const st = { '--i': num - base }, wd = dow(num);
  const list = h('div', { class: 'list' });
  const goal = h('div', { class: 'dgoal' }, h('button', { class: 'dcheck', type: 'button' }, icon('check', 12)), h('button', { class: 'dtext', type: 'button' }, h('span')));
  const all = h('div', { class: 'all', style: st, data: { day: num } }, goal, list, h('button', { class: 'add', type: 'button', 'aria-label': `Добавить задачу, ${DOW[wd]} ${parts(num).d}` }, icon('plus', 14)));
  const top = h('div', { class: 'dh', style: st, data: { num } }, h('span', {}, DOW[wd]), h('b', { role: 'button' }, String(parts(num).d)), h('button', { class: 'nb', type: 'button' }, icon('note', 19)));
  const col = h('div', { class: 'col', style: st, data: { day: num } });
  for (const el of [all, top, col]) { el.classList.toggle('weekend', wd > 4); el.classList.toggle('today', num === today); el.classList.toggle('past', num < today); }
  if (num === today) col.append(h('i', { class: 'now' }));
  daysHead.append(top, all); daysBody.append(col);
  requestAnimationFrame(placeNow);
  markNote(num, top); markDay(num, { top, goal });
  return { list, all, col, top, goal, remove() { top.remove(); all.remove(); col.remove(); } };
}
function markNote(num, top) {
  const b = top.querySelector('.nb'), full = notes.has(toStr(num));
  b.classList.toggle('full', full);
  b.setAttribute('aria-label', `Мысли, ${DOW[dow(num)]} ${parts(num).d}${full ? ', есть запись' : ''}`);
}
// Строка «главное» видна, если она заполнена, день отмечен или это сегодня. Неотмеченный прошедший день выглядит как обычный.
function markDay(num, { top, goal }) {
  const d = days.of(toStr(num)), [check, text] = goal.children, name = `${DOW[dow(num)]} ${parts(num).d}`;
  top.classList.toggle('won', d.done); goal.classList.toggle('won', d.done);
  top.querySelector('b').setAttribute('aria-label', `Главное на день, ${name}${d.done ? ', день удался' : ''}`);
  goal.hidden = !d.goal && !d.done && num !== today;
  check.hidden = !d.goal && !d.done;
  check.setAttribute('aria-label', d.done ? 'Снять отметку дня' : 'День удался'); check.setAttribute('aria-pressed', String(d.done));
  text.firstChild.textContent = d.goal || (d.done ? 'День удался' : 'Что сегодня главное?');
  text.classList.toggle('blank', !d.goal && !d.done);
}
export const markDays = () => { for (const [n, c] of cols) markDay(n, c); };
export const markNotes = () => { for (const [n, c] of cols) markNote(n, c.top); };
export const column = (num) => cols.get(num);

export function renderDay(num, animate = true) {
  const c = cols.get(num);
  if (!c) return;
  const date = toStr(num), keep = (i) => prefs.showDone || !i.done;
  const hide = (el, d) => { updateItem(el, d); el.classList.toggle('ghosted', view.hideId === d.id); };
  reconcile(c.list, dayItems(date).filter(keep), { create: createItem, update: hide, flip: true, animate });
  const bl = blocks(date).filter(keep), pos = lanes(bl);
  reconcile(c.col, bl, {
    create: createItem, animate, fadeOut: true,
    update(el, d) {
      hide(el, d);
      const { at, of } = pos.get(d.id);
      setTime(el, d.start, d.end);
      el.style.left = `calc(${(at / of) * 100}% + 1px)`;
      el.style.width = `calc(${100 / of}% - 3px)`;
    },
  });
}
const markTiny = (el, hours) => el.classList.toggle('tiny', hours * prefs.hour < 38);
export function setTime(el, start, end) {
  el.style.setProperty('--s', start / 60);
  el.style.setProperty('--l', (end - start) / 60);
  markTiny(el, (end - start) / 60);
  const t = el.querySelector('.time');
  if (t) t.textContent = `${hm(start)} – ${hm(end)}`;
}
export const render = (animate = true) => { for (const n of cols.keys()) renderDay(n, animate); };

// Пересекающиеся плашки встают рядом.
function lanes(list) {
  const out = new Map();
  let group = [], ends = [], until = -1;
  const flush = () => { for (const g of group) out.set(g.id, { at: g.at, of: ends.length }); group = []; ends = []; };
  for (const b of list) {
    if (b.start >= until) { flush(); until = -1; }
    let at = ends.findIndex((e) => e <= b.start);
    if (at < 0) at = ends.length;
    ends[at] = b.end; until = Math.max(until, b.end);
    group.push({ id: b.id, at });
  }
  flush();
  return out;
}

/* ── текущее время ── */
function placeNow() {
  const m = nowMin();
  scroller.style.setProperty('--now', m / 60);
  nowTag.textContent = hm(m);
  axis.querySelectorAll('span[style]').forEach((s, i) => s.classList.toggle('near', Math.abs((i + 1) * 60 - m) < 14));
}
export function tick() {
  placeNow();
  if (todayNum() !== today && !view.hold) {
    today = todayNum();
    for (const c of cols.values()) c.remove();
    cols.clear(); sync();
  }
}

/* ── попадание: где находится точка экрана ── */
export function locate(x, y) {
  const r = scroller.getBoundingClientRect();
  if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
  const px = Math.max(1, Math.min(x - r.left - AXIS, visible * colW - 1));
  const num = Math.floor(base + (px + scroller.scrollLeft) / colW);
  if (y < head.getBoundingClientRect().bottom) return { zone: 'day', num };
  return { zone: 'grid', num, rect: r, headBottom: head.getBoundingClientRect().bottom };
}
export const minuteAt = (y) => ((y - body.getBoundingClientRect().top) / prefs.hour) * 60;
export function showPill(min) {
  pill.hidden = min == null;
  if (min != null) { pill.textContent = hm(min); pill.style.setProperty('--h', min / 60); }
}
export const findEl = (id) => scroller.querySelector(`[data-key="${id}"]`);
export function pulse(el) { if (el) anim(el, [{ scale: 1 }, { scale: 1.06, filter: 'brightness(1.5)' }, { scale: 1 }], { duration: 700, easing: SPRING }); }
export const monthName = (p) => MONTHS[p.m] + (p.y === parts(todayNum()).y ? '' : ` ${p.y}`);
