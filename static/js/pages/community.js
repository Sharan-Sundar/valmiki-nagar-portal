// Community: Board (notices and events), Groups, Services and Records.
import { state, el, api, icon, button, link, card, item, empty, tag, chips, streetName, groupName, ago, dayOnly, clock, phone,
  modal, closeModal, form, field, input, textarea, select, check, confirmBox, act, refresh, go, toast } from '../ui.js';
import { t } from '../i18n.js';
import { pickPlace } from '../basemap.js';

export function postAudience(p) {
  return p.scope === 'area' ? t('Whole area') : p.scope === 'street' ? streetName(p.target) : groupName(p.target);
}
export function postWhen(p) {
  if (!p.date) return '';
  return dayOnly(p.date) + (p.time ? ', ' + clock(p.time) : '');
}
const RECORDS = { meeting: 'Meeting', decision: 'Decision', action: 'Action', initiative: 'Initiative' };
function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function postDialog(audiences) {
  const label = (scope, target) => scope === 'area' ? t('Whole area') : scope === 'street' ? streetName(target) : groupName(target);
  const kind = select([['notice', t('Notice')], ['event', t('Event')]], 'notice', { name: 'kind' });
  const audience = select(audiences.map(([scope, target]) => [scope + ':' + target, label(scope, target)]), null, { name: 'audience' });
  const title = input({ name: 'title', maxlength: 90 });
  const text = textarea({ name: 'text', maxlength: 800 });
  const date = input({ type: 'date', name: 'date', min: today() });
  const time = input({ type: 'time', name: 'time' });
  const dateLabel = el('span', { class: 'label' });
  let at = null;
  const placeText = el('span', { class: 'mut', text: t('Not marked') });
  const place = el('div', { class: 'field' }, el('span', { class: 'label', text: t('Place (optional)') }), el('div', { class: 'row' },
    button(t('Mark on the map'), { icon: 'map-pin', onclick: async () => { at = await pickPlace(at); placeText.textContent = at ? t('Marked on the map') : t('Not marked'); } }), placeText));
  const sync = () => {
    dateLabel.textContent = kind.value === 'event' ? t('Date') : t('Date (optional)');
    place.hidden = kind.value !== 'event';
  };
  kind.addEventListener('change', sync);
  sync();
  modal(t('Post a notice'), form(async () => {
    const [scope, target] = audience.value.split(':');
    await api('/posts', { kind: kind.value, scope, target, title: title.value, text: text.value, date: date.value, time: time.value, at: kind.value === 'event' ? at : null });
    closeModal();
    toast(t('Posted'));
    go('#/community/board');
  },
  el('div', { class: 'two' }, field(t('Type'), kind), field(t('Who is it for?'), audience)),
  field(t('Title'), title), field(t('Details'), text),
  el('div', { class: 'two' }, el('label', { class: 'field' }, dateLabel, date), field(t('Time (optional)'), time)),
  place,
  el('div', { class: 'actions' }, button(t('Post'), { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }))));
}

export function recordDialog() {
  const kind = select(Object.entries(RECORDS).map(([v, label]) => [v, t(label)]), 'meeting', { name: 'kind' });
  const title = input({ name: 'title', maxlength: 90 });
  const date = input({ type: 'date', name: 'date', value: today() });
  const text = textarea({ name: 'text', maxlength: 2000, rows: 5 });
  modal(t('Add a record'), form(async () => {
    await api('/records', { kind: kind.value, title: title.value, date: date.value, text: text.value });
    closeModal();
    toast(t('Record added'));
    go('#/community/records');
  },
  el('div', { class: 'two' }, field(t('Type'), kind), field(t('Date'), date)), field(t('Title'), title), field(t('Details'), text),
  el('div', { class: 'actions' }, button(t('Save'), { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }))));
}

let boardFilter = 'all';

function board(data) {
  const posts = data.posts.filter((p) => boardFilter === 'all' || p.kind === boardFilter);
  const share = (p) => {
    const text = [p.title, [postAudience(p), postWhen(p)].filter(Boolean).join(' · '), p.text, '— Valmiki Nagar Residents'].filter(Boolean).join('\n');
    return el('a', { class: 'btn small', href: 'https://wa.me/?text=' + encodeURIComponent(text), target: '_blank', rel: 'noopener noreferrer' }, icon('share-2', 15), t('Share'));
  };
  return [
    el('div', { class: 'between' },
      chips([['all', t('All')], ['notice', t('Notices')], ['event', t('Events')]], boardFilter, (v) => { boardFilter = v; refresh(); }),
      data.can.post.length ? button(t('Post a notice'), { kind: 'main', icon: 'plus', onclick: () => postDialog(data.can.post) }) : null),
    posts.length ? posts.map((p) => el('article', { class: 'card pad post' },
      el('div', { class: 'tags' }, tag(p.kind === 'event' ? t('Event') : t('Notice'), p.kind === 'event' ? 'new' : ''), tag(postAudience(p))),
      el('h2', { text: p.title }),
      p.date ? el('p', { class: 'when' }, icon('calendar', 15), postWhen(p)) : null,
      p.text ? el('p', { text: p.text }) : null,
      el('div', { class: 'between' }, el('span', { class: 'mut', text: (p.by ? t('Posted by {name}', { name: p.by }) + ' · ' : '') + ago(p.created) }),
        el('div', { class: 'row' }, p.at ? link(t('See on the map'), '#/map/' + p.id, { small: true, icon: 'map-pin' }) : null, share(p),
          p.can_delete ? button(t('Remove'), { small: true, kind: 'plain', onclick: () => confirmBox(t('Remove this post?'), p.title, t('Remove'),
            () => act(() => api('/posts/' + p.id + '/delete', {}), t('Removed'))) }) : null))))
      : el('div', { class: 'card' }, empty(t('Nothing posted yet.'))),
  ];
}

function groups(data) {
  const join = (g) => {
    const agree = check(t('The group volunteer will see my name and phone number.'));
    modal(t('Join {group}', { group: t(g.name) }), form(async () => {
      await api('/groups/' + g.id + '/join', { consent: agree.box.checked });
      closeModal();
      toast(t('Sent to the group volunteer'));
      await refresh();
    }, agree, el('div', { class: 'actions' }, button(t('Ask to join'), { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }))));
  };
  const answer = (r, approve) => act(() => api('/requests/' + r.id, { approve }), approve ? t('Added to the group') : t('Declined'));
  const addGroup = () => {
    const name = input({ maxlength: 40 }), about = textarea({ maxlength: 200 });
    modal(t('Add a group'), form(async () => {
      await api('/groups', { name: name.value, about: about.value });
      closeModal();
      toast(t('Group added'));
      await refresh();
    }, field(t('Group name'), name), field(t('What it does'), about),
    el('div', { class: 'actions' }, button(t('Save'), { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }))));
  };
  return [
    el('div', { class: 'between' }, el('p', { class: 'mut', text: t('A group volunteer approves each request.') }),
      data.can.admin ? button(t('Add a group'), { icon: 'plus', onclick: addGroup }) : null),
    el('div', { class: 'grid2' }, data.groups.map((g) => el('section', { class: 'card group', 'data-group': g.id },
      el('div', { class: 'pad' },
        el('div', { class: 'between' }, el('h2', { text: t(g.name) }), el('span', { class: 'mut', text: g.members === 1 ? t('1 member') : t('{n} members', { n: g.members }) })),
        g.about ? el('p', { text: t(g.about) }) : null,
        el('div', { class: 'mut' }, g.volunteers.length
          ? [t('Volunteer') + ': ', g.volunteers.map((v) => v.name + (v.phone ? ' · ' + phone(v.phone) : '')).join(', ')]
          : t('No volunteer yet')),
        el('div', { class: 'row' },
          g.joined ? [tag(t('Joined'), 'ok'), button(t('Leave'), { small: true, onclick: () => confirmBox(t('Leave this group?'), t(g.name), t('Leave'), () => act(() => api('/groups/' + g.id + '/leave', {}), t('You left the group'))) })]
            : g.waiting ? [tag(t('Waiting for approval'), 'new'), button(t('Withdraw'), { small: true, onclick: () => act(() => api('/groups/' + g.id + '/leave', {}), t('Request withdrawn')) })]
              : button(t('Ask to join'), { small: true, onclick: () => join(g) }))),
      g.requests.length ? [el('div', { class: 'head sub-head' }, el('h3', { text: t('Join requests') }), el('span', { class: 'badge', text: g.requests.length })),
        g.requests.map((r) => item(r.name, phone(r.phone) + ' · ' + ago(r.created), el('div', { class: 'row' },
          button(t('Approve'), { small: true, kind: 'main', onclick: () => answer(r, true) }), button(t('Decline'), { small: true, onclick: () => answer(r, false) }))))] : null))),
  ];
}

function services(data) {
  const suggest = () => {
    const trade = input({ maxlength: 40, name: 'trade', placeholder: t('For example: Plumber') }), name = input({ maxlength: 60, name: 'name' });
    const number = input({ maxlength: 15, name: 'phone', inputmode: 'numeric' }), note = input({ maxlength: 160, name: 'note' });
    modal(t('Suggest a service provider'), form(async () => {
      await api('/providers', { trade: trade.value, name: name.value, phone: number.value, note: note.value });
      closeModal();
      toast(t('Sent. A volunteer will check that they agree.'));
      await refresh();
    }, el('div', { class: 'two' }, field(t('Type of work'), trade), field(t('Name'), name)), el('div', { class: 'two' }, field(t('Phone'), number), field(t('Note (optional)'), note)),
    el('p', { class: 'mut', text: t('A volunteer checks that they agree before they are listed.') }),
    el('div', { class: 'actions' }, button(t('Send'), { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }))));
  };
  const step = (p, action, done) => act(() => api('/providers/' + p.id, { action }), done);
  return [
    el('div', { class: 'between' }, el('p', { class: 'mut', text: t('Suggested by residents. A volunteer checks that each one agrees to be listed. No ratings.') }),
      button(t('Suggest a provider'), { kind: 'main', icon: 'plus', onclick: suggest })),
    el('section', { class: 'card' }, data.providers.length ? el('table', {},
      el('thead', {}, el('tr', {}, [t('Type of work'), t('Name'), t('Phone'), t('Neighbours'), ''].map((h) => el('th', { text: h })))),
      el('tbody', {}, data.providers.map((p) => el('tr', { 'data-provider': p.id },
        el('td', {}, el('b', { text: t(p.trade) })),
        el('td', {}, p.name, p.note ? el('div', { class: 'mut', text: p.note }) : null),
        el('td', {}, el('a', { href: 'tel:' + p.phone }, phone(p.phone))),
        el('td', {}, p.status === 'waiting' ? tag(t('Waiting for a check'), 'new') : p.count === 1 ? t('Recommended by 1 neighbour') : p.count ? t('Recommended by {n} neighbours', { n: p.count }) : ''),
        el('td', { class: 'right' }, el('div', { class: 'row end' },
          p.status === 'listed' ? button(p.mine ? t('You recommend this') : t('Recommend'), { small: true, icon: p.mine ? 'check' : 'thumbs-up', 'aria-pressed': String(p.mine), onclick: () => step(p, 'recommend', t('Saved')) }) : null,
          p.status === 'waiting' && data.can.confirm ? button(t('They agree: list them'), { small: true, kind: 'main', onclick: () => step(p, 'confirm', t('Listed')) }) : null,
          data.can.confirm ? button(t('Remove'), { small: true, kind: 'plain', onclick: () => confirmBox(t('Remove this provider?'), p.name, t('Remove'), () => step(p, 'remove', t('Removed'))) }) : null))))))
      : empty(t('No providers listed yet.'))),
  ];
}

function records(data) {
  return [
    el('div', { class: 'between' }, el('p', { class: 'mut', text: t('Past meetings, decisions, actions and initiatives.') }),
      data.can.admin ? button(t('Add a record'), { kind: 'main', icon: 'plus', onclick: recordDialog }) : null),
    data.records.length ? el('section', { class: 'card' }, data.records.map((r) => el('details', { class: 'record' },
      el('summary', {}, el('span', { class: 'mut date', text: dayOnly(r.date) }), tag(t(RECORDS[r.kind])), el('b', { text: r.title })),
      el('div', { class: 'record-body' }, el('p', { text: r.text }),
        data.can.admin ? button(t('Remove'), { small: true, kind: 'plain', onclick: () => confirmBox(t('Remove this record?'), r.title, t('Remove'), () => act(() => api('/records/' + r.id + '/delete', {}), t('Removed'))) }) : null))))
      : el('div', { class: 'card' }, empty(t('No records yet.'))),
  ];
}

const TABS = { board: ['Board', board], groups: ['Groups', groups], services: ['Services', services], records: ['Records', records] };

export default async function community(args) {
  const tab = TABS[args[0]] ? args[0] : 'board';
  args[0] = tab;
  const data = await api('/community');
  const tabs = el('div', { class: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([id, [label]]) =>
    el('a', { href: '#/community/' + id, role: 'tab', 'aria-selected': String(id === tab) }, t(label))));
  return { title: t('Community'), body: el('div', { class: 'stack ' + (tab === 'board' ? 'narrow' : '') }, tabs, TABS[tab][1](data)) };
}
