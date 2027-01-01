// Экран «Финансы»: слева итоги месяца, справа быстрая запись и список.
import { h, icon, iconBtn, popover, closePopover, segmented, toast, confirmBox } from './ui.js';
import { anim, reconcile, SPRING } from './motion.js';
import * as money from './money.js';
import { MONTHS, DOW, dow, human, parts, fromParts, toNum, toStr, todayNum } from './dates.js';
import { prefs, setPref } from './settings.js';

const MON_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const MON_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const SIGN = { RUB: '₽', USD: '$' };
const fmt = (v, cur, whole = cur === 'RUB') => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, minimumFractionDigits: whole || Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2, ...(whole && { maximumFractionDigits: 0 }) }).format(v).replace('-', '−')} ${SIGN[cur]}`;
const keyOf = ({ y, m }) => `${y}-${String(m + 1).padStart(2, '0')}`;

let root, ui = {}, view, filter = null, type = 'out', date;
const shown = () => (money.hasRates() ? prefs.finCur || 'RUB' : 'USD'); // без курса рубли посчитать нельзя
const catIcon = (c) => h('span', { class: 'ci' }, c.icon ? icon(`c-${c.icon}`, 19) : h('b', {}, [...c.name][0].toUpperCase()));

export function mount({ onrail }) {
  date = toStr(todayNum());
  // Заполнение прошлого месяца продолжается с той же даты, даже если приложение закрывали.
  if (prefs.finDate && Date.now() - prefs.finDateAt < 12 * 36e5) date = prefs.finDate;
  view = parts(toNum(date));
  ui.month = h('b', { class: 'fm' });
  ui.cur = h('div', { class: 'fcur' });
  ui.stats = h('div', { class: 'fstats' });
  ui.form = h('div', { class: 'fform' });
  ui.head = h('div', { class: 'fhead' });
  ui.list = h('div', { class: 'flist' });
  root = h('section', { class: 'money', 'aria-label': 'Финансы', hidden: true },
    h('div', { class: 'fmain' },
      h('div', { class: 'topbar' }, iconBtn('rail', 'Показать или скрыть меню', onrail),
        h('div', { class: 'pillset fnav' }, iconBtn('left', 'Предыдущий месяц', () => go(-1)), ui.month, iconBtn('right', 'Следующий месяц', () => go(1))),
        h('span', { class: 'gap' }), ui.cur),
      ui.stats),
    h('aside', { class: 'fside', 'aria-label': 'Записи' }, ui.form, h('div', { class: 'fscroll' }, ui.head, ui.list)));
  money.onChange(() => { if (!root.hidden) { drawCats(); render(); } });
  money.onSaveError(() => toast('Не удалось сохранить запись. Сделай копию в настройках', '', null, 9000));
  addEventListener('online', () => { if (!root.hidden) rates(); });
  return root;
}

export async function show() {
  root.hidden = false;
  anim(root, [{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: 340 });
  try { await money.open(); } catch (e) { console.error(e); ui.stats.replaceChildren(h('p', { class: 'fempty' }, 'Записи не открылись. Закрой приложение полностью и открой снова.')); return; }
  if (!ui.amount) form();
  drawCats(); render(false); rates();
}
export const hide = () => { root.hidden = true; };
const rates = () => money.loadRates([date, ...[view, prev()].map((v) => `${keyOf(v)}-01`), ...money.month(keyOf(view)).filter((r) => !r.rate).map((r) => r.date)]);

const prev = () => (view.m ? { y: view.y, m: view.m - 1 } : { y: view.y - 1, m: 11 });

/* ── месяц и дата ── */
function go(d) {
  let { y, m } = view;
  m += d; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; }
  const t = todayNum(), p = parts(t);
  // В прошлом месяце начинаем с последнего дня: в истории банка новые операции сверху.
  setDate(y === p.y && m === p.m ? toStr(t) : toStr(fromParts(y, m + 1, 0)), d);
}
function setDate(s, dir = 0) {
  date = s;
  setPref({ finDate: s, finDateAt: Date.now() });
  ui.date.value = s;
  ui.day.textContent = DOW[dow(toNum(s))];
  const p = parts(toNum(s));
  if (p.y !== view.y || p.m !== view.m) { view = p; filter = null; render(false); if (dir) anim(ui.stats, [{ opacity: 0, translate: `${dir * 28}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 340 }); }
  status(); rates();
}

/* ── быстрая запись: сумма → категория, и готово ── */
function form() {
  ui.date = h('input', { type: 'date', class: 'pick', required: true, 'aria-label': 'Дата', onchange: (e) => setDate(e.target.value || date) });
  ui.day = h('span', { class: 'fday' });
  const inCur = () => prefs.finIn || 'USD';
  const sign = h('button', { class: 'fsign', type: 'button', onclick: () => { setPref({ finIn: inCur() === 'USD' ? 'RUB' : 'USD' }); paintSign(); ui.amount.focus(); } });
  const paintSign = () => { sign.textContent = SIGN[inCur()]; sign.setAttribute('aria-label', `Валюта: ${inCur() === 'USD' ? 'доллары' : 'рубли'}. Нажми, чтобы сменить`); status(); };
  ui.amount = h('input', { class: 'famount', type: 'text', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Сумма', oninput: () => status(), onkeydown: (e) => { if (e.key === 'Enter') status('Теперь нажми категорию'); } });
  ui.note = h('input', { class: 'field', type: 'text', placeholder: 'На что', maxlength: '120', autocomplete: 'off', 'aria-label': 'На что' });
  ui.status = h('div', { class: 'fstatus', role: 'status' });
  ui.cats = h('div', { class: 'fcats' });
  ui.form.replaceChildren(
    segmented([['out', 'Трата'], ['in', 'Доход']], type, (v) => { type = v; drawCats(); status(); }, 'Что записываем'),
    h('div', { class: 'frow' }, iconBtn('left', 'Днём раньше', () => setDate(toStr(toNum(date) - 1)), 'mini'), h('div', { class: 'fdate' }, ui.date, ui.day), iconBtn('right', 'Днём позже', () => setDate(toStr(toNum(date) + 1)), 'mini')),
    h('div', { class: 'fsum' }, sign, ui.amount, ui.note), ui.status, ui.cats);
  ui.inCur = inCur;
  paintSign(); setDate(date);
}
function status(text, undo) {
  if (!ui.status) return;
  const a = money.parseAmount(ui.amount.value), cur = ui.inCur();
  if (text) return ui.status.replaceChildren(h('span', {}, text), undo ? h('button', { type: 'button', onclick: () => { undo(); status('Отменено'); } }, 'Отменить') : '');
  const other = cur === 'USD' ? 'RUB' : 'USD', rate = money.rateOn(date);
  ui.status.replaceChildren(h('span', {}, a && rate ? `≈ ${fmt(cur === 'USD' ? (a / 100) * rate : a / 100 / rate, other)}` : 'Введи сумму и нажми категорию'));
}
function drawCats() {
  if (!ui.cats) return;
  const list = money.cats(type);
  ui.cats.replaceChildren(...list.map((c) => h('button', { class: 'fcat', type: 'button', onclick: (e) => record(c, e.currentTarget) }, catIcon(c), h('span', {}, c.name))),
    h('button', { class: 'fcat new', type: 'button', onclick: (e) => newCat(e.currentTarget) }, h('span', { class: 'ci' }, icon('plus', 18)), h('span', {}, 'Своя')));
}
function record(c, btn) {
  const amount = money.parseAmount(ui.amount.value);
  ui.amount.focus({ preventScroll: true });
  if (!amount) {
    status('Сначала введи сумму');
    return anim(ui.amount.parentNode, [{ translate: '0' }, { translate: '-7px' }, { translate: '6px' }, { translate: '-3px' }, { translate: '0' }], { duration: 320, easing: 'ease-out' });
  }
  const cur = ui.inCur(), at = [...ui.cats.children].indexOf(btn);
  filter = null;
  const { undo } = money.add({ type, amount, cur, date, cat: c.id, note: ui.note.value.trim() });
  ui.amount.value = ''; ui.note.value = '';
  status(`Записано: ${c.name}, ${fmt(amount / 100, cur, false)}`, undo);
  anim(ui.cats.children[at], [{ scale: 0.9 }, { scale: 1 }], { duration: 480, easing: SPRING });
  rates();
}
function newCat(btn) {
  const name = h('input', { class: 'field', type: 'text', placeholder: 'Название категории', maxlength: '24', 'aria-label': 'Название категории', onkeydown: (e) => { if (e.key === 'Enter') save(); } });
  const save = () => { const v = name.value.trim(); if (!v) return name.focus(); closePopover(); money.addCat(type, v); };
  popover(btn.getBoundingClientRect(), h('div', { class: 'form' }, name, h('button', { class: 'btn main', type: 'button', onclick: save }, 'Добавить')), { width: 260, label: 'Своя категория' });
  name.focus();
}
function editCat(c, btn) {
  const name = h('input', { class: 'field', type: 'text', value: c.name, maxlength: '24', 'aria-label': 'Название категории', onkeydown: (e) => { if (e.key === 'Enter') closePopover(); } });
  popover(btn.getBoundingClientRect(), h('div', { class: 'form' }, name, c.id !== money.REST[c.type] && h('button', { class: 'btn danger', type: 'button', onclick: () => confirmBox('Удалить категорию?', 'Записи не пропадут, они переедут в «Другое».', 'Удалить', () => { filter = null; toast('Категория удалена', 'Вернуть', money.removeCat(c)); }) }, 'Удалить категорию')),
    { width: 260, label: 'Категория', onclose() { const v = name.value.trim(); if (v && v !== c.name) money.renameCat(c, v); } });
}

/* ── карточка записи ── */
function editRec(id, el) {
  const r = money.get(id), save = (patch) => money.commit([{ id, patch }]);
  const amount = h('input', { class: 'field', type: 'text', inputmode: 'decimal', value: String(r.amount / 100).replace('.', ','), 'aria-label': 'Сумма', onchange: () => { const v = money.parseAmount(amount.value); if (v) save({ amount: v }); amount.value = String(money.get(id).amount / 100).replace('.', ','); } });
  const note = h('input', { class: 'field', type: 'text', value: r.note, placeholder: 'На что', maxlength: '120', 'aria-label': 'На что', onchange: () => save({ note: note.value.trim() }) });
  const when = h('input', { type: 'date', class: 'pick', value: r.date, 'aria-label': 'Дата', onchange: () => { if (when.value) { save({ date: when.value, rate: null }); money.loadRates([when.value]); } else when.value = money.get(id).date; } });
  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Категория' }, money.cats(r.type).map((c) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(c.id === money.catOf(r).id), style: { '--c': '#FF9F45' },
    onclick: (e) => { save({ cat: c.id }); chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); } }, c.name)));
  popover(el.getBoundingClientRect(), h('div', { class: 'form' },
    h('div', { class: 'fsum' }, amount, segmented([['USD', '$'], ['RUB', '₽']], r.cur, (cur) => save({ cur }), 'Валюта')), note,
    h('div', { class: 'row' }, h('span', {}, 'Дата'), when), chips,
    h('button', { class: 'act red', type: 'button', onclick: () => { closePopover(); toast('Запись удалена', 'Вернуть', money.remove(id)); } }, icon('trash', 19), 'Удалить')), {
    width: 330, label: 'Запись', onclose() { const a = document.activeElement; if (a === amount || a === note) a.dispatchEvent(new Event('change')); } });
}

/* ── ежемесячные подписки: список правится прямо на месте ── */
const genMonth = (k) => { const [y, m] = k.split('-').map(Number); return `${MON_GEN[m - 1]}${y === parts(todayNum()).y ? '' : ` ${y}`}`; };
function openSubs(anchor) {
  let pop; // окно растёт вместе со списком и остаётся над клавиатурой
  const m = keyOf(view), total = h('b'), rows = h('div', { class: 'srows' }), signBtn = (cur, fn) => h('button', { class: 'fsign', type: 'button', 'aria-label': cur === 'USD' ? 'Доллары, сменить на рубли' : 'Рубли, сменить на доллары', onclick: fn }, SIGN[cur]);
  const plain = (a) => String(a / 100).replace('.', ',');
  const setPrice = (id, price) => {
    const s = money.getSub(id);
    if (money.priceFrom(s, price, m)) toast(`Новая цена — с ${genMonth(m)}`, 'Изменить везде', () => money.priceEverywhere(s, price), 7000);
  };
  const draw = () => {
    const list = money.subsIn(m), cur = shown();
    total.textContent = `${fmt(money.sum(money.subRecords(m), cur), cur)} в месяц`;
    reconcile(rows, list, {
      flip: true,
      create(s) {
        // Запись берём заново по номеру строки: после смены цены под строкой уже другой отрезок.
        const row = h('div', { class: 'srow' }), id = s.id;
        const name = h('input', { class: 'field', type: 'text', maxlength: '60', 'aria-label': 'Название подписки', onchange: () => { const v = name.value.trim(); if (v) money.renameSub(money.getSub(id), v); else name.value = money.getSub(id).name; } });
        const amount = h('input', { class: 'field sa', type: 'text', inputmode: 'decimal', 'aria-label': 'Цена', onchange: () => { const v = money.parseAmount(amount.value), now = money.getSub(id); if (v && v !== now.amount) setPrice(id, { amount: v, cur: now.cur }); else amount.value = plain(now.amount); } });
        for (const i of [name, amount]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
        row.append(name, h('span', { class: 'ss' }), amount, iconBtn('close', 'Убрать подписку', () => {
          const x = money.getSub(id), { keep, undo } = money.removeSub(x, m);
          toast(keep ? `«${x.name}» убрана с ${genMonth(m)}, прошлые месяцы не изменились` : `«${x.name}» убрана`, 'Вернуть', undo);
        }, 'mini'), h('small'));
        return row;
      },
      update(el, s) {
        const [name, , amount] = el.children;
        if (document.activeElement !== name) name.value = s.name;
        if (document.activeElement !== amount) amount.value = plain(s.amount);
        el.querySelector('.ss').replaceChildren(signBtn(s.cur, () => setPrice(s.id, { amount: s.amount, cur: s.cur === 'USD' ? 'RUB' : 'USD' })));
        el.querySelector('small').textContent = `с ${genMonth(s.from)}${s.cur !== cur ? ` · ${fmt(money.sum(money.subRecords(m).filter((r) => r.sub === s.id), cur), cur)}` : ''}`;
      },
    });
    pop?.place();
  };
  let cur = prefs.finIn || 'USD';
  const name = h('input', { class: 'field', type: 'text', maxlength: '60', placeholder: 'Например, Netflix', autocomplete: 'off', 'aria-label': 'Новая подписка' });
  const amount = h('input', { class: 'field sa', type: 'text', inputmode: 'decimal', placeholder: 'Цена', autocomplete: 'off', 'aria-label': 'Цена новой подписки' });
  const sign = h('span', { class: 'ss' }), paint = () => sign.replaceChildren(signBtn(cur, () => { cur = cur === 'USD' ? 'RUB' : 'USD'; paint(); }));
  const save = (closing) => {
    const title = name.value.trim(), v = money.parseAmount(amount.value);
    if (!title || !v) { if (closing !== true) (title ? amount : name).focus(); return; }
    name.value = amount.value = '';
    const { id, later } = money.addSub({ name: title, amount: v, cur }, m);
    rows.scrollTop = rows.scrollHeight;
    if (closing !== true) name.focus();
    if (later) toast(`«${title}» считается с ${genMonth(m)}`);
    rates();
    return id;
  };
  for (const i of [name, amount]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  paint();
  const off = money.onChange(draw);
  draw();
  pop = popover(anchor.getBoundingClientRect(), h('div', { class: 'form subs' }, h('div', { class: 'sh' }, h('h3', {}, 'Подписки'), total), rows,
    h('div', { class: 'srow new' }, name, sign, amount, iconBtn('plus', 'Добавить подписку', save, 'mini add1')),
    h('p', { class: 'hint' }, 'Списываются каждый месяц и сами входят в «Потрачено». Отдельно записывать их не нужно, иначе посчитаются дважды.'),
    h('button', { class: 'btn', type: 'button', onclick: closePopover }, 'Готово')), { width: 460, label: 'Подписки', center: true, onclose() { save(true); off(); } });
}

/* ── отрисовка ── */
function render(animate = true) {
  const cur = shown(), list = money.month(keyOf(view)), now = parts(todayNum());
  ui.month.textContent = `${MONTHS[view.m]} ${view.y}`;
  ui.cur.replaceChildren(segmented([['RUB', '₽'], ['USD', '$']], cur, (v) => { setPref({ finCur: v }); if (v !== shown()) toast('Курс ещё не загрузился, нужен интернет'); render(); }, 'Показывать в'));
  const subs = money.subRecords(keyOf(view)), dated = list.filter((r) => r.type === 'out'), out = [...dated, ...subs], inc = list.filter((r) => r.type === 'in'), spent = money.sum(out, cur), got = money.sum(inc, cur);

  if (!ui.parts) {
    ui.parts = { spent: h('b'), vs: h('small'), got: h('b'), left: h('b'), bars: h('div', { class: 'fbars' }), cap: h('span', { class: 'fcap' }), chart: h('div', { class: 'fchart' }), sub: h('button', { class: 'fsub', type: 'button', onclick: (e) => openSubs(e.currentTarget) }, h('span', { class: 'ci' }, icon('c-subs', 19)), h('span', { class: 'fn' }, 'Подписки каждый месяц', h('small')), h('b'), icon('right', 18)), byDay: h('div'), rate: h('p', { class: 'frate' }), empty: h('div', { class: 'fempty' }), body: h('div') };
    const p = ui.parts;
    p.body.append(h('h3', {}, 'Куда ушли деньги'), p.bars, p.byDay);
    p.byDay.append(h('div', { class: 'fh' }, h('h3', {}, 'По дням'), p.cap), p.chart);
    ui.stats.replaceChildren(h('div', { class: 'ftop' }, h('div', { class: 'big1' }, h('span', {}, 'Потрачено'), p.spent, p.vs), h('div', {}, h('span', {}, 'Пришло'), p.got), h('div', {}, h('span', {}, 'Осталось'), p.left)), p.sub, p.empty, p.body, p.rate);
  }
  const p = ui.parts;
  p.spent.textContent = fmt(spent, cur); p.got.textContent = inc.length ? fmt(got, cur) : '—';
  p.left.textContent = inc.length ? fmt(got - spent, cur) : '—';
  p.vs.textContent = compare(spent, cur, now);
  p.sub.hidden = keyOf(view) > keyOf(now);
  p.sub.querySelector('small').textContent = subs.length ? `${subs.length} ${plural(subs.length)}, уже в «Потрачено»` : 'Добавь один раз, дальше посчитаются сами';
  p.sub.querySelector('b').textContent = subs.length ? fmt(money.sum(subs, cur), cur) : '';
  p.body.hidden = !out.length; p.empty.hidden = !!dated.length;
  p.empty.replaceChildren(h('b', {}, `Трат в ${MON_IN[view.m]} пока нет`), h('span', {}, 'Справа выбери дату, введи сумму и нажми категорию. Запись появится сразу, и здесь станет видно, куда уходят деньги.'));
  const t = money.rateOn(toStr(todayNum()));
  p.rate.textContent = t ? `Сейчас 1 $ ≈ ${t.toFixed(2).replace('.', ',')} ₽. Каждая запись считается по курсу своего дня.` : 'Курс не загрузился, поэтому пока всё в долларах. Появится интернет — пересчитаю.';
  if (filter?.cat && !out.some((r) => money.catOf(r).id === filter.cat)) filter = null; // последнюю запись категории удалили
  if (out.length) { bars(out, spent, cur, animate); const shownDays = filter?.cat ? dated.filter((r) => money.catOf(r).id === filter.cat) : dated; p.byDay.hidden = !shownDays.length; if (shownDays.length) days(shownDays, cur, now); }
  entries(list, subs, cur, animate);
}
// Незаконченный месяц сравниваем с теми же днями прошлого, иначе он всегда «меньше».
const plural = (n) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'подписка' : a > 1 && a < 5 && (b < 12 || b > 14) ? 'подписки' : 'подписок'; };
function compare(spent, cur, now) {
  const before = prev(), live = view.y === now.y && view.m === now.m;
  const was = money.sum(money.month(keyOf(before)).filter((r) => r.type === 'out' && (!live || +r.date.slice(8) <= now.d)), cur) + money.sum(money.subRecords(keyOf(before)), cur);
  if (!was || !spent) return '';
  const pct = Math.round((spent / was - 1) * 100), than = `${live ? 'к этому дню ' : ''}в ${MON_IN[before.m]}`;
  return pct ? `на ${Math.abs(pct)} % ${pct < 0 ? 'меньше' : 'больше'}, чем ${than}` : `столько же, сколько ${than}`;
}
function bars(out, spent, cur, animate) {
  const by = new Map();
  for (const r of out) { const c = money.catOf(r), x = by.get(c.id) || { id: c.id, c, v: 0 }; x.v += money.value(r, cur); by.set(c.id, x); }
  const list = [...by.values()].sort((a, b) => b.v - a.v), top = list[0].v || 1;
  reconcile(ui.parts.bars, list, {
    flip: true, animate,
    create: (x) => h('button', { class: 'fbar', type: 'button', onclick: () => { filter = filter?.cat === x.id ? null : { cat: x.id }; render(); } }, h('span', { class: 'ci' }), h('span', { class: 'fn' }), h('span', { class: 'fv' }), h('i', { style: { '--w': 0 } })),
    update(el, x) {
      el.firstChild.replaceWith(catIcon(x.c));
      el.querySelector('.fn').textContent = x.c.name;
      el.querySelector('.fv').replaceChildren(fmt(x.v, cur), h('small', {}, `${Math.round((x.v / (spent || 1)) * 100) || '<1'} %`));
      const i = el.querySelector('i'), set = () => i.style.setProperty('--w', x.v / top);
      if (el.isConnected) set(); else requestAnimationFrame(() => requestAnimationFrame(set));
      el.classList.toggle('dim', !!filter && filter.cat !== x.id);
      el.setAttribute('aria-pressed', String(filter?.cat === x.id));
    },
  });
}
function days(out, cur, now) {
  const n = parts(fromParts(view.y, view.m + 1, 0)).d, v = Array(n).fill(0);
  for (const r of out) v[+r.date.slice(8) - 1] += money.value(r, cur);
  const max = Math.max(...v), mag = 10 ** Math.floor(Math.log10(max || 1)), top = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= max) || max;
  const day = (i) => `${i + 1} ${MON_GEN[view.m]}`, rest = () => { const i = filter?.day ? filter.day - 1 : v.indexOf(max); ui.parts.cap.textContent = filter?.day ? `${day(i)}: ${fmt(v[i], cur)}` : `больше всего ${day(i)}: ${fmt(max, cur)}`; };
  ui.parts.chart.replaceChildren(h('div', { class: 'fgrid', 'aria-hidden': 'true' }, h('span', {}, fmt(top, cur, true)), h('span', {}, fmt(top / 2, cur, top >= 2))),
    h('div', { class: 'fcols' }, v.map((x, i) => h('button', { type: 'button', class: [filter?.day && filter.day !== i + 1 && 'dim', view.y === now.y && view.m === now.m && i + 1 === now.d && 'now'].filter(Boolean).join(' '), 'aria-label': `${day(i)}: ${fmt(x, cur)}`,
      onclick: () => { filter = filter?.day === i + 1 || !x ? null : { day: i + 1 }; render(); },
      onpointerenter: (e) => { if (e.pointerType === 'mouse') ui.parts.cap.textContent = `${day(i)}: ${fmt(x, cur)}`; }, onpointerleave: (e) => { if (e.pointerType === 'mouse') rest(); } },
    h('i', { style: { height: `${(x / top) * 100}%` } }), h('span', {}, i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : '')))));
  rest();
}
function entries(list, subs, cur, animate) {
  const pass = (r) => !filter || (r.type === 'out' && (filter.cat ? money.catOf(r).id === filter.cat : +r.date.slice(8) === filter.day)), some = list.filter(pass);
  const c = filter?.cat && money.cats('out').find((x) => x.id === filter.cat);
  ui.head.replaceChildren(h('b', {}, c ? c.name : filter ? `${filter.day} ${MON_GEN[view.m]}` : 'Записи'), h('small', {}, String(some.length || '')), h('span', { class: 'gap' }), ...[
    c && iconBtn('more', 'Изменить категорию', (e) => editCat(c, e.currentTarget), 'mini'), filter && h('button', { class: 'fall', type: 'button', onclick: () => { filter = null; render(); } }, 'Показать все')].filter(Boolean));
  const groups = new Map();
  for (const r of some) { if (!groups.has(r.date)) groups.set(r.date, { id: r.date, items: [] }); groups.get(r.date).items.push(r); }
  // В общем списке подписки не мешаются, но в своей категории они видны.
  const plan = filter?.cat ? subs.filter((r) => money.catOf(r).id === filter.cat) : [];
  if (plan.length) { groups.set('subs', { id: 'subs', items: plan }); some.push(...plan); ui.head.children[1].textContent = some.length; }
  if (!some.length) ui.list.replaceChildren(h('p', { class: 'fnone' }, 'Пока пусто')); else ui.list.querySelector('.fnone')?.remove();
  reconcile(ui.list, [...groups.values()], {
    animate, flip: true,
    create: () => h('section', {}, h('header', {}, h('span'), h('small')), h('div')),
    update(el, g) {
      const spent = money.sum(g.items.filter((r) => r.type === 'out'), cur);
      el.querySelector('header span').textContent = g.id === 'subs' ? 'Каждый месяц' : human(toNum(g.id));
      el.querySelector('header small').textContent = spent ? fmt(spent, cur) : '';
      reconcile(el.lastChild, g.items, {
        animate, flip: true,
        create: (r) => h('button', { class: 'frec', type: 'button', onclick: (e) => (r.sub ? openSubs(e.currentTarget) : editRec(r.id, e.currentTarget)) }, h('span', { class: 'ci' }), h('span', { class: 'fn' }), h('span', { class: 'fv' })),
        update(x, r) {
          const k = money.catOf(r);
          x.firstChild.replaceWith(catIcon(k));
          x.querySelector('.fn').replaceChildren(r.note || k.name, r.note ? h('small', {}, k.name) : '');
          x.querySelector('.fv').replaceChildren(`${r.type === 'in' ? '+' : ''}${fmt(money.value(r, cur), cur)}`, r.cur !== cur ? h('small', {}, fmt(r.amount / 100, r.cur, false)) : '');
          x.classList.toggle('inc', r.type === 'in');
        },
      });
    },
  });
}
