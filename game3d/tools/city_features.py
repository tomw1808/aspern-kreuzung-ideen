"""Vienna WFS layers, geometry helpers, trees, buildings, street furniture and OSM cycleways."""

from __future__ import annotations

import json
import math
import urllib.request
import xml.etree.ElementTree as ET

from shapely.geometry import LineString, MultiPolygon, Point, Polygon, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

from buildings import OSM

BBOX = (16.4790, 48.2140, 16.4890, 48.2205)  # lon/lat, about 740 m x 720 m around the junction
LAYERS = ["BAUMKATOGD", "FMZKVERKEHR1OGD", "FMZKVERKEHR2OGD", "FMZKGRUEN1OGD", "FMZKGRUEN2OGD", "FMZKMAUOGD", "FMZKBKMOGD"]
WFS = ("https://data.wien.gv.at/daten/geo?service=WFS&request=GetFeature&version=1.1.0&srsName=EPSG:4326"
       "&outputFormat=json&typeName=ogdwien:{layer}&bbox={b[0]},{b[1]},{b[2]},{b[3]},EPSG:4326")


def polys(g):
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for q in getattr(g, "geoms", []) for p in polys(q)]


def clean(g, tol=0.04, min_area=0.15):
    g = g.simplify(tol).buffer(0)
    return MultiPolygon([p for p in polys(g) if p.area >= min_area])


def flat(coords):
    pts = [round(v, 2) for x, y in list(coords)[:-1] for v in (x, y)]
    return pts


def as_json(g):
    """[[outer, hole, hole, ...], ...] with flat coordinate lists"""
    return [[flat(p.exterior.coords), *(flat(r.coords) for r in p.interiors if Polygon(r).area > 0.1)] for p in polys(g)]


def fill_holes(g, max_hole=50):
    return unary_union([Polygon(p.exterior, [r for r in p.interiors if Polygon(r).area >= max_hole]) for p in polys(g)])


def download(raw):
    raw.mkdir(parents=True, exist_ok=True)
    for layer in LAYERS:
        url = WFS.format(layer=layer, b=BBOX)
        with urllib.request.urlopen(url, timeout=120) as r:
            (raw / f"{layer}.json").write_bytes(r.read())
        print("fetched", layer)


def load(raw, layer, conv):
    out = []
    for f in json.loads((raw / f"{layer}.json").read_text())["features"]:
        if not f["geometry"]:
            continue
        g = shape(f["geometry"])
        if g.geom_type == "Point":
            out.append((Point(*conv(g.x, g.y)), f["properties"]))
            continue
        for p in polys(g):
            q = Polygon([conv(*c[:2]) for c in p.exterior.coords], [[conv(*c[:2]) for c in r.coords] for r in p.interiors])
            for part in polys(q.buffer(0)):
                out.append((part, f["properties"]))
    return out


# ---------------------------------------------------------------- trees

SHAPES = {  # crown shape per genus; everything else is "round"
    "Pinus": "pine", "Picea": "conifer", "Abies": "conifer", "Thuja": "conifer", "Chamaecyparis": "conifer", "Taxus": "conifer",
    "Aesculus": "dense", "Tilia": "dense", "Fagus": "dense", "Carpinus": "oval", "Populus": "oval", "Betula": "light",
    "Robinia": "light", "Gleditsia": "light", "Sophora": "light", "Fraxinus": "light", "Celtis": "round", "Acer": "round",
    "Prunus": "small", "Malus": "small", "Pyrus": "small", "Cornus": "small", "Magnolia": "small", "Cercis": "small",
}


def size(text, key):
    """a value inside the class the city gives ('6-10 m'), spread evenly but fixed per tree; None if unknown"""
    try:
        lo, hi = (float(v) for v in text.replace(" m", "").replace(">", "").split("-"))
    except (ValueError, AttributeError):
        return None
    f = (key * 2654435761 % 4294967296) / 4294967296
    return lo + (hi + 1 - lo) * (0.15 + 0.7 * f)


def trees(raw, conv):
    out = []
    for p, a in load(raw, "BAUMKATOGD", conv):
        key = int(a["BAUM_ID"]) if str(a["BAUM_ID"]).isdigit() else int(a["OBJECTID"])
        h = size(a["BAUMHOEHE_TXT"], key) or 6.0
        d = size(a["KRONENDURCHMESSER_TXT"], key + 17) or 4.0
        genus = (a["GATTUNG_ART"] or "?").split()[0]
        s = SHAPES.get(genus, "round")
        if "'Fastigiata'" in (a["GATTUNG_ART"] or "") or "Italica" in (a["GATTUNG_ART"] or ""):
            s = "oval"
        out.append({"x": round(p.x, 2), "y": round(p.y, 2), "h": round(max(h, 3.0), 1), "d": round(max(d, 1.8), 1), "s": s})
    return out


def osm_trees(conv, known):
    """trees OpenStreetMap has and the register lacks (church, school and private ground)"""
    grid = STRtree([Point(t["x"], t["y"]) for t in known])
    out = []
    for n in ET.parse(OSM).getroot().iter("node"):
        tags = {t.get("k"): t.get("v") for t in n.iter("tag")}
        if tags.get("natural") != "tree":
            continue
        x, y = conv(float(n.get("lon")), float(n.get("lat")))
        if len(grid.query(Point(x, y).buffer(3.0), predicate="intersects")):
            continue
        num = lambda k: float(tags[k].split()[0]) if tags.get(k, "").split() and tags[k].split()[0].replace(".", "", 1).isdigit() else None
        key = int(n.get("id"))
        genus = tags.get("genus") or (tags.get("species") or tags.get("taxon") or "?").split()[0]
        leaf = tags.get("leaf_type") == "needleleaved"
        h = num("height") or 8 + key % 7
        out.append({"x": round(x, 2), "y": round(y, 2), "h": round(max(h, 3.0), 1), "d": round(num("diameter_crown") or h * 0.65, 1),
                    "s": SHAPES.get(genus, "conifer" if leaf else "round")})
    return out


# ---------------------------------------------------------------- buildings

def obb(p):
    r = p.minimum_rotated_rectangle
    c = list(r.exterior.coords)[:4]
    a, b = math.dist(c[0], c[1]), math.dist(c[1], c[2])
    if a < b:
        c, a, b = c[1:] + c[:1], b, a
    ang = math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0])
    m = r.centroid
    return m.x, m.y, ang, a, b, (p.area / r.area if r.area else 0)


def split(p, depth=0):
    """cut an L- or T-shaped outline into near-rectangles along the edges at its inner corners"""
    if depth > 3 or obb(p)[5] > 0.88:
        return [p]
    c = list(p.exterior.coords)[:-1]
    if p.exterior.is_ccw is False:
        c = c[::-1]
    best = None
    for i in range(len(c)):
        a, b, d = c[i - 1], c[i], c[(i + 1) % len(c)]
        cross = (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0])
        if cross >= -0.3 * math.dist(a, b) * math.dist(b, d) or min(math.dist(a, b), math.dist(b, d)) < 0.8:
            continue
        for u in ((b[0] - a[0], b[1] - a[1]), (b[0] - d[0], b[1] - d[1])):
            L = math.hypot(*u)
            cut = LineString([(b[0] + u[0] / L * 0.001, b[1] + u[1] / L * 0.001), (b[0] + u[0] / L * 200, b[1] + u[1] / L * 200)])
            parts = [q for q in polys(p.difference(cut.buffer(0.005, cap_style="flat"))) if q.area > 1]
            if len(parts) < 2:
                continue
            score = sum(obb(q)[5] * q.area for q in parts) / p.area
            if best is None or score > best[0]:
                best = (score, parts)
    if best is None or best[0] < obb(p)[5] + 0.05:
        return [p]
    return [r for q in best[1] for r in split(q, depth + 1)]


def buildings(raw, conv, osm_list):
    """building blocks of the city map; the kind (school, church) comes from the OpenStreetMap outline below them"""
    blocks = []
    for p, a in load(raw, "FMZKBKMOGD", conv):
        if a["LAYER"] not in ("Gebäude", "Überbauung", "Flugdach", "Glashaus") or p.area < 3:
            continue
        ground = a["T_KOTE"] if a["T_KOTE"] is not None else a["HOEHE_DGM"]
        if a["O_KOTE"] is None:
            continue
        h = a["O_KOTE"] - (ground or 0)
        if h < 1.8:
            continue
        blocks.append({"p": p.simplify(0.08), "h": h, "layer": a["LAYER"], "under": a["U_KOTE"], "g": ground or 0, "id": a["BW_GEB_ID"]})
    marks = [(Polygon(list(zip(b["pts"][::2], b["pts"][1::2]))).buffer(0), b) for b in osm_list if b["k"] in ("school", "church")]
    tree = STRtree([b["p"] for b in blocks])
    out, roofs = [], []
    for i, b in enumerate(blocks):
        p = b["p"]
        kind = "house"
        for q, m in marks:
            if q.intersects(p) and q.intersection(p).area > 0.5 * p.area:
                kind = m["k"] if m["k"] == "school" or "Pfarre" in (m.get("n") or "") else "house"
        if b["layer"] == "Flugdach":
            kind = "canopy"
        elif b["layer"] == "Glashaus":
            kind = "glass"
        elif kind == "house" and (p.area < 35 or b["h"] < 3.2):
            kind = "small"
        under = max(0.0, b["under"] - b["g"]) if b["under"] is not None else 0.0
        near = [blocks[j] for j in tree.query(p.buffer(1.0)) if j != i and blocks[j]["layer"] == "Gebäude"]
        rings = [p.exterior, *p.interiors]
        bases = []  # per edge: height from which the wall is free (a neighbour covers the part below)
        for r in rings:
            c = list(r.coords)
            row = []
            for s, e in zip(c, c[1:]):
                L = math.dist(s, e) or 1
                nx, ny = (e[1] - s[1]) / L, -(e[0] - s[0]) / L
                if not r.is_ccw:
                    nx, ny = -nx, -ny
                if r is not p.exterior:
                    nx, ny = -nx, -ny
                m = Point((s[0] + e[0]) / 2 + nx * 0.35, (s[1] + e[1]) / 2 + ny * 0.35)
                row.append(round(max([under, *(min(q["h"], b["h"]) for q in near if q["p"].contains(m))]), 1))
            bases.append(row)
        rec = {"r": [flat(r.coords) for r in rings], "b": bases, "h": round(b["h"], 1), "k": kind}
        if b["layer"] == "Gebäude" and kind in ("house", "school") and 4 < b["h"] < 16 and p.area > 40:
            # simplified pitched roof (the city map has flat block heights only): gable or hip over each near-rectangle
            made = []
            for q in split(p):
                x, y, ang, a, w, fill = obb(q)
                if fill < 0.8 or not 4.5 <= w <= 15.5 or q.area < 25:
                    made = None
                    break
                made.append([round(x, 2), round(y, 2), round(ang, 4), round(a / 2, 2), round(w / 2, 2), round(b["h"], 1),
                             round(min(w / 2 * 0.75, 4.2), 2), "hip" if kind == "school" or a / w < 1.6 else "gable"])
            if made:
                roofs += [[*m, kind] for m in made]
                rec["roofed"] = 1
        out.append(rec)
    return out, roofs


def furniture(conv):
    nodes = {"street_lamp": [], "bench": [], "bicycle_parking": [], "waste_basket": []}
    for n in ET.parse(OSM).getroot().iter("node"):
        tags = {t.get("k"): t.get("v") for t in n.iter("tag")}
        kind = tags.get("highway") if tags.get("highway") == "street_lamp" else tags.get("amenity")
        if kind in nodes:
            x, y = conv(float(n.get("lon")), float(n.get("lat")))
            nodes[kind].append([round(x, 2), round(y, 2), float(tags.get("direction", -1)) if tags.get("direction", "").isdigit() else -1])
    return nodes


def osm_cycleways(conv):
    """Dedicated cycle paths from OpenStreetMap (non-crossing ways plus short segregated corner connectors)."""
    root = ET.parse(OSM).getroot()
    nodes = {n.get("id"): conv(float(n.get("lon")), float(n.get("lat"))) for n in root.iter("node")}
    out = []
    for w in root.iter("way"):
        tags = {t.get("k"): t.get("v") for t in w.iter("tag")}
        if tags.get("highway") != "cycleway":
            continue
        pts = [nodes[nd.get("ref")] for nd in w.iter("nd") if nd.get("ref") in nodes]
        if len(pts) < 2:
            continue
        ls = LineString(pts)
        is_cross = tags.get("cycleway") == "crossing" or tags.get("crossing") in ("uncontrolled", "traffic_signals", "marked", "zebra")
        if is_cross and not (tags.get("segregated") == "yes" and ls.length < 6):
            continue
        width = 2.0 if tags.get("oneway") != "yes" else 1.2
        for k in ("width", "cycleway:width"):
            if k in tags:
                try:
                    width = min(2.5, max(1.0, float(tags[k].split()[0].replace(",", "."))))
                except ValueError:
                    pass
                break
        out.append(ls.buffer(width / 2, cap_style="flat", join_style="mitre", mitre_limit=2))
    return unary_union(out)
