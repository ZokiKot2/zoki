// Лист с кадром: стилус рисует поверх кадра и на поле вокруг, палец листает, два пальца приближают.
import { h } from './ui.js';
import { anim, tween, SPRING } from './motion.js';
import { outline, forget, extend, rub, undo as revert } from './stroke.js';

export const PENS = ['#FF4B3E', '#FFD60A', '#4DA3FF', '#FFFFFF'];
const LINE = 8, STEP = 4, REACH = 22, PAD = 40, DOTS = 60, MAX = 8;

// Длинная сторона кадра всегда 1920 единиц. Свободное поле: у горизонтального кадра снизу, у вертикального справа.
export function geo(w, hh) {
  const k = 1920 / Math.max(w, hh), pw = Math.round(w * k), ph = Math.round(hh * k);
  let W = pw + 2 * PAD, H = ph + 2 * PAD;
  if (pw >= ph) H = Math.max(H + 340, Math.round(W / 1.1)); else W = Math.max(W + 340, Math.round(H * 1.1));
  return { W, H, pw, ph };
}
const pen = (ctx, c) => { ctx.strokeStyle = PENS[c]; ctx.lineWidth = LINE; ctx.lineCap = ctx.lineJoin = 'round'; };
const strokeAll = (ctx, strokes) => { for (const s of strokes) { pen(ctx, s.c); ctx.stroke(outline(s).path); } };

// Картинка для файла с правками: кадр и всё, что нарисовано, без лишнего пустого поля.
export function render(img, g, strokes) {
  let x0 = PAD, y0 = PAD, x1 = PAD + g.pw, y1 = PAD + g.ph;
  for (const s of strokes) { const o = outline(s); x0 = Math.min(x0, o.x0 - 30); y0 = Math.min(y0, o.y0 - 30); x1 = Math.max(x1, o.x1 + 30); y1 = Math.max(y1, o.y1 + 30); }
  x0 = Math.floor(x0); y0 = Math.floor(y0);
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  c.width = Math.ceil(x1 - x0); c.height = Math.ceil(y1 - y0);
  ctx.fillStyle = '#1b1b1e'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(-x0, -y0);
  ctx.drawImage(img, PAD, PAD, g.pw, g.ph);
  strokeAll(ctx, strokes);
  return new Promise((ok, fail) => c.toBlob((b) => { c.width = c.height = 0; if (b) b.arrayBuffer().then(ok, fail); else fail(new Error('encode')); }, 'image/jpeg', 0.9));
}

export function sketch({ onchange, onswipe }) {
  const canvas = h('canvas', { 'aria-label': 'Кадр, по нему можно рисовать' }), el = h('div', { class: 'stage' }, canvas), ctx = canvas.getContext('2d');
  const history = new WeakMap(), fingers = new Map();
  let cur = null, img = null, g = null, color = 0, erasing = false, live = null, lastPen = -1e9, queued = false, stop = null;
  let vw = 0, vh = 0, dpr = 1, fitK = 1, v = { k: 1, x: 0, y: 0 }, touch = null, tap = { t: 0 };

  const past = () => { if (!history.has(cur)) history.set(cur, []); return history.get(cur); };
  const aim = () => ctx.setTransform(v.k * dpr, 0, 0, v.k * dpr, v.x * dpr, v.y * dpr);
  const axis = (p, size, room) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, p)));
  const settle = (k, x, y) => ({ k, x: axis(x, g.W * k, vw), y: g.H * k <= vh ? 0 : axis(y, g.H * k, vh) });
  const zoomed = () => v.k > fitK * 1.02;

  function draw() {
    queued = false;
    if (!vw || !g) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    aim();
    ctx.fillStyle = '#131315';
    ctx.beginPath(); ctx.roundRect(0, 0, g.W, g.H, 30); ctx.fill();
    ctx.fillStyle = 'rgb(255 255 255 / .1)';
    const r = 1.5 / v.k;
    for (let y = DOTS / 2; y < g.H; y += DOTS) for (let x = DOTS / 2; x < g.W; x += DOTS) if (y > PAD + g.ph || x > PAD + g.pw) ctx.fillRect(x, y, r, r);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, PAD, PAD, g.pw, g.ph);
    strokeAll(ctx, cur.strokes);
    if (live?.p) { forget(live); pen(ctx, live.c); ctx.stroke(outline(live).path); forget(live); }
  }
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  function measure() {
    const w = el.clientWidth, hh = el.clientHeight;
    if (!w || !hh) return;
    vw = w; vh = hh; dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${hh}px`;
    if (g) { fitK = Math.min(vw / g.W, vh / g.H); v = settle(fitK, 0, 0); draw(); }
  }
  new ResizeObserver(() => { if (el.clientWidth !== vw || el.clientHeight !== vh) measure(); }).observe(el);

  const local = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const at = (e) => { const [x, y] = local(e); return [Math.round((x - v.x) / v.k), Math.round((y - v.y) / v.k)]; };

  /* ── перо ── */
  function penDown(e) {
    fingers.clear(); touch = null; stop?.(); canvas.style.translate = ''; // ладонь легла раньше пера — её жест отменяем
    lastPen = performance.now();
    live = erasing ? { pid: e.pointerId, cut: [], from: at(e) } : { pid: e.pointerId, c: color, p: at(e) };
    if (erasing) { rub(cur.strokes, live.from, live.from, REACH, live.cut); redraw(); } else { aim(); pen(ctx, color); ctx.beginPath(); ctx.moveTo(live.p[0], live.p[1]); ctx.lineTo(live.p[0] + 1, live.p[1]); ctx.stroke(); }
  }
  function penMove(e) {
    lastPen = performance.now();
    const all = e.getCoalescedEvents?.() || [];
    for (const q of all.length ? all : [e]) {
      const to = at(q);
      if (live.p) { const p = live.p, n = p.length; if (Math.hypot(to[0] - p[n - 2], to[1] - p[n - 1]) >= STEP) { aim(); pen(ctx, live.c); extend(ctx, p, to[0], to[1]); } }
      else { rub(cur.strokes, live.from, to, REACH, live.cut); live.from = to; redraw(); }
    }
  }
  function penUp() {
    const l = live;
    live = null; lastPen = performance.now();
    if (l.p) { const s = { c: l.c, p: l.p }; cur.strokes.push(s); past().push({ add: s }); } else if (l.cut.length) past().push({ cut: l.cut }); else return;
    redraw(); onchange();
  }

  /* ── пальцы: один листает или двигает приближенный лист, два меняют масштаб ── */
  function grip() {
    const p = [...fingers.values()];
    touch = { n: p.length, moved: touch?.moved || false, swipe: !zoomed() && p.length === 1 && !touch?.many, many: p.length > 1 || touch?.many, v0: { ...v }, t: performance.now(),
      x: p.reduce((s, q) => s + q[0], 0) / p.length, y: p.reduce((s, q) => s + q[1], 0) / p.length, d: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 };
  }
  function drag() {
    const p = [...fingers.values()], x = p.reduce((s, q) => s + q[0], 0) / p.length, y = p.reduce((s, q) => s + q[1], 0) / p.length, dx = x - touch.x, dy = y - touch.y;
    if (Math.hypot(dx, dy) > 8 || touch.n > 1) touch.moved = true;
    if (!touch.moved) return;
    if (touch.n > 1) {
      const k = Math.min(fitK * MAX, Math.max(fitK * 0.8, touch.v0.k * Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) / touch.d)), q = k / touch.v0.k;
      v = { k, x: x - (touch.x - touch.v0.x) * q, y: y - (touch.y - touch.v0.y) * q };
      redraw();
    } else if (touch.swipe) { touch.dx = dx; touch.ok = Math.abs(dx) > Math.abs(dy) * 1.2; canvas.style.translate = touch.ok ? `${dx}px 0` : ''; } else { v = settle(v.k, touch.v0.x + dx, touch.v0.y + dy); redraw(); }
  }
  function glide(to) {
    const a = { ...v };
    stop?.();
    stop = tween(300, (p) => { v = { k: a.k + (to.k - a.k) * p, x: a.x + (to.x - a.x) * p, y: a.y + (to.y - a.y) * p }; redraw(); }, () => { stop = null; });
  }
  function release(e) {
    const t = touch, here = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    if (fingers.size) return grip();
    touch = null;
    if (t.swipe && t.moved) {
      const fast = Math.abs(t.dx) / Math.max(1, performance.now() - t.t) > 0.35;
      if (e.type === 'pointerup' && t.ok && (Math.abs(t.dx) > vw * 0.22 || (fast && Math.abs(t.dx) > 30)) && onswipe(t.dx < 0 ? 1 : -1)) return;
      if (canvas.style.translate) { const from = canvas.style.translate; canvas.style.translate = ''; anim(canvas, [{ translate: from }, { translate: '0 0' }], { duration: 420, easing: SPRING }); }
    } else if (!t.moved && e.type === 'pointerup') { // двойное касание приближает и возвращает
      const now = performance.now();
      if (now - tap.t < 320 && Math.hypot(here[0] - tap.x, here[1] - tap.y) < 40) {
        tap.t = 0;
        const k = zoomed() ? fitK : fitK * 2.5, q = k / v.k;
        glide(settle(k, here[0] - (here[0] - v.x) * q, here[1] - (here[1] - v.y) * q));
      } else tap = { t: now, x: here[0], y: here[1] };
    } else if (t.many || zoomed()) glide(settle(Math.max(fitK, v.k), v.x, v.y));
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!cur || live) return;
    const finger = e.pointerType === 'touch';
    if (finger ? performance.now() - lastPen < 600 || fingers.size > 1 : e.button !== 0) return;
    e.preventDefault(); // и клавиатура при этом не прячется: можно печатать и рисовать сразу
    try { canvas.setPointerCapture(e.pointerId); } catch { /* не обязательно */ }
    if (!finger) return penDown(e);
    stop?.(); stop = null;
    fingers.set(e.pointerId, local(e)); grip();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (live) { if (e.pointerId === live.pid) penMove(e); } else if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, local(e)); drag(); }
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, (e) => { if (live) { if (e.pointerId === live.pid) penUp(); } else if (fingers.has(e.pointerId)) release(e); });
  for (const t of ['touchstart', 'touchmove']) canvas.addEventListener(t, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });

  return {
    el,
    finish() { if (live) penUp(); }, // кадр меняется, пока перо ещё на листе
    show(frame, picture, dir = 0) {
      fingers.clear(); touch = null; stop?.(); stop = null;
      cur = frame; img = picture; g = geo(frame.w, frame.h);
      canvas.style.translate = '';
      measure();
      if (dir) anim(canvas, [{ opacity: 0.2, translate: `${dir * 90}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 300 });
    },
    setColor(c) { color = c; erasing = false; },
    setEraser() { erasing = true; },
    canUndo: () => !!cur && past().length > 0,
    undo() { const o = past().pop(); if (o) { revert(cur.strokes, o); redraw(); onchange(); } },
    clear() {
      const cut = [];
      for (let i = cur.strokes.length - 1; i >= 0; i--) cut.push([i, cur.strokes[i]]);
      cur.strokes.length = 0;
      const o = { cut }, was = cur, mine = past();
      mine.push(o); redraw(); onchange();
      return () => { const i = mine.indexOf(o); if (i < 0) return; mine.splice(i, 1); revert(was.strokes, o); redraw(); };
    },
    zoomed, view: () => ({ ...v, fit: fitK }),
  };
}
