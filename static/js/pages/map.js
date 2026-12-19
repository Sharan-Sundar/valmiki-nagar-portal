// The map: streets and landmarks for everyone; tags, issues and events for members; tagging for volunteers.
import { state, el, svg, api, icon, button, link, tag as pill, empty, field, input, textarea, select, form, toast, refresh, streetName,
  STATUS, ago, placeOf, dayOnly, clock } from '../ui.js';
import { t, lang } from '../i18n.js';
import { MapView, TYPES, CATEGORIES, typeOf, typeIcon, categoryOf } from '../basemap.js';
import { postWhen, postAudience } from './community.js';

const SEES = { everyone: 'Everyone, including visitors', members: 'Members', nature: 'Nature Group', volunteers: 'Volunteers and admins' };
const ISSUE = { color: '#C2410C', glyph: 'M-1.4-5.5H1.4L.9 1.5H-.9ZM-1.4 3.2h2.8V6h-2.8Z', label: 'Issue' };
const EVENT = { color: '#5B3FA8', glyph: 'M-5-3.5H5V5.5H-5ZM-3.5-6h2v2h-2zM1.5-6h2v2h-2zM-3-0.5v4h6v-4z', label: 'Event' };

// what is happening now gets slow movement on the map: an event dated today, a tree in bloom
const happening = (x) => (x.record === 'event' && x.today ? 'today' : !x.record && x.type === 'tree' && x.bloom ? 'bloom' : '');
const NOW_LABEL = { today: 'Today', bloom: 'In bloom' };
const treeSize = (base, ppm) => Math.max(base * 0.75, Math.min(3.5 * ppm, 22));

// the map is redrawn while it is moved; starting part way through keeps the rhythm unbroken
function beat(node, seconds, lead = 0) {
  node.style.animationDelay = -((performance.now() / 1000 + lead) % seconds) + 's';
  return node;
}
function movement(kind, radius) {
  if (kind === 'today') {
    return svg('g', {}, beat(svg('circle', { class: 'ring', r: radius, stroke: EVENT.color }), 2.4),
      beat(svg('circle', { class: 'ring second', r: radius, stroke: EVENT.color }), 2.4, 1.2));
  }
  const r = Math.max(radius, 8);
  return svg('g', {}, beat(svg('g', { class: 'petals' }, [0, 60, 120, 180, 240, 300].map((a) =>
    svg('ellipse', { cy: -r * 1.4, rx: r * 0.5, ry: r * 0.75, transform: 'rotate(' + a + ')' }))), 3.6));
}

let page = null;  // kept between visits, so the view stays where you left it

export default async function mapPage(args) {
  const me = state.session.me;
  const key = [me?.id || '', state.session.state, lang()].join('|');
  const data = await api('/map');
  if (!page || page.key !== key) page = await build(key);
  page.load(data, args[0]);
  return { title: t('Map'), flush: true, body: page.node, ready: () => page.ready() };
}

async function build(key) {
  let data = { tags: [], issues: [], events: [], can: { edit: false, suggest: [] } };
  let view = null, selected = null, place = null, mode = null, draft = [], editing = false, query = '', focus = null, street = 'all';
  let cat = '', sub = '';  // the chosen filter: a category, and one type inside it; empty means everything
  let wholeArea = () => {};  // set with the tools above the map

  const stage = el('div', { class: 'mapstage full' });
  const holder = el('div', { class: 'stage-wrap' }, stage);
  const banner = el('div', { class: 'banner', hidden: true });
  holder.append(banner);
  const panel = el('aside', { class: 'map-panel', 'data-scroll': true });
  const tools = el('div', { class: 'map-tools' });
  const legend = el('div', { class: 'legend' }, [['#FFDF7E', 'Our streets'], ['#fff', 'Other roads'], ['#D9D2C5', 'Building'], ['#EBE6DA', 'Residential compound'],
    ['#B9DDB4', 'Park'], ['#CFE5A9', 'Play or open ground'], ['#F5E3B3', 'Sand'], ['#B5D8EC', 'Sea'], ['#D8DEE9', 'Water works']]
    .map(([colour, label]) => el('span', {}, el('i', { style: 'background:' + colour }), t(label))));
  const bar = el('div', { class: 'map-filter', hidden: true });
  const node = el('div', { class: 'mapview' }, bar, el('div', { class: 'mappage' }, el('div', { class: 'map-main' }, tools, holder, legend), panel));

  view = await MapView.create(stage, { onTap: tap, paint });
  document.fonts.onloadingdone = () => view.draw();  // names are measured again once a font has arrived

  /* ---------- what is on show ---------- */
  const anchor = (x) => (x.geom === 'area' ? middle(x.pts) : x.at);
  const middle = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
  function things() {
    const out = data.tags.map((x) => ({ ...x, key: x.id, kindKey: x.type, kind: typeOf(x.type) }));
    out.push(...data.issues.map((x) => ({ ...x, key: x.id, kindKey: '_issue', kind: { ...ISSUE, rank: 0 }, name: x.title, geom: 'point', record: 'issue', note: '' })));
    out.push(...data.events.map((x) => ({ ...x, key: x.id, kindKey: '_event', kind: { ...EVENT, rank: 0 }, name: x.title, geom: 'point', record: 'event', note: x.text })));
    return out;
  }
  const inFilter = (x) => (!cat || categoryOf(x.kindKey) === cat) && (!sub || x.kindKey === sub);
  function shown() {
    const q = query.toLowerCase();
    return things().filter((x) => (inFilter(x) || x.key === selected) && (!q || (x.name + ' ' + (x.note || '') + ' ' + t(x.kind.label)).toLowerCase().includes(q)))
      .sort((a, b) => a.kind.rank - b.kind.rank || a.name.localeCompare(b.name));
  }
  const find = (key_) => things().find((x) => x.key === key_);

  /* ---------- the filter above the map: one choice at a time ---------- */
  function typesIn(id, all) {
    const keys = [...new Set(all.filter((x) => categoryOf(x.kindKey) === id).map((x) => x.kindKey))];
    const place = (k) => { const i = Object.keys(TYPES).indexOf(k); return i < 0 ? Object.keys(TYPES).length : i; };  // as listed in TYPES
    return keys.sort((a, b) => place(a) - place(b) || a.localeCompare(b));
  }
  function choose(nextCat, nextSub) {
    cat = nextCat;
    sub = nextSub;
    paintBar();
    // an open form stays as it is; while picking a spot only the list changes
    if (editing || mode) { if (!editing) listPanel(); view.draw(); return; }
    back();
    // if nothing of the chosen kind is on screen, step back to the whole area
    const list = shown(), [x0, y0, w, h] = view.vb;
    const onScreen = (x) => { const [px, py] = view.toXY(anchor(x)); return px > x0 && px < x0 + w && py > y0 && py < y0 + h; };
    if (list.length && !list.some(onScreen)) wholeArea();
  }
  function paintBar() {
    bar.hidden = state.session.state !== 'active';  // others see only landmarks, so there is nothing to filter
    const all = things();
    if (cat && sub && !all.some((x) => x.kindKey === sub)) sub = '';
    const chip = (label, count, on, pick, mark, attrs) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(on), onclick: pick, ...attrs },
      mark, label, el('span', { class: 'n', text: count }));
    const top = el('div', { class: 'chips', role: 'group', 'aria-label': t('Show on the map') },
      chip(t('All'), all.length, !cat, () => choose('', ''), null, { 'data-cat': 'all' }),
      CATEGORIES.map((c) => chip(t(c.label), all.filter((x) => categoryOf(x.kindKey) === c.id).length, cat === c.id, () => choose(c.id, ''),
        marker({ kindKey: c.icon, kind: c.icon === '_issue' ? ISSUE : c.icon === '_event' ? EVENT : typeOf(c.icon) }), { 'data-cat': c.id })));
    const current = CATEGORIES.find((c) => c.id === cat);
    const types = current?.all ? typesIn(cat, all) : [];
    const inside = types.length > 1 ? el('div', { class: 'chips inside', role: 'group', 'aria-label': t(current.label) },
      chip(t(current.all), all.filter((x) => categoryOf(x.kindKey) === cat).length, !sub, () => choose(cat, ''), null, { 'data-type': 'all' }),
      types.map((key) => chip(t(typeOf(key).plural), all.filter((x) => x.kindKey === key).length, sub === key, () => choose(cat, key),
        typeIcon(key), { 'data-type': key }))) : null;
    bar.replaceChildren(...[top, inside].filter(Boolean));
  }
  // the name of what is on show, for the head of the list
  const filterName = () => t(sub ? typeOf(sub).plural : cat ? CATEGORIES.find((c) => c.id === cat).label : 'Everything');

  function paint(v, u, ppm, c) {
    v.areas.replaceChildren();
    v.marks.replaceChildren();
    v.draft.replaceChildren();
    const taken = v.streetNameBoxes(), narrow = ppm < 0.62, list = shown(), vb = v.vb;
    for (const x of list) {
      if (x.geom !== 'area') continue;
      const soft = x.type === 'ground' ? '#9CCB8C' : x.type === 'tree' ? '#7DBB93' : x.kind.color;
      v.areas.append(svg('path', { class: 'area', 'data-tag': x.key, d: 'M' + x.pts.map((p) => v.toXY(p).join(' ')).join('L') + 'Z', fill: soft,
        'fill-opacity': x.type === 'ground' || x.type === 'tree' ? 0.7 : 0.28, stroke: x.kind.color, 'stroke-width': (x.key === selected ? 3.5 : 1.5) * u,
        'stroke-dasharray': x.status === 'waiting' ? 5 * u + ' ' + 4 * u : 'none' }));
    }
    const r = narrow ? 7.5 : 10;
    const points = list.map((x) => { const m = v.toXY(anchor(x)); return { x, m, now: happening(x), sx: (m[0] - vb[0]) / u, sy: (m[1] - vb[1]) / u }; })
      .filter((p) => p.sx > -60 && p.sx < c[0] + 60 && p.sy > -40 && p.sy < c[1] + 40);
    points.sort((a, b) => (b.x.key === selected) - (a.x.key === selected));
    for (const p of points) {
      const d = narrow && p.x.kind.rank > 1 && p.x.key !== selected ? 5 : r;
      if (p.x.geom !== 'area') taken.push([p.sx - d, p.sy - d, p.sx + d, p.sy + d, p.x.key]);
    }
    // "Today" and "In bloom" are placed before the names, so that names keep clear of them
    const pills = [], overlaps = (b, q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1];
    for (const p of points) {
      if (!p.now) continue;
      v.ruler.font = '700 11px Jakarta, TamilUI, sans-serif';
      const text = t(NOW_LABEL[p.now]), w = v.ruler.measureText(text).width + 16;
      const base = narrow && p.x.kind.rank > 1 && p.x.key !== selected ? 5 : r;
      const reach = p.now === 'bloom' ? Math.max(p.x.geom === 'area' ? base : treeSize(base, ppm), 8) * 2.3 : r + 4;
      // below the marker, or above it; left out if both would cover another label
      const spot = [reach + 1, -reach - 19].map((y) => ({ y, box: [p.sx - w / 2, p.sy + y, p.sx + w / 2, p.sy + y + 18, 'pill ' + p.x.key] }))
        .find((s) => !pills.some((q) => overlaps(s.box, q)));
      if (!spot) continue;
      pills.push(spot.box);
      taken.push(spot.box);
      p.pill = svg('g', { class: 'pill ' + p.now }, svg('rect', { x: -w / 2, y: spot.y, width: w, height: 18, rx: 9 }),
        svg('text', { x: 0, y: spot.y + 13, 'text-anchor': 'middle', text }));
    }
    const groups = points.map((p) => {
      const x = p.x, k = x.kind, sel = x.key === selected, waiting = x.status === 'waiting' && !x.record;
      const g = svg('g', { class: 'mark', 'data-tag': x.key, tabindex: 0, role: 'button',
        'aria-label': x.name + ', ' + t(k.label) + (p.now ? ', ' + t(NOW_LABEL[p.now]) : ''),
        transform: 'translate(' + p.m[0] + ' ' + p.m[1] + ') scale(' + u + ')' });
      let radius = narrow && k.rank > 1 && !sel ? 5 : r;
      if (x.geom !== 'area') {
        g.append(svg('circle', { r: 12, fill: 'transparent' }));
        if (x.type === 'tree' && !x.record) {
          radius = treeSize(radius, ppm);
          g.append(svg('circle', { r: radius, fill: '#2E8B57', 'fill-opacity': 0.85, stroke: sel ? '#121212' : '#14532D', 'stroke-width': sel ? 3 : 1, 'stroke-dasharray': waiting ? '4 3' : 'none' }),
            svg('circle', { r: 1.8, fill: '#14532D' }));
        } else if (x.record === 'issue') {
          radius = sel ? 13 : 10.5;
          g.append(svg('path', { d: 'M0 ' + -radius + 'L' + radius + ' 0 0 ' + radius + ' ' + -radius + ' 0Z', fill: k.color, stroke: sel ? '#121212' : '#fff', 'stroke-width': sel ? 3 : 2 }),
            svg('path', { d: k.glyph, fill: '#fff', transform: 'scale(.85)' }));
        } else {
          g.append(svg('circle', { r: sel ? r + 3 : radius, fill: waiting ? '#fff' : k.color, stroke: sel ? '#121212' : waiting ? k.color : '#fff', 'stroke-width': sel ? 3 : 2, 'stroke-dasharray': waiting ? '4 3' : 'none' }));
          if (radius > 5) g.append(svg('path', { d: k.glyph, fill: waiting ? k.color : '#fff', 'fill-rule': 'evenodd', transform: 'scale(' + radius / 10 + ')' }));
        }
      }
      const wanted = sel || ppm >= 3 || (ppm >= 1.4 && x.type !== 'tree') || (ppm >= 0.62 && k.rank <= 2 && !x.record) || (k.rank === 1 && ppm >= 0.38);
      if (wanted) {
        v.ruler.font = "600 12px Jakarta, TamilUI, sans-serif";
        const w = v.ruler.measureText(x.name).width + 6;
        // try below the marker, then above, right and left
        // an outlined area carries its name in the middle, unless blossom is there
        const spots = x.geom === 'area' ? [[0, p.now ? -Math.max(radius, 8) * 2.3 - 15 : -8]]
          : [[0, radius + 2], [0, -radius - 17], [radius + 3 + w / 2, -8], [-radius - 3 - w / 2, -8]];
        const boxes = spots.map((o) => [p.sx + o[0] - w / 2, p.sy + o[1], p.sx + o[0] + w / 2, p.sy + o[1] + 15]);
        let free = boxes.findIndex((b) => b[0] >= 0 && b[2] <= c[0] && !taken.some((q) => q[4] !== x.key && b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]));
        if (free < 0 && sel) free = 0;
        if (free >= 0) {
          taken.push([...boxes[free], x.key]);
          g.append(svg('text', { x: spots[free][0], y: spots[free][1] + 11, 'text-anchor': 'middle', text: x.name }));
        }
      }
      if (p.now) {
        g.prepend(movement(p.now, p.now === 'today' && sel ? r + 3 : radius));
        // an outlined group of trees has no marker, so give its blossom a centre
        if (x.geom === 'area') g.append(svg('circle', { r: 4, fill: '#14532D' }));
        if (p.pill) g.append(p.pill);
      }
      return { g, sel, now: !!p.now, rank: k.rank };
    });
    // drawn last, and so on top: the chosen mark, then whatever is happening now
    groups.sort((a, b) => a.sel - b.sel || a.now - b.now || b.rank - a.rank);
    for (const x of groups) v.marks.append(x.g);
    // size each "Today" or "In bloom" box to its words as they are actually drawn
    for (const words of v.marks.querySelectorAll('.pill text')) {
      const w = words.getComputedTextLength() + 16;
      words.previousSibling.setAttribute('x', -w / 2);
      words.previousSibling.setAttribute('width', w);
    }
    if (draft.length) {
      const pts = draft.map((p) => v.toXY(p));
      v.draft.append(svg('path', { d: 'M' + pts.map((p) => p.join(' ')).join('L') + (pts.length > 2 ? 'Z' : ''), fill: '#14618C', 'fill-opacity': 0.2, stroke: '#14618C', 'stroke-width': 2 * u }),
        pts.map((p) => svg('circle', { cx: p[0], cy: p[1], r: 5 * u, fill: '#fff', stroke: '#14618C', 'stroke-width': 2 * u })));
    }
  }

  /* ---------- the side panel ---------- */
  function address(id) {
    try { history.replaceState(null, '', id ? '#/map/' + id : '#/map'); } catch (e) { /* address stays as it was */ }
  }
  function unmark() { stage.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel')); }
  function show(...kids) { panel.replaceChildren(...kids.filter(Boolean)); panel.scrollTop = 0; }
  function back() { selected = null; place = null; editing = false; draft = []; unmark(); address(null); listPanel(); view.draw(); }
  const backButton = () => el('button', { type: 'button', class: 'back', onclick: back }, icon('arrow-left', 16), t('All tags'));

  function listPanel() {
    const list = el('ul', { class: 'tag-list' });
    const heading = el('h2', { class: 'list-head' });
    const fill = () => {
      const items = shown();
      heading.textContent = filterName() + ' · ' + items.length;
      list.replaceChildren(...items.map((x) => el('li', {}, el('button', { type: 'button', 'data-item': x.key, onclick: () => open(x.key, true) },
        marker(x), el('span', {}, el('span', { text: x.name }), el('small', { text: t(x.kind.label) + (x.status === 'waiting' && !x.record ? ' · ' + t('waiting for a check') : '')
          + (happening(x) ? ' · ' + t(NOW_LABEL[happening(x)]) : '') }))))));
      if (!items.length) list.replaceChildren(el('li', {}, empty(t(query ? 'Nothing matches.' : 'Nothing here yet.'))));
    };
    const toCheck = data.tags.filter((x) => x.can_approve || x.can_check_bloom);
    const visitor = state.session.state !== 'active';
    fill();
    show(
      nowBox(),
      visitor ? el('div', { class: 'notice-line' }, t('You are seeing streets and landmarks. Members see more.'), ' ',
        state.session.state === 'visitor' ? el('a', { href: '#/login' }, t('Sign in or join')) : null) : null,
      toCheck.length ? el('div', { class: 'check-box' }, el('b', { text: t('To check') + ' · ' + toCheck.length }),
        toCheck.map((x) => el('button', { type: 'button', class: 'btn small', 'data-check': x.id, onclick: () => open(x.id, true) },
          x.can_check_bloom ? t('{name}: in bloom?', { name: x.name }) : x.name))) : null,
      input({ type: 'search', placeholder: t('Search the map'), 'aria-label': t('Search the map'), value: query, oninput: (e) => { query = e.target.value.trim(); fill(); view.draw(); } }),
      heading, list);
  }
  // today's events (by time), then trees in bloom; follows the filter like the map and the list
  function nowBox() {
    const items = things().filter((x) => happening(x) && inFilter(x)).sort((a, b) =>
      (a.record ? 0 : 1) - (b.record ? 0 : 1) || (a.time || '').localeCompare(b.time || '') || a.name.localeCompare(b.name));
    if (!items.length) return null;
    return el('div', { class: 'now-box' }, el('h2', { text: t('Now on the map') }), el('ul', {}, items.map((x) => el('li', {},
      el('button', { type: 'button', 'data-now': x.key, onclick: () => open(x.key, true) }, marker(x), el('span', {}, el('span', { text: x.name }),
        el('small', { text: x.record ? t('Today') + (x.time ? ', ' + clock(x.time) : '') : t('In bloom') })))))));
  }
  function marker(x) {
    if (x.kindKey === '_issue' || x.kindKey === '_event') {
      return svg('svg', { viewBox: '-11 -11 22 22', class: 'dot', 'aria-hidden': 'true' },
        svg(x.kindKey === '_issue' ? 'path' : 'circle', x.kindKey === '_issue' ? { d: 'M0-11L11 0 0 11-11 0Z', fill: x.kind.color } : { r: 10, fill: x.kind.color }),
        svg('path', { d: x.kind.glyph, fill: '#fff', 'fill-rule': 'evenodd', transform: 'scale(.85)' }));
    }
    return typeIcon(x.kindKey);
  }

  // the flowers on a tree: volunteers and admins switch them on; members report and the Nature Group checks
  function bloomBox(x) {
    if (x.type !== 'tree' || x.status !== 'shown') return null;
    const step = (label, action, done, kind) => button(label, { kind, onclick: () => send('/tags/' + x.id + '/bloom', { action }, x.id, done) });
    const mark = (label, kind) => step(label, 'mark', t('Marked as in bloom'), kind);
    let line = '', buttons = [];
    if (x.bloom) {
      line = x.can_bloom ? t('In bloom until {date}', { date: dayOnly(x.bloom_until) }) : t('In bloom now');
      if (x.can_bloom) buttons = [mark(t('Still in bloom')), step(t('Flowering over'), 'end', t('Marked as over'), 'plain')];
    } else if (x.bloom_report) {
      if (x.can_check_bloom) {
        line = t('A member says it is in bloom.');
        buttons = [mark(t('Confirm bloom'), 'main'), step(t('Not in bloom'), 'dismiss', t('Saved'), 'plain')];
      } else if (x.bloom_report === 'mine') {
        line = t('Waiting for the Nature Group to check that it is in bloom.');
        buttons = [step(t('Withdraw'), 'dismiss', t('Withdrawn'), 'plain')];
      } else {
        line = t('Someone has reported that it is in bloom. Waiting for a check.');
        if (x.can_bloom) buttons = [mark(t('Mark as in bloom'))];
      }
    } else if (x.can_bloom) buttons = [mark(t('Mark as in bloom'))];
    else if (x.can_report_bloom) buttons = [step(t('It’s in bloom'), 'report', t('Sent to the Nature Group for a check.'))];
    if (!line && !buttons.length) return null;
    return el('div', { class: 'bloom-box' + (line ? ' on' : '') }, line ? el('p', { text: line }) : null,
      buttons.length ? el('div', { class: 'actions' }, buttons) : null);
  }

  function detailPanel(x) {
    const head = el('div', { class: 'tag-head' }, marker(x), el('div', {}, el('h2', { text: x.name }),
      el('p', { class: 'mut', text: t(x.kind.label) + (x.year ? ' · ' + x.year : '') })));
    if (x.record === 'issue') {
      return show(backButton(), head, el('p', { class: 'mut', text: placeOf(x) + ' · ' + t(STATUS[x.status]) + ' · ' + ago(x.created) }),
        link(t('Open the report'), '#/issues/id/' + x.id, { kind: 'main' }));
    }
    if (x.record === 'event') {
      return show(backButton(), head, x.today ? el('p', {}, pill(t('Today'), 'today')) : null,
        el('p', { class: 'mut', text: postAudience(x) + ' · ' + postWhen(x) }), x.text ? el('p', { text: x.text }) : null,
        link(t('Open the board'), '#/community/board', { kind: 'main' }));
    }
    const buttons = [];
    if (x.can_approve) buttons.push(button(t('Approve'), { kind: 'main', onclick: () => send('/tags/' + x.id + '/approve', {}, x.id, t('Approved')) }));
    if (x.can_edit) {
      buttons.push(button(t('Edit'), { onclick: () => tagForm(x, x) }));
      if (x.geom !== 'area') buttons.push(button(t('Move'), { onclick: () => startMode('move', x.id) }));
    }
    if (x.can_edit || x.can_approve) buttons.push(button(x.status === 'waiting' ? t('Reject') : t('Delete'), { kind: 'plain', onclick: () => confirmDelete(x) }));
    else if (x.mine && x.status === 'waiting') buttons.push(button(t('Withdraw'), { kind: 'plain', onclick: () => confirmDelete(x) }));
    return show(backButton(), head, x.note ? el('p', { text: x.note }) : null, bloomBox(x),
      el('p', { class: 'mut', text: t('Seen by: {who}', { who: t(SEES[x.see]) }) + (x.source === 'openstreetmap' ? '. ' + t('Starter tag from OpenStreetMap.') : '') }),
      x.status === 'waiting' ? el('div', { class: 'notice-line', text: x.can_approve ? t('Waiting for your check.')
        : x.type === 'turtle' && !data.can.nature ? t('Waiting for the Nature Group to check it. After that you will no longer see it here.')
          : t('Waiting for a volunteer to check it.') }) : null,
      el('div', { class: 'actions' }, buttons));
  }

  function open(id, move) {
    const x = find(id);
    if (!x) return;
    stopMode();
    selected = id;
    place = null;
    editing = false;
    unmark();
    address(id);
    detailPanel(x);
    if (move) view.centre(anchor(x), Math.min(view.vb[2], 190));
    view.draw();
  }

  function placeDetail(target, geo) {
    stopMode();
    selected = null;
    address(null);
    unmark();
    const what = target.getAttribute('data-what'), osm = target.getAttribute('data-osm') || '';
    const member = state.session.state === 'active';
    const name = what === 'Road' || member ? target.getAttribute('data-name') : '';
    if (target.classList.contains('bld') || target.classList.contains('land')) target.classList.add('sel');
    const at = target.getAttribute('data-at') ? target.getAttribute('data-at').split(',').map(Number) : geo;
    const tagged = data.tags.filter((x) => osm && x.osm === osm);
    const canAdd = data.can.edit || data.can.suggest.length;
    const building = what === 'Building';
    show(backButton(), el('div', {}, el('h2', { text: name || t(what) }), el('p', { class: 'mut', text: (name ? t(what) + ' · ' : '') + t('from OpenStreetMap') })),
      tagged.map((x) => button(x.name, { onclick: () => open(x.id) })),
      canAdd ? button(data.can.edit ? (building ? t('Tag this building') : t('Tag this spot')) : t('Suggest a tag here'), { kind: 'main',
        onclick: () => tagForm(null, { geom: 'point', at: building ? at : geo, osm, type: data.can.edit ? (building ? 'apartment' : /ground|Park/.test(what) ? 'ground' : '') : '' }) }) : null);
    view.draw();
  }

  function confirmDelete(x) {
    show(backButton(), el('h2', { text: t('Delete “{name}”?', { name: x.name }) }), el('div', { class: 'actions' },
      button(t('Delete'), { kind: 'danger', onclick: () => send('/tags/' + x.id + '/delete', {}, null, t('Deleted')) }),
      button(t('Keep it'), { onclick: () => open(x.id) })));
  }

  function tagForm(existing, start) {
    const edit = data.can.edit;
    editing = true;
    let keys = edit ? Object.keys(TYPES) : data.can.suggest.slice();
    if (edit) {
      // only the Nature Group can turn an existing tag into a turtle nest; anyone can send a new sighting
      if (existing && existing.type !== 'turtle' && !data.can.nature) keys = keys.filter((k) => k !== 'turtle');
      for (const x of data.tags) if (!keys.includes(x.type) && !TYPES[x.type]) keys.push(x.type);
    }
    const order = (k) => { const i = CATEGORIES.findIndex((c) => c.id === typeOf(k).cat); return i < 0 ? CATEGORIES.length : i; };
    keys.sort((a, b) => order(a) - order(b));
    const kind = select([['', t('Choose a type')], ...keys.map((k) => [k, t(typeOf(k).label)]), ...(edit ? [['__new', t('New type…')]] : [])],
      keys.includes(start.type) ? start.type : '', { name: 'type' });
    const newName = input({ maxlength: 40, name: 'newtype', placeholder: t('For example: Rain water drain') });
    const newWrap = field(t('Name of the new type'), newName, t('It will be listed under Places.'));
    const name = input({ maxlength: 80, value: start.name || '', name: 'name' });
    const listed = el('datalist', { id: 'apartment-names' });
    const nameWrap = field(t('Name'), name);
    const nameHint = el('span', { class: 'hint', text: t('Pick the name used in the Directory to show this building there.') });
    nameWrap.append(nameHint);
    if (edit) {
      api('/apartments').then(({ streets }) => listed.replaceChildren(...streets.flatMap((s) => s.apartments).map((a) => el('option', { value: a })))).catch(() => {});
    }
    const note = textarea({ maxlength: 500, value: start.note || '', name: 'note' });
    const year = input({ maxlength: 4, inputmode: 'numeric', value: start.year || '', name: 'year' });
    const yearWrap = field(t('Year (optional)'), year);
    const see = select([], null, { name: 'see' });
    const seeWrap = field(t('Who can see it'), see);
    const turtleNote = el('div', { class: 'notice-line', text: data.can.nature ? t('Only the Nature Group, its volunteer and admins see turtle nests.')
      : t('The Nature Group will check it. After that only they can see it.') });
    const sync = (initial) => {
      newWrap.hidden = kind.value !== '__new';
      yearWrap.hidden = kind.value !== 'memory';
      const building = edit && kind.value === 'apartment';
      nameHint.hidden = !building;
      if (building) name.setAttribute('list', listed.id); else name.removeAttribute('list');
      const options = Object.keys(SEES).filter((s) => (s !== 'everyone' || kind.value === 'landmark') && (s !== 'nature' || data.can.nature));
      see.replaceChildren(...options.map((s) => el('option', { value: s }, t(SEES[s]))));
      const wanted = initial && start.see ? start.see : typeOf(kind.value).see;
      see.value = options.includes(wanted) ? wanted : 'members';
      seeWrap.hidden = !edit || kind.value === 'turtle';
      turtleNote.hidden = kind.value !== 'turtle';
    };
    kind.addEventListener('change', () => sync(false));
    sync(true);
    const heading = existing ? t('Edit tag') : edit ? (start.geom === 'area' ? t('Tag this area') : t('New tag')) : t('Suggest a tag');
    show(backButton(), el('h2', { text: heading }), form(async () => {
      let type = kind.value === '__new' ? newName.value.trim() : kind.value;
      const same = Object.keys(TYPES).find((k) => TYPES[k].label.toLowerCase() === type.toLowerCase() || k === type.toLowerCase());
      if (same) type = same;
      if (!type || type === '__new') throw new Error(kind.value === '__new' ? t('Give the new type a name.') : t('Choose a type.'));
      if (!name.value.trim()) throw new Error(t('Give the tag a name.'));
      const doc = { type, name: name.value, note: note.value, see: see.value, geom: start.geom || 'point' };
      if (doc.geom === 'area') doc.pts = start.pts; else doc.at = start.at;
      if (start.osm) doc.osm = start.osm;
      if (type === 'memory' && year.value.trim()) doc.year = year.value.trim();
      const result = await api(existing ? '/tags/' + existing.id : '/tags', doc);
      const forNature = type === 'turtle' && !data.can.nature;
      finish(result.id, forNature ? t('Sent to the Nature Group for a check.') : edit ? t('Saved') : t('Sent. A volunteer will check it.'));
    }, field(t('Type'), kind), turtleNote, newWrap, nameWrap, listed, field(t('Note (optional)'), note), yearWrap, seeWrap,
    el('p', { class: 'mut', text: t('Tag places and nature, not people.') }),
    el('div', { class: 'actions' }, button(t(edit ? 'Save' : 'Send'), { kind: 'main', type: 'submit' }), button(t('Cancel'), { onclick: () => (existing ? open(existing.id) : back()) }))));
    draft = start.geom === 'area' && !existing ? start.pts : [];
    view.draw();
  }

  function finish(id, message) {
    editing = false;
    draft = [];
    selected = id;
    address(id);
    toast(message);
    refresh();
  }
  async function send(path, body, id, message) {
    try {
      await api(path, body);
      finish(id, message);
    } catch (error) {
      toast(error.message);
      refresh();
    }
  }

  /* ---------- adding and moving ---------- */
  function startMode(what, id) {
    mode = { what, id };
    draft = [];
    selected = id || null;
    unmark();
    if (!id) { address(null); listPanel(); }
    paintBanner();
    view.draw();
  }
  function stopMode() {
    if (mode) draft = [];
    mode = null;
    banner.hidden = true;
  }
  function paintBanner() {
    const cancel = button(t('Cancel'), { small: true, onclick: () => { stopMode(); view.draw(); } });
    let text, extra = [];
    if (mode.what === 'spot') text = t('Click the map where the tag belongs.');
    else if (mode.what === 'move') text = t('Click the new place for this tag.');
    else {
      text = draft.length < 3 ? t('Click the corners of the area ({n} of at least 3).', { n: draft.length }) : t('{n} corners. Click more, or press Done.', { n: draft.length });
      if (draft.length) extra.push(button(t('Undo'), { small: true, onclick: () => { draft.pop(); paintBanner(); view.draw(); } }));
      if (draft.length > 2) extra.push(button(t('Done'), { small: true, kind: 'main', onclick: () => { const pts = draft.slice(); stopMode(); tagForm(null, { geom: 'area', pts, type: 'ground' }); } }));
    }
    banner.replaceChildren(el('span', { text }), el('span', { class: 'row' }, extra, cancel));
    banner.hidden = false;
  }

  function tap(target, geo) {
    if (mode) {
      if (mode.what === 'spot') {
        const hit = target.closest('[data-osm]');
        const osm = hit && hit.classList.contains('bld') ? hit.getAttribute('data-osm') : '';
        stopMode();
        tagForm(null, { geom: 'point', at: geo, osm, type: osm && data.can.edit ? 'apartment' : '' });
      } else if (mode.what === 'move') {
        const x = find(mode.id);
        stopMode();
        if (x) send('/tags/' + x.id, { type: x.type, name: x.name, note: x.note, see: x.see, year: x.year || '', geom: 'point', at: geo }, x.id, t('Moved'));
      } else if (draft.length < 100) { draft.push(geo); paintBanner(); }
      view.draw();
      return;
    }
    if (editing) return;  // keep an open form until it is saved or cancelled
    const marked = target.closest('[data-tag]');
    if (marked) { open(marked.getAttribute('data-tag')); return; }
    const spot = target.closest('[data-what]');
    if (spot) placeDetail(spot, geo);
    else back();
  }

  /* ---------- tools above the map ---------- */
  function paintTools() {
    const views = view.d.views;
    const zoomTo = select(views.map((v) => [v.id, v.id === 'all' ? t('Whole area') : v.name]), street, { class: 'input compact', 'aria-label': t('Zoom to a street') });
    const focusStreet = () => view.svg.querySelectorAll('.ours').forEach((l) => { l.style.opacity = (street === 'all' || l.getAttribute('data-group') === street) ? 1 : 0.35; });
    zoomTo.addEventListener('change', () => { street = zoomTo.value; focusStreet(); view.go(views.find((v) => v.id === street).box); });
    wholeArea = () => { street = 'all'; zoomTo.value = 'all'; focusStreet(); view.go(views[0].box); };
    const whole = button(t('Reset view'), { icon: 'maximize', onclick: wholeArea });
    const add = [];
    if (data.can.edit) add.push(button(t('Tag a spot'), { kind: 'main', icon: 'plus', onclick: () => { editing = false; startMode('spot'); } }),
      button(t('Tag an area'), { onclick: () => { editing = false; startMode('area'); } }));
    else if (data.can.suggest.length) add.push(button(t('Suggest a tag'), { kind: 'main', icon: 'plus', onclick: () => { editing = false; startMode('spot'); } }));
    tools.replaceChildren(zoomTo, whole, el('span', { class: 'grow' }), ...add);
  }

  return {
    key,
    node,
    load(next, wanted) {
      data = next;
      paintTools();
      focus = null;
      if (mode) stopMode();
      editing = false;
      draft = [];
      if (wanted && find(wanted)) {
        if (selected !== wanted) focus = wanted;
        selected = wanted;
        if (!inFilter(find(wanted))) { cat = ''; sub = ''; }
        paintBar();
        detailPanel(find(wanted));
      } else {
        selected = null;
        paintBar();
        listPanel();
      }
    },
    ready() {
      if (focus) {
        const x = find(focus);
        if (x) view.centre(anchor(x), 190);
        focus = null;
      }
      view.draw();
    },
  };
}
