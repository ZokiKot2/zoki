// Окно «Мысли»: заметка одного дня, текстом или от руки.
import { h, icon, iconBtn, popover, closePopover, segmented } from './ui.js';
import { anim } from './motion.js';
import { human, toStr } from './dates.js';
import { ink, INKS } from './ink.js';
import * as notes from './notes.js';
import { prefs, setPref } from './settings.js';

export function openJournal(num, btn) {
  const date = toStr(num);
  if (!notes.has(date)) return show(num, btn, notes.blank(date)); // сразу, чтобы айпад согласился открыть клавиатуру
  notes.load(date).then((n) => show(num, btn, n), () => show(num, btn, null));
}

function show(num, btn, note) {
  if (!note) return popover(null, h('div', { class: 'confirm' }, h('h3', {}, 'Заметка не открылась'), h('p', {}, 'Закрой приложение полностью и попробуй ещё раз. Запись не удалена.')), { center: true, label: 'Ошибка' });
  let mode = note.mode || prefs.noteMode || 'text', timer, dirty = false;
  const flush = () => { clearTimeout(timer); if (dirty) { dirty = false; notes.save(note); } };
  const touch = () => { dirty = true; note.mode = mode; clearTimeout(timer); timer = setTimeout(flush, 500); };

  const text = h('textarea', { class: 'thoughts', placeholder: 'Выпиши всё, что в голове…', 'aria-label': 'Мысли', oninput: () => { note.text = text.value; touch(); } });
  text.value = note.text;

  const page = ink(note.strokes, () => { touch(); undo.disabled = !page.canUndo(); });
  const pick = (b) => tools.querySelectorAll('[role=radio]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  const undo = iconBtn('undo', 'Отменить', () => { page.undo(); undo.disabled = !page.canUndo(); });
  undo.disabled = true;
  const tools = h('div', { class: 'tools', role: 'radiogroup', 'aria-label': 'Инструменты' },
    INKS.map((c, i) => h('button', { class: 'nib', type: 'button', role: 'radio', 'aria-checked': String(i === 0), 'aria-label': ['Белый', 'Оранжевый', 'Синий', 'Зелёный'][i], style: { '--c': c }, onclick: (e) => { page.setColor(i); pick(e.currentTarget); } })),
    h('button', { class: 'ib', type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': 'Ластик', onclick: (e) => { page.setEraser(); pick(e.currentTarget); } }, icon('eraser')), undo);

  const body = h('div', { class: 'jbody' });
  const paint = (animate) => {
    const next = mode === 'draw' ? page.el : text;
    body.replaceChildren(next);
    tools.classList.toggle('off', mode !== 'draw'); tools.inert = mode !== 'draw';
    if (animate) anim(next, [{ opacity: 0, translate: `${mode === 'draw' ? 24 : -24}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 320 });
  };
  const seg = segmented([['text', 'Текст'], ['draw', 'От руки']], mode, (m) => {
    if (m === mode) return;
    mode = m; setPref({ noteMode: m }); paint(true);
    if (m === 'text') text.focus({ preventScroll: true }); else text.blur();
  }, 'Режим');

  const hidden = () => { if (document.hidden) flush(); };
  document.addEventListener('visibilitychange', hidden);
  addEventListener('pagehide', flush);
  paint(false);
  popover(btn.getBoundingClientRect(), h('div', { class: 'journal' },
    h('header', {}, h('h3', {}, 'Мысли', h('small', {}, human(num))), tools, seg, h('button', { class: 'small', type: 'button', onclick: closePopover }, 'Готово')), body), {
    width: 860, label: `Мысли, ${human(num)}`, sheet: true, guard: page.recent,
    onclose() { document.removeEventListener('visibilitychange', hidden); removeEventListener('pagehide', flush); flush(); },
  });
  if (mode === 'text' && !note.text) text.focus({ preventScroll: true });
}
