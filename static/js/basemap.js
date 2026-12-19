// Our own flat drawing of the area (made from OpenStreetMap data): a zoomable view, small previews and a place picker.
import { el, svg, button, icon } from './ui.js';
import { t } from './i18n.js';

export const TYPES = {
  landmark: { label: 'Landmark', plural: 'Landmarks', cat: 'places', color: '#A86B00', see: 'everyone', rank: 1, glyph: 'M0-6L1.8-1.9 6.2-1.5 2.9 1.5 3.9 5.9 0 3.6-3.9 5.9-2.9 1.5-6.2-1.5-1.8-1.9Z' },
  apartment: { label: 'Apartment', plural: 'Apartments', cat: 'apartments', color: '#14618C', see: 'members', rank: 2, glyph: 'M-4.5 5.5V-5.5H4.5V5.5ZM-2.5-3.5v2h2v-2zM.5-3.5v2h2v-2zM-2.5 0v2h2V0zM.5 0v2h2V0z' },
  health: { label: 'Health', plural: 'Health', cat: 'health', color: '#C2410C', see: 'members', rank: 3, glyph: 'M-1.8-5.5H1.8V-1.8H5.5V1.8H1.8V5.5H-1.8V1.8H-5.5V-1.8H-1.8Z' },
  shop: { label: 'Shop or food', plural: 'Shops and food', cat: 'places', color: '#7E3F98', see: 'members', rank: 4, glyph: 'M-5-2H5L4 6H-4ZM-2.6-2.8a2.6 2.6 0 0 1 5.2 0H1.3a1.3 1.3 0 0 0-2.6 0Z' },
  ground: { label: 'Open space', plural: 'Open spaces', cat: 'places', color: '#3E7D2E', see: 'members', rank: 5, glyph: 'M-5 5C-5-3 0-6 6-6 6 1 2 5-3 4L-4 6Z' },
  bird: { label: 'Bird', plural: 'Birds', cat: 'fauna', color: '#7A5A12', see: 'members', rank: 6, suggest: true, glyph: 'M-6-1Q-3-5 0-1Q3-5 6-1Q3-2.5 0 3Q-3-2.5-6-1Z' },
  animal: { label: 'Animal', plural: 'Animals', cat: 'fauna', color: '#7C3A1D', see: 'members', rank: 6, suggest: true, glyph: 'M0 0C2.6 0 4.6 2.6 4 4.6C3.4 6.4 1.6 5.2 0 5.2S-3.4 6.4-4 4.6C-4.6 2.6-2.6 0 0 0ZM-4.4-3.4a1.5 1.7 0 1 0 .01 0ZM-1.6-6a1.5 1.7 0 1 0 .01 0ZM1.6-6a1.5 1.7 0 1 0 .01 0ZM4.4-3.4a1.5 1.7 0 1 0 .01 0Z' },
  turtle: { label: 'Turtle nest', plural: 'Turtle nests', cat: 'fauna', color: '#0F766E', see: 'nature', rank: 6, suggest: true, glyph: 'M-4 2a4 4.5 0 0 1 8 0ZM4 0h2.5v2.5H4ZM-3.5 3h2v2h-2zM1.5 3h2v2h-2z' },
  memory: { label: 'Memory', plural: 'Memories', cat: 'memories', color: '#9A3208', see: 'members', rank: 7, suggest: true, glyph: 'M-6-5H6V3H0L-3.5 6V3H-6Z' },
  tree: { label: 'Tree', plural: 'Trees', cat: 'flora', color: '#1F7A4C', see: 'members', rank: 9, suggest: true, glyph: 'M0-6a4.5 4.5 0 0 1 1 8.9V6H-1V2.9A4.5 4.5 0 0 1 0-6Z' },
};
// The Map page's filter, in the order shown. `icon` is the type whose marker stands for the category.
export const CATEGORIES = [
  { id: 'issues', label: 'Issues', icon: '_issue' },
  { id: 'events', label: 'Events', icon: '_event' },
  { id: 'flora', label: 'Flora', all: 'All flora', icon: 'tree' },
  { id: 'fauna', label: 'Fauna', all: 'All fauna', icon: 'bird' },
  { id: 'apartments', label: 'Apartments', icon: 'apartment' },
  { id: 'health', label: 'Health', icon: 'health' },
  { id: 'places', label: 'Places', all: 'All places', icon: 'landmark' },
  { id: 'memories', label: 'Memories', icon: 'memory' },
];
const OTHER = { cat: 'places', color: '#374151', see: 'members', rank: 8, glyph: 'M0-3.5a3.5 3.5 0 1 0 .01 0Z' };
export function typeOf(key) {
  if (Object.prototype.hasOwnProperty.call(TYPES, key)) return TYPES[key];
  return { ...OTHER, label: key, plural: key };
}
// types that volunteers make up are listed under Places
export const categoryOf = (key) => (key === '_issue' ? 'issues' : key === '_event' ? 'events' : typeOf(key).cat);
export function typeIcon(key) {
  const kind = typeOf(key);
  return svg('svg', { viewBox: '-11 -11 22 22', class: 'dot', 'aria-hidden': 'true' },
    svg('circle', { r: 10, fill: kind.color }), svg('path', { d: kind.glyph, fill: '#fff', 'fill-rule': 'evenodd' }));
}

let loading = null;
let copies = 0;
export function loadBase() {
  if (!loading) {
    loading = Promise.all([
      fetch('/static/basemap.svg').then((r) => r.text()),
      fetch('/static/mapdata.json').then((r) => r.json()),
    ]).then(([text, data]) => ({ drawing: new DOMParser().parseFromString(text, 'image/svg+xml').documentElement, data }));
    loading.catch(() => { loading = null; });
  }
  return loading;
}
const project = (d, p) => [(p[1] - d.W) * d.KX, (d.N - p[0]) * d.KY];

// A small still picture centred on one place.
export async function miniMap(at, { span = 150, height = 130, color = '#C2410C' } = {}) {
  const { drawing, data } = await loadBase();
  const node = document.importNode(drawing, true);
  node.querySelectorAll('.lbl, path[id]').forEach((n) => n.remove());
  const [x, y] = project(data, at);
  const wide = span * 1.9;
  node.setAttribute('viewBox', [x - wide / 2, y - span / 2, wide, span].join(' '));
  node.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  node.setAttribute('class', 'basemap mini');
  node.setAttribute('aria-hidden', 'true');
  node.append(svg('circle', { cx: x, cy: y, r: span / 24, fill: color, stroke: '#fff', 'stroke-width': span / 60 }));
  return el('div', { class: 'minimap', style: 'height:' + height + 'px' }, node);
}

export class MapView {
  static async create(stage, options) { return new MapView(await loadBase(), stage, options); }

  constructor({ drawing, data }, stage, options = {}) {
    this.d = data;
    this.o = options;
    this.stage = stage;
    this.svg = document.importNode(drawing, true);
    this.svg.setAttribute('class', 'basemap live');
    this.svg.setAttribute('role', 'img');
    this.svg.setAttribute('aria-label', t('Map of Valmiki Nagar showing streets, buildings, open ground, the beach and tags'));
    copies += 1;
    this.svg.querySelectorAll('path[id]').forEach((p) => { p.id = p.id + '-' + copies; });
    this.svg.querySelectorAll('textPath').forEach((p) => p.setAttribute('href', p.getAttribute('href') + '-' + copies));
    this.areas = this.svg.querySelector('[id="areas"]');
    this.marks = svg('g', {});
    this.draft = svg('g', {});
    this.credit = svg('text', { class: 'credit', 'text-anchor': 'end', text: '© OpenStreetMap contributors' });
    this.svg.append(this.marks, this.draft, this.credit);
    const zoomButton = (name, label, factor) => el('button', { type: 'button', 'aria-label': t(label), title: t(label), onclick: () => this.zoom(factor) }, icon(name, 18));
    stage.replaceChildren(this.svg, el('div', { class: 'zoom' }, zoomButton('plus', 'Zoom in', 0.65), zoomButton('minus', 'Zoom out', 1 / 0.65)));
    this.vb = [0, 0, data.w, data.h];
    this.wanted = data.views[0].box;
    this.frame = 0;
    this.ruler = document.createElement('canvas').getContext('2d');
    this.listen();
    this.sized = false;
    new ResizeObserver(() => {
      if (!stage.clientWidth) return;
      if (!this.sized) { this.sized = true; this.go(this.wanted); } else { this.vb = this.clamp(this.vb); this.draw(); }
    }).observe(stage);
  }

  toXY(p) { return project(this.d, p); }
  toGeo(p) { return [+(this.d.N - p[1] / this.d.KY).toFixed(6), +(p[0] / this.d.KX + this.d.W).toFixed(6)]; }
  size() { return [this.stage.clientWidth || 800, this.stage.clientHeight || 600]; }
  fullWidth() { const c = this.size(); return Math.max(this.d.w, this.d.h * c[0] / c[1]); }
  clamp(b) {
    const c = this.size(), a = c[0] / c[1], w = Math.max(40, Math.min(this.fullWidth(), b[2])), h = w / a;
    let cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2;
    cx = w >= this.d.w ? this.d.w / 2 : Math.max(w / 2, Math.min(this.d.w - w / 2, cx));
    cy = h >= this.d.h ? this.d.h / 2 : Math.max(h / 2, Math.min(this.d.h - h / 2, cy));
    return [cx - w / 2, cy - h / 2, w, h];
  }
  go(b) {
    this.wanted = b;
    if (!this.stage.clientWidth) return;  // runs once the map is on screen
    const c = this.size(), a = c[0] / c[1], w = Math.max(b[2], b[3] * a);
    this.vb = this.clamp([b[0] + b[2] / 2 - w / 2, b[1] + b[3] / 2 - w / a / 2, w, w / a]);
    this.draw();
  }
  centre(at, width = 170) { const m = this.toXY(at); this.go([m[0] - width / 2, m[1] - width / 4, width, width / 2]); }
  zoom(f, cx, cy) {
    const vb = this.vb;
    if (cx === undefined) { cx = vb[0] + vb[2] / 2; cy = vb[1] + vb[3] / 2; }
    const w = Math.max(40, Math.min(this.fullWidth(), vb[2] * f));
    f = w / vb[2];
    this.vb = this.clamp([cx - (cx - vb[0]) * f, cy - (cy - vb[1]) * f, vb[2] * f, vb[3] * f]);
    this.draw();
  }
  draw() { if (!this.frame) this.frame = requestAnimationFrame(() => this.render()); }
  at(x, y) {
    const r = this.svg.getBoundingClientRect(), vb = this.vb;
    return [vb[0] + (x - r.left) / r.width * vb[2], vb[1] + (y - r.top) / r.height * vb[3]];
  }

  // keep a street name on the visible part of its street
  placeOn(line, total, half, wanted, u) {
    const vb = this.vb, start = Math.max(half, Math.min(total - half, wanted));
    const inside = (d) => {
      const q = line.getPointAtLength(d), m = Math.min(half * 0.8, vb[2] * 0.2);
      return q.x > vb[0] + m && q.x < vb[0] + vb[2] - m && q.y > vb[1] + 12 * u && q.y < vb[1] + vb[3] - 12 * u;
    };
    if (inside(start)) return start;
    let best = start, score = Infinity;
    for (let d = half; d <= total - half; d += 6) {
      if (!inside(d)) continue;
      const q = line.getPointAtLength(d), far = Math.hypot(q.x - vb[0] - vb[2] / 2, q.y - vb[1] - vb[3] / 2);
      if (far < score) { score = far; best = d; }
    }
    return best;
  }

  render() {
    this.frame = 0;
    if (!this.stage.isConnected || !this.stage.clientWidth) return;
    const vb = this.vb, c = this.size(), u = vb[2] / c[0], ppm = 1 / u, narrow = ppm < 0.62;
    this.svg.setAttribute('viewBox', vb.join(' '));
    this.svg.querySelectorAll('.lbl').forEach((label) => {
      const minor = label.classList.contains('minor'), px = narrow ? (minor ? 9 : 11) : (minor ? 11 : 13);
      label.style.fontSize = px * u + 'px';
      label.style.strokeWidth = 3.5 * u + 'px';
      const p = label.querySelector('textPath');
      if (!p) {
        if (!label.dataset.x) label.dataset.x = label.getAttribute('x');
        label.setAttribute('x', Math.min(+label.dataset.x, vb[0] + vb[2] - 56 * u));
        return;
      }
      label.setAttribute('dy', 4 * u);
      p.textContent = narrow ? p.dataset.short : p.dataset.name;
      const line = this.svg.querySelector('[id="' + p.getAttribute('href').slice(1) + '"]');
      const total = line.getTotalLength(), length = p.getComputedTextLength(), half = length / 2;
      if (length <= total) p.setAttribute('startOffset', this.placeOn(line, total, half, p.dataset.at * total, u));
      label.style.visibility = (length > total || (minor && ppm < 1)) ? 'hidden' : 'visible';
    });
    this.credit.setAttribute('x', vb[0] + vb[2] - 6 * u);
    this.credit.setAttribute('y', vb[1] + vb[3] - 7 * u);
    this.credit.style.fontSize = 10 * u + 'px';
    this.credit.style.strokeWidth = 3 * u + 'px';
    if (this.o.paint) this.o.paint(this, u, ppm, c);
  }

  // screen boxes already used by street names, so tag names can avoid them
  streetNameBoxes() {
    const frame = this.svg.getBoundingClientRect(), out = [];
    this.svg.querySelectorAll('.lbl textPath').forEach((p) => {
      if (p.parentNode.style.visibility === 'hidden') return;
      const q = p.parentNode.getBoundingClientRect();
      out.push([q.left - frame.left, q.top - frame.top, q.right - frame.left, q.bottom - frame.top, null]);
    });
    return out;
  }

  listen() {
    const points = {};
    let moved = 0, many = false, tapped = null;
    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      if (!Object.keys(points).length) { moved = 0; many = false; } else many = true;
      points[e.pointerId] = [e.clientX, e.clientY];
      try { this.svg.setPointerCapture(e.pointerId); } catch (x) { /* not supported */ }
    });
    this.svg.addEventListener('pointermove', (e) => {
      const old = points[e.pointerId];
      if (!old) return;
      const ids = Object.keys(points), u = this.vb[2] / this.size()[0];
      if (ids.length === 1) {
        const dx = e.clientX - old[0], dy = e.clientY - old[1];
        moved += Math.abs(dx) + Math.abs(dy);
        points[e.pointerId] = [e.clientX, e.clientY];
        if (moved < 6) return;
        this.vb = this.clamp([this.vb[0] - dx * u, this.vb[1] - dy * u, this.vb[2], this.vb[3]]);
        this.draw();
      } else {
        const other = points[ids.find((i) => +i !== e.pointerId)];
        const was = Math.hypot(old[0] - other[0], old[1] - other[1]), now = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
        points[e.pointerId] = [e.clientX, e.clientY];
        if (was > 0 && now > 0) { const m = this.at((e.clientX + other[0]) / 2, (e.clientY + other[1]) / 2); this.zoom(was / now, m[0], m[1]); }
      }
    });
    this.svg.addEventListener('pointerup', (e) => {
      if (!points[e.pointerId]) return;
      delete points[e.pointerId];
      tapped = !many && moved < 8 ? [e.clientX, e.clientY] : null;
    });
    this.svg.addEventListener('pointercancel', (e) => { delete points[e.pointerId]; });
    this.svg.addEventListener('click', () => {
      if (!tapped) return;
      const [x, y] = tapped, node = document.elementFromPoint(x, y);
      tapped = null;
      if (node && this.svg.contains(node) && this.o.onTap) this.o.onTap(node, this.toGeo(this.at(x, y)));
    });
    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const m = this.at(e.clientX, e.clientY);
      this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004), m[0], m[1]);
    }, { passive: false });
    this.svg.addEventListener('dblclick', (e) => { const m = this.at(e.clientX, e.clientY); this.zoom(0.6, m[0], m[1]); });
  }
}

// Ask for one spot on the map. Resolves to [latitude, longitude], or null if cancelled.
export function pickPlace(current) {
  return new Promise((resolve) => {
    let chosen = current || null;
    const stage = el('div', { class: 'mapstage picker' });
    const done = (value) => {
      document.removeEventListener('keydown', keys, true);
      layer.remove();
      resolve(value);
    };
    const keys = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(current || null); } };
    const use = button(t('Use this place'), { kind: 'main', onclick: () => done(chosen) });
    use.disabled = !chosen;
    const layer = el('div', { class: 'picker-layer' }, el('div', { class: 'modal card wide', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Mark the place') },
      el('div', { class: 'modal-head' }, el('h2', { text: t('Mark the place') }), el('span', { class: 'mut', text: t('Click the map where it is.') })),
      stage, el('div', { class: 'actions' }, use, current ? button(t('Remove the mark'), { onclick: () => done(null) }) : null,
        button(t('Cancel'), { onclick: () => done(current || null) }))));
    document.body.append(layer);
    document.addEventListener('keydown', keys, true);
    MapView.create(stage, {
      onTap: (node, geo) => { chosen = geo; use.disabled = false; view.draw(); },
      paint: (v, u) => {
        v.marks.replaceChildren();
        if (!chosen) return;
        const m = v.toXY(chosen);
        v.marks.append(svg('circle', { cx: m[0], cy: m[1], r: 9 * u, fill: '#C2410C', stroke: '#fff', 'stroke-width': 3 * u }));
      },
    }).then((v) => {
      view = v;
      if (current) v.centre(current); else v.go(v.d.views[0].box);
    });
    let view = null;
  });
}
