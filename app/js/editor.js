import { h, icon, popover, closePopover, segmented, toast } from './ui.js';
import { items, alive, edit, remove, commit, copyOf, uid, allLists, listOf, dayItems, nextOrder, all } from './store.js';
import * as push from './push.js';
import { toStr, toNum, todayNum, hm, parseHm, human } from './dates.js';

const row = (label, ...kids) => h('div', { class: 'row' }, h('span', {}, label), h('div', { class: 'val' }, kids));

// Строка «Уведомление» и подсказка под ней, если нужно разрешение.
function reminder(get, save, refresh) {
  const pick = h('select', { class: 'pick', 'aria-label': 'Уведомление', onchange: (e) => { save({ remind: +e.target.value || null }); } },
    h('option', { value: '' }, 'Нет'), push.REMIND.map(([min, name]) => h('option', { value: String(min) }, `За ${name}`)));
  pick.value = String(get().remind || '');
  const note = h('div', { class: 'ask' });
  const draw = () => {
    const it = get(), st = push.status(), say = (t) => note.replaceChildren(h('p', { class: 'hint' }, t));
    note.replaceChildren();
    if (!it.remind) return;
    if (st === 'unsupported') say('Уведомления приходят только в приложении, открытом с экрана «Домой».');
    else if (st === 'denied') say('Уведомления запрещены. Включи их: Настройки айпада → Уведомления → ZOKI.');
    else if (st === 'off') note.append(h('button', { class: 'btn main', type: 'button', onclick: (e) => allow(e.currentTarget).then(draw) }, 'Разрешить уведомления'));
    else if (push.signalAt(it) < Date.now()) say('Это время уже прошло, уведомление не придёт.');
    else if (push.offline) say('Нет связи с сервером. Отправлю, когда она появится.');
  };
  const off = push.onStatus(() => { if (note.isConnected) draw(); else off(); });
  refresh.push(draw);
  draw();
  return [row('Уведомление', pick), note];
}
export async function allow(btn) {
  btn.disabled = true;
  try { if (await push.enable()) toast('Уведомления включены'); else if (push.status() === 'on') toast('Включены, но сервер пока не отвечает'); }
  catch (e) { console.error(e); toast('Не получилось включить. Закрой приложение и открой снова'); }
  btn.disabled = false;
}

export function openEditor(id, anchorEl, { fresh = false } = {}) {
  let it = items.get(id);
  if (!alive(it)) return;
  const save = (patch) => { edit(id, patch); it = items.get(id); refresh.forEach((f) => f()); };
  const refresh = [];

  const title = h('textarea', { class: 'title', rows: '1', placeholder: 'Новая задача', enterkeyhint: 'done', 'aria-label': 'Название' });
  title.value = it.title;
  const grow = () => { title.style.height = '0'; title.style.height = `${title.scrollHeight}px`; };
  title.addEventListener('input', () => { if (fresh || title.value.trim()) save({ title: title.value.replace(/\n/g, ' ').trim() }); grow(); });
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); closePopover(); } });

  const rows = [];
  if (it.kind !== 'pool') rows.push(row('Дата', h('input', { type: 'date', class: 'pick', value: it.date, required: true, 'aria-label': 'Дата', onchange: (e) => { if (e.target.value) save({ date: e.target.value }); else e.target.value = it.date; } })));
  if (it.kind === 'block') {
    const a = h('input', { type: 'time', class: 'pick', value: hm(it.start), 'aria-label': 'Начало' });
    const b = h('input', { type: 'time', class: 'pick', value: hm(it.end), 'aria-label': 'Конец' });
    const show = () => { a.value = hm(it.start); b.value = hm(it.end); };
    a.addEventListener('change', () => {
      if (a.value) { const s = Math.min(parseHm(a.value), 1435); save({ start: s, end: Math.min(1440, s + it.end - it.start) }); }
      show();
    });
    b.addEventListener('change', () => {
      if (b.value) { const e = parseHm(b.value) || 1440; save({ end: e > it.start ? e : Math.min(1440, it.start + 15) }); }
      show();
    });
    rows.push(row('Время', a, h('em', {}, '–'), b), ...reminder(() => it, save, refresh));
  }

  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Список' }, allLists().map((l) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(l.id === listOf(it).id), style: { '--c': l.color },
    onclick: (e) => { save({ listId: l.id }); chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === e.currentTarget))); },
  }, h('i', { class: 'dot' }), l.name)));

  const tags = h('input', { class: 'field', type: 'text', placeholder: 'Теги через запятую', value: it.tags.join(', '), autocapitalize: 'none', autocomplete: 'off', 'aria-label': 'Теги',
    onchange: (e) => save({ tags: [...new Set(e.target.value.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))] }) });
  const note = h('textarea', { class: 'field', rows: '2', placeholder: 'Заметка', 'aria-label': 'Заметка', oninput: (e) => save({ note: e.target.value }) });
  note.value = it.note;

  const act = (name, text, fn, cls = '') => h('button', { class: `act ${cls}`, type: 'button', onclick: fn }, icon(name, 19), text);
  const acts = h('div', { class: 'acts' },
    it.kind === 'pool'
      ? act('today', 'На сегодня', () => {
        const date = toStr(todayNum());
        const undo = commit(copyOf(it, uid(), { kind: 'day', date, order: nextOrder(dayItems(date)) }));
        closePopover(); toast('Скопировано в сегодня', 'Отменить', undo);
      })
      : act('copy', 'Дублировать', () => {
        const patch = { ...it, link: null, srcId: null, done: false, doneAt: null, createdAt: Date.now() };
        if (it.kind === 'block') { const d = it.end - it.start; patch.start = Math.min(it.end, 1440 - d); patch.end = patch.start + d; } else patch.order = nextOrder(dayItems(it.date));
        closePopover();
        if (it.title) commit([{ id: uid(), patch }]);
      }),
    act('trash', 'Удалить', () => {
      const named = it.title;
      closePopover();
      if (named) toast('Задача удалена', 'Вернуть', remove(id));
    }, 'red'));

  const r = anchorEl.getBoundingClientRect();
  const pop = popover(r, h('div', { class: 'form' }, title, ...rows, chips,
    h('label', {}, 'Приоритет'), segmented([[0, 'Нет'], [1, 'Низкий'], [2, 'Средний'], [3, 'Высокий']], it.prio, (prio) => save({ prio }), 'Приоритет'),
    tags, note, acts), {
    width: 330, label: 'Задача',
    onclose() {
      if (document.activeElement === tags) tags.dispatchEvent(new Event('change'));
      if (alive(items.get(id)) && !items.get(id).title) remove(id);
    },
  });
  grow(); pop.place();
  if (fresh) title.focus({ preventScroll: true });
}

export function openSearch(anchor, jump) {
  const out = h('div', { class: 'found' });
  const input = h('input', { class: 'field big', type: 'search', placeholder: 'Найти задачу', autocomplete: 'off', 'aria-label': 'Найти задачу' });
  const run = () => {
    const q = input.value.trim().toLowerCase().replace(/^#/, '');
    const hit = q ? all((i) => `${i.title} ${i.note} ${i.tags.join(' ')}`.toLowerCase().includes(q)) : [];
    hit.sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999') || (a.start ?? -1) - (b.start ?? -1));
    out.replaceChildren(...hit.slice(0, 40).map((i) => h('button', { type: 'button', class: i.done ? 'fr done' : 'fr', style: { '--c': listOf(i).color }, onclick: () => { closePopover(); jump(i); } },
      h('i', { class: 'dot' }), h('span', {}, i.title), h('small', {}, where(i)))));
    if (q && !hit.length) out.append(h('p', { class: 'none' }, 'Ничего не нашлось'));
  };
  input.addEventListener('input', run);
  popover(anchor, h('div', { class: 'form' }, input, out), { width: 420, label: 'Поиск', center: true });
  input.focus();
}
const where = (i) => i.kind === 'pool' ? listOf(i).name : human(toNum(i.date)) + (i.kind === 'block' ? `, ${hm(i.start)}` : '');
