// The joining form, also used by someone a volunteer added who now confirms and agrees.
import { state, el, api, button, link, form, field, input, select, check, tag, go, phone, confirmBox } from '../ui.js';
import { t } from '../i18n.js';
import { authFrame } from './login.js';
import { homeFields } from '../homefields.js';

export function consentText() {
  const list = (...rows) => el('ul', {}, rows.map((row) => el('li', { text: row })));
  return el('div', { class: 'consent-text' },
    el('p', {}, tag(t('Draft, awaiting legal review'), 'new')),
    el('h3', { text: t('What is collected') }),
    el('p', { text: t('Your name, mobile number and street. Your apartment or house, flat or door number, and owner or tenant, only if you choose to give them.') }),
    el('h3', { text: t('Why') }),
    el('p', { text: t('To sign you in, confirm that you live here, send problem reports to the right volunteer, show you notices and count how many homes on each street have joined.') }),
    el('h3', { text: t('Who sees it') }),
    list(t('Admins see all your details.'),
      t('Your street volunteer sees your name, street and house details, not your number.'),
      t('Volunteers of groups you join see your name and number.'),
      t('The volunteer handling a report you make sees your number, to follow up.'),
      t('Other members see only counts for each street, such as how many members and homes have joined.')),
    el('h3', { text: t('Your choices') }),
    el('p', { text: t('You can see, correct or delete your details from My profile, or ask the contact person. Deleting removes your name, number and address. Reports and map entries stay without your name. Admins keep a record of changes such as approvals and deletions.') }),
    el('p', { class: 'mut', text: t('Written with the Digital Personal Data Protection Act, 2023 in mind.') }));
}

export default async function join() {
  const session = state.session;
  const invited = session.state === 'invited';
  const me = session.me;

  const name = input({ maxlength: 60, value: invited ? me.name : '', autocomplete: 'name' });
  const street = select([['', t('Choose your street')], ...session.streets.map((s) => [s.id, s.name])], invited ? me.street : '', { disabled: invited });
  // apartment names on each street, kept by its street volunteer
  const home = homeFields((await api('/apartments')).streets, street, invited ? me : {});
  const tenure = select([['', t('Prefer not to say')], ['owner', t('Owner')], ['tenant', t('Tenant')]], '');
  const referrer = input({ maxlength: 60 });
  const adult = check(t('I am an adult living inside the current Valmiki Nagar boundary.'));
  const agree = check(t('I have read this and agree.'));
  const whatsapp = check(t("Add me to the residents' WhatsApp group (optional)."));

  const sendLabel = invited ? t('Agree and join') : t('Send for approval');
  const body = form(async () => {
    await api(invited ? '/consent' : '/join', { name: name.value, street: street.value, ...home.value(), tenure: tenure.value,
      referrer: referrer.value, adult: adult.box.checked, consent: agree.box.checked, whatsapp: whatsapp.box.checked });
    go('#/home');
  },
  el('div', { class: 'two' }, field(t('Name'), name), field(t('Street'), street)),
  home.node,
  el('div', { class: 'two top-align' }, field(t('Owner or tenant (optional)'), tenure),
    invited ? null : field(t('Referred by a volunteer (optional)'), referrer, t('Type their name.'))),
  adult, el('div', { class: 'consent' }, consentText()), agree, whatsapp,
  el('div', { class: 'actions' }, button(sendLabel, { kind: 'main', type: 'submit' }),
    invited
      ? button(t('Remove my details'), { onclick: () => confirmBox(t('Remove your details?'), t('Your name and number are deleted. You can join later with the same number.'), t('Remove'),
        async () => { await api('/profile/delete', {}); go('#/login'); }) })
      : button(t('Cancel'), { onclick: async () => { await api('/signout', {}); go('#/login'); } })));

  const side = [
    el('div', {}, el('h1', { text: invited ? t('A volunteer added you') : t('Join your neighbours') }),
      el('p', { class: 'lead', text: invited ? t('Check your details and agree, and you are in. Nothing is shown to others until you do.') : t('An admin checks each request. The rest of the site opens once you are approved.') })),
    el('p', { class: 'mut', text: t('Number verified: +91 {phone}', { phone: phone(session.phone) }) }),
    link(t('Emergency numbers'), '#/urgent', { icon: 'phone', kind: 'dark' }),
    link(t('See the map'), '#/map', { icon: 'map', kind: 'dark' }),
  ];
  return { title: t('Join'), bare: true, body: authFrame(side, [el('h2', { text: invited ? t('Confirm your details') : t('Your details') }), body]) };
}
