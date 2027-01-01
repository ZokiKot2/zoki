// Общая геометрия штрихов для «Мыслей» и «Правок». Штрих: { c: номер цвета, p: [x, y, x, y, …] }.
const cache = new WeakMap();

// Готовая линия и её границы; считаются один раз.
export function outline(s) {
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
}
export const forget = (s) => cache.delete(s);

// Добавляет точку и дорисовывает только новый кусочек, чтобы линия не отставала от пера.
export function extend(ctx, p, x, y) {
  const n = p.length;
  p.push(x, y);
  ctx.beginPath();
  if (n === 2) { ctx.moveTo(p[0], p[1]); ctx.lineTo((p[0] + x) / 2, (p[1] + y) / 2); }
  else { ctx.moveTo((p[n - 4] + p[n - 2]) / 2, (p[n - 3] + p[n - 1]) / 2); ctx.quadraticCurveTo(p[n - 2], p[n - 1], (p[n - 2] + x) / 2, (p[n - 1] + y) / 2); }
  ctx.stroke();
}

export function near(s, x, y, reach) {
  const c = outline(s), p = s.p;
  if (x < c.x0 - reach || x > c.x1 + reach || y < c.y0 - reach || y > c.y1 + reach) return false;
  for (let i = 0; i < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2] ?? ax, by = p[i + 3] ?? ay, dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < reach) return true;
  }
  return false;
}

// Стирает всё, что задел ластик на пути из точки a в точку b. Стёртое складывает в cut, чтобы можно было вернуть.
export function rub(strokes, [px, py], [x, y], reach, cut) {
  const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / reach));
  for (let q = 1; q <= n; q++) for (let i = strokes.length - 1; i >= 0; i--) if (near(strokes[i], px + ((x - px) * q) / n, py + ((y - py) * q) / n, reach)) { cut.push([i, strokes[i]]); strokes.splice(i, 1); }
}
export function undo(strokes, o) {
  if (o.add) { const i = strokes.indexOf(o.add); if (i >= 0) strokes.splice(i, 1); } else for (const [i, s] of o.cut.reverse()) strokes.splice(i, 0, s);
}
