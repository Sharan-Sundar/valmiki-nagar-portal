// My profile: your details and who sees each one, groups, activity, privacy and account.
import { el, api, button, link, card, item, empty, tag, statusTag, streetName, groupName, placeOf, ago, phone, state,
  modal, closeModal, form, field, input, select, check, confirmBox, act, refresh, go, toast, homeText } from '../ui.js';
import { t } from '../i18n.js';
import { consentText } from './join.js';
import { homeFields } from '../homefields.js';

async function editDetails(me) {
  let streets;
  try { ({ streets } = await api('/apartments')); } catch (error) { toast(error.message); return; }
  const name = input({ maxlength: 60, value: me.name, name: 'name' });
  const street = select(state.session.streets.map((s) => [s.id, s.name]), me.street, { name: 'street' });
  const home = homeFields(streets, street, me);
  const tenure = select([['', t('Prefer not to say')], ['owner', t('Owner')], ['tenant', t('Tenant')]], me.tenure, { name: 'tenure' });
  modal(t('Edit details'), form(async () => {
    await api('/profile', { name: name.value, street: street.value, ...home.value(), tenure: tenure.value });
    closeModal();
    toast(t('Saved'));
    await refresh();
  }, field(t('Name'), name), field(t('Street'), street, t('Admins are told if you change your street.')),
  home.node, field(t('Owner or tenant (optional)'), tenure),
  el('div', { class: 'actions' }, button(t('Save'), { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: closeModal }))));
}

function changePhone() {
  const number = input({ maxlength: 15, inputmode: 'numeric', name: 'phone' });
  const code = input({ maxlength: 6, inputmode: 'numeric', name: 'code' });
  const second = el('div', { hidden: true }, field(t('Code'), code, t('This is a demonstration. The code is {code}.', { code: '123456' })));
  const submit = button(t('Send code'), { kind: 'main', type: 'submit' });
  modal(t('Change phone number'), form(async () => {
    if (second.hidden) {
      await api('/otp', { phone: number.value });
      second.hidden = false;
      submit.textContent = t('Verify and change');
      code.focus();
      return;
    }
    await api('/profile/phone', { phone: number.value, code: code.value });
    closeModal();
    toast(t('Number changed'));
    await refresh();
  }, field(t('New mobile number'), number, t('It is checked with a one-time code.')), second,
  el('div', { class: 'actions' }, submit, button(t('Cancel'), { onclick: closeModal }))));
}

function detail(label, value, seen, key) {
  return el('div', { class: 'detail-row', 'data-detail': key },
    el('div', {}, el('div', { class: 'mut', text: label }), el('b', { text: value || '—' })),
    el('div', { class: 'seen' }, el('span', { class: 'mut', text: t('Seen by') }), el('span', { text: seen })));
}

export default async function profile() {
  const me = await api('/profile');
  const member = me.status === 'active';
  const volunteer = member && (me.admin || me.street_vol.length > 0 || me.group_vol.length > 0);

  const details = card(t('Your details'), member ? button(t('Edit details'), { small: true, icon: 'pencil', onclick: () => editDetails(me) }) : null,
    detail(t('Name'), me.name, t('Admins and your volunteers'), 'name'),
    el('div', { class: 'detail-row', 'data-detail': 'phone' },
      el('div', {}, el('div', { class: 'mut', text: t('Phone') }), el('b', { text: '+91 ' + phone(me.phone) }),
        member ? el('div', {}, el('button', { type: 'button', class: 'textlink', onclick: changePhone }, t('Change number'))) : null),
      el('div', { class: 'seen' }, el('span', { class: 'mut', text: t('Seen by') }), el('span', { text: t('Admins, your group volunteers, and the volunteer who follows up on a problem you report') }))),
    detail(t('Street'), streetName(me.street), t('Admins and your street volunteer. Others see only a count.'), 'street'),
    detail(t('Apartment or house (optional)'), homeText(me) || t('Not given'), t('Admins and your street volunteer. Others see only counts.'), 'home'),
    detail(t('Owner or tenant (optional)'), me.tenure === 'owner' ? t('Owner') : me.tenure === 'tenant' ? t('Tenant') : t('Not given'), t('Admins'), 'tenure'));

  let roles = null;
  if (volunteer) {
    const list = [me.admin ? t('Admin') : null, ...me.street_vol.map((s) => t('Street volunteer') + ', ' + streetName(s)), ...me.group_vol.map((g) => t('Group volunteer') + ', ' + groupName(g))].filter(Boolean);
    const show = check(t('Show my number to members'), { checked: me.show_number, name: 'show_number' });
    show.box.addEventListener('change', () => act(() => api('/profile/flags', { show_number: show.box.checked }), t('Saved')));
    roles = card(t('Your volunteer roles'), null, el('div', { class: 'pad stack-s' },
      el('div', { class: 'tags' }, list.map((r) => tag(r))), show,
      el('p', { class: 'mut', text: t('Admins set roles. To step down, ask an admin. Your open items will pass to admins.') })));
  }

  const groups = member ? card(t('Your groups'), el('a', { class: 'more', href: '#/community/groups' }, t('See all groups')),
    me.member_groups.length ? me.member_groups.map((g) => item(t(g.name), g.waiting ? t('Waiting to join') : null,
      button(g.waiting ? t('Withdraw') : t('Leave'), { small: true, onclick: () => confirmBox(g.waiting ? t('Withdraw your request?') : t('Leave this group?'), t(g.name), g.waiting ? t('Withdraw') : t('Leave'),
        () => act(() => api('/groups/' + g.id + '/leave', {}), t('Done'))) })))
      : empty(t('You have not joined a group.'))) : null;

  const activity = member ? card(t('Your activity'), null,
    el('div', { class: 'head sub-head' }, el('h3', { text: t('Reports') + ' · ' + me.activity.reports })),
    me.reports.length ? me.reports.slice(0, 5).map((r) => item(r.title, placeOf(r) + ' · ' + ago(r.created), statusTag(r.status), '#/issues/id/' + r.id)) : el('div', { class: 'foot-line', text: t('You have not reported anything.') }),
    el('div', { class: 'head sub-head' }, el('h3', { text: t('Map suggestions') + ' · ' + me.activity.map })),
    me.map_entries.length ? me.map_entries.slice(0, 5).map((m) => item(m.name, null,
      m.status === 'waiting' ? tag(t('Waiting for a check'), 'new') : m.visible ? tag(t('On the map'), 'ok') : tag(t('With the Nature Group')),
      m.visible ? '#/map/' + m.id : undefined)) : el('div', { class: 'foot-line', text: t('Nothing added to the map yet.') }),
    el('div', { class: 'head sub-head' }, el('h3', { text: t('Providers you recommended') + ' · ' + me.activity.providers })),
    me.recommended.length ? me.recommended.map((p) => item(p.name, t(p.trade))) : el('div', { class: 'foot-line', text: t('None yet.') })) : null;

  let whatsapp = null;
  if (member) {
    const box = check(t("Add me to the residents' WhatsApp group"), { checked: me.whatsapp, name: 'whatsapp' });
    box.box.addEventListener('change', () => act(() => api('/profile/flags', { whatsapp: box.box.checked }), t('Saved')));
    whatsapp = el('div', {}, box, me.whatsapp_pending ? el('p', { class: 'mut indent', text: me.whatsapp_pending === 'add' ? t('Waiting for an admin to add you.') : t('Waiting for an admin to remove you.') }) : null);
  }

  const remove = () => confirmBox(member ? t('Delete your account?') : t('Withdraw your request?'),
    member ? t('Your name, phone number and address are deleted and you leave your groups. Your reports and map entries stay without your name. This does not remove you from the WhatsApp group; leave it in WhatsApp. This cannot be undone.')
      : t('Your details are deleted. You can ask to join again later.'),
    member ? t('Delete my account') : t('Withdraw'),
    async () => {
      try {
        await api('/profile/delete', {});
        toast(member ? t('Your account is deleted') : t('Request withdrawn'));
        go('#/login');
      } catch (error) { toast(error.message); }
    });

  const privacy = card(t('Privacy and account'), null, el('div', { class: 'pad stack-s' },
    whatsapp,
    el('div', {}, el('button', { type: 'button', class: 'textlink', onclick: () => modal(t('What you agreed to'), consentText()) }, t('Read what you agreed to'))),
    el('div', {}, el('div', { class: 'mut', text: t('Questions about your data') }), el('div', { text: t(me.contact) })),
    el('div', { class: 'actions' },
      button(t('Sign out'), { icon: 'log-out', onclick: async () => { await api('/signout', {}); go('#/login'); } }),
      button(member ? t('Delete my account') : t('Withdraw my request'), { kind: 'danger', icon: 'trash-2', onclick: remove }))));

  return { title: t('My profile'), body: el('div', { class: 'columns' },
    el('div', { class: 'stack' }, details, roles, groups), el('div', { class: 'stack' }, activity, privacy)) };
}
