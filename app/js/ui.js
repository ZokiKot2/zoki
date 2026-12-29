import { anim, SPRING } from './motion.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'data') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

const PATHS = {
  rail: '<rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M9 4.5v15"/>',
  panel: '<rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M15 4.5v15"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>',
  chev: '<path d="m8 10 4 4 4-4"/>',
  left: '<path d="m14.5 6-6 6 6 6"/>',
  right: '<path d="m9.5 6 6 6-6 6"/>',
  note: '<rect x="5" y="3.5" width="14" height="17" rx="3.5"/><path d="M9 9h6M9 13h4"/>',
  eraser: '<path d="m8.500 19.500-4-4a2 2 0 0 1 0-2.800l8.200-8.200a2 2 0 0 1 2.800 0l4 4a2 2 0 0 1 0 2.800l-8.200 8.200zM8 9.300l6.700 6.700M8.500 19.500H20"/>',
  undo: '<path d="M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-4"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12h8.4L17 7"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.500 5.500a2 2 0 0 0-2-1h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 1 2"/>',
  today: '<rect x="3.500" y="5" width="17" height="15" rx="3.500"/><path d="M8 3v4M16 3v4M12 10.500v6M9 13.500h6"/>',
};
export function icon(name, size = 22) {
  const t = document.createElement('template');
  t.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return t.content.firstChild;
}
export const iconBtn = (name, label, onclick, cls = 'ib') => h('button', { class: cls, type: 'button', 'aria-label': label, onclick }, icon(name));

export function segmented(options, value, onpick, label) {
  const thumb = h('i', { class: 'thumb' });
  const el = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, style: { '--n': options.length } }, thumb);
  const set = (v) => {
    const i = options.findIndex((o) => o[0] === v);
    el.style.setProperty('--at', i);
    el.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-checked', String(i === j)));
  };
  for (const [v, name] of options) el.append(h('button', { type: 'button', role: 'radio', onclick: () => { set(v); onpick(v); } }, name));
  set(value);
  return el;
}

/* Всплывающее окно, которое вырастает из того места, куда нажали */
let current = null;
export const popoverOpen = () => !!current;
export const closePopover = () => current?.close();

export function popover(anchor, body, { onclose, width = 320, label = '', center = false, sheet = false, guard = null } = {}) {
  closePopover();
  const card = h('div', { class: 'pop', role: 'dialog', 'aria-label': label, style: { width: `${width}px` } }, body);
  const veil = h('div', { class: center || sheet ? 'veil dim' : 'veil' }, card);
  const back = document.activeElement;
  document.body.append(veil);

  const place = () => {
    // visualViewport уменьшается, когда выезжает клавиатура айпада: окно остаётся над ней
    const vv = window.visualViewport, m = 10;
    const W = vv?.width ?? innerWidth, H = vv?.height ?? innerHeight, top = vv?.offsetTop ?? 0;
    card.style.maxHeight = `${H - 2 * m - 24}px`;
    if (sheet) card.style.height = `${Math.min(900, H - 2 * m - 24)}px`;
    const w = card.offsetWidth, hh = card.offsetHeight;
    let x, y, ox, oy;
    if (sheet) { // большое окно вырастает из значка дня
      x = (W - w) / 2; y = Math.max(m + 24, (H - hh) / 2);
      ox = `${anchor.left + anchor.width / 2 - x}px`; oy = `${anchor.top + anchor.height / 2 - y}px`;
    } else if (center) { x = (W - w) / 2; y = Math.max(m + 24, (H - hh) / 2.3); ox = '50%'; oy = '40%'; }
    else {
      const r = anchor;
      if (r.bottom < 110 || r.width > W * 0.5) { x = r.left + r.width / 2 - w / 2; y = r.bottom + 8; }
      else { x = r.right + 10; if (x + w > W - m) x = r.left - w - 10; y = r.top - 16; }
      x = Math.min(Math.max(m, x), W - w - m);
      y = Math.min(Math.max(m + 24, y), Math.max(m + 24, H - hh - m));
      ox = `${Math.min(w, Math.max(0, r.left + r.width / 2 - x))}px`;
      oy = `${Math.min(hh, Math.max(0, r.top + r.height / 2 - y))}px`;
    }
    card.style.left = `${x}px`; card.style.top = `${y + top}px`;
    card.style.transformOrigin = `${ox} ${oy}`;
  };
  place();
  anim(card, [{ opacity: 0, scale: sheet ? 0.15 : 0.6 }, { opacity: 1, scale: 1 }], sheet ? { duration: 420 } : { duration: 460, easing: SPRING });
  if (center || sheet) anim(veil, [{ backgroundColor: 'rgb(0 0 0 / 0)' }, {}], { duration: 250 });

  const me = {
    card, place,
    close() {
      if (current !== me) return;
      current = null;
      window.visualViewport?.removeEventListener('resize', place);
      removeEventListener('keydown', onkey);
      if (card.contains(document.activeElement)) document.activeElement.blur();
      veil.style.pointerEvents = 'none';
      anim(card, [{ opacity: 1, scale: 1 }, { opacity: 0, scale: sheet ? 0.2 : 0.85 }], { duration: sheet ? 280 : 180, fill: 'forwards' }).onfinish = () => veil.remove();
      if (center || sheet) anim(veil, [{}, { backgroundColor: 'rgb(0 0 0 / 0)' }], { duration: 180, fill: 'forwards' });
      onclose?.();
      if (back?.isConnected && back !== document.body) back.focus?.({ preventScroll: true });
    },
  };
  const onkey = (e) => { if (e.key === 'Escape') { e.preventDefault(); me.close(); } };
  veil.addEventListener('click', (e) => { if (e.target === veil && !guard?.()) me.close(); }); // guard: ладонь мимо листа окно не закроет
  window.visualViewport?.addEventListener('resize', place);
  addEventListener('keydown', onkey);
  current = me;
  return me;
}

export function confirmBox(title, text, action, onyes) {
  popover(null, h('div', { class: 'confirm' }, h('h3', {}, title), h('p', {}, text),
    h('div', { class: 'row2' },
      h('button', { class: 'btn', type: 'button', onclick: closePopover }, 'Отмена'),
      h('button', { class: 'btn danger', type: 'button', onclick: () => { closePopover(); onyes(); } }, action))), { center: true, label: title });
}

let toastEl, toastTimer;
export function toast(text, action, fn, ms = 5000) {
  clearTimeout(toastTimer);
  toastEl?.remove();
  const el = toastEl = h('div', { class: 'toast', role: 'status' }, h('span', {}, text),
    action && h('button', { type: 'button', onclick: () => { hide(); fn(); } }, action));
  const hide = () => {
    clearTimeout(toastTimer);
    anim(el, [{ opacity: 1, translate: '-50% 0' }, { opacity: 0, translate: '-50% 16px' }], { duration: 200, fill: 'forwards' }).onfinish = () => el.remove();
  };
  document.body.append(el);
  anim(el, [{ opacity: 0, translate: '-50% 30px', scale: 0.94 }, { opacity: 1, translate: '-50% 0', scale: 1 }], { duration: 480, easing: SPRING });
  if (ms) toastTimer = setTimeout(hide, ms);
}
