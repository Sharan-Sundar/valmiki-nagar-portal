"""Draw the Valmiki Nagar base map from an OpenStreetMap export plus ours.json.

usage: python3 -I tools/build_basemap.py map.osm
writes static/basemap.svg, static/mapdata.json and vn/map_seeds.json (starter tags used when sample data is reset)
"""
import html, json, math, re, sys, xml.etree.ElementTree as ET
from pathlib import Path

here = Path(__file__).resolve().parent
project = here.parent
ours = json.loads((here / "ours.json").read_text())
root = ET.parse(sys.argv[1]).getroot()

S, N, W, E = 12.97755, 12.98512, 80.26065, 80.26940
KX, KY = 111320 * math.cos(math.radians((S + N) / 2)), 110574
WIDTH, HEIGHT = (E - W) * KX, (N - S) * KY


def xy(p):
    return (round((p[1] - W) * KX, 1), round((N - p[0]) * KY, 1))


def tags(e):
    return {t.get("k"): t.get("v") for t in e.findall("tag")}


nodes = {n.get("id"): (float(n.get("lat")), float(n.get("lon"))) for n in root.findall("node")}
ways = {}
for w in root.findall("way"):
    refs = [nd.get("ref") for nd in w.findall("nd")]
    pts = [nodes[r] for r in refs if r in nodes]
    if pts:
        ways[w.get("id")] = (tags(w), pts, len(refs) > 2 and refs[0] == refs[-1])


def path(pts, close=False):
    c = [xy(p) for p in pts]
    return "M" + "L".join(f"{x} {y}" for x, y in c) + ("Z" if close else "")


def centre(pts):
    p = pts[:-1] if len(pts) > 1 and pts[0] == pts[-1] else pts
    return (sum(a for a, _ in p) / len(p), sum(b for _, b in p) / len(p))


def nearest_index(pts, target):
    return min(range(len(pts)), key=lambda i: math.dist(xy(pts[i]), xy(target)))


def part_points(part):
    pts = ways[part["way"]][1]
    if "from" in part:
        a, b = nearest_index(pts, part["from"]), nearest_index(pts, part["to"])
        pts = pts[a:b + 1] if a <= b else pts[b:a + 1][::-1]
    return pts


def join(parts):
    line = part_points(parts[0])
    for part in parts[1:]:
        nxt = part_points(part)
        options = [(math.dist(xy(a[-1]), xy(b[0])), a + b[1:]) for a in (line, line[::-1]) for b in (nxt, nxt[::-1])]
        line = min(options, key=lambda o: o[0])[1]
    return line


def readable(pts):
    """Order a line so that a label along it reads left to right, or bottom to top."""
    (x0, y0), (x1, y1) = xy(pts[0]), xy(pts[-1])
    flip = x0 > x1 if abs(x1 - x0) >= abs(y1 - y0) else y0 < y1
    return pts[::-1] if flip else pts


def length(pts):
    return sum(math.dist(xy(a), xy(b)) for a, b in zip(pts, pts[1:]))


def esc(s):
    return html.escape(s, quote=True)


streets = [{**s, "pts": join(s["parts"])} for s in ours["streets"]]
roads = [(i, t, p) for i, (t, p, _) in ways.items() if "highway" in t]
svg = ['<rect x="-4000" y="-4000" width="9000" height="9000" fill="#F4F3EE"/>']

coast = [p if p[0][0] < p[-1][0] else p[::-1] for t, p, _ in ways.values() if t.get("natural") == "coastline"]
coast.sort(key=lambda p: p[0][0])
sea = [xy(q) for piece in coast for q in piece]
sea += [(4000, sea[-1][1]), (4000, sea[0][1])]
svg.append('<path data-what="Sea" d="M' + "L".join(f"{x} {y}" for x, y in sea) + 'Z" fill="#B5D8EC"/>')

GROUND = [  # (test, label, fill)
    (lambda t: t.get("natural") == "beach", "Sand", "#F5E3B3"),
    (lambda t: t.get("landuse") == "industrial", "Water works", "#D8DEE9"),
    (lambda t: t.get("landuse") == "residential" and t.get("name"), "Residential compound", "#EBE6DA"),
    (lambda t: t.get("leisure") == "park", "Park", "#B9DDB4"),
    (lambda t: t.get("leisure") == "pitch", "Play ground", "#CFE5A9"),
    (lambda t: t.get("natural") == "grassland" or t.get("landuse") == "recreation_ground", "Open ground", "#CBE3C2"),
]
for test, label, fill in GROUND:
    for i, (t, p, closed) in ways.items():
        if closed and "building" not in t and test(t) and not (label == "Residential compound" and t.get("name") == "Thiruvanmiyur Kuppam"):
            svg.append(f'<path class="land" data-what="{label}" data-name="{esc(t.get("name", ""))}" data-osm="{i}" d="{path(p, True)}" fill="{fill}"/>')

buildings = 0
for i, (t, p, closed) in ways.items():
    if "building" in t and closed:
        buildings += 1
        c = centre(p)
        svg.append(f'<path class="bld" data-what="Building" data-osm="{i}" data-at="{c[0]:.6f},{c[1]:.6f}" d="{path(p, True)}"/>')

widths = {"tertiary": 10, "residential": 7, "living_street": 5, "service": 3.5}
for cls, extra, colour in (("case", 1.6, "#B7BCB4"), ("fill", 0, "#FFFFFF")):
    for kind, w in widths.items():
        for i, t, p in roads:
            if t["highway"] == kind:
                name = ours["rename"].get(t.get("name", ""), t.get("name", ""))
                what = f'data-what="Road" data-name="{esc(name)}"' if cls == "fill" else ""
                svg.append(f'<path {what} d="{path(p)}" fill="none" stroke="{colour}" stroke-width="{w + extra}" stroke-linecap="round" stroke-linejoin="round"/>')
for i, t, p in roads:
    if t["highway"] in ("footway", "path", "pedestrian"):
        svg.append(f'<path data-what="Footpath" d="{path(p)}" fill="none" stroke="#8D7B5A" stroke-width="1.4" stroke-dasharray="3 2"/>')

svg.append('<g id="ourstreets">')
for s in streets:
    d, name = path(readable(s["pts"])), s["name"] or "Rajagopalan Street side road"
    for extra, colour in ((2, "#B98700"), (0, "#FFDF7E")):
        svg.append(f'<path class="ours" data-group="{s.get("group", s["id"])}" data-what="Road" data-name="{esc(name)}" d="{d}" '
                   f'fill="none" stroke="{colour}" stroke-width="{7 + extra}" stroke-linecap="round" stroke-linejoin="round"/>')
svg.append("</g>")

svg.append('<g id="areas"></g>')


def label(ref, name, short, at, cls):
    return (f'<text class="lbl {cls}"><textPath href="#{ref}" startOffset="{at * 100:.0f}%" data-at="{at}" text-anchor="middle" '
            f'data-name="{esc(name)}" data-short="{esc(short)}">{esc(name)}</textPath></text>')


# one label for each other named road, on its longest stretch inside the map
mine = {part["way"] for s in streets for part in s["parts"]}
longest = {}
for i, t, p in roads:
    inside = [q for q in p if S <= q[0] <= N and W <= q[1] <= E]
    if "name" in t and i not in mine and len(inside) > 1:
        name = ours["rename"].get(t["name"], t["name"])
        if length(inside) > longest.get(name, (0, None))[0]:
            longest[name] = (length(inside), inside)
for k, (name, (_, pts)) in enumerate(sorted(longest.items())):
    svg.append(f'<path id="road-{k}" d="{path(readable(pts))}" fill="none"/>')
    svg.append(label(f"road-{k}", name, name, 0.5, "minor"))
for s in streets:
    if s["name"]:
        svg.append(f'<path id="our-{s["id"]}" d="{path(readable(s["pts"]))}" fill="none"/>')
        svg.append(label(f'our-{s["id"]}', s["name"], s["short"], s["label_at"], "main"))
sx, sy = xy((12.9792, 80.26875))
svg.append(f'<text class="lbl sea" x="{sx}" y="{sy}" text-anchor="middle">Bay of Bengal</text>')


def box(pts, pad):
    c = [xy(p) for p in pts]
    xs, ys = [x for x, _ in c], [y for _, y in c]
    return [min(xs) - pad, min(ys) - pad, max(xs) - min(xs) + 2 * pad, max(ys) - min(ys) + 2 * pad]


views = [{"id": "all", "name": "Whole area", "box": box([p for s in streets for p in s["pts"]] + [(12.9834, 80.26825), (12.9804, 80.2686)], 20)}]
for s in streets:
    if not s.get("group"):
        pts = [p for o in streets if o["id"] == s["id"] or o.get("group") == s["id"] for p in o["pts"]]
        views.append({"id": s["id"], "name": s["name"], "box": box(pts, 20)})

# starter tags, taken from names the export already has; volunteers can change or delete any of them
seeds = []


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def seed(kind, name, at, see, note="", osm=""):
    doc = {"type": kind, "name": name, "note": note, "geom": "point", "at": [round(at[0], 6), round(at[1], 6)],
           "see": see, "status": "shown", "source": "openstreetmap"}
    if osm:
        doc["osm"] = osm
    seeds.append({"id": f"osm-{slug(name)}", "doc": doc})


for m in ours["landmarks"]:
    note = "The map file gives no name for this police building. Please check it." if m["id"] == "police" else ""
    seed("landmark", m["name"], m["at"], "everyone", note)
named = {}
for e in root.findall("node") + root.findall("way"):
    t = tags(e)
    name = t.get("name")
    pts = [nodes[e.get("id")]] if e.tag == "node" else ways.get(e.get("id"), ({}, [], False))[1]
    if not name or not pts:
        continue
    kind = t.get("building") in ("apartments", "house", "terrace", "yes") or t.get("amenity") == "apartment" or t.get("landuse") == "residential"
    plain_node = e.tag == "node" and set(t) <= {"name", "source"}
    for group, names in ours["starter_places"].items():
        if name in names:
            seed(group, name, centre(pts), "members")
            break
    else:
        if (kind or plain_node) and "shop" not in t and name not in ours["not_apartments"]:
            named.setdefault(ours["rename"].get(name, name), []).append(centre(pts))
for name, pts in sorted(named.items()):
    at = centre(pts)
    if S <= at[0] <= N and W <= at[1] <= E:
        seed("apartment", name, at, "members")

data = {"w": round(WIDTH, 1), "h": round(HEIGHT, 1), "W": W, "N": N, "KX": KX, "KY": KY, "views": views}
(project / "static" / "mapdata.json").write_text(json.dumps(data), encoding="utf-8")
(project / "static" / "basemap.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg">\n' + "\n".join(svg) + "\n</svg>\n", encoding="utf-8")
(project / "vn" / "map_seeds.json").write_text(json.dumps(seeds, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"buildings {buildings}; other road labels {len(longest)}; starter tags {len(seeds)}")
