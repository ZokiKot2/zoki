import { h, icon, iconBtn, segmented, popover, closePopover, confirmBox, toast } from './ui.js';
import { reconcile, reveal } from './motion.js';
import { pool, allLists, listOf, lists, add, commit, uid, nextOrder, parseTitle, removeList, COLORS, INBOX } from './store.js';
import { createItem, updateItem } from './items.js';
import { prefs, setPref } from './settings.js';

let box, root;
export function mount({ onclose }) {
  box = h('div', { class: 'groups' });
  root = h('aside', { class: 'panel', 'aria-label': 'Постоянные задачи' }, h('div', { class: 'panel-in' },
    h('header', {}, h('h2', {}, 'Задачи'), h('div', { class: 'pillset' },
      iconBtn('more', 'Меню задач', (e) => menu(e.currentTarget)), iconBtn('close', 'Скрыть панель', onclose))),
    segmented([['list', 'Списки'], ['tag', 'Теги'], ['prio', 'Приоритет']], prefs.tab, (tab) => { setPref({ tab }); box.replaceChildren(); render(); }, 'Группировка'),
    box));
  return root;
}
export const rootEl = () => root;

const PRIO = [[3, 'Высокий', '#FF6B5E'], [2, 'Средний', '#FF9F45'], [1, 'Низкий', '#5B9BFF'], [0, 'Без приоритета', '#8E8E93']];
function groups() {
  const items = pool().filter((i) => prefs.showDone || !i.done);
  if (prefs.tab === 'list') return allLists().map((l) => ({ id: `list:${l.id}`, name: l.name, color: l.color, list: l.id, preset: { listId: l.id }, items: items.filter((i) => listOf(i).id === l.id) }));
  if (prefs.tab === 'prio') return PRIO.map(([p, name, color]) => ({ id: `prio:${p}`, name, color, prio: p, preset: { prio: p }, items: items.filter((i) => i.prio === p) }));
  const tags = [...new Set(items.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, 'ru'));
  return [...tags.map((t) => ({ id: `tag:${t}`, name: `#${t}`, color: '#FF9F45', preset: { tags: [t] }, items: items.filter((i) => i.tags.includes(t)) })),
    { id: 'tag:', name: 'Без тегов', color: '#8E8E93', preset: {}, items: items.filter((i) => !i.tags.length) }];
}

export function render(animate = true) {
  reconcile(box, groups(), {
    animate, flip: true,
    create(g) {
      const list = h('div', { class: 'list' });
      return h('section', { class: 'group' },
        h('div', { class: 'gh' },
          h('button', { class: 'fold', type: 'button', onclick: (e) => fold(e.currentTarget.closest('.group')) }, h('i', { class: 'dot' }), h('b'), h('small'), icon('chev', 16)),
          g.list && g.list !== INBOX && iconBtn('more', 'Настроить список', (e) => listMenu(e.currentTarget, g.list), 'mini'),
          iconBtn('plus', 'Добавить задачу', (e) => { const s = e.currentTarget.closest('.group'); if (s.classList.contains('folded')) fold(s); inlineAdd(list, (f) => add({ kind: 'pool', order: nextOrder(pool()), ...s._preset, ...f, tags: [...new Set([...(s._preset.tags || []), ...f.tags])] })); }, 'mini')),
        h('div', { class: 'wrap' }, list));
    },
    update(el, g) {
      el._preset = g.preset;
      el.style.setProperty('--c', g.color);
      el.querySelector('b').textContent = g.name;
      const open = g.items.filter((i) => !i.done).length;
      el.querySelector('small').textContent = open || '';
      const folded = prefs.folded.includes(g.id);
      el.classList.toggle('folded', folded);
      el.querySelector('.fold').setAttribute('aria-expanded', String(!folded));
      el.querySelector('.wrap').inert = folded;
      Object.assign(el.dataset, { group: g.id });
      reconcile(el.querySelector('.list'), g.items, { create: createItem, update: updateItem, flip: true, animate });
    },
  });
}
function fold(section) {
  const id = section.dataset.group;
  setPref({ folded: prefs.folded.includes(id) ? prefs.folded.filter((x) => x !== id) : [...prefs.folded, id] });
  render();
}

// Строка ввода прямо в списке: Enter добавляет и сразу ждёт следующую задачу.
export function inlineAdd(list, save) {
  const input = h('input', { class: 'inline', type: 'text', placeholder: 'Новая задача', enterkeyhint: 'done', autocomplete: 'off', 'aria-label': 'Новая задача' });
  let closed = false;
  const flush = () => { const v = input.value.trim(); input.value = ''; if (v) { save(parseTitle(v)); list.append(input); } };
  const close = () => { if (closed) return; closed = true; flush(); input.remove(); };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (input.value.trim()) { flush(); input.focus({ preventScroll: true }); reveal(input); } else close();
    }
    if (e.key === 'Escape') { input.value = ''; close(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }));
  list.append(input);
  input.focus({ preventScroll: true });
  reveal(input);
}

function menu(btn) {
  const item = (name, text, fn) => h('button', { class: 'mi', type: 'button', onclick: () => { closePopover(); fn(); } }, icon(name, 18), text);
  const r = btn.getBoundingClientRect();
  popover(r, h('div', { class: 'menu' },
    item('plus', 'Новый список', () => {
      const id = uid();
      setPref({ tab: 'list' });
      root.querySelector('.seg button').click();
      commit([{ store: 'lists', id, patch: { name: 'Новый список', color: COLORS[1 + (allLists().length * 3) % 9], order: nextOrder(allLists()) } }]);
      const el = box.querySelector(`[data-key="list:${id}"]`);
      reveal(el);
      listMenu(el.querySelector('.gh'), id, true);
    }),
    item('today', prefs.showDone ? 'Скрыть выполненные' : 'Показать выполненные', () => { setPref({ showDone: !prefs.showDone }); document.dispatchEvent(new Event('zoki:view')); })), { width: 250, label: 'Меню задач' });
}

function listMenu(btn, id, isNew) {
  const l = lists.get(id);
  const patch = (p) => commit([{ store: 'lists', id, patch: p }]);
  const name = h('input', { class: 'field', type: 'text', value: l.name, maxlength: '60', 'aria-label': 'Название списка', oninput: (e) => { if (e.target.value.trim()) patch({ name: e.target.value.trim() }); }, onkeydown: (e) => { if (e.key === 'Enter') closePopover(); } });
  const sw = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Цвет' }, COLORS.map((c, i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(c === l.color), 'aria-label': `Цвет ${i + 1}`, style: { '--c': c },
    onclick: (e) => { patch({ color: c }); sw.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); } })));
  popover(btn.getBoundingClientRect(), h('div', { class: 'form' }, name, sw,
    h('button', { class: 'btn danger', type: 'button', onclick: () => confirmBox('Удалить список?', 'Задачи не пропадут, они переедут во «Входящие».', 'Удалить', () => { const undo = removeList(id); toast('Список удалён', 'Вернуть', undo); }) }, 'Удалить список')), { width: 270, label: 'Список' });
  if (isNew) { name.focus(); name.select(); }
}
