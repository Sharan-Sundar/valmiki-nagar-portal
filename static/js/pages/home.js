// Home changes with the person's role. Volunteers and admins see what needs them first.
import { state, el, api, icon, button, link, card, item, empty, tag, statusTag, streetName, category, placeOf, ago, toast } from '../ui.js';
import { t } from '../i18n.js';
import { miniMap, typeOf } from '../basemap.js';
import { urgentList } from './urgent.js';
import { postDialog, recordDialog, postWhen, postAudience } from './community.js';

const NEEDS = {
  members: ['user-plus', ['New member', 'New members'], 'To approve'],
  unclaimed: ['circle-alert', ['Unclaimed issue', 'Unclaimed issues'], 'To pick up'],
  triage: ['circle-alert', ['Issue', 'Issues'], 'To triage'],
  whatsapp: ['message-circle', ['WhatsApp group', 'WhatsApp group'], 'To add or remove'],
  joins: ['users', ['Join request', 'Join requests'], 'For your group'],
  memories: ['map-pin', ['Memory', 'Memories'], 'To check'],
  sightings: ['leaf', ['Map suggestion', 'Map suggestions'], 'To check'],
  providers: ['wrench', ['Provider', 'Providers'], 'To confirm'],
};

function waiting() {
  return { title: t('Home'), body: el('div', { class: 'narrow' },
    el('section', { class: 'card pad waiting' }, el('h2', { text: t('Waiting for an admin to approve you') }),
      el('p', { text: t('The rest of the site opens once you are approved.') }),
      el('div', { class: 'actions' }, link(t('See the map'), '#/map', { kind: 'main', icon: 'map' }), link(t('Your details'), '#/profile'))),
    card(t('Emergency numbers'), null, urgentList(true))) };
}

function needsSection(data) {
  const total = data.needs.reduce((sum, n) => sum + n.count, 0);
  const tools = el('div', { class: 'row' },
    data.street_changes ? el('span', { class: 'mut', text: data.street_changes === 1 ? t('1 member changed street. No approval needed.') : t('{n} members changed street. No approval needed.', { n: data.street_changes }) }) : null,
    button(t('Post a notice'), { small: true, icon: 'megaphone', onclick: async () => {
      try { postDialog((await api('/community')).can.post); } catch (error) { toast(error.message); }
    } }),
    data.can_record ? button(t('Add a record'), { small: true, icon: 'plus', onclick: () => recordDialog() }) : null);
  return el('section', { class: 'needs' },
    el('div', { class: 'between' }, el('h2', { text: total ? t('Needs you · {n}', { n: total }) : t('Needs you') }), tools),
    total
      ? el('div', { class: 'stats' }, data.needs.map((n) => {
        const [name, labels, where] = NEEDS[n.key];
        return el('a', { class: 'card stat', href: n.link, 'data-need': n.key },
          el('div', { class: 'between' }, el('span', { class: 'stat-label', text: t(labels[n.count === 1 ? 0 : 1]) }), el('span', { class: 'stat-icon' }, icon(name, 17))),
          el('div', { class: 'n', text: n.count }), el('div', { class: 'mut', text: t(where) }));
      }))
      : el('div', { class: 'card' }, empty(t('Nothing waiting for you'))));
}

export default async function home() {
  if (state.session.state === 'pending') return waiting();
  const data = await api('/home');
  const me = state.session.me;

  const reports = card(t('Your reports'), data.my_reports.length ? el('a', { class: 'more', href: '#/profile' }, t('See all')) : null,
    data.my_reports.length
      ? data.my_reports.map((i) => item(i.title, placeOf(i) + ' · ' + ago(i.created), statusTag(i.status), '#/issues/id/' + i.id))
      : empty(t('You have not reported anything.')));

  const notices = card(t('Notices and events'), el('a', { class: 'more', href: '#/community/board' }, t('See all')),
    data.posts.length
      ? data.posts.map((p) => item(p.title, [postAudience(p), postWhen(p)].filter(Boolean).join(' · '), icon('chevron-right', 16), '#/community/board'))
      : empty(t('No notices yet.')));

  const street = card(t('On your street'), el('span', { class: 'mut', text: streetName(me.street) }),
    data.street_issues.map((i) => item(i.title, t(category(i.category).name), statusTag(i.status), '#/issues/id/' + i.id)),
    data.street_open && !data.street_issues.length ? el('div', { class: 'empty', text: t('Only your own reports are open here.') }) : null,
    el('div', { class: 'foot-line', text: data.street_open === 0 ? t('No open issues on your street.')
      : data.street_open === 1 ? t('1 open issue on your street') : t('{n} open issues on your street', { n: data.street_open }) }));

  let fromMap = null;
  if (data.from_map) {
    const entry = data.from_map;
    const at = entry.geom === 'area' ? entry.pts[0] : entry.at;
    fromMap = card(t('From the map'), el('a', { class: 'more', href: '#/map' }, t('Open map')),
      el('a', { class: 'frommap', href: '#/map/' + entry.id }, await miniMap(at, { height: 130, color: typeOf(entry.type).color }),
        el('p', {}, entry.name),
        el('div', { class: 'between mut' }, el('span', { text: t(typeOf(entry.type).label) + ' · ' + ago(entry.created) }), el('span', { text: 'Map © OpenStreetMap contributors' }))));
  }

  const banner = data.volunteer ? null : el('section', { class: 'card pad report-banner' },
    el('div', {}, el('h2', { text: t('Something not working?') }), el('p', { class: 'mut', text: t('See how to get it fixed, then log it so a volunteer can follow up.') })),
    link(t('Report a problem'), '#/issues/report', { kind: 'main', icon: 'plus' }));

  return { title: t('Home'), body: el('div', { class: 'stack' },
    el('p', { class: 'greet', text: t('Vanakkam, {name}', { name: me.name }) + ' · ' + streetName(me.street) }),
    data.volunteer ? needsSection(data) : banner,
    el('div', { class: 'columns' }, el('div', { class: 'stack' }, reports, notices), el('div', { class: 'stack' }, street, fromMap))) };
}
