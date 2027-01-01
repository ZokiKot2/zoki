// Лист для рисования. Пишет стилус (или мышь), палец прокручивает. Лист сам удлиняется вниз.
import { h } from './ui.js';
import { outline, forget, extend, rub as wipe, undo as revert } from './stroke.js';

export const INKS = ['#F4F4F5', '#FF9F45', '#5B9BFF', '#5CC98B'];
const W = 10000, LINE = 30, STEP = 45, REACH = 130, DOTS = 420;

export function ink(strokes, onchange) {
  const canvas = h('canvas', { 'aria-label': 'Лист для рисования' }), sheet = h('div', { class: 'sheet' }, canvas), el = h('div', { class: 'paper' }, sheet);
  const ctx = canvas.getContext('2d'), undone = [];
  let color = 0, erasing = false, vw = 0, vh = 0, k = 1, dpr = 1, live = null, queued = false, lastPen = -1e9;

  const pen = (c) => { ctx.strokeStyle = INKS[c]; ctx.lineWidth = LINE; ctx.lineCap = ctx.lineJoin = 'round'; };
  const aim = () => ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, -el.scrollTop * dpr);

  function draw() {
    queued = false;
    if (!vw) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    aim();
    const top = el.scrollTop / k, bottom = top + vh / k;
    ctx.fillStyle = 'rgb(255 255 255 / .1)';
    const r = 1 / k;
    for (let y = Math.ceil(top / DOTS) * DOTS; y < bottom; y += DOTS) for (let x = DOTS / 2; x < W; x += DOTS) ctx.fillRect(x - r / 2, y - r / 2, r * 1.5, r * 1.5);
    for (const s of strokes) { const c = outline(s); if (c.y1 + LINE >= top && c.y0 - LINE <= bottom) { pen(s.c); ctx.stroke(c.path); } }
    if (live?.p) { forget(live); pen(live.c); ctx.stroke(outline(live).path); forget(live); }
  }
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  function fit() { // снизу всегда есть чистое место
    const low = strokes.reduce((m, s) => Math.max(m, outline(s).y1), 0) * k;
    sheet.style.height = `${Math.max(vh, Math.ceil(low + vh * 0.7), el.scrollTop + vh)}px`;
  }
  new ResizeObserver(() => {
    const w = el.clientWidth, hh = el.clientHeight;
    if (!w || (w === vw && hh === vh)) return;
    const keep = vw ? el.scrollTop / k : 0;
    vw = w; vh = hh; k = w / W; dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${hh}px`;
    fit(); el.scrollTop = keep * k; draw();
  }).observe(el);
  el.addEventListener('scroll', redraw, { passive: true });

  /* ── перо ── */
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / k), Math.round((e.clientY - r.top + el.scrollTop) / k)]; };
  function add(e) {
    const p = live.p, [x, y] = at(e), n = p.length;
    if (Math.hypot(x - p[n - 2], y - p[n - 1]) < STEP) return;
    aim(); pen(live.c); extend(ctx, p, x, y);
  }
  function rub(e) {
    const to = at(e);
    wipe(strokes, live.from || to, to, REACH, live.cut);
    live.from = to;
    redraw();
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.button !== 0 || live) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* не обязательно */ }
    lastPen = performance.now();
    el.classList.add('busy'); // ладонь не должна прокручивать лист под пером
    live = erasing ? { pid: e.pointerId, cut: [] } : { pid: e.pointerId, c: color, p: at(e) };
    if (erasing) rub(e); else { aim(); pen(color); ctx.beginPath(); ctx.moveTo(live.p[0], live.p[1]); ctx.lineTo(live.p[0] + 1, live.p[1]); ctx.stroke(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!live || e.pointerId !== live.pid) return;
    lastPen = performance.now();
    const all = e.getCoalescedEvents?.() || [];
    for (const x of all.length ? all : [e]) if (live.p) add(x); else rub(x);
  });
  const finish = (e) => {
    if (!live || e.pointerId !== live.pid) return;
    const l = live;
    live = null; lastPen = performance.now();
    el.classList.remove('busy');
    if (l.p) { const s = { c: l.c, p: l.p }; strokes.push(s); undone.push({ add: s }); } else if (l.cut.length) undone.push({ cut: l.cut }); else return;
    fit(); redraw(); onchange();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  for (const t of ['touchstart', 'touchmove']) el.addEventListener(t, (e) => { if (e.cancelable && (live || [...e.changedTouches].some((x) => x.touchType === 'stylus'))) e.preventDefault(); }, { passive: false });

  return {
    el,
    setColor(c) { color = c; erasing = false; },
    setEraser() { erasing = true; },
    canUndo: () => undone.length > 0,
    undo() {
      const o = undone.pop();
      if (!o) return;
      revert(strokes, o);
      fit(); redraw(); onchange();
    },
    recent: () => performance.now() - lastPen < 1200,
  };
}
