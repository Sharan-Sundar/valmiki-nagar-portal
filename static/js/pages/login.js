// One door for signing in and joining: mobile number, one-time code, then the form if the number is new.
import { state, el, api, icon, button, link, form, field, input, refresh, go, phone } from '../ui.js';
import { t } from '../i18n.js';
import { demoMenu, languageToggle } from '../shell.js';
import { urgentList } from './urgent.js';

let pending = null;  // { phone, code } while waiting for the code

export function authFrame(side, main) {
  return el('div', { class: 'auth' },
    el('aside', { class: 'auth-side' }, el('div', { class: 'brand' }, 'Valmiki Nagar Residents', el('small', { text: t('Community') })), side),
    el('main', { class: 'auth-main', 'data-scroll': true }, el('div', { class: 'auth-top' }, demoMenu(), languageToggle()), el('div', { class: 'auth-box' }, main)));
}

export default async function login() {
  const gets = [
    ['circle-alert', t('Report & resolve'), t('Flag neighbourhood problems and track them step-by-step until they’re solved.')],
    ['megaphone', t('Stay in the loop'), t('Never miss local events, announcements, or volunteer updates.')],
    ['users', t('Find trusted help'), t('Discover active community groups, street volunteers, and reliable service providers.')],
    ['map', t('Living local map'), t('Explore a shared map of Valmiki Nagar’s flora, fauna and heritage.')],
  ];
  const side = [
    el('div', { class: 'auth-hero' },
      el('div', {}, el('h1', { text: t('Your neighbourhood, all in one place.') }),
        el('p', { class: 'lead', text: t('One hub to improve, organise, and celebrate Valmiki Nagar.') })),
      el('ul', { class: 'gets' }, gets.map(([name, title, detail]) => el('li', {},
        el('span', { class: 'gets-icon' }, icon(name, 18)),
        el('div', {}, el('b', { text: title }), el('p', { text: detail })))))),
    el('section', { class: 'auth-urgent' },
      el('header', {}, el('h2', { text: t('Emergency numbers') }), el('span', { class: 'mut', text: t('No sign-in needed.') })),
      urgentList(true)),
  ];

  const main = [
    el('h2', { text: t('Sign in or join') }),
    el('div', { class: 'why' }, el('b', { text: t('Why we ask for your number') }),
      el('p', { text: t('It is how you sign in. Only admins and volunteers of groups you join can see it, plus the volunteer who follows up on a problem you report.') })),
  ];

  if (!pending) {
    const number = input({ type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', placeholder: t('Mobile number'), maxlength: 15, 'aria-label': t('Mobile number') });
    main.push(form(async () => {
      const sent = await api('/otp', { phone: number.value });
      pending = { phone: sent.phone, code: sent.demo_code };
      await refresh();
    }, el('div', { class: 'phonebox' }, el('b', { text: '+91' }), number), button(t('Send code'), { kind: 'main wide', type: 'submit' }),
    el('p', { class: 'mut', text: t('Demonstration: no message is sent. Any 10 digit number works.') })));
  } else {
    const code = input({ inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'input code' });
    main.push(form(async () => {
      const session = await api('/verify', { phone: pending.phone, code: code.value });
      pending = null;
      go(session.state === 'active' || session.state === 'pending' ? '#/home' : '#/join');
    }, field(t('Code sent to +91 {phone}', { phone: phone(pending.phone) }), code, t('This is a demonstration. The code is {code}.', { code: pending.code })),
    button(t('Verify'), { kind: 'main wide', type: 'submit' }),
    button(t('Change number'), { kind: 'plain', onclick: () => { pending = null; refresh(); } })));
  }
  main.push(link(t('See the map'), '#/map', { kind: 'wide', icon: 'map' }));
  return { title: t('Sign in'), bare: true, body: authFrame(side, main) };
}
