// Лист для рисования. Пишет стилус (или мышь), палец прокручивает. Лист сам удлиняется вниз.
import { h } from './ui.js';

export const INKS = ['#F4F4F5', '#FF9F45', '#5B9BFF', '#5CC98B'];
const W = 10000, LINE = 30, STEP = 45, REACH = 130, DOTS = 420;

export function ink(strokes, onchange) {
  const canvas = h('canvas', { 'aria-label': 'Лист для рисования' }), sheet = h('div', { class: 'sheet' }, canvas), el = h('div', { class: 'paper' }, sheet);
  const ctx = canvas.getContext('2d'), cache = new WeakMap(), undone = [];
  let color = 0, erasing = false, vw = 0, vh = 0, k = 1, dpr = 1, live = null, queued = false, lastPen = -1e9;

  /* ── геометрия штриха ── */
  const shape = (s) => {
    let c = cache.get(s);
    if (c) return c;
    const p = s.p, n = p.length, path = new Path2D();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < n - 2; i += 2) path.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    path.lineTo(p[n - 2] + (n === 2 ? 1 : 0), p[n - 1]); // одиночная точка — крошечная линия с круглым концом
    c = { path, x0, y0, x1, y1 };
    cache.set(s, c);
    return c;
  };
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
    for (const s of strokes) { const c = shape(s); if (c.y1 + LINE >= top && c.y0 - LINE <= bottom) { pen(s.c); ctx.stroke(c.path); } }
    if (live?.p) { cache.delete(live); pen(live.c); ctx.stroke(shape(live).path); cache.delete(live); }
  }
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  function fit() { // снизу всегда есть чистое место
    const low = strokes.reduce((m, s) => Math.max(m, shape(s).y1), 0) * k;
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
    p.push(x, y);
    // дорисовываем только новый кусочек, чтобы линия не отставала от пера
    aim(); pen(live.c); ctx.beginPath();
    if (n === 2) { ctx.moveTo(p[0], p[1]); ctx.lineTo((p[0] + x) / 2, (p[1] + y) / 2); }
    else { ctx.moveTo((p[n - 4] + p[n - 2]) / 2, (p[n - 3] + p[n - 1]) / 2); ctx.quadraticCurveTo(p[n - 2], p[n - 1], (p[n - 2] + x) / 2, (p[n - 1] + y) / 2); }
    ctx.stroke();
  }
  const near = (s, x, y) => {
    const c = shape(s), p = s.p;
    if (x < c.x0 - REACH || x > c.x1 + REACH || y < c.y0 - REACH || y > c.y1 + REACH) return false;
    for (let i = 0; i < p.length; i += 2) {
      const ax = p[i], ay = p[i + 1], bx = p[i + 2] ?? ax, by = p[i + 3] ?? ay, dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < REACH) return true;
    }
    return false;
  };
  function rub(e) {
    const [x, y] = at(e), [px, py] = live.from || [x, y], n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / REACH));
    for (let q = 1; q <= n; q++) for (let i = strokes.length - 1; i >= 0; i--) if (near(strokes[i], px + ((x - px) * q) / n, py + ((y - py) * q) / n)) { live.cut.push([i, strokes[i]]); strokes.splice(i, 1); }
    live.from = [x, y];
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
      if (o.add) { const i = strokes.indexOf(o.add); if (i >= 0) strokes.splice(i, 1); } else for (const [i, s] of o.cut.reverse()) strokes.splice(i, 0, s);
      fit(); redraw(); onchange();
    },
    recent: () => performance.now() - lastPen < 1200,
  };
}
