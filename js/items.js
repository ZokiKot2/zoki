// Внешний вид одной задачи: строка в панели, строка дня или плашка в сетке.
import { h } from './ui.js';
import { hm } from './dates.js';
import { listOf } from './store.js';

const PRIO = ['', 'p1', 'p2', 'p3'];
export function createItem(item) {
  const el = h('div', { class: item.kind === 'block' ? 'item block' : 'item chip', role: 'button', tabindex: '0', data: { id: item.id } },
    h('button', { class: 'check', type: 'button', role: 'checkbox', tabindex: '-1' }),
    h('div', { class: 'body' }, h('span', { class: 't' }), item.kind === 'block' && h('span', { class: 'time' })));
  if (item.kind === 'block') el.append(h('i', { class: 'grip top', data: { handle: 'start' } }), h('i', { class: 'grip bottom', data: { handle: 'end' } }));
  return el;
}
export function updateItem(el, item) {
  el.style.setProperty('--c', listOf(item).color);
  const t = el.querySelector('.t'), title = item.title || 'Новая задача';
  if (t.textContent !== title) t.textContent = title;
  el.classList.toggle('done', item.done);
  const c = el.querySelector('.check');
  c.className = `check ${PRIO[item.prio]}`;
  c.setAttribute('aria-checked', String(item.done));
  c.setAttribute('aria-label', `Выполнено: ${title}`);
  el.classList.toggle('bell', !!item.remind && !item.done);
  if (item.kind === 'block') el.querySelector('.time').textContent = `${hm(item.start)} – ${hm(item.end)}`;
}
