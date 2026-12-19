// Start-up and page routing. The address after # names the page, for example #/issues/triage.
import { state, el, api, onRefresh, closeModal, button } from './ui.js';
import { shell } from './shell.js';
import { t } from './i18n.js';
import login from './pages/login.js';
import join from './pages/join.js';
import home from './pages/home.js';
import urgent from './pages/urgent.js';
import issues from './pages/issues.js';
import community from './pages/community.js';
import directory from './pages/directory.js';
import profile from './pages/profile.js';
import map from './pages/map.js';

const PAGES = { login, join, home, urgent, issues, community, directory, profile, map };
const ALLOWED = {
  visitor: ['login', 'map', 'urgent'],
  new: ['join', 'map', 'urgent'],
  pending: ['home', 'map', 'urgent', 'profile'],
  invited: ['join', 'map', 'urgent'],
  active: ['home', 'issues', 'community', 'directory', 'profile', 'map', 'urgent'],
};
const FIRST = { visitor: 'login', new: 'join', pending: 'home', invited: 'join', active: 'home' };

const root = document.getElementById('app');
let sequence = 0;
let shownAt = '';

async function render() {
  const mine = ++sequence;
  try {
    if (!state.content) state.content = await api('/content');
    state.session = await api('/session');
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    let name = parts.shift();
    if (!ALLOWED[state.session.state].includes(name)) {
      name = FIRST[state.session.state];
      parts.length = 0;
      history.replaceState(null, '', '#/' + name);
    }
    const page = await PAGES[name](parts);
    if (mine !== sequence) return;
    const same = shownAt === location.hash;
    if (!same) closeModal();
    const kept = same ? [...root.querySelectorAll('[data-scroll]')].map((n) => n.scrollTop) : [];
    root.replaceChildren(shell(name, parts, page));
    [...root.querySelectorAll('[data-scroll]')].forEach((n, i) => { n.scrollTop = kept[i] || 0; });
    shownAt = location.hash;
    document.title = (page.title ? page.title + ' · ' : '') + 'Valmiki Nagar Residents';
    if (page.ready) page.ready();
  } catch (error) {
    if (mine !== sequence) return;
    root.replaceChildren(el('div', { class: 'broken card' }, el('h1', { text: t('This page could not be shown') }),
      el('p', { text: error.message }), button(t('Try again'), { kind: 'main', onclick: render })));
    console.error(error);
  }
}

onRefresh(render);
window.addEventListener('hashchange', render);
render();
