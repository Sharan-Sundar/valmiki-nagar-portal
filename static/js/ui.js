// Small helpers shared by every page. All text goes into the page as text, never as markup.
import { ICONS } from './icons.js';
import { t, locale } from './i18n.js';

export const state = { session: null, content: null };

const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else if (key === 'value') node.value = value;
    else if (key === 'checked') node.checked = !!value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  add(node, kids);
  return node;
}

export function add(node, kids) {
  for (const kid of kids.flat(3)) {
    if (kid === null || kid === undefined || kid === false || kid === '') continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

export function svg(tag, attrs, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined) continue;
    if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const kid of kids.flat(3)) if (kid) node.append(kid);
  return node;
}

export function icon(name, size = 18) {
  const node = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' });
  node.innerHTML = ICONS[name] || '';  // fixed strings from icons.js
  return node;
}

export async function api(path, body) {
  const options = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  let response;
  try {
    response = await fetch('/api' + path, options);
  } catch (e) {
    throw new Error(t('The server is not answering. Is it still running?'));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(explain(data.error || 'Something went wrong.'));
    error.status = response.status;
    throw error;
  }
  return data;
}

// Server messages that name a field or a value are translated in two parts.
function explain(message) {
  let found = message.match(/^(Fill in|Too long): (.+)\.$/);
  if (found) return t(found[1] + ': {what}.', { what: t(found[2]) });
  found = message.match(/^That code is not right\. In this demo the code is (\d+)\.$/);
  if (found) return t('That code is not right. In this demo the code is {code}.', { code: found[1] });
  if (/^That (item|street|group|request|to-do|notice|record|provider) no longer exists\.$/.test(message)) return t('That item no longer exists.');
  return t(message);
}

/* ---------- navigation ---------- */
let rerender = () => {};
export function onRefresh(fn) { rerender = fn; }
export function refresh() { return rerender(); }
export function go(hash) {
  if (location.hash === hash) return rerender();
  location.hash = hash;
  return null;
}

/* ---------- messages ---------- */
export function toast(text) {
  let box = document.getElementById('toast');
  if (!box) {
    box = el('div', { id: 'toast', role: 'status' });
    document.body.append(box);
  }
  box.textContent = text;
  box.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('show'), 3500);
}

// Run an action from a button: show its problem if it fails, refresh the page if it works.
export async function act(work, done) {
  try {
    await work();
    if (done) toast(done);
    await refresh();
  } catch (error) {
    toast(error.message);
    await refresh();
  }
}

/* ---------- dialogs ---------- */
export function closeModal() {
  const open = document.getElementById('overlay');
  if (!open) return;
  open.remove();
  document.removeEventListener('keydown', escape);
  if (open.back && open.back.isConnected) open.back.focus();
}
function escape(event) { if (event.key === 'Escape') closeModal(); }

export function modal(title, ...kids) {
  closeModal();
  const box = el('div', { class: 'modal card', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'modal-head' }, el('h2', { text: title }),
      el('button', { type: 'button', class: 'iconbtn', 'aria-label': t('Close'), onclick: closeModal }, icon('x'))),
    ...kids);
  const overlay = el('div', { id: 'overlay', onmousedown: (e) => { if (e.target.id === 'overlay') closeModal(); } }, box);
  overlay.back = document.activeElement;
  document.body.append(overlay);
  document.addEventListener('keydown', escape);
  const first = box.querySelector('input:not([type=checkbox]), select, textarea');
  if (first) first.focus();
  return box;
}

// A form that sends its values and shows any problem under the fields.
export function form(submit, ...kids) {
  const problem = el('p', { class: 'problem', role: 'alert', hidden: true });
  const node = el('form', { class: 'form', novalidate: true }, ...kids, problem);
  let busy = false;
  node.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    problem.hidden = true;
    try {
      await submit();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
      problem.scrollIntoView({ block: 'nearest' });
    }
    busy = false;
  });
  return node;
}

export function confirmBox(title, text, label, work, danger = true) {
  modal(title, el('p', { text }), el('div', { class: 'actions' },
    button(label, { kind: danger ? 'danger' : 'main', onclick: async () => { closeModal(); await work(); } }),
    button(t('Cancel'), { onclick: closeModal })));
}

/* ---------- pieces ---------- */
export function button(label, options = {}) {
  const { kind, icon: name, onclick, type = 'button', small, ...rest } = options;
  return el('button', { type, class: ['btn', kind, small ? 'small' : ''].filter(Boolean).join(' '), onclick, ...rest },
    name ? icon(name, small ? 15 : 17) : null, label);
}
export function link(label, href, options = {}) {
  const { kind, icon: name, small, ...rest } = options;
  return el('a', { class: ['btn', kind, small ? 'small' : ''].filter(Boolean).join(' '), href, ...rest },
    name ? icon(name, small ? 15 : 17) : null, label);
}
export function field(label, control, hint) {
  return el('label', { class: 'field' }, el('span', { class: 'label', text: label }), control, hint ? el('span', { class: 'hint', text: hint }) : null);
}
export function input(attrs = {}) { return el('input', { class: 'input', ...attrs }); }
export function textarea(attrs = {}) { return el('textarea', { class: 'input', rows: 3, ...attrs }); }
export function select(options, value, attrs = {}) {
  const node = el('select', { class: 'input', ...attrs }, options.map(([v, label]) => el('option', { value: v }, label)));
  if (value !== undefined && value !== null) node.value = value;
  return node;
}
export function check(label, attrs = {}) {
  const box = el('input', { type: 'checkbox', ...attrs });
  const node = el('label', { class: 'check' }, box, el('span', {}, label));
  node.box = box;
  return node;
}
export function card(title, right, ...kids) {
  return el('section', { class: 'card' },
    title ? el('div', { class: 'head' }, el('h2', { text: title }), right || null) : null, ...kids);
}
export function item(title, sub, right, href) {
  const inner = [el('div', { class: 'grow' }, el('p', {}, title), sub ? el('div', { class: 'mut' }, sub) : null), right || null];
  return href ? el('a', { class: 'item link', href }, ...inner) : el('div', { class: 'item' }, ...inner);
}
export function empty(text) { return el('div', { class: 'empty', text }); }
export function tag(text, kind) { return el('span', { class: 'tag' + (kind ? ' ' + kind : ''), text }); }
export function chips(options, selected, pick) {
  return el('div', { class: 'chips', role: 'group' }, options.map(([value, label]) =>
    el('button', { type: 'button', class: 'chip', 'aria-pressed': String(value === selected), onclick: () => pick(value) }, label)));
}

/* ---------- names, places, times ---------- */
export function streetName(id) {
  const street = (state.session?.streets || []).find((s) => s.id === id);
  return street ? street.name : '';
}
export function groupName(id) {
  const group = (state.session?.groups || []).find((g) => g.id === id);
  return group ? t(group.name) : '';
}
export function category(id) { return state.content.categories.find((c) => c.id === id) || { id, name: id, contact: 'gcc' }; }
export const STATUS = { reported: 'Reported', checked: 'Checked', sent: 'Sent to authority', fixed: 'Fixed', closed: 'Closed' };
export function statusTag(status) { return tag(t(STATUS[status]), status === 'reported' || status === 'sent' ? 'new' : status === 'fixed' ? 'ok' : ''); }
export function placeOf(issue) { return issue.scope === 'area' ? t('Area-wide') : streetName(issue.street); }

export function ago(seconds) {
  const gap = Math.max(0, Date.now() / 1000 - seconds);
  if (gap < 90) return t('just now');
  if (gap < 3600) return t('{n} min ago', { n: Math.round(gap / 60) });
  if (gap < 86400) {
    const n = Math.round(gap / 3600);
    return n === 1 ? t('1 hour ago') : t('{n} hours ago', { n });
  }
  const n = Math.round(gap / 86400);
  return n === 1 ? t('1 day ago') : t('{n} days ago', { n });
}
export function dayTime(seconds) {
  return new Date(seconds * 1000).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
export function dayOnly(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
}
export function clock(value) {
  if (!value) return '';
  const [h, m] = value.split(':').map(Number);
  return new Date(2026, 0, 1, h, m).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
}
export function phone(value) { return value && value.length === 10 ? value.slice(0, 5) + ' ' + value.slice(5) : value || ''; }
// a member's home in words; empty when they have not given it
export function homeText(person) {
  if (person.home_kind === 'flat') return person.door ? t('{apartment}, flat {door}', { apartment: person.apartment, door: person.door }) : person.apartment;
  if (person.home_kind === 'house') return person.door ? t('Independent house, door {door}', { door: person.door }) : t('Independent house');
  return '';
}
