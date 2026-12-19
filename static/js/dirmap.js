// The Directory's map: our streets with a number on each, and the chosen street's marked buildings.
// No people and no houses are ever drawn here.
import { el, svg, button } from './ui.js';
import { t } from './i18n.js';
import { MapView, typeOf } from './basemap.js';

const PREFERRED = { s1: 0.24, s2: 0.22, s3: 0.2, s4: 0.2, bk: 0.7, rg: 0.62 };  // where along a street its label sits
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export async function directoryMap({ onStreet, onBuilding }) {
  const stage = el('div', { class: 'mapstage full' });
  let model = null;  // { streets: [{id, text, name, dim, open}], selected, buildings: [{name, at}], building }
  let shownStreet = null;
  const view = await MapView.create(stage, { onTap: tap, paint });
  view.svg.classList.add('dirmap');
  view.svg.setAttribute('aria-label', t('Map of the streets, with a number on each'));

  function chosen(node) {
    const building = node.closest('[data-building]'), street = node.closest('[data-street]');
    if (building) onBuilding(building.getAttribute('data-building'));
    else if (street) onStreet(street.getAttribute('data-street'));
  }
  function tap(node) { chosen(node); }
  view.svg.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    chosen(e.target);
  });

  function paint(v, u) {
    v.marks.replaceChildren();
    if (!model) return;
    const lines = svg('g', {}), labels = svg('g', {}), marks = svg('g', {});
    v.marks.append(lines, labels, marks);
    const vb = v.vb, size = v.size(), taken = [];
    const screen = (q) => [(q.x - vb[0]) / u, (q.y - vb[1]) / u];
    v.ruler.font = '600 12px Jakarta, TamilUI, sans-serif';

    // buildings first, so street labels keep clear of them
    for (const b of model.buildings) {
      const m = v.toXY(b.at), on = b.name === model.building, r = on ? 13 : 10, kind = typeOf('apartment');
      const g = svg('g', { class: 'mark', 'data-building': b.name, tabindex: 0, role: 'button', 'aria-label': b.name, transform: 'translate(' + m[0] + ' ' + m[1] + ') scale(' + u + ')' },
        svg('circle', { r, fill: kind.color, stroke: on ? '#121212' : '#fff', 'stroke-width': on ? 3 : 2 }),
        svg('path', { d: kind.glyph, fill: '#fff', 'fill-rule': 'evenodd', transform: 'scale(' + r / 10 + ')' }));
      const [x, y] = screen({ x: m[0], y: m[1] }), half = v.ruler.measureText(b.name).width / 2 + 3;
      taken.push([x - r, y - r, x + r, y + r]);
      const spots = [[0, r + 13], [0, -r - 6]];
      const free = spots.find((s) => !taken.some((q) => overlaps([x - half, y + s[1] - 11, x + half, y + s[1] + 4], q))) || (on ? spots[0] : null);
      if (free) {
        taken.push([x - half, y + free[1] - 11, x + half, y + free[1] + 4]);
        g.append(svg('text', { x: free[0], y: free[1], 'text-anchor': 'middle', text: b.name }));
      }
      marks.append(g);
    }

    const order = [...model.streets].sort((a, b) => (a.id === model.selected) - (b.id === model.selected));
    for (const s of order) {
      const on = s.id === model.selected;
      // every stretch the base map draws for this street, side pieces included
      const parts = [...new Set([...v.svg.querySelectorAll('.ours[data-group="' + s.id + '"]')].map((p) => p.getAttribute('d')))];
      const g = svg('g', { class: 'street' + (s.dim ? ' dim' : ''), 'data-street': s.id });
      if (on) g.append(...parts.map((d) => svg('path', { d, class: 'casing' })));
      g.append(...parts.map((d) => svg('path', { d, class: 'line' + (on ? ' on' : '') + (s.open ? ' open' : '') })),
        ...parts.map((d) => svg('path', { d, class: 'touch' })));
      lines.append(g);
    }

    // the chosen street's label is placed first, so it wins any crowding
    for (const s of [...order].reverse()) {
      const line = v.svg.querySelector('[id^="our-' + s.id + '-"]');
      if (!line || (s.dim && s.id !== model.selected)) continue;
      const on = s.id === model.selected, total = line.getTotalLength();
      const w = v.ruler.measureText(s.text).width + 18, h = 24, want = (PREFERRED[s.id] ?? 0.5) * total;
      let spot = null;
      for (let step = 0; step <= 40 && !spot; step += 1) {
        const d = want + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * total / 20;
        if (d < 0 || d > total) continue;
        const q = line.getPointAtLength(d), [x, y] = screen(q), box = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        if (box[0] >= 4 && box[2] <= size[0] - 4 && box[1] >= 4 && box[3] <= size[1] - 4 && !taken.some((other) => overlaps(box, other))) spot = { q, box };
      }
      if (!spot) continue;
      taken.push(spot.box);
      labels.append(svg('g', { class: 'badge-mark' + (on ? ' on' : '') + (s.open ? ' open' : ''), 'data-street': s.id, tabindex: 0, role: 'button',
        'aria-label': s.name, 'aria-current': on ? 'true' : null, transform: 'translate(' + spot.q.x + ' ' + spot.q.y + ') scale(' + u + ')' },
        svg('rect', { x: -w / 2, y: -h / 2, width: w, height: h, rx: 12 }), svg('text', { y: 4.5, 'text-anchor': 'middle', text: s.text })));
    }
  }

  const node = el('div', { class: 'stage-wrap' }, stage,
    button(t('Whole area'), { small: true, class: 'btn small whole', onclick: () => view.go(view.d.views[0].box) }));

  return {
    node,
    // zoom: 'street' moves to the chosen street, 'whole' shows everything, nothing leaves the view alone
    update(next) {
      const moved = shownStreet !== null && shownStreet !== next.selected;
      const first = shownStreet === null;
      shownStreet = next.selected;
      model = next;
      if ((first && next.zoom === 'street') || moved) focus(next.selected);
      view.draw();
    },
    redraw() { view.draw(); },
  };

  function focus(id) {
    const found = view.d.views.find((x) => x.id === id);
    if (!found) return;
    const [x, y, w, h] = found.box, pad = 24;
    view.go([x - pad, y - pad, w + 2 * pad, h + 2 * pad]);
  }
}
