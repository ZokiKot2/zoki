import { h, icon, iconBtn, popover, closePopover, toast, confirmBox, shareFile } from './ui.js';
import { tween, anim, reveal, SPRING } from './motion.js';
import * as store from './store.js';
import * as cal from './calendar.js';
import * as panel from './panel.js';
import * as drag from './drag.js';
import { openEditor, openSearch, allow } from './editor.js';
import * as push from './push.js';
import * as notes from './notes.js';
import * as money from './money.js';
import * as finance from './finance.js';
import * as review from './review.js';
import { openJournal } from './journal.js';
import { openGoal, toggleDay } from './goal.js';
import * as days from './days.js';
import { prefs, setPref } from './settings.js';
import { DOW, dow, parts, fromParts, todayNum, toStr, toNum } from './dates.js';

const $ = (s) => document.querySelector(s);
const RAIL = 56, PANEL = 286;
let app, monthBtn, stopTween = null, now = null;

/* ── раскладка: панели и число дней меняются одним плавным движением ── */
const goal = () => {
  const rail = prefs.rail ? 1 : 0, pan = prefs.panel ? 1 : 0;
  const width = app.clientWidth - RAIL * rail - PANEL * pan;
  const n = cal.effectiveDays(width, prefs.days);
  return { rail, pan, n, w: (width - cal.AXIS) / n };
};
function paint(s, first) {
  app.style.setProperty('--rail-p', s.rail);
  app.style.setProperty('--panel-p', s.pan);
  cal.setColW(s.w, Math.max(s.n, Math.ceil((app.clientWidth - cal.AXIS) / s.w)), first);
}
function layout(animate = true, first = cal.first()) {
  const to = goal(), from = now;
  stopTween?.();
  const settle = () => { stopTween = null; now = to; paint(to, first); cal.setColW(to.w, to.n, first); cal.snapping(true); };
  $('.rail').inert = !prefs.rail; $('.panel').inert = !prefs.panel || section !== 'plan';
  $('#t-panel').setAttribute('aria-pressed', String(prefs.panel));
  if (!animate || !from) return settle();
  cal.snapping(false);
  const f0 = cal.firstFloat();
  stopTween = tween(520, (p) => {
    const mix = (k) => from[k] + (to[k] - from[k]) * p;
    now = { rail: mix('rail'), pan: mix('pan'), w: mix('w'), n: Math.max(from.n, to.n) };
    paint(now, f0 + (first - f0) * p);
  }, settle);
}
// Начинается щипок: незаконченную анимацию раскладки останавливаем, она доиграет после него.
function pinchStart() {
  if (!drag.yieldToPinch()) return false;
  if (stopTween) { stopTween(); stopTween = null; layout(false); }
  return true;
}
function setDays(n, first, w) {
  if (n !== goal().n) setPref({ days: n });
  now = { ...now, w };
  layout(true, first);
}
/* ── разделы. «Финансы» и «Правки» ложатся поверх, планер под ними остаётся как был ── */
const OVER = { money: finance, review };
let section = 'plan';
function go(to) {
  if (to === section) { if (to === 'plan') cal.goToday(); else OVER[to].home?.(); return; }
  OVER[section]?.hide();
  section = to;
  closePopover();
  document.activeElement?.blur?.();
  const over = to !== 'plan';
  app.classList.toggle('at-over', over);
  $('main').inert = over; $('.panel').inert = over || !prefs.panel;
  for (const s of ['plan', 'money', 'review']) $(`#s-${s}`).setAttribute('aria-pressed', String(s === to));
  OVER[to]?.show();
}
const flip = (key) => { setPref({ [key]: !prefs[key] }); layout(); };

/* ── окна верхней панели ── */
function monthPicker(btn) {
  let { y, m } = parts(cal.first() + 1);
  const grid = h('div', { class: 'mg' }), name = h('b');
  const draw = (dir = 0) => {
    name.textContent = cal.monthName({ y, m });
    const one = fromParts(y, m, 1), start = one - dow(one), t = todayNum();
    grid.replaceChildren(...DOW.map((d) => h('span', {}, d)), ...Array.from({ length: 42 }, (_, i) => {
      const n = start + i, p = parts(n), some = store.dayItems(toStr(n)).length + store.blocks(toStr(n)).length;
      return h('button', { type: 'button', class: [p.m !== m && 'out', n === t && 'today', cal.isVisible(n) && 'vis', some && 'has'].filter(Boolean).join(' '), 'aria-label': `${p.d}.${p.m + 1}.${p.y}`,
        onclick: () => { closePopover(); cal.goTo(prefs.days >= 7 ? n - dow(n) : n); } }, String(p.d));
    }));
    if (dir) anim(grid, [{ opacity: 0, translate: `${dir * 24}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 320 });
  };
  const go = (d) => { m += d; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } draw(d); };
  draw();
  popover(btn.getBoundingClientRect(), h('div', { class: 'month' }, h('header', {}, iconBtn('left', 'Предыдущий месяц', () => go(-1), 'mini'), name, iconBtn('right', 'Следующий месяц', () => go(1), 'mini')), grid), { width: 316, label: 'Выбор даты' });
}

/* ── данные ── */
async function backup(ready) {
  const name = `zoki-${toStr(todayNum())}.json`, file = new File([await ready], name, { type: 'application/json' });
  try {
    if (!await shareFile(file)) return;
    setPref({ lastBackup: Date.now() });
    closePopover();
  } catch { toast('Не получилось сохранить копию'); }
}
function restore() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    let data;
    try { data = store.readBackup(await f.text()); } catch { return toast('Это не резервная копия ZOKI'); }
    const n = data.items.filter((i) => !i.deletedAt).length;
    confirmBox('Заменить все задачи?', `Задач в копии: ${n}${data.notes ? `, заметок: ${data.notes.filter((x) => x.filled).length}` : ''}${data.money ? `, денежных записей: ${data.money.records.filter((x) => !x.deletedAt).length}` : ''}. Всё, что сейчас в приложении, будет заменено.`, 'Заменить', async () => {
      try { await store.restore(data); toast('Копия восстановлена'); } catch { toast('Не получилось восстановить копию'); }
    });
  });
  input.click();
}
function pushRow() {
  const val = h('div', { class: 'val' });
  const btn = (text, fn) => h('button', { class: 'small', type: 'button', onclick: fn }, text);
  const draw = () => {
    const st = push.status();
    val.replaceChildren(...{
      unsupported: ['только с экрана «Домой»'],
      denied: ['запрещены в настройках айпада'],
      off: [btn('Включить', (e) => allow(e.currentTarget).then(draw))],
      on: [push.offline ? 'нет связи' : 'включены', btn('Проверить', async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        toast(await push.test() ? 'Сейчас придёт пробное уведомление' : 'Не получилось. Проверь интернет и попробуй ещё раз');
        b.disabled = false;
      })],
    }[st]);
  };
  draw();
  const off = push.onStatus(() => { if (val.isConnected) draw(); else off(); });
  return h('div', { class: 'row' }, h('span', {}, 'Уведомления'), val);
}
async function settings() {
  // Копию готовим заранее: айпад даёт «Поделиться» только сразу после нажатия.
  const ready = store.exportData();
  ready.catch(() => {});
  const last = prefs.lastBackup ? new Date(prefs.lastBackup).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : 'ещё не было';
  const version = h('small', {}, '');
  popover(null, h('div', { class: 'form' }, h('h3', {}, 'Настройки'), pushRow(),
    h('p', { class: 'hint' }, 'Задачи, мысли и финансы хранятся только на этом устройстве. Если удалить приложение с экрана «Домой», они удалятся вместе с ним, поэтому иногда сохраняй копию. Кадры и правки к роликам в копию не входят.'),
    h('div', { class: 'row' }, h('span', {}, 'Последняя копия'), h('div', { class: 'val' }, last)),
    h('div', { class: 'row2' }, h('button', { class: 'btn main', type: 'button', onclick: () => backup(ready).catch(() => toast('Не получилось подготовить копию')) }, 'Сохранить копию'), h('button', { class: 'btn', type: 'button', onclick: restore }, 'Восстановить')),
    version), { center: true, width: 380, label: 'Настройки' });
  const keys = 'caches' in window ? await caches.keys() : [];
  version.textContent = keys.length ? `Версия ${keys.sort().at(-1).replace('zoki-', '')}. Работает без интернета` : 'Тестовый режим: без интернета не откроется';
}

/* ── нажатия ── */
function createBlock(num, start, end) {
  const { id } = store.add({ kind: 'block', date: toStr(num), start, end });
  const el = cal.findEl(id);
  if (el) openEditor(id, el, { fresh: true });
}
function onClick(e) {
  if (drag.justDragged()) { e.preventDefault(); e.stopPropagation(); return; }
  const t = e.target, nb = t.closest('.nb');
  if (nb) return openJournal(+nb.parentNode.dataset.num, nb);
  const date = t.closest('.dh b'), goal = t.closest('.dgoal');
  if (date) return openGoal(+date.parentNode.dataset.num, date);
  if (goal) { const n = +goal.parentNode.dataset.day; return t.closest('.dcheck') ? toggleDay(n) : openGoal(n, goal); }
  const item = t.closest('[data-id]');
  if (item) {
    if (t.closest('.check')) return check(item);
    return openEditor(item.dataset.id, item);
  }
  const all = t.closest('.all');
  if (all) {
    const date = toStr(+all.dataset.day);
    if (all.querySelector('.inline')) return;
    return panel.inlineAdd(all.querySelector('.list'), (f) => store.add({ kind: 'day', date, order: store.nextOrder(store.dayItems(date)), ...f }));
  }
  const col = t.closest('.col');
  if (col) { const s = Math.min(1380, Math.max(0, Math.floor(cal.minuteAt(e.clientY) / 30) * 30)); createBlock(+col.dataset.day, s, s + 60); }
}
function check(el) {
  store.toggle(el.dataset.id);
  const c = el.querySelector('.check');
  anim(c, [{ scale: 0.7 }, { scale: 1 }], { duration: 480, easing: SPRING });
}
function jump(i) {
  if (section !== 'plan') go('plan');
  if (i.kind === 'pool') {
    if (!prefs.panel) flip('panel');
    if (prefs.tab !== 'list') $('.panel .seg button').click();
    setPref({ folded: prefs.folded.filter((g) => g !== `list:${store.listOf(i).id}`), showDone: prefs.showDone || i.done });
    panel.render();
    const el = $(`.panel [data-key="${i.id}"]`);
    reveal(el, true);
    setTimeout(() => cal.pulse(el), 450);
    return;
  }
  if (i.done && !prefs.showDone) { setPref({ showDone: true }); panel.render(); cal.render(); }
  const n = toNum(i.date);
  if (!cal.isVisible(n)) cal.goTo(prefs.days >= 7 ? n - dow(n) : prefs.days > 2 ? n - 1 : n, false);
  if (i.kind === 'block') cal.scrollToTime(i.start, false);
  requestAnimationFrame(() => { const el = cal.findEl(i.id); reveal(el); cal.pulse(el); });
}

/* ── обновления приложения ── */
async function serviceWorker() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname) && !location.search.includes('sw');
  if (!('serviceWorker' in navigator) || local) return;
  const had = !!navigator.serviceWorker.controller;
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const offer = (w) => toast('Вышла новая версия', 'Обновить', () => w.postMessage('update'), 0);
  if (reg.waiting && had) offer(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloading) { reloading = true; Promise.all([store.saved(), notes.saved(), money.saved(), review.saved(), days.saved()]).then(() => location.reload()); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
}

async function start() {
  try { await store.init(); } catch (e) {
    console.error(e);
    document.body.append(h('div', { class: 'fatal' }, h('h2', {}, 'Не удалось открыть хранилище'), h('p', {}, 'Закрой приложение полностью и открой снова. Если открыта приватная вкладка Safari, перейди в обычную.')));
    return;
  }
  monthBtn = h('button', { class: 'pill month-btn', type: 'button', 'aria-label': 'Выбрать дату', onclick: (e) => monthPicker(e.currentTarget) });
  const rail = h('nav', { class: 'rail', 'aria-label': 'Меню' }, h('div', { class: 'rail-in' },
    h('img', { src: 'icons/icon-192.png', alt: '', class: 'logo' }),
    h('button', { class: 'ib sec', id: 's-plan', type: 'button', 'aria-label': 'Планер', 'aria-pressed': 'true', onclick: () => go('plan') }, icon('planner')),
    h('button', { class: 'ib sec', id: 's-money', type: 'button', 'aria-label': 'Финансы', 'aria-pressed': 'false', onclick: () => go('money') }, icon('wallet')),
    h('button', { class: 'ib sec', id: 's-review', type: 'button', 'aria-label': 'Правки', 'aria-pressed': 'false', onclick: () => go('review') }, icon('marks')),
    h('i', { class: 'rule' }),
    h('button', { class: 'ib', id: 't-panel', type: 'button', 'aria-label': 'Панель задач', onclick: () => flip('panel') }, icon('panel')),
    iconBtn('search', 'Поиск', (e) => openSearch(e.currentTarget.getBoundingClientRect(), jump)),
    h('span', { class: 'gap' }), iconBtn('gear', 'Настройки', settings)));
  app = h('div', { id: 'app' }, rail,
    h('main', {}, h('div', { class: 'topbar' }, iconBtn('rail', 'Показать или скрыть меню', () => flip('rail')), monthBtn, h('span', { class: 'gap' }),
      h('button', { class: 'pill', type: 'button', onclick: () => cal.goToday() }, 'Сегодня')), cal.mount({ onpinch: pinchStart, ondays: setDays })),
    panel.mount({ onclose: () => flip('panel') }), finance.mount({ onrail: () => flip('rail') }), review.mount({ onrail: () => flip('rail') }));
  document.body.append(app);
  let shown = '';
  cal.view.onMonth = (p) => { const n = cal.monthName(p); if (n !== shown) { shown = n; monthBtn.textContent = n; if (now) anim(monthBtn, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 300 }); } };

  layout(false);
  cal.goToday(false);
  panel.render(false);
  const refresh = () => { cal.render(); panel.render(); };
  store.onChange(refresh);
  store.onChange(push.later);
  notes.onChange(cal.markNotes);
  days.onChange(cal.markDays);
  days.onSaveError(() => toast('Не удалось сохранить отметку дня', '', null, 9000));
  notes.onSaveError(() => toast('Не удалось сохранить заметку. Скопируй текст и открой приложение заново', '', null, 9000));
  document.addEventListener('zoki:view', refresh);
  store.onSaveError(() => toast('Не удалось сохранить. Сделай копию в настройках', '', null, 9000));

  drag.init();
  drag.onCreate(createBlock);
  app.addEventListener('click', onClick);
  app.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-id]')) { e.preventDefault(); openEditor(e.target.dataset.id, e.target); } });
  document.addEventListener('gesturestart', (e) => e.preventDefault()); // без увеличения самой страницы
  let w = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; closePopover(); layout(false); } });
  // Safari сдвигает страницу под клавиатуру и иногда забывает вернуть.
  addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches('input,textarea')) scrollTo(0, 0); }, 60));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cal.tick(); });
  navigator.storage?.persist?.();
  // Задачи есть только на этом устройстве, поэтому раз в неделю напоминаем про копию.
  const WEEK = 7 * 864e5, since = Math.max(prefs.lastBackup, prefs.lastNag || 0, prefs.firstRun || 0);
  if (!prefs.firstRun) setPref({ firstRun: Date.now() });
  else if (Date.now() - since > WEEK) { setPref({ lastNag: Date.now() }); setTimeout(() => toast('Копия задач давно не сохранялась', 'Открыть', settings, 12000), 1500); }
  const open = (id) => { const i = store.items.get(id); closePopover(); if (store.alive(i)) jump(i); };
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.open) open(e.data.open); });
  const asked = /^#task=([\w-]+)$/.exec(location.hash)?.[1];
  if (asked) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => open(asked), 100); }
  push.init();
  serviceWorker().then(() => push.sync()).catch(console.error);
}
start();
