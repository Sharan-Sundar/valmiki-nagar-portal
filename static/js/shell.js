// The dark sidebar and top bar around every page.
import { state, el, api, icon, button, link, go, toast, closeModal, confirmBox, refresh } from './ui.js';
import { t, lang, setLang } from './i18n.js';

export function roleLabel(me) {
  if (!me) return '';
  if (me.status === 'pending') return t('Waiting for approval');
  if (me.status === 'invited') return t('Not yet joined');
  if (me.admin) return t('Admin');
  if (me.street_vol.length && me.group_vol.length) return t('Volunteer');
  if (me.street_vol.length) return t('Street volunteer');
  if (me.group_vol.length) return t('Group volunteer');
  return t('Resident');
}
export function isVolunteer() {
  const me = state.session.me;
  return !!me && me.status === 'active' && (me.admin || me.street_vol.length > 0 || me.group_vol.length > 0);
}

function badge(n) { return n ? el('span', { class: 'badge', text: n }) : null; }
function nav(name, label, href, on, count) {
  return el('a', { class: 'nav', href, 'aria-current': on ? 'page' : false }, name ? icon(name, 17) : null, el('span', { class: 'grow', text: label }), badge(count));
}

function sidebar(section, args) {
  const session = state.session;
  const me = session.me;
  const badges = session.badges || {};
  const items = [];
  const entry = (key, name, label, count, subs) => {
    const open = section === key && subs && subs.length > 1;
    items.push(nav(name, label, subs && subs.length ? subs[0][1] : '#/' + key, section === key, open ? 0 : count));
    if (open) {
      const chosen = args[0] || subs[0][0];
      items.push(el('div', { class: 'sub' }, subs.map(([id, href, text, n]) => nav(null, text, href, chosen === id, n))));
    }
  };
  if (session.state === 'active') {
    const volunteer = isVolunteer();
    entry('home', 'house', t('Home'));
    const issueSubs = [];
    if (volunteer) issueSubs.push(['triage', '#/issues/triage', t('To triage'), badges.issues]);
    issueSubs.push(['local', '#/issues/local', t('Local'), 0], ['area', '#/issues/area', t('Area-wide'), 0]);
    entry('issues', 'circle-alert', t('Issues'), badges.issues, issueSubs);
    entry('community', 'megaphone', t('Community'), 0, [['board', '#/community/board', t('Board')], ['groups', '#/community/groups', t('Groups')],
      ['services', '#/community/services', t('Services')], ['records', '#/community/records', t('Records')]]);
    entry('map', 'map', t('Map'));
    const dir = [['members', '#/directory/members', t('Members'), 0]];
    if (me.admin) {
      dir.push(['approvals', '#/directory/approvals', t('Approvals'), badges.approvals],
        ['whatsapp', '#/directory/whatsapp', t('WhatsApp group'), badges.whatsapp], ['log', '#/directory/log', t('Activity log'), 0]);
    }
    entry('directory', 'book-user', t('Directory'), (badges.approvals || 0) + (badges.whatsapp || 0), dir);
  } else {
    if (session.state === 'pending') entry('home', 'house', t('Home'));
    else if (session.state === 'visitor') items.push(nav('user-round', t('Sign in or join'), '#/login', false));
    else items.push(nav('user-round', t('Join'), '#/join', false));
    entry('map', 'map', t('Map'));
  }
  const foot = [nav('phone', t('Emergency numbers'), '#/urgent', section === 'urgent')];
  if (session.state === 'active' || session.state === 'pending') foot.push(nav('user-round', t('My profile'), '#/profile', section === 'profile'));
  return el('aside', { class: 'side' },
    el('a', { class: 'brand', href: '#/' }, 'Valmiki Nagar Residents', el('small', { text: t('Community') })),
    el('nav', { 'aria-label': t('Pages') }, items), el('nav', { class: 'foot' }, foot));
}

export function languageToggle() {
  const option = (code, label) => el('button', { type: 'button', class: 'langbtn', 'aria-pressed': String(lang() === code), lang: code,
    onclick: () => { setLang(code); refresh(); } }, label);
  return el('div', { class: 'lang', role: 'group', 'aria-label': 'Language' }, option('en', 'EN'), el('span', { text: '|' }), option('ta', 'தமிழ்'));
}

// "Sample data" opens the demonstration controls. They are not part of the real site.
export function demoMenu() {
  const wrap = el('div', { class: 'demo' });
  const toggle = el('button', { type: 'button', class: 'samplechip', 'aria-expanded': 'false' }, icon('flask-conical', 14), t('Sample data'));
  let panel = null;
  const close = () => {
    if (!panel) return;
    panel.remove();
    panel = null;
    toggle.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', outside, true);
  };
  const outside = (event) => { if (!wrap.contains(event.target)) close(); };
  const switchTo = async (id) => {
    close();
    closeModal();
    await api('/demo/switch', { id });
    go(id ? '#/' : '#/login');
    await refresh();
  };
  toggle.addEventListener('click', async () => {
    if (panel) { close(); return; }
    const { people } = await api('/demo');
    const mine = state.session.me?.id || '';
    const row = (id, name, label) => el('button', { type: 'button', class: 'demo-row', 'data-person': id, 'aria-pressed': String(id === mine), onclick: () => switchTo(id) },
      el('b', { text: name }), el('span', { class: 'mut', text: label }));
    panel = el('div', { class: 'demo-panel card' },
      el('p', { class: 'demo-title', text: t('View the site as') }),
      row('', t('Visitor'), t('Signed out')),
      people.map((p) => row(p.id, p.name, t(p.label))),
      el('button', { type: 'button', class: 'demo-row reset', onclick: () => {
        close();
        confirmBox(t('Reset sample data?'), t('Everything changed during this demonstration goes back to the start.'), t('Reset'), async () => {
          await api('/demo/reset', {});
          toast(t('Sample data reset'));
          await refresh();
        });
      } }, el('b', {}, icon('rotate-ccw', 15), ' ', t('Reset sample data'))),
      el('p', { class: 'mut demo-note', text: t('For the demonstration only. All names and numbers are invented.') }));
    wrap.append(panel);
    toggle.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', outside, true);
  });
  wrap.append(toggle);
  return wrap;
}

function topbar(page, section, args) {
  const session = state.session;
  const me = session.me;
  const right = [demoMenu(), languageToggle()];
  if (session.state === 'active' && !(section === 'issues' && args[0] === 'report')) {
    right.push(link(t('Report a problem'), '#/issues/report', { kind: 'main', icon: 'plus' }));
  }
  if (me) {
    right.push(el('a', { class: 'who', href: session.state === 'invited' ? '#/join' : '#/profile' },
      el('span', { class: 'avatar', text: me.name.slice(0, 2).toUpperCase() }),
      el('span', {}, el('b', { text: me.name }), el('small', { text: roleLabel(me) }))));
  } else {
    right.push(link(session.state === 'new' ? t('Join') : t('Sign in or join'), session.state === 'new' ? '#/join' : '#/login', { kind: 'main' }));
  }
  return el('header', { class: 'top' }, el('h1', { text: page.title }), el('div', { class: 'top-right' }, right));
}

export function shell(section, args, page) {
  if (page.bare) return page.body;
  return el('div', { class: 'app' }, sidebar(section, args),
    el('div', { class: 'content' }, topbar(page, section, args), el('main', { class: 'body' + (page.flush ? ' flush' : ''), 'data-scroll': !page.flush }, page.body)));
}
