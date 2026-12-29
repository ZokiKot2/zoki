/* Перетаскивание.
   Стилус и мышь: берут задачу сразу. Палец: короткое удержание, иначе это прокрутка.
   Задача из панели и из строки дня КОПИРУЕТСЯ в календарь, оригинал остаётся на месте. */
import { h, popoverOpen, toast } from './ui.js';
import { anim, reveal, SPRING, EASE } from './motion.js';
import { toStr, hm } from './dates.js';
import { items, listOf, copyOf, twinOn, edit, uid, commit } from './store.js';
import * as cal from './calendar.js';
import * as panel from './panel.js';
import { prefs, setPref } from './settings.js';

const SNAP = 15, HOLD = 230;
const SLOP = { mouse: 4, pen: 11, touch: 9 }; // насколько можно сдвинуться, чтобы это ещё было касание
let tapAt = -1e9;
let P = null, swallow = 0, onCreated = () => {};
export const onCreate = (f) => { onCreated = f; };
export const justDragged = () => performance.now() - swallow < 350;
const snap = (m) => Math.round(m / SNAP) * SNAP;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function init() {
  document.addEventListener('pointerdown', down);
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  // Только так Safari отдаёт жест нам, а не прокрутке.
  document.addEventListener('touchmove', (e) => { if (P && (P.active || P.direct) && e.cancelable) e.preventDefault(); }, { passive: false });
  // Касание стилусом открываем сами (см. tap), поэтому такой же клик от браузера лишний.
  document.addEventListener('click', (e) => { if (e.isTrusted && performance.now() - tapAt < 400) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input,textarea')) e.preventDefault(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && P?.active) cancel(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
}

function down(e) {
  if (!e.isPrimary) { if (P && !P.active) drop(); return; } // второй палец — это щипок, а не перетаскивание
  if (P) { if (!P.active) drop(); return; }
  if (e.button !== 0 || popoverOpen()) return;
  const t = e.target, grip = t.closest('[data-handle]'), item = t.closest('[data-id]'), pen = e.pointerType !== 'touch';
  let s;
  if (t.closest('.all-resize')) s = { mode: 'allday', direct: true };
  else if (grip) s = { mode: 'resize', direct: true, edge: grip.dataset.handle, el: item };
  else if (t.closest('input,textarea,button')) return;
  else if (item) s = { mode: 'move', direct: pen, el: item };
  else if (t.closest('.col')) s = { mode: 'create', direct: e.pointerType === 'mouse', col: t.closest('.col') };
  else return;
  P = { ...s, pid: e.pointerId, type: e.pointerType, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, id: s.el?.dataset.id };
  if (!P.direct) P.timer = setTimeout(begin, HOLD);
}
// Два пальца на экране: забываем начатое касание. Если задачу уже тащат, щипок не начинаем.
export function yieldToPinch() { if (P?.active) return false; drop(); return true; }
function drop() { clearTimeout(P?.timer); P = null; }

function move(e) {
  if (!P || e.pointerId !== P.pid) return;
  P.x = e.clientX; P.y = e.clientY;
  if (P.active) return;
  if (Math.hypot(P.x - P.x0, P.y - P.y0) > (SLOP[P.type] ?? 9)) { if (P.direct) begin(); else drop(); }
}

function begin() {
  clearTimeout(P.timer);
  P.active = true; P.last = 0;
  document.body.classList.add('dragging');
  getSelection()?.removeAllRanges();
  cal.view.hold = true;
  cal.snapping(false);
  if (P.mode === 'move') {
    const it = P.item = items.get(P.id), r = P.el.getBoundingClientRect();
    const block = it.kind === 'block';
    P.dur = block ? it.end - it.start : 60;
    P.home = { w: r.width, h: r.height };
    P.fx = clamp((P.x0 - r.left) / r.width, 0.05, 0.95);
    P.oy = P.y0 - r.top; P.grab = block ? P.oy : 14;
    P.g = { w: r.width, h: r.height, oy: P.oy };
    P.ghost = h('div', { class: `ghost${it.done ? ' done' : ''}`, style: { '--c': listOf(it).color } }, h('div', { class: 'gb' }, h('i', { class: 'check' }), h('div', { class: 'body' }, h('span', { class: 't' }, it.title || 'Новая задача'), h('span', { class: 'time' }))));
    document.body.append(P.ghost);
    anim(P.ghost.firstChild, [{ scale: 1, boxShadow: '0 0 0 rgb(0 0 0 / 0)' }, { scale: 1.035 }], { duration: 380, easing: SPRING });
    if (block) P.el.classList.add('lifted'); else cal.pulse(P.el);
  } else if (P.mode === 'resize') {
    const it = P.item = items.get(P.id);
    P.start = it.start; P.end = it.end;
    P.off = cal.minuteAt(P.y0) - (P.edge === 'end' ? it.end : it.start);
    P.el.classList.add('sizing');
  } else if (P.mode === 'create') {
    P.num = +P.col.dataset.day;
    P.anchor = clamp(Math.floor(cal.minuteAt(P.y0) / SNAP) * SNAP, 0, 1440 - SNAP);
  } else P.h0 = prefs.allday;
  P.raf = requestAnimationFrame(frame);
}

function frame(t) {
  if (!P?.active) return;
  const dt = P.last ? Math.min(50, t - P.last) : 16;
  P.last = t;
  P.raf = requestAnimationFrame(frame);
  if (P.mode === 'allday') { P.h = cal.setAllday(P.h0 + P.y - P.y0); return; }
  const at = cal.locate(P.x, P.y);
  if (at?.zone === 'grid') { // у верхнего и нижнего края сетка сама едет
    const lo = P.y - (at.rect.bottom - 56), hi = at.headBottom + 34 - P.y;
    if (lo > 0) cal.nudgeY(Math.min(lo, 56) * dt * 0.012);
    else if (hi > 0 && P.mode !== 'move') cal.nudgeY(-hi * dt * 0.02);
    else if (hi > 0) cal.nudgeY(-hi * dt * 0.012);
  }
  if (P.mode === 'resize') return resizing();
  if (P.mode === 'create') return creating();
  edgeDays(at, t);
  target(at);
  const g = P.g, k = 1 - Math.exp(-dt / 55), grid = P.to?.zone === 'grid';
  const w = grid ? cal.getColW() - 4 : P.home.w, hh = grid ? Math.max(20, (P.dur / 60) * prefs.hour - 2) : P.item.kind === 'block' ? Math.min(P.home.h, 60) : P.home.h;
  const oy = grid ? P.grab : Math.min(P.oy, hh - 4);
  g.w += (w - g.w) * k; g.h += (hh - g.h) * k; g.oy += (oy - g.oy) * k;
  P.gx = P.x - P.fx * g.w; P.gy = P.y - g.oy;
  Object.assign(P.ghost.style, { width: `${g.w}px`, height: `${g.h}px`, transform: `translate3d(${P.gx}px,${P.gy}px,0)` });
  P.ghost.classList.toggle('in-grid', grid);
}

// Подержать у бокового края — календарь перелистнёт день.
function edgeDays(at, t) {
  const r = document.querySelector('.scroller').getBoundingClientRect();
  const dir = !at ? 0 : P.x > r.right - 30 ? 1 : P.x < r.left + cal.AXIS + 14 ? -1 : 0;
  if (dir !== P.dir) { P.dir = dir; P.dwell = t + 550; } else if (dir && t > P.dwell) { cal.step(dir); P.dwell = t + 650; }
}

function insertion(list, y, skip) {
  const rows = [...list.children].filter((el) => el.dataset.key && el.dataset.key !== skip);
  let i = 0;
  while (i < rows.length) { const r = rows[i].getBoundingClientRect(); if (y < r.top + r.height / 2) break; i++; }
  return { rows, i };
}
function mark(list, rows, i) {
  P.line ??= h('i', { class: 'ins' });
  if (P.line.parentNode !== list) list.append(P.line);
  const y = !rows.length ? 0 : i < rows.length ? rows[i].offsetTop - 2 : rows[i - 1].offsetTop + rows[i - 1].offsetHeight;
  P.line.style.top = `${Math.max(0, y)}px`;
}

function target(at) {
  const it = P.item;
  let to = null;
  if (at?.zone === 'grid') {
    const start = clamp(snap(cal.minuteAt(P.y - P.grab)), 0, 1440 - P.dur), c = cal.column(at.num);
    to = { zone: 'grid', num: at.num, start };
    if (c) {
      P.prev ??= h('div', { class: 'item block preview', style: { '--c': listOf(it).color } });
      if (P.prev.parentNode !== c.col) c.col.append(P.prev);
      cal.setTime(P.prev, start, start + P.dur);
    }
    const label = `${hm(start)} – ${hm(start + P.dur)}`, el = P.ghost.querySelector('.time');
    if (el.textContent !== label) el.textContent = label;
    cal.showPill(start);
  } else { P.prev?.remove(); cal.showPill(null); }

  if (at?.zone === 'day' && cal.column(at.num)) {
    const list = cal.column(at.num).list, { rows, i } = insertion(list, P.y, P.id);
    to = { zone: 'day', num: at.num, i, ids: rows.map((r) => r.dataset.key) };
    mark(list, rows, i);
  } else if (!at && it.kind === 'pool' && prefs.tab !== 'tag') {
    const g = document.elementFromPoint(P.x, P.y)?.closest('.group');
    if (g) {
      const list = g.querySelector('.list'), { rows, i } = insertion(list, P.y, P.id);
      to = { zone: 'panel', preset: g._preset, i, ids: rows.map((r) => r.dataset.key) };
      if (!g.classList.contains('folded')) mark(list, rows, i);
    }
  }
  if (!to || to.zone === 'grid') P.line?.remove();
  document.querySelectorAll('.all.over').forEach((el) => { if (+el.dataset.day !== to?.num || to.zone !== 'day') el.classList.remove('over'); });
  if (to?.zone === 'day') cal.column(to.num).all.classList.add('over');
  P.to = to;
}

function resizing() {
  const m = snap(cal.minuteAt(P.y) - P.off);
  if (P.edge === 'end') P.end = clamp(m, P.start + SNAP, 1440); else P.start = clamp(m, 0, P.end - SNAP);
  cal.setTime(P.el, P.start, P.end);
  cal.showPill(P.edge === 'end' ? P.end : P.start);
}
function creating() {
  const m = cal.minuteAt(P.y);
  P.start = Math.min(P.anchor, clamp(Math.floor(m / SNAP) * SNAP, 0, 1440));
  P.end = Math.max(P.anchor + SNAP, clamp(Math.ceil(m / SNAP) * SNAP, 0, 1440));
  P.prev ??= h('div', { class: 'item block preview fresh', style: { '--c': '#FF9F45' } }, h('div', { class: 'body' }, h('span', { class: 'time' })));
  if (!P.prev.parentNode) { cal.column(P.num).col.append(P.prev); anim(P.prev, [{ opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1 }], { duration: 300, easing: SPRING }); }
  cal.setTime(P.prev, P.start, P.end);
  cal.showPill(P.end);
}

function finish() {
  const s = P;
  P = null;
  cancelAnimationFrame(s.raf);
  swallow = performance.now();
  document.body.classList.remove('dragging');
  s.prev?.remove(); s.line?.remove(); cal.showPill(null);
  document.querySelectorAll('.all.over').forEach((el) => el.classList.remove('over'));
  s.el?.classList.remove('lifted', 'sizing');
  cal.view.hold = false;
  setTimeout(() => { if (!P) cal.snapping(true); }, 30);
  return s;
}

// Safari не присылает клик, если мы придержали прокрутку ради перетаскивания.
function tap(el) { tapAt = performance.now(); el.click(); }

function orderAt(ids, i) {
  const a = items.get(ids[i - 1])?.order, b = items.get(ids[i])?.order;
  return a == null && b == null ? 1 : a == null ? b - 1 : b == null ? a + 1 : (a + b) / 2;
}

function up(e) {
  if (!P || e.pointerId !== P.pid) return;
  if (!P.active) { const s = P; drop(); if (s.direct && s.type !== 'mouse' && s.el) tap(s.el); return; }
  P.x = e.clientX; P.y = e.clientY;
  if (P.mode === 'move') target(cal.locate(P.x, P.y));
  const s = finish(), it = s.item;
  if (s.mode === 'allday') { setPref({ allday: s.h ?? prefs.allday }); return; }
  if (s.mode === 'resize') { if (s.start !== it.start || s.end !== it.end) commit([{ id: s.id, patch: { start: s.start, end: s.end } }]); return; }
  if (s.mode === 'create') { if (s.end) onCreated(s.num, s.start, s.end); return; }

  const to = s.to;
  let landId = s.id;
  if (to?.zone === 'grid') {
    const patch = { date: toStr(to.num), start: to.start, end: to.start + s.dur };
    if (it.kind === 'block') land(s, landId, () => commit([{ id: s.id, patch }]));
    else {
      landId = uid();
      land(s, landId, () => commit(copyOf(it, landId, { ...patch, kind: 'block' })));
    }
  } else if (to?.zone === 'day') {
    const date = toStr(to.num), order = orderAt(to.ids, to.i);
    if (it.kind === 'day') land(s, landId, () => commit([{ id: s.id, patch: { date, order } }]));
    else if (it.kind === 'pool') {
      landId = uid();
      land(s, landId, () => commit(copyOf(it, landId, { kind: 'day', date, order })));
    } else {
      // Плашку вернули наверх: снимаем её со времени. Если задача дня уже есть, второй не создаём.
      const twin = twinOn(it, date);
      landId = twin ? twin.id : uid();
      const ch = [{ id: s.id, patch: { deletedAt: Date.now() } }];
      if (!twin) ch.push(...copyOf(it, landId, { kind: 'day', date, order }));
      land(s, landId, () => { const undo = commit(ch); toast('Плашка снята со времени', 'Вернуть', undo); });
    }
  } else if (to?.zone === 'panel') land(s, landId, () => edit(s.id, { ...to.preset, order: orderAt(to.ids, to.i) }));
  else land(s, landId, () => {});
}
function cancel(e) {
  if (!P || (e?.pointerId != null && e.pointerId !== P.pid)) return;
  if (!P.active) return drop();
  const s = finish();
  if (s.mode === 'move') land(s, s.id, () => {});
  if (s.mode === 'resize') cal.setTime(s.el, s.item.start, s.item.end);
}

// Тень долетает до места и превращается в настоящую задачу.
function land(s, id, apply) {
  apply();
  const el = cal.findEl(id) || panel.rootEl().querySelector(`[data-key="${id}"]`);
  const g = s.ghost;
  if (!el) { anim(g, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 }).onfinish = () => g.remove(); return; }
  el.getAnimations().forEach((a) => a.finish());
  reveal(el);
  el.style.transition = 'none';
  const r = el.getBoundingClientRect();
  el.classList.add('ghosted');
  g.classList.toggle('in-grid', el.classList.contains('block'));
  const from = { transform: `translate3d(${s.gx ?? r.left}px,${s.gy ?? r.top}px,0)`, width: `${s.g.w}px`, height: `${s.g.h}px` };
  const to = { transform: `translate3d(${r.left}px,${r.top}px,0)`, width: `${r.width}px`, height: `${r.height}px` };
  anim(g.firstChild, [{ scale: 1.035 }, { scale: 1, boxShadow: '0 0 0 rgb(0 0 0 / 0)' }], { duration: 300, fill: 'forwards' });
  anim(g, [from, to], { duration: 300, easing: EASE, fill: 'forwards' }).onfinish = () => {
    el.classList.remove('ghosted');
    el.style.transition = '';
    g.remove();
  };
}
