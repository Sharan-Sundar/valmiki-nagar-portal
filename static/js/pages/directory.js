// Directory: one panel per street, found from a list or the map. The server decides what each person receives:
// residents get volunteers, building names and counts; volunteers also names on their own streets or groups.
// Admins manage members from the same panel, and have the approvals, WhatsApp and activity log pages.
import { state, el, api, icon, button, link, card, empty, tag, chips, streetName, groupName, ago, dayTime, phone, homeText,
  modal, closeModal, form, field, input, textarea, select, check, confirmBox, act, refresh, go, toast } from '../ui.js';
import { t, lang } from '../i18n.js';
import { typeIcon } from '../basemap.js';
import { homeFields } from '../homefields.js';
import { directoryMap } from '../dirmap.js';

const PEOPLE_STATUS = { active: 'Member', pending: 'Waiting for approval', invited: 'Not yet agreed' };
let logFilter = 'all';
let memory = null;  // what this person was last looking at; forgotten when someone else signs in

function remember(me) {
  if (!memory || memory.who !== me.id) {
    memory = { who: me.id, view: null, street: null, status: '', group: '', needs: false, person: null, building: null, scroll: false, map: null };
  }
  return memory;
}

/* ---------- words ---------- */
const many = (n, one, other, more) => t(n === 1 ? one : other, { n, ...more });
const homesJoined = (s) => (s.homes.total
  ? t('{n} of {total} homes joined', { n: s.homes.joined, total: s.homes.total })
  : many(s.homes.joined, '1 home joined', '{n} homes joined'));
const memberCount = (n) => many(n, '1 member', '{n} members');
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

function contact(v) {
  return el('span', { class: 'person' }, v.name, v.phone ? [' · ', el('a', { href: 'tel:' + v.phone }, phone(v.phone))] : null);
}
const table = (heads, rows) => el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el('th', { text: h })))), el('tbody', {}, rows));
const dialogButtons = (label) => el('div', { class: 'actions' }, button(label, { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }));

/* ---------- dialogs for volunteers and admins ---------- */
function addPeople(data, sid) {
  const street = select(data.streets.filter((s) => s.manage).map((s) => [s.id, s.name]), sid, { name: 'street' });
  const rows = textarea({ rows: 7, name: 'rows', placeholder: t('Name, mobile number, apartment or House, flat or door number\nOne person on each line. The last two are optional.') });
  modal(t('Add people'), el('p', { text: t('Each person is asked to agree the first time they sign in. They join as soon as they agree.') }),
    form(async () => {
      const result = await api('/bulk', { street: street.value, rows: rows.value });
      await refresh();
      if (result.bad_lines.length) throw new Error(t('Added {added}. Already listed: {skipped}. Check these lines: {lines}.', { added: result.added, skipped: result.skipped, lines: result.bad_lines.join(', ') }));
      closeModal();
      toast(t('Added {added}. Already listed: {skipped}.', { added: result.added, skipped: result.skipped }));
    }, field(t('Street'), street), field(t('List'), rows, t('You can paste rows from a spreadsheet. Phone numbers are hidden from street volunteers after saving.')), dialogButtons(t('Add'))));
}

// Building names, how many flats and houses there are, and whether the street is fully counted.
async function buildings(sid, typed = {}) {
  let data;
  try { data = await api('/directory'); } catch (error) { toast(error.message); return; }
  const street = data.streets.find((s) => s.id === sid);
  if (!street || !street.count) return;
  const count = street.count;
  const number = (key, value, label) => input({ maxlength: 4, inputmode: 'numeric', name: key, class: 'input count', 'aria-label': label,
    value: key in typed ? typed[key] : value ?? '' });
  const listed = count.buildings.filter((b) => b.listed);
  const flats = listed.map((b) => [b.name, number('flats:' + b.name, b.flats, t('Flats in {name}', { name: b.name }))]);
  const houses = number('houses', count.houses, t('Independent houses'));
  const counted = check(t('Everything here is counted. Residents then see the total for this street.'), { checked: count.counted, name: 'counted' });
  const keep = () => Object.fromEntries([...flats.map(([name, box]) => ['flats:' + name, box.value]), ['houses', houses.value]]);
  const change = async (name, remove, howMany = '') => {
    await api('/streets/' + sid + '/apartments', { name, remove, flats: howMany });
    const values = keep();
    await refresh();
    await buildings(sid, values);
  };
  const tried = (work) => async () => { try { await work(); } catch (error) { toast(error.message); } };

  const onEnter = (e) => { if (e.key === 'Enter') { e.preventDefault(); addBuilding(); } };
  const newName = input({ maxlength: 60, name: 'apartment', onkeydown: onEnter });
  const newFlats = input({ maxlength: 4, inputmode: 'numeric', name: 'newflats', class: 'input count', onkeydown: onEnter });
  const addBuilding = tried(() => change(newName.value.trim(), false, newFlats.value.trim()));
  modal(t('Buildings and homes on {street}', { street: street.name }),
    form(async () => {
      await api('/streets/' + sid + '/homes', { flats: Object.fromEntries(flats.map(([name, box]) => [name, box.value.trim()])),
        houses: houses.value.trim(), counted: counted.box.checked });
      closeModal();
      toast(t('Saved'));
      await refresh();
    },
    el('div', { class: 'count-rows' },
      listed.length ? el('div', { class: 'count-row head-row' }, el('span', { text: t('Apartment') }), el('span', { text: t('Flats') }), el('span', {})) : el('p', { class: 'mut', text: t('No apartment names yet.') }),
      flats.map(([name, box]) => el('div', { class: 'count-row', 'data-building': name },
        el('span', {}, name, el('small', { text: street.places[name] ? t('On the map') : t('Not on the map') })), box,
        button(t('Remove'), { small: true, kind: 'plain', onclick: tried(() => change(name, true)) }))),
      count.buildings.filter((b) => !b.listed).map((b) => {
        const box = number('new:' + b.name, null, t('Flats in {name}', { name: b.name }));
        return el('div', { class: 'count-row', 'data-building': b.name },
          el('span', {}, b.name, el('small', { text: t('Typed by a member; not in the list yet') })), box,
          button(t('Add to list'), { small: true, onclick: tried(() => change(b.name, false, box.value.trim())) }));
      }),
      el('div', { class: 'count-row' }, el('b', { text: t('Independent houses') }), houses, el('span', {}))),
    el('div', { class: 'add-row' }, field(t('Add an apartment name'), newName), field(t('Flats'), newFlats), button(t('Add'), { onclick: addBuilding })),
    counted,
    el('p', { class: 'mut', text: t('To show a building on the map, tag it on the Map page with the same name.') }),
    dialogButtons(t('Save'))));
}

function addToList(sid, name) {
  const flats = input({ maxlength: 4, inputmode: 'numeric', name: 'flats' });
  modal(t('Add {name} to the list', { name }), form(async () => {
    await api('/streets/' + sid + '/apartments', { name, flats: flats.value.trim() });
    closeModal();
    toast(t('Added to the list'));
    await refresh();
  }, field(t('Flats (optional)'), flats, t('If this street is marked as counted, its total shows once every building has a number.')),
  dialogButtons(t('Add to list'))));
}

function editPerson(data, p) {
  const name = input({ maxlength: 60, value: p.name, name: 'name' }), street = select(data.streets.map((s) => [s.id, s.name]), p.street, { name: 'street' });
  const home = homeFields(data.streets, street, p, t('Apartment or house (optional)'));
  const tenure = select([['', t('Prefer not to say')], ['owner', t('Owner')], ['tenant', t('Tenant')]], p.tenure, { name: 'tenure' });
  modal(t('Edit {name}', { name: p.name }), form(async () => {
    await api('/people/' + p.id + '/edit', { name: name.value, street: street.value, ...home.value(), tenure: tenure.value });
    closeModal();
    toast(t('Saved'));
    await refresh();
  }, el('div', { class: 'two' }, field(t('Name'), name), field(t('Street'), street)), home.node, field(t('Owner or tenant'), tenure), dialogButtons(t('Save'))));
}

function editRoles(p) {
  const admin = check(t('Admin'), { checked: p.admin, name: 'admin' });
  const streets = state.session.streets.map((s) => { const c = check(s.name, { checked: p.street_vol.includes(s.id), value: s.id }); c.dataset.street = s.id; return c; });
  const groups = state.session.groups.map((g) => { const c = check(t(g.name), { checked: p.group_vol.includes(g.id), value: g.id }); c.dataset.group = g.id; return c; });
  modal(t('Roles of {name}', { name: p.name }), form(async () => {
    await api('/people/' + p.id + '/roles', { admin: admin.box.checked,
      street_vol: streets.filter((c) => c.box.checked).map((c) => c.box.value), group_vol: groups.filter((c) => c.box.checked).map((c) => c.box.value) });
    closeModal();
    toast(t('Roles saved'));
    await refresh();
  }, admin, el('div', { class: 'two top-align' },
    el('fieldset', {}, el('legend', { text: t('Street volunteer for') }), streets),
    el('fieldset', {}, el('legend', { text: t('Group volunteer for') }), groups)),
  el('p', { class: 'mut', text: t('If a role is removed, open reports they can no longer handle pass to admins.') }),
  dialogButtons(t('Save'))));
}

function removePerson(p) {
  confirmBox(t('Remove {name}?', { name: p.name }),
    t('Their name, number and address are deleted. Reports and map entries stay without a name. This does not remove them from the WhatsApp group. This cannot be undone.'),
    t('Remove'), () => act(() => api('/people/' + p.id + '/remove', {}), t('Removed')));
}

/* ---------- the street panel ---------- */
// which people the Status and Group filters leave in view
function matching(data, m, sid) {
  const group = data.me.admin ? m.group : '';
  return data.people.filter((p) => p.street === sid && (!m.status || p.status === m.status) && (!group || p.groups.includes(group)));
}

function personRow(data, m, p, grouped) {
  const admin = data.me.admin;
  const details = [];
  if (!grouped && homeText(p)) details.push(homeText(p));
  if (admin) details.push(el('a', { href: 'tel:' + p.phone }, phone(p.phone)));
  if (admin && p.tenure) details.push(p.tenure === 'owner' ? t('Owner') : t('Tenant'));
  if (p.status === 'pending' && p.referrer) details.push(t('Referred by {name}', { name: p.referrer }));
  const roles = admin ? [p.admin ? t('Admin') : '', ...p.street_vol.map((s) => t('Street volunteer') + ', ' + streetName(s)), ...p.group_vol.map((g) => t('Group volunteer') + ', ' + groupName(g))].filter(Boolean) : [];

  const actions = [];
  if (p.status === 'pending') {
    if (data.me.street_vol.includes(p.street)) {
      actions.push(p.vouched ? tag(t('You vouched'), 'ok') : button(t('I know them'), { small: true, onclick: () => act(() => api('/people/' + p.id + '/vouch', {}), t('Noted for the admins')) }));
    }
    if (admin) actions.push(link(t('Review'), '#/directory/approvals', { small: true, kind: 'main' }));
  } else if (admin) {
    actions.push(button(t('Edit'), { small: true, onclick: () => editPerson(data, p) }));
    if (p.status === 'active') actions.push(button(t('Roles'), { small: true, onclick: () => editRoles(p) }));
    if (p.id !== data.me.id) actions.push(button(t('Remove'), { small: true, kind: 'plain', onclick: () => removePerson(p) }));
  }

  let door = null;
  if (grouped) {
    door = el('span', { class: 'door', text: !p.door ? '' : p.home_kind === 'house' ? t('Door {door}', { door: p.door }) : t('Flat {door}', { door: p.door }) });
  }
  return el('div', { class: 'person-row' + (grouped ? ' grouped' : '') + (m.person === p.id ? ' hit' : ''), 'data-person': p.id },
    door,
    el('div', { class: 'who-line' },
      el('div', { class: 'tags' }, el('b', { text: p.name }), p.status !== 'active' ? tag(t(PEOPLE_STATUS[p.status]), 'new') : null, roles.map((r) => tag(r))),
      details.length ? el('div', { class: 'mut' }, details.map((d, i) => [i ? ' · ' : null, d])) : null),
    actions.length ? el('div', { class: 'row-actions' }, actions) : null);
}

// names on a street the viewer looks after, arranged by building
function peopleByHome(data, m, street) {
  const people = matching(data, m, street.id);
  const filtering = !!(m.status || (data.me.admin && m.group));
  const waiting = people.filter((p) => p.status === 'pending');
  const settled = people.filter((p) => p.status !== 'pending');
  const section = (key, title, right, rows) => el('section', { class: 'home-group' + (m.building === key ? ' hit' : ''), 'data-home': key },
    el('div', { class: 'home-head' }, el('h3', { text: title }), right),
    rows.map((p) => personRow(data, m, p, key !== '_waiting' && key !== '_others')));
  const note = (text) => el('span', { class: 'mut', text });
  // when nobody here gave a number there is no home to count, so show how many members instead of "0 joined"
  const unnumbered = (homesIn, rows) => {
    const n = rows.filter((p) => p.status === 'active').length;
    return !homesIn && n ? memberCount(n) : '';
  };
  const out = [];

  if (waiting.length) out.push(section('_waiting', t('Waiting for an admin to approve'), null, waiting));
  // buildings known only from someone who has not yet agreed are not in the counts, but still need a heading
  const groups = [...street.count.buildings];
  for (const p of settled) {
    if (p.home_kind === 'flat' && !groups.some((b) => same(b.name, p.apartment))) groups.push({ name: p.apartment, listed: false, flats: null, joined: 0 });
  }
  for (const b of groups) {
    const rows = settled.filter((p) => p.home_kind === 'flat' && same(p.apartment, b.name));
    if (!rows.length && (filtering || !b.listed)) continue;
    let right;
    if (!b.listed) {
      right = el('span', { class: 'row' }, tag(t('Not in the list yet'), 'new'), button(t('Add to list'), { small: true,
        onclick: () => addToList(street.id, b.name) }));
    } else {
      right = note(unnumbered(b.joined, rows) || (b.flats ? t('{n} of {total} flats joined', { n: b.joined, total: b.flats }) : many(b.joined, '1 flat joined', '{n} flats joined')));
    }
    out.push(section(b.name, b.name, right, rows));
  }
  const houses = settled.filter((p) => p.home_kind === 'house');
  const { houses: total, houses_joined: joined } = street.count;
  if (houses.length || (!filtering && (total || joined))) {
    out.push(section('_houses', t('Independent houses'), note(unnumbered(joined, houses) || (total ? t('{n} of {total} houses joined', { n: joined, total }) : many(joined, '1 house joined', '{n} houses joined'))), houses));
  }
  const others = settled.filter((p) => !p.home_kind);
  if (others.length) out.push(section('_others', t('Other members'), null, others));
  if (!people.length) out.push(el('p', { class: 'mut', text: filtering ? t('Nobody here matches the filters.') : t('No members here yet.') }));
  return out;
}

// what every member sees on any street: building names only
function buildingNames(data, m, street) {
  return el('section', { class: 'home-group' }, el('div', { class: 'home-head' }, el('h3', { text: t('Apartments') })),
    street.apartments.length ? el('ul', {}, street.apartments.map((a) => el('li', { class: 'building' + (m.building === a ? ' hit' : ''), 'data-home': a },
      el('span', { text: a }), data.me.street === street.id && data.me.home_kind === 'flat' && same(data.me.apartment, a) ? tag(t('Your building'), 'ok') : null)))
      : el('p', { class: 'mut', text: t('No apartment names yet.') }));
}

function streetPanel(data, m, street) {
  const { homes, count } = street;
  const head = el('div', { class: 'street-head' },
    el('div', { class: 'row' }, el('h2', { text: street.name }), data.me.street === street.id ? tag(t('You live here'), 'ok') : null),
    street.manage ? el('div', { class: 'actions' },
      button(t('Add people'), { small: true, icon: 'user-plus', onclick: () => addPeople(data, street.id) }),
      button(t('Buildings and homes'), { small: true, icon: 'house', onclick: () => buildings(street.id) })) : null);
  const volunteers = el('div', {}, el('div', { class: 'mut', text: t('Street volunteer') }),
    street.volunteers.length ? street.volunteers.map((v) => el('div', {}, contact(v))) : el('div', {}, tag(t('No volunteer yet'), 'new')));
  const counted = homes.joined || homes.total;  // with neither, "0 homes joined" would say nothing useful
  const counts = el('div', { class: 'street-counts' },
    el('div', { class: 'row' }, el('b', { text: counted ? homesJoined(street) : memberCount(street.members) }),
      counted ? el('span', { class: 'mut', text: memberCount(street.members) }) : null),
    homes.total ? el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.min(100, homes.joined / homes.total * 100) + '%' })) : null);

  let warning = null;
  if (count && count.problem === 'more') warning = t('More homes have joined than the numbers entered. Check them under “Buildings and homes”. Until then residents see only the homes joined.');
  else if (count && count.problem === 'unlisted') warning = t('A member typed a building that is not in the list. Add it to the list, or ask an admin to correct it. Until then residents see only the homes joined.');
  else if (count && count.problem === 'missing') warning = t('A building here has no number of flats yet. Add it under “Buildings and homes”. Until then residents see only the homes joined.');
  else if (count && !count.counted) warning = t('Residents see only the homes joined until this street is marked as counted.');

  return [el('section', { class: 'card pad street-card', 'data-panel': street.id }, head, volunteers, counts,
    warning ? el('p', { class: count.problem ? 'notice-line' : 'mut', text: warning }) : null),
  el('section', { class: 'card pad homes-card' }, street.manage ? peopleByHome(data, m, street) : buildingNames(data, m, street)),
  data.me.admin ? null : el('p', { class: 'mut', text: street.manage
    ? t('Names and house details only. Phone numbers are not shown here.')
    : t('Members see only counts for each street. Names are seen by the street volunteer and admins.') })];
}

function groupCard(data, m, view) {
  const group = data.groups.find((g) => g.id === m.group);
  if (!group) return null;
  let members = null;
  if (group.mine && view === 'map') members = el('div', { class: 'foot-line', text: t('Switch to List to see your group’s members.') });
  else if (group.mine) {
    members = group.members.length ? group.members.map((p) => el('div', { class: 'item' + (m.person === p.id ? ' hit' : ''), 'data-member': p.id },
      el('b', { text: p.name }), el('a', { href: 'tel:' + p.phone }, phone(p.phone)))) : el('div', { class: 'empty', text: t('No members yet.') });
  }
  return el('section', { class: 'card group-card', 'data-group': group.id },
    el('div', { class: 'head' }, el('h2', { text: t(group.name) }), group.mine ? tag(t('Your group'), 'ok') : null),
    el('div', { class: 'item' }, el('div', {}, el('div', { class: 'mut', text: t('Group volunteer') }),
      group.volunteers.length ? group.volunteers.map((v) => el('div', {}, contact(v))) : el('div', {}, tag(t('No volunteer yet'), 'new')))),
    members,
    data.me.admin ? el('div', { class: 'foot-line', text: t('The street below shows only this group’s members.') }) : null);
}

/* ---------- counts shown against each street ---------- */
const STATUS_COUNT = {
  active: ['1 member', '{n} members'],
  pending: ['1 waiting for approval', '{n} waiting for approval'],
  invited: ['1 not yet agreed', '{n} not yet agreed'],
};
// { line: for the list, short: for the map }. Empty when the viewer may not know the number.
function streetNumber(data, m, s) {
  const group = data.me.admin ? m.group : '';
  if (m.status || group) {
    if (!s.manage) return { line: '', short: '' };
    const n = matching(data, m, s.id).length;
    const words = m.status ? many(n, ...STATUS_COUNT[m.status]) : '';
    const line = !group ? words : m.status ? words + ' · ' + groupName(group) : t('{n} in {group}', { n, group: groupName(group) });
    return { line, short: String(n) };
  }
  // the list shows members; the map keeps homes
  return { line: memberCount(s.members), short: s.homes.total ? t('{n} of {total}', { n: s.homes.joined, total: s.homes.total }) : String(s.homes.joined) };
}
function numberMeaning(data, m) {
  if (m.status === 'active') return t('Numbers: members');
  if (m.status === 'pending') return t('Numbers: people waiting for approval');
  if (m.status === 'invited') return t('Numbers: people not yet agreed');
  if (data.me.admin && m.group) return t('Numbers: members of {group}', { group: groupName(m.group) });
  return t('Numbers: homes joined');
}
function areaLine(data) {
  if (!data.area) return null;
  return el('div', { class: 'area-line' }, el('div', { class: 'mut', text: t('Whole area') }),
    el('b', { text: memberCount(data.area.members) }),
    el('div', { class: 'mut', text: t('{n} of about {total} homes joined', { n: data.area.joined, total: state.content.area_homes.toLocaleString('en-IN') }) }));
}

/* ---------- search and filters ---------- */
const wordsOf = (text) => text.toLowerCase().split(/[\s,.\/()+-]+/).filter(Boolean);
// every typed word must begin a word of the entry; names that begin with the whole phrase come first
function search(index, typed) {
  const wanted = wordsOf(typed);
  if (!wanted.length) return [];
  const phrase = typed.trim().toLowerCase();
  const begins = (words) => wanted.every((w) => words.some((x) => x.startsWith(w)));
  const later = (h) => (h.title.toLowerCase().startsWith(phrase) ? 0 : begins(wordsOf(h.title)) ? 1 : 2);
  return index.filter((h) => begins(h.words)).sort((a, b) => later(a) - later(b)).slice(0, 8);
}
function searchIndex(data, current) {
  const out = [];
  const add = (title, sub, extra, more = '') => out.push({ title, sub, words: wordsOf(title + ' ' + more), ...extra });
  const listed = new Set(data.people.map((p) => p.id));
  for (const p of data.people) {
    add(p.name, [streetName(p.street), homeText(p)].filter(Boolean).join(' · '), { street: p.street, person: p.id },
      [homeText(p), p.phone || '', p.phone ? phone(p.phone) : ''].join(' '));
  }
  for (const g of data.groups) {
    for (const p of g.members || []) if (!listed.has(p.id)) add(p.name, t(g.name), { street: current, group: g.id, person: p.id }, p.phone + ' ' + phone(p.phone));
  }
  for (const s of data.streets) {
    add(s.name, t('Street'), { street: s.id });
    for (const a of s.apartments) add(a, s.name, { street: s.id, building: a });
    for (const v of s.volunteers) if (!data.people.some((p) => p.name === v.name && p.street === s.id)) add(v.name, t('Street volunteer') + ', ' + s.name, { street: s.id });
  }
  for (const g of data.groups) {
    for (const v of g.volunteers) if (!data.people.some((p) => p.name === v.name)) add(v.name, t('Group volunteer') + ', ' + t(g.name), { street: current, group: g.id });
  }
  return out;
}

function searchBox(data, m, view, current) {
  const label = data.people.length || data.groups.some((g) => g.mine) ? t('Search people, buildings or streets') : t('Search streets, buildings or volunteers');
  const index = searchIndex(data, current);
  const results = el('ul', { class: 'found card', hidden: true, onmousedown: (e) => e.preventDefault() });
  const box = input({ type: 'search', class: 'input searchbox', placeholder: label, 'aria-label': label, autocomplete: 'off', name: 'search' });
  let hits = [];
  const pick = (hit) => {
    Object.assign(m, { status: '', needs: false, group: hit.group || '', person: hit.person || null, building: hit.building || null, scroll: true });
    go('#/directory/' + view + '/' + hit.street);
  };
  box.addEventListener('input', () => {
    hits = search(index, box.value);
    results.replaceChildren(...(hits.length ? hits.map((h) => el('li', {}, el('button', { type: 'button', onclick: () => pick(h) },
      el('b', { text: h.title }), el('span', { class: 'mut', text: h.sub })))) : [el('li', { class: 'none mut', text: t('Nothing found') })]));
    results.hidden = !box.value.trim();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && hits.length) pick(hits[0]);
    if (e.key === 'Escape') { box.value = ''; results.hidden = true; }
  });
  const wrap = el('div', { class: 'search', onfocusout: (e) => { if (!wrap.contains(e.relatedTarget)) results.hidden = true; },
    onfocusin: () => { results.hidden = !box.value.trim(); } }, box, results);
  return wrap;
}

function toolbar(data, m, view, current) {
  const set = (key, value) => { m[key] = value; m.person = null; m.building = null; refresh(); };
  const pickFrom = (name, label, options) => select(options, m[name], { class: 'input compact', 'aria-label': label, name, onchange: (e) => set(name, e.target.value) });
  const seesStatus = data.streets.some((s) => s.manage);
  return el('div', { class: 'dir-tools' },
    chips([['list', t('List')], ['map', t('Map')]], view, (v) => go('#/directory/' + v + '/' + current)),
    searchBox(data, m, view, current),
    seesStatus ? pickFrom('status', t('Status'), [['', t('Any status')], ['active', t('Members')], ['pending', t('Waiting for approval')], ['invited', t('Not yet agreed')]]) : null,
    pickFrom('group', t('Group'), [['', t('All groups')], ...data.groups.map((g) => [g.id, t(g.name)])]),
    el('button', { type: 'button', class: 'chip', 'data-filter': 'needs', 'aria-pressed': String(m.needs), onclick: () => set('needs', !m.needs) }, t('Needs volunteer')));
}

/* ---------- the two views ---------- */
function listView(data, m, streets, current) {
  const street = streets.find((s) => s.id === current);
  const groupRows = data.me.admin ? [] : data.groups.filter((g) => g.mine).map((g) => el('button', { type: 'button', class: 'row-item mine', 'data-mygroup': g.id,
    'aria-pressed': String(m.group === g.id), onclick: () => { m.group = m.group === g.id ? '' : g.id; m.person = null; refresh(); } },
  el('b', { text: t('Your group: {group}', { group: t(g.name) }) }), el('div', { class: 'mut', text: memberCount(g.members.length) })));
  const rail = el('div', { class: 'list', 'data-scroll': true }, areaLine(data), groupRows,
    streets.length ? streets.map((s) => {
      const number = streetNumber(data, m, s).line;
      return el('a', { class: 'row-item', href: '#/directory/list/' + s.id, 'data-street': s.id, 'aria-current': s.id === current ? 'true' : false,
        onclick: () => { m.person = null; m.building = null; } },
      el('div', { class: 'between' }, el('b', { text: s.name }), data.me.street === s.id ? tag(t('You live here')) : null),
      s.volunteers.length ? el('div', { class: 'mut', text: s.volunteers.map((v) => v.name).join(', ') }) : el('div', { class: 'tags' }, tag(t('No volunteer yet'), 'new')),
      number ? el('div', { class: 'number', text: number }) : null);
    }) : el('div', { class: 'empty', text: t('Every street has a volunteer.') }));
  const detail = el('div', { class: 'detail', 'data-scroll': true }, el('div', { class: 'dir-panel' }, groupCard(data, m, 'list'), street ? streetPanel(data, m, street) : null));
  return el('div', { class: 'split' }, rail, detail);
}

async function mapView(data, m, current) {
  if (!m.map || m.map.lang !== lang()) {
    m.map = { lang: lang(), made: directoryMap({
      onStreet: (id) => { m.person = null; m.building = null; go('#/directory/map/' + id); },
      onBuilding: (name) => { m.building = name; m.person = null; m.scroll = true; refresh(); },
    }) };
    m.map.made.catch(() => { m.map = null; });
  }
  const map = await m.map.made;
  const street = data.streets.find((s) => s.id === current);
  const resident = !data.streets.some((s) => s.manage) && !data.groups.some((g) => g.mine);
  const show = {
    zoom: resident || m.scroll ? 'street' : 'whole',
    selected: current,
    streets: data.streets.map((s) => {
      const number = streetNumber(data, m, s).short, short = s.name.replace(/ (Road|Street)$/, '');
      const open = !s.volunteers.length;
      return { id: s.id, name: s.name, text: number ? short + ' · ' + number : short, open, dim: m.needs && !open };
    }),
    buildings: street ? Object.entries(street.places).map(([name, at]) => ({ name, at })) : [],
    building: m.building,
  };
  const key = (kind, text) => el('span', {}, el('i', { class: 'key ' + kind }), text);
  const legend = el('div', { class: 'legend' }, key('', t('Street with a volunteer')), key('open', t('No volunteer yet')), key('on', t('Chosen street')),
    el('span', {}, typeIcon('apartment'), t('Apartment marked on the map')), el('b', { text: numberMeaning(data, m) }));
  const area = areaLine(data);
  const node = el('div', { class: 'mappage' },
    el('div', { class: 'map-main' }, map.node, legend),
    el('aside', { class: 'map-panel dir-panel', 'data-scroll': true }, area, groupCard(data, m, 'map'),
      street ? streetPanel(data, m, street) : el('p', { class: 'mut', text: t('Every street has a volunteer.') })));
  return { node, ready: () => { map.update(show); } };
}

async function members(route, wanted) {
  const data = await api('/directory');
  const me = data.me;
  const m = remember(me);
  const looksAfter = data.streets.some((s) => s.manage) || data.groups.some((g) => g.mine);
  if (route) m.view = route;
  const view = m.view || (looksAfter ? 'list' : 'map');
  if (m.group && !data.groups.some((g) => g.id === m.group)) m.group = '';

  const streets = data.streets.filter((s) => !m.needs || !s.volunteers.length);
  const known = (id) => streets.some((s) => s.id === id);
  const current = [wanted, m.street, me.street_vol[0], me.street].find(known) || streets[0]?.id || '';
  if (m.street && current !== m.street && !m.scroll) { m.person = null; m.building = null; }
  m.street = current || m.street;

  let body, shown = null;
  if (view === 'map') { shown = await mapView(data, m, current); body = shown.node; } else body = listView(data, m, streets, current);
  const ready = () => {
    if (shown) shown.ready();
    if (!m.scroll) return;
    m.scroll = false;
    const hit = body.querySelector('.hit');
    if (hit) hit.scrollIntoView({ block: 'center' });
  };
  return { title: t('Directory'), flush: true, ready, body: el('div', { class: 'dirpage' }, toolbar(data, m, view, current), body) };
}

/* ---------- admin: approvals and the WhatsApp list ---------- */
function approvals(data) {
  const pending = data.people.filter((p) => p.status === 'pending');
  if (!pending.length) return [el('div', { class: 'card' }, empty(t('Nobody is waiting.')))];
  return [el('p', { class: 'mut', text: t('Volunteers may vouch for someone they know. Only admins approve.') }),
    el('div', { class: 'grid2' }, pending.map((p) => el('section', { class: 'card pad approval', 'data-person': p.id },
      el('div', { class: 'between' }, el('h2', { text: p.name }), el('span', { class: 'mut', text: ago(p.joined) })),
      el('dl', {}, [
        [t('Street'), streetName(p.street)], [t('Apartment or house'), homeText(p) || '—'], [t('Phone'), phone(p.phone)],
        [t('Referred by'), p.referrer || '—'], [t('Vouched by'), p.vouched_by.join(', ') || '—'], [t('WhatsApp group'), p.whatsapp ? t('Wants to be added') : t('Not asked')],
      ].map(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])),
      el('div', { class: 'actions' },
        button(t('Approve'), { kind: 'main', onclick: () => act(() => api('/people/' + p.id + '/approve', {}), t('{name} is now a member', { name: p.name })) }),
        button(t('Decline'), { onclick: () => confirmBox(t('Decline {name}?', { name: p.name }), t('Their details are deleted. This cannot be undone.'), t('Decline'),
          () => act(() => api('/people/' + p.id + '/decline', {}), t('Declined'))) })))))];
}

function whatsapp(data) {
  return [el('p', { class: 'mut', text: t('Make the change in WhatsApp, then press Done.') }),
    el('section', { class: 'card' }, data.whatsapp.length ? table([t('To do'), t('Name'), t('Phone'), t('Since'), ''], data.whatsapp.map((w) => el('tr', { 'data-wa': w.id },
      el('td', {}, tag(w.action === 'add' ? t('Add') : t('Remove'), w.action === 'add' ? 'ok' : 'new')), el('td', {}, el('b', { text: w.name })),
      el('td', {}, phone(w.phone)), el('td', { class: 'mut', text: ago(w.created) }),
      el('td', { class: 'right' }, button(t('Done'), { small: true, kind: 'main', onclick: () => act(() => api('/whatsapp/' + w.id + '/done', {}), t('Done')) })))))
      : empty(t('Nothing waiting for you')))];
}

/* ---------- activity log ---------- */
const WHAT = {
  join_requested: 'Asked to join', member_approved: 'New member approved', member_declined: 'Request declined', member_consented: 'Agreed and joined',
  member_removed: 'Member removed', member_edited: 'Details edited', members_uploaded: 'People added', account_deleted: 'Account deleted',
  request_withdrawn: 'Request withdrawn', street_changed: 'Street changed', phone_changed: 'Phone number changed', wa_added: 'Added to WhatsApp group',
  wa_removed: 'Removed from WhatsApp group', role_added: 'Role given', role_removed: 'Role removed', issue_take: 'Issue taken up', issue_check: 'Issue checked',
  issue_send: 'Issue sent to authority', issue_fix: 'Issue marked fixed', issue_release: 'Issue handed back', issue_object: 'Issue reopened', issue_closed: 'Issue closed',
  post_added: 'Notice posted', post_removed: 'Post removed', group_added: 'Group added', join_approved: 'Group request approved', join_declined: 'Group request declined',
  provider_confirmed: 'Provider confirmed', provider_removed: 'Provider removed', record_added: 'Record added', record_removed: 'Record removed',
  tag_added: 'Map tag added', tag_changed: 'Map tag changed', tag_approved: 'Map tag approved', tag_rejected: 'Map suggestion rejected', tag_deleted: 'Map tag deleted',
  homes_counted: 'Home counts updated',
  bloom_on: 'Tree marked as in bloom', bloom_off: 'Flowering marked as over', bloom_rejected: 'Bloom report not confirmed',
};

function logWho(row) {
  const who = row.who;
  if (!who) return t('Former member');
  if (who.auto) return t('Automatically');
  if (who.self) return t('The member');
  if (who.number) return t('Member {n}', { n: who.number });
  return who.name + ', ' + t(who.role);
}
function logDetails(row) {
  const d = row.data, s = row.subject;
  const person = s ? (s.number ? t('Member {n}', { n: s.number }) : s.name) : '';
  switch (row.what) {
    case 'account_deleted': return person + '. ' + (d.n === 1 ? t('1 report kept without a name.') : t('{n} reports kept without a name.', { n: d.n || 0 }));
    case 'street_changed': return person + ': ' + streetName(d.old) + ' → ' + streetName(d.new);
    case 'role_added':
    case 'role_removed': {
      const role = d.kind === 'admin' ? t('Admin') : d.kind === 'street' ? t('Street volunteer') + ', ' + streetName(d.target) : t('Group volunteer') + ', ' + groupName(d.target);
      return person + ': ' + role + (d.n ? '. ' + t('{n} open reports passed to admins.', { n: d.n }) : '');
    }
    case 'members_uploaded': return t('{n} people, {street}', { n: d.n, street: streetName(d.street) });
    default: return [person, d.title, d.street ? streetName(d.street) : ''].filter(Boolean).join(', ');
  }
}

async function activityLog() {
  const { rows } = await api('/log');
  const shown = rows.filter((r) => logFilter === 'all' || r.area === logFilter);
  return [
    el('div', { class: 'between' }, chips([['all', t('All')], ['members', t('Members')], ['roles', t('Roles')], ['issues', t('Issues')], ['community', t('Community')], ['map', t('Map')]], logFilter,
      (v) => { logFilter = v; refresh(); }), el('span', { class: 'mut' }, icon('lock', 13), ' ', t('Only admins can see this page'))),
    el('section', { class: 'card' }, shown.length ? table([t('When'), t('What happened'), t('Who did it'), t('Details')], shown.map((r) => el('tr', {},
      el('td', { class: 'mut nowrap', text: dayTime(r.at) }), el('td', {}, el('b', { text: t(WHAT[r.what] || r.what) })), el('td', { text: logWho(r) }), el('td', { text: logDetails(r) }))))
      : empty(t('Nothing here yet.'))),
    el('p', { class: 'mut', text: t('A deleted account appears as a number, without a name or phone. Whether a locked copy must be kept for a period is awaiting legal advice.') }),
  ];
}

export default async function directory(args) {
  const me = state.session.me;
  const first = args[0];
  if (me.admin && ['approvals', 'whatsapp', 'log'].includes(first)) {
    const titles = { approvals: t('Approvals'), whatsapp: t('WhatsApp group'), log: t('Activity log') };
    let parts;
    if (first === 'log') parts = await activityLog();
    else {
      const data = await api('/directory');
      parts = first === 'approvals' ? approvals(data) : whatsapp(data);
    }
    return { title: titles[first], body: el('div', { class: 'stack' }, parts) };
  }
  const wanted = args[1];
  args[0] = 'members';  // lets the sidebar mark Members for both views
  return members(['list', 'map'].includes(first) ? first : null, wanted);
}
