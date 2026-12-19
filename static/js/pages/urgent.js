// Government and emergency contacts. Open to everyone, signed in or not.
import { state, el, card } from '../ui.js';
import { t } from '../i18n.js';

function dial(contact) {
  const first = contact.numbers.match(/\d[\d -]*\d/);
  if (!first) return el('span', { class: 'mut', text: t(contact.numbers) });
  return el('a', { class: 'num', href: 'tel:' + first[0].replace(/\D/g, '') }, t(contact.numbers));
}

export function urgentList(onlyUrgent) {
  const rows = Object.values(state.content.contacts).filter((c) => !onlyUrgent || c.urgent);
  return el('ul', { class: 'contacts' }, rows.map((c) => el('li', {},
    el('span', {}, el('span', { text: t(c.name) }), c.note && !onlyUrgent ? el('small', { text: t(c.note) }) : null), dial(c))));
}

export default async function urgent() {
  return { title: t('Emergency numbers'), body: el('div', { class: 'narrow' },
    card(null, null, urgentList(false)),
    el('p', { class: 'mut', text: t('These numbers will be checked again before launch.') })) };
}
