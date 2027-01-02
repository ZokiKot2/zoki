// Окно «Главное на день»: после чего день уже можно считать удавшимся.
import { h, icon, popover, closePopover, toast } from './ui.js';
import { anim, SPRING } from './motion.js';
import { human, toStr, todayNum } from './dates.js';
import * as days from './days.js';
import * as cal from './calendar.js';

export function toggleDay(num) {
  const date = toStr(num), done = !days.of(date).done;
  if (done && num > todayNum()) return toast('Этот день ещё впереди');
  days.set(date, { done });
  if (!done) return;
  const top = cal.column(num)?.top.querySelector('b');
  if (top) anim(top, [{ scale: 0.6 }, { scale: 1 }], { duration: 700, easing: SPRING });
  toast('День удался. Всё остальное сегодня — бонус', '', null, 3500);
}
export function openGoal(num, from) {
  const date = toStr(num), d = days.of(date);
  const input = h('input', { class: 'field', type: 'text', maxlength: '120', autocomplete: 'off', placeholder: 'Например: сдать монтаж', 'aria-label': 'Главное на день', value: d.goal, oninput: () => days.set(date, { goal: input.value.trim() }) });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); closePopover(); } });
  popover(from.getBoundingClientRect(), h('div', { class: 'form' }, h('div', {}, h('h3', {}, 'Главное на день'), h('p', { class: 'hint' }, human(num))), input,
    h('p', { class: 'hint' }, 'Одно дело, после которого день уже удался. Остальное — бонус.'),
    num <= todayNum() && h('button', { class: `btn winb${d.done ? ' on' : ''}`, type: 'button', onclick: () => { closePopover(); toggleDay(num); } }, icon('check', 19), d.done ? 'Снять отметку' : 'День удался')), { width: 320, label: 'Главное на день' });
  if (!d.goal && !d.done) input.focus({ preventScroll: true }); // сразу, чтобы айпад согласился открыть клавиатуру
}
