// Issues: a list on the left and the chosen report on the right, plus the "report a problem" flow.
import { state, el, api, icon, button, link, card, empty, tag, chips, statusTag, STATUS, category, placeOf, streetName, groupName, ago, dayTime,
  modal, closeModal, form, field, input, textarea, select, refresh, go, toast, phone } from '../ui.js';
import { t } from '../i18n.js';
import { miniMap, pickPlace } from '../basemap.js';

const STEPS = ['reported', 'checked', 'sent', 'fixed', 'closed'];

export default async function issues(args) {
  if (args[0] === 'report') return report(args[1]);
  const data = await api('/issues');
  const wanted = args[1];
  let filter = args[0];
  if (filter === 'id') {
    const found = data.issues.find((i) => i.id === wanted);
    filter = found ? (found.status === 'closed' ? 'closed' : found.scope) : 'local';
  }
  const tests = {
    triage: (i) => i.triage,
    local: (i) => i.scope === 'local' && i.status !== 'closed',
    area: (i) => i.scope === 'area' && i.status !== 'closed',
    closed: (i) => i.status === 'closed',
  };
  if (!tests[filter] || (filter === 'triage' && !data.volunteer)) filter = data.volunteer && data.issues.some(tests.triage) ? 'triage' : 'local';
  const rows = data.issues.filter(tests[filter]);
  const selected = data.issues.some((i) => i.id === wanted) ? wanted : rows[0]?.id;
  args[0] = filter;  // lets the sidebar mark the same list

  const options = [];
  if (data.volunteer) options.push(['triage', t('To triage') + ' ' + data.issues.filter(tests.triage).length]);
  options.push(['local', t('Local')], ['area', t('Area-wide')], ['closed', t('Closed')]);

  const list = el('div', { class: 'list', 'data-scroll': true },
    el('div', { class: 'list-tools' }, chips(options, filter, (value) => go('#/issues/' + value))),
    rows.length ? rows.map((i) => el('a', { class: 'row-item', href: '#/issues/' + filter + '/' + i.id, 'aria-current': i.id === selected ? 'true' : false },
      el('div', { class: 'between' }, el('b', { text: i.title }), el('span', { class: 'mut', text: ago(i.created) })),
      el('div', { class: 'mut', text: placeOf(i) + ' · ' + t(category(i.category).name) }),
      el('div', { class: 'tags' }, statusTag(i.status), i.mine ? tag(t('Yours')) : null)))
      : empty(filter === 'triage' ? t('Nothing waiting for you') : t('No reports here.')));

  const detail = el('div', { class: 'detail', 'data-scroll': true }, selected ? await issueDetail(selected) : empty(t('Choose a report to see it.')));
  return { title: t('Issues'), flush: true, body: el('div', { class: 'split' }, list, detail) };
}

function info(label, main, sub) {
  return el('div', { class: 'card pad' }, el('div', { class: 'mut', text: label }), el('b', {}, main), sub ? el('div', { class: 'mut' }, sub) : null);
}
function who(by) {
  if (!by) return t('Former member');
  if (by === 'auto') return t('Automatically');
  if (by.reporter) return t('the reporter');
  return by.name || t('Member {n}', { n: by.number });
}
function eventLine(e) {
  const name = who(e.by);
  const lines = {
    reported: t('Reported'),
    taken: t('{name} took this up', { name }),
    checked: t('Checked by {name}', { name }),
    sent: t('Sent to authority by {name}', { name }),
    fixed: t('Marked as fixed by {name}', { name }),
    closed: e.by === 'auto' ? t('Closed automatically after 7 days') : t('Closed'),
    released: t('Handed back; waiting to be picked up'),
    reopened: t('Reopened by {name}', { name }),
    note: t('Note from {name}', { name }),
  };
  return el('li', {}, el('span', { class: 'mut', text: dayTime(e.at) }), el('div', {}, el('span', { text: lines[e.what] || e.what }), e.text ? el('p', { class: 'quote', text: e.text }) : null));
}

async function issueDetail(id) {
  let i;
  try {
    i = await api('/issues/' + id);
  } catch (error) {
    return empty(error.message);
  }
  const kind = category(i.category);
  const contact = state.content.contacts[kind.contact];
  const reached = STEPS.indexOf(i.status);

  const run = async (action, values, done) => {
    await api('/issues/' + id + '/action', { action, ...values });
    closeModal();
    toast(done);
    await refresh();
  };
  const direct = (action, done) => () => run(action, {}, done).catch((error) => { toast(error.message); refresh(); });
  const ask = (title, action, done, { ref, label, required }) => () => {
    const reference = input({ maxlength: 40 });
    const note = textarea({ maxlength: 500 });
    modal(title, form(async () => {
      if (required && !note.value.trim()) throw new Error(t('Write a few words first.'));
      await run(action, { text: note.value, ref: reference.value }, done);
    }, ref ? field(t('Complaint number (optional)'), reference) : null, field(label, note),
    el('div', { class: 'actions' }, button(title, { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }))));
  };

  const actions = [];
  if (i.can.take) actions.push(button(t('Take this up'), { onclick: direct('take', t('It is yours now')) }));
  if (i.can.check) actions.push(button(t('Mark as checked'), { onclick: direct('check', t('Marked as checked')) }));
  const later = !i.can.take;  // an unclaimed report offers the first steps only
  if (i.can.send && later) actions.push(button(t('Sent to authority'), { onclick: ask(t('Sent to authority'), 'send', t('Saved'), { ref: true, label: t('Note (optional)') }) }));
  if (i.can.fix && later) actions.push(button(t('Mark as fixed'), { onclick: ask(t('Mark as fixed'), 'fix', t('Marked as fixed'), { label: t('Note (optional)') }) }));
  if (i.can.object) actions.push(button(t('Still not fixed'), { onclick: ask(t('Still not fixed'), 'object', t('Reopened'), { label: t('What is still wrong?'), required: true }) }));
  if (i.can.note) actions.push(button(t('Add a note'), { onclick: ask(t('Add a note'), 'note', t('Note added'), { label: t('Note'), required: true }) }));
  if (i.can.release) actions.push(button(t('Hand back'), { kind: 'plain', onclick: direct('release', t('Handed back')) }));
  if (i.can.take || i.can.check || i.can.send || i.can.fix || i.can.object) actions[0]?.classList.add('main');

  const cards = [];
  if (i.reporter) {
    cards.push(info(t('Reported by'), i.reporter.name || t('Former member'),
      i.reporter.phone ? el('a', { href: 'tel:' + i.reporter.phone }, phone(i.reporter.phone)) : i.phone_after_take ? t('Phone shows when you take this up') : null));
  }
  cards.push(info(t('Handled by'), i.handler || t('Nobody yet'), i.ref ? t('Complaint number: {ref}', { ref: i.ref }) : null));
  cards.push(info(t('Who to contact'), t(contact.name), contact.numbers === 'To be added' ? t('To be added') : t(contact.numbers) + (contact.note ? ' · ' + t(contact.note) : '')));

  let place = null;
  if (i.at) {
    place = card(t('Place'), el('span', { class: 'mut', text: 'Map © OpenStreetMap contributors' }),
      el('div', { class: 'inset' }, await miniMap(i.at, { height: 150 })));
  }

  return [
    el('div', {}, el('div', { class: 'mut', text: t(kind.name) + ' · ' + (i.scope === 'area' ? t('Area-wide') : t('Local')) }),
      el('h2', { class: 'detail-title', text: i.title }),
      el('div', { class: 'mut', text: placeOf(i) + ' · ' + t('reported {when}', { when: dayTime(i.created) }) }),
      kind.private ? el('div', { class: 'private' }, icon('lock', 14), t('Seen only by the reporter, volunteers and admins.')) : null),
    el('ol', { class: 'steps' }, STEPS.map((step, n) => el('li', { class: n < reached ? 'done' : n === reached ? 'now' : '', 'aria-current': n === reached ? 'step' : false }, t(STATUS[step])))),
    i.status === 'fixed' ? el('div', { class: 'notice-line', text: t('Marked as fixed. It closes on {date} unless the reporter says it is not fixed.', { date: dayTime(i.fixed_at + 7 * 86400) }) }) : null,
    actions.length ? el('div', { class: 'actions' }, actions) : null,
    el('div', { class: 'card pad body-text', text: i.text }),
    el('div', { class: 'info-grid' }, cards),
    place,
    card(t('What has happened'), null, el('ol', { class: 'history' }, i.events.map(eventLine))),
  ];
}

/* ---------- report a problem ---------- */
const draft = { open: null, scope: 'local', street: '', title: '', text: '', at: null, owner: '' };
function resetDraft() { Object.assign(draft, { open: null, scope: 'local', street: '', title: '', text: '', at: null }); }

async function report(chosen) {
  const me = state.session.me;
  if (draft.owner !== me.id) { resetDraft(); draft.owner = me.id; }
  const kind = state.content.categories.find((c) => c.id === chosen);
  const picker = card(t('What is it about?'), null, el('div', { class: 'inset' },
    chips(state.content.categories.map((c) => [c.id, t(c.name)]), chosen, (id) => go('#/issues/report/' + id))));
  const parts = [el('a', { class: 'back', href: '#/issues' }, icon('arrow-left', 16), t('Back to issues')), picker];

  if (kind) {
    const contact = state.content.contacts[kind.contact];
    const numbers = (c) => el('div', { class: 'urgent-line' }, el('span', { text: t(c.name) }), el('b', { text: t(c.numbers) }));
    parts.push(card(t('How to get this fixed'), el('span', { class: 'mut', text: t('Draft guidance, to be checked by volunteers') }),
      kind.urgent ? el('div', { class: 'urgent-box' }, el('b', {}, icon('triangle-alert', 16), t('Emergency numbers')), numbers(contact)) : null,
      el('ol', { class: 'guide' }, kind.guide.map((step, n) => el('li', {}, el('span', { class: 'no', text: n + 1 }),
        el('div', {}, el('p', { text: t(step.title) }), step.text ? el('div', { class: 'mut', text: t(step.text) }) : null))))));
    if (draft.open !== kind.id) {
      parts.push(el('div', { class: 'card pad report-banner' }, el('p', { text: t('Still not fixed? Log it, and a volunteer will follow up.') }),
        button(t('Log it with us'), { kind: 'main', onclick: () => { draft.open = kind.id; refresh(); } })));
    } else {
      parts.push(card(t('Log it with us'), null, el('div', { class: 'inset' }, logForm(kind))));
    }
  }
  return { title: t('Report a problem'), body: el('div', { class: 'narrow' }, parts),
    ready: () => { if (draft.open === chosen) document.querySelector('[name=title]')?.focus(); } };
}

function logForm(kind) {
  const me = state.session.me;
  const group = { wildlife: 'nature', beach: 'beach' }[kind.id];
  const keep = (key) => (e) => { draft[key] = e.target.value; };
  const title = input({ name: 'title', maxlength: 80, value: draft.title, oninput: keep('title') });
  const text = textarea({ name: 'text', maxlength: 800, value: draft.text, oninput: keep('text') });
  const street = select(state.session.streets.map((s) => [s.id, s.name]), draft.street || me.street, { onchange: keep('street') });
  const streetField = field(t('Street'), street);
  streetField.hidden = draft.scope !== 'local';
  const scope = el('div', { class: 'chips', role: 'group', 'aria-label': t('Where is it?') }, [['local', t('On one street')], ['area', t('Across the area')]].map(([value, label]) =>
    el('button', { type: 'button', class: 'chip', 'data-scope': value, 'aria-pressed': String(draft.scope === value), onclick: (e) => {
      draft.scope = value;
      streetField.hidden = value !== 'local';
      [...e.target.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === value)));
    } }, label)));
  const placeText = el('span', { class: 'mut', text: draft.at ? t('Marked on the map') : t('Not marked') });
  const mark = button(t('Mark on the map'), { icon: 'map-pin', onclick: async () => {
    draft.at = await pickPlace(draft.at);
    placeText.textContent = draft.at ? t('Marked on the map') : t('Not marked');
  } });
  return form(async () => {
    const made = await api('/issues', { category: kind.id, scope: draft.scope, street: draft.scope === 'local' ? street.value : '', title: title.value, text: text.value, at: draft.at });
    resetDraft();
    toast(t('Reported. You can follow it here.'));
    go('#/issues/id/' + made.id);
  },
  el('div', { class: 'field' }, el('span', { class: 'label', text: t('Where is it?') }), scope),
  streetField, field(t('Short title'), title), field(t('What happened'), text),
  el('div', { class: 'field' }, el('span', { class: 'label', text: t('Place (optional)') }), el('div', { class: 'row' }, mark, placeText)),
  kind.private ? el('div', { class: 'private' }, icon('lock', 14), t('Only you, volunteers and admins can see this report.')) : null,
  group ? el('p', { class: 'mut', text: t('The {group} volunteer picks this up.', { group: groupName(group) }) }) : null,
  el('p', { class: 'mut', text: t('The volunteer who takes this up can see your phone number, to follow up.') }),
  el('div', { class: 'actions' }, button(t('Send report'), { kind: 'main', type: 'submit' }),
    link(t('Cancel'), '#/issues')));
}
