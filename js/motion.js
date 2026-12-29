// Вся «физика» интерфейса в одном месте.
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
export const calm = () => reduce.matches;
export const EASE = 'cubic-bezier(.32,.72,0,1)';

// Пружина с лёгким перелётом, записанная как CSS linear().
const pts = [];
for (let i = 0; i <= 40; i++) {
  const t = i / 40, z = 0.78, w = 9.5, wd = w * Math.sqrt(1 - z * z);
  pts.push((1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t))).toFixed(4));
}
pts[40] = '1';
const linear = `linear(${pts.join(',')})`;
export const SPRING = CSS.supports('transition-timing-function', linear) ? linear : 'cubic-bezier(.3,1.3,.5,1)';
document.documentElement.style.setProperty('--spring', SPRING);

export function anim(el, frames, { duration = 350, easing = EASE, ...rest } = {}) {
  return el.animate(frames, { duration: calm() ? 1 : duration, easing, ...rest });
}

// Плавный переход числа 0→1 для анимаций, где меняется раскладка.
export function tween(ms, step, done) {
  let raf, t0;
  if (calm()) { step(1); done?.(); return () => {}; }
  const f = (t) => {
    t0 ??= t;
    const x = Math.min(1, (t - t0) / ms), k = 9;
    const norm = 1 - (1 + k) * Math.exp(-k);
    step(x === 1 ? 1 : (1 - (1 + k * x) * Math.exp(-k * x)) / norm);
    if (x < 1) raf = requestAnimationFrame(f); else done?.();
  };
  raf = requestAnimationFrame(f);
  return () => cancelAnimationFrame(raf);
}

// Показать строку внутри её собственного списка. scrollIntoView не годится: он сдвигает и весь календарь.
export function reveal(el, middle = false) {
  const box = el?.closest('.all,.groups');
  if (!box) return;
  const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
  if (middle) box.scrollTop += a.top - b.top - (b.height - a.height) / 2;
  else if (a.top < b.top) box.scrollTop -= b.top - a.top + 4;
  else if (a.bottom > b.bottom) box.scrollTop += a.bottom - b.bottom + 4;
}

// Обновляет список DOM-элементов по ключам: новые появляются, остальные плавно переезжают.
export function reconcile(box, data, { create, update, flip = false, animate = true, fadeOut = false }) {
  const old = new Map();
  for (const el of box.children) if (el.dataset.key && !el._leaving) old.set(el.dataset.key, el);
  const before = new Map();
  if (flip && animate) for (const el of old.values()) before.set(el, el.offsetTop);
  let cursor = null;
  for (const d of data) {
    let el = old.get(d.id);
    const fresh = !el;
    if (fresh) { el = create(d); el.dataset.key = d.id; } else old.delete(d.id);
    update(el, d);
    const next = cursor ? cursor.nextElementSibling : box.firstElementChild;
    if (next !== el) box.insertBefore(el, next);
    cursor = el;
    if (fresh && animate) anim(el, [{ opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1 }], { duration: 420, easing: SPRING });
  }
  for (const el of old.values()) {
    if (animate && fadeOut) {
      el._leaving = true;
      el.style.pointerEvents = 'none';
      anim(el, [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.9 }], { duration: 180, fill: 'forwards' }).onfinish = () => el.remove();
    } else el.remove();
  }
  for (const [el, y] of before) {
    if (!el.isConnected) continue;
    const dy = y - el.offsetTop;
    if (dy) anim(el, [{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 380 });
  }
}
