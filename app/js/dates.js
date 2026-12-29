// Дни считаются целыми числами (дней от 1970-01-01) — так нет проблем с часовыми поясами.
const DAY = 864e5;
export const toNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
export const toStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const todayNum = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
export const parts = (n) => { const d = new Date(n * DAY); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }; };
export const fromParts = (y, m, d) => Date.UTC(y, m, d) / DAY;
export const dow = (n) => (new Date(n * DAY).getUTCDay() + 6) % 7; // 0 = понедельник
export const weekNo = (n) => { const thu = n - dow(n) + 3; return 1 + Math.floor((thu - fromParts(parts(thu).y, 0, 1)) / 7); };

export const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MON_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const human = (n) => {
  const diff = n - todayNum();
  if (diff === 0) return 'Сегодня';
  if (diff === 1) return 'Завтра';
  if (diff === -1) return 'Вчера';
  const p = parts(n), year = p.y === parts(todayNum()).y ? '' : ` ${p.y}`;
  return `${DOW[dow(n)]}, ${p.d} ${MON_GEN[p.m]}${year}`;
};
const pad = (x) => String(x).padStart(2, '0');
export const hm = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
export const parseHm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
