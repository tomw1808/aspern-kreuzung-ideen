"""Network, crossing, junction, signal and bus-stop export from SUMO net.xml."""

import gzip
import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WIDE = ROOT / "sim" / "wide"
OUT_ROOT = ROOT / "game3d" / "public" / "data"
if str(WIDE) not in sys.path:
    sys.path.insert(0, str(WIDE))

import sumolib  # noqa: E402

# vehicle classes the engine knows, as bits
CLASSES = {"passenger": 1, "truck": 2, "bus": 4, "tram": 8, "bicycle": 16, "custom1": 32}
MOTOR = CLASSES["passenger"] | CLASSES["truck"] | CLASSES["bus"] | CLASSES["tram"] | CLASSES["custom1"]

WA_NEAR_M = 3.0  # a bicycle path gives way to groups at a crossing end within this distance (m)
COMPASS = ["Ost", "Nordost", "Nord", "Nordwest", "West", "Südwest", "Süd", "Südost"]


def rel(path):
    """Path relative to the project; a folder of another worktree is named from its sim/ folder on."""
    path = Path(path).resolve()
    if path.is_relative_to(ROOT):
        return str(path.relative_to(ROOT))
    parts = path.parts
    return "/".join(parts[parts.index("sim"):]) if "sim" in parts else str(path)


def r2(v):
    return round(float(v), 2)


def flat(shape):
    return [r2(c) for p in shape for c in p[:2]]


def allow_mask(lane):
    m = 0
    for name, bit in CLASSES.items():
        if lane.allows(name):
            m |= bit
    return m


def open_xml(path):
    path = Path(path)
    if path.suffix == ".gz":
        return ET.parse(gzip.open(path))
    return ET.parse(path)


def point_in_poly(pt, poly):
    x, y = pt
    inside = False
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % len(poly)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def entry_distance(shape, length, poly):
    """Lane position (scaled to the lane length) where a polyline first enters a polygon, or None."""
    geo = sum(math.dist(shape[i], shape[i + 1]) for i in range(len(shape) - 1)) or 1.0
    acc = 0.0
    if point_in_poly(shape[0], poly):
        return 0.0
    for i in range(len(shape) - 1):
        a, b = shape[i], shape[i + 1]
        seg = math.dist(a, b)
        steps = max(1, int(seg / 0.25))
        for k in range(1, steps + 1):
            f = k / steps
            q = (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
            if point_in_poly(q, poly):
                return (acc + seg * f) * length / geo
        acc += seg
    return None


def dist_point_seg(p, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    f = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2))
    return math.dist(p, (ax + dx * f, ay + dy * f))


def dist_to_polyline(p, line):
    return min(dist_point_seg(p, line[i], line[i + 1]) for i in range(len(line) - 1)) if len(line) > 1 else math.dist(p, line[0])


def dist_to_polygon(p, poly):
    if point_in_poly(p, poly):
        return 0.0
    return min(dist_point_seg(p, poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly)))


def crossing_marks(net, net_path):
    """How each crossing is painted, from the map: zebra, dots (cycle crossing) or none. Crossings over cycle paths or
    tracks only get no zebra, nor do mapped cycle crossings: cycle_blocks draws those."""
    import mapped_crossings
    found = mapped_crossings.match(net, net_path)[0]
    cycle_nodes = set()
    for way in ET.parse(gzip.open(mapped_crossings.OSM)).getroot().iter("way"):
        tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
        if tags.get("highway") == "cycleway" and tags.get("cycleway") == "crossing" and tags.get("foot") != "designated":
            cycle_nodes |= {n.get("ref") for n in way.findall("nd")}
    marks = {}
    for edge in net.getEdges(withInternal=True):
        if edge.getFunction() != "crossing":
            continue
        over_cars = any(l.allows("passenger") or l.allows("bus") for e in edge.getCrossingEdges() for l in e.getLanes())
        node, tags = found[edge.getID()][1][2:4] if edge.getID() in found else (None, {})
        painted = tags.get("crossing:markings")
        unpainted = (node in cycle_nodes and painted not in ("zebra", "dots")) or painted == "no" or (painted is None and tags.get("crossing") == "unmarked")
        marks[edge.getID()] = "none" if not over_cars or unpainted else "dots" if painted == "dots" else "zebra"
    return marks


def cycle_blocks(net, net_path):
    """White blocks of the mapped cycle crossings where they lie on a car lane: [x, y, direction]. Not inside a place
    that a concept rebuilds (its nodes start with k4_)."""
    import mapped_crossings
    at = mapped_crossings.points(net_path)
    rebuilt = [n.getCoord()[:2] for n in net.getNodes() if n.getID().startswith("k4_")]
    lanes = [(l.getShape(), l.getWidth() / 2, l.getBoundingBox()) for e in net.getEdges(withInternal=True)
             if e.getFunction() in ("", "internal") for l in e.getLanes() if l.allows("passenger")]
    on_road = lambda p: any(x0 - 3 < p[0] < x1 + 3 and y0 - 3 < p[1] < y1 + 3 and dist_to_polyline(p, sh) < half
                            for sh, half, (x0, y0, x1, y1) in lanes)
    out = []
    for way in ET.parse(gzip.open(mapped_crossings.OSM)).getroot().iter("way"):
        tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
        if tags.get("highway") != "cycleway" or not ("crossing" in tags or tags.get("cycleway") == "crossing"):
            continue
        pts = [at[n.get("ref")] for n in way.findall("nd")]
        carry = 0.0
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            length = math.hypot(bx - ax, by - ay)
            d = carry
            while d < length:
                p = (ax + (bx - ax) * d / length, ay + (by - ay) * d / length)
                if on_road(p) and not any(math.dist(p, q) < 25 for q in rebuilt):
                    out.append([r2(p[0]), r2(p[1]), round(math.atan2(by - ay, bx - ax), 3)])
                d += 1.0
            carry = d - length
    return out


def compass(edge, incoming):
    """Direction of an arm as seen from its junction centre (German, for signal labels)."""
    node = edge.getToNode() if incoming else edge.getFromNode()
    nx, ny = node.getCoord()
    shape = edge.getShape()
    # a point some 30 m away from the junction along the arm
    pts = list(reversed(shape)) if incoming else shape
    x, y = pts[-1]
    acc = 0.0
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        acc += math.hypot(bx - ax, by - ay)
        if acc >= 30:
            x, y = bx, by
            break
    ang = math.degrees(math.atan2(y - ny, x - nx)) % 360
    return COMPASS[int(((ang + 22.5) % 360) // 45)]


def crossing_label(net, crossing_id):
    """'Schutzweg Süd': the arm a pedestrian crossing spans, seen from the junction centre."""
    edge = net.getEdge(crossing_id)
    over = [getattr(x, "getID", lambda: x)() for x in getattr(edge, "_crossingEdges", [])]
    arms = []
    for eid in over:
        try:
            e = net.getEdge(eid)
        except KeyError:
            continue
        node = edge.getFromNode() if hasattr(edge, "getFromNode") else None
        incoming = node is not None and e.getToNode() == node
        arms.append(compass(e, incoming))
    return "Schutzweg " + (arms[0] if arms else crossing_id.rsplit("_", 1)[-1])


def add_program(tls, t):
    tid = t.get("id")
    rec = tls.setdefault(tid, {"programs": {}, "active": None})
    phases = [{"d": float(p.get("duration")), "s": p.get("state")} for p in t.iter("phase")]
    rec["programs"][t.get("programID")] = {"offset": float(t.get("offset", 0)), "type": t.get("type"),
                                           "phases": phases}
    rec["active"] = t.get("programID")


def export_network(net_file, scenario_dir, keep_edges=frozenset(), officer=True):
    net = sumolib.net.readNet(str(net_file), withInternal=True, withPrograms=True,
                              withPedestrianConnections=True)
    raw = ET.parse(net_file).getroot()
    loc = raw.find("location")

    # raw connections: internal chain (internal lane -> next internal lane) and keepClear flags
    internal_next = {}
    keep_clear = {}
    for c in raw.iter("connection"):
        frm = c.get("from")
        if frm.startswith(":") and c.get("via"):
            internal_next[f"{frm}_{c.get('fromLane')}"] = c.get("via")
        if not frm.startswith(":"):
            keep_clear[(frm, int(c.get("fromLane")), c.get("to"), int(c.get("toLane")))] = c.get("keepClear", "1") != "0"
    # links with an internal junction (<request cont="1">): vehicles may drive in up to it and wait there
    cont_links = {(j.get("id"), int(q.get("index"))) for j in raw.iter("junction") for q in j.iter("request")
                  if q.get("cont") == "1"}
    # connections vehicles take against the lane's painted arrow (e.g. straight on from a half-right + right lane)
    aa_file = Path(net_file).with_name("against_arrow.json")
    against_arrow = {(p["from"], int(p["from_lane"]), p["to"], int(p["to_lane"]))
                     for p in (json.loads(aa_file.read_text()) if aa_file.exists() else [])}

    lanes, lane_index = [], {}

    def add_lane(lane, kind):
        lid = lane.getID()
        if lid in lane_index:
            return lane_index[lid]
        lane_index[lid] = len(lanes)
        lanes.append({"id": lid, "k": kind, "len": r2(lane.getLength()), "spd": r2(lane.getSpeed()),
                      "w": r2(lane.getWidth()), "cls": allow_mask(lane), "sh": flat(lane.getShape())})
        return lane_index[lid]

    edges, edge_index = [], {}
    ring = {e for r in net.getRoundabouts() for e in r.getEdges()}  # the circulating lanes of roundabouts
    for e in net.getEdges(withInternal=False):
        motor = [l for l in e.getLanes() if allow_mask(l) & MOTOR]
        if not motor and e.getID() not in keep_edges:
            continue
        edge_index[e.getID()] = len(edges)
        edges.append({"id": e.getID(), "name": e.getName() or "", "type": e.getType() or "",
                      "from": e.getFromNode().getID(), "to": e.getToNode().getID(),
                      "lanes": [], **({"ring": True} if e.getID() in ring else {})})
    for e in net.getEdges(withInternal=False):
        if e.getID() not in edge_index:
            continue
        rec = edges[edge_index[e.getID()]]
        # all lanes of a motor edge are kept (bike lanes and sidewalks are drawn and used by bicycles);
        # bike-only and footpath edges are kept where bicycle trips or pedestrians use them
        for l in e.getLanes():
            li = add_lane(l, "n")
            lanes[li]["e"] = edge_index[e.getID()]
            lanes[li]["i"] = l.getIndex()
            rec["lanes"].append(li)

    junctions, junction_index = [], {}
    marks = crossing_marks(net, net_file)
    links = []
    tls_links = {}  # tl id -> {tl index: [link ids]}
    for node in net.getNodes():
        if node.getType() == "internal":
            continue
        touches = any(e.getID() in edge_index for e in node.getIncoming() + node.getOutgoing())
        if not touches:
            continue
        ji = len(junctions)
        junction_index[node.getID()] = ji
        rec = {"id": node.getID(), "type": node.getType(), "x": r2(node.getCoord()[0]), "y": r2(node.getCoord()[1]),
               "sh": flat(node.getShape() or []), "resp": [], "foes": [], "crossings": [], "walkingareas": []}
        wa_list = [e for e in net.getEdges(withInternal=True)
                   if e.getFunction() == "walkingarea" and e.getID().startswith(f":{node.getID()}_w")]
        wa_poly = {}
        for wa in wa_list:
            poly = wa.getLanes()[0].getShape()
            wa_poly[wa.getID()] = poly
            rec["walkingareas"].append({"id": wa.getID(), "sh": flat(poly)})
        # for each walkingarea: (crossing, crossing end point lying on it)
        crossing_ends = {}
        for ce in net.getEdges(withInternal=True):
            if ce.getFunction() != "crossing" or not ce.getID().startswith(f":{node.getID()}_c"):
                continue
            csh = ce.getLanes()[0].getShape()
            for end in (csh[0], csh[-1]):
                best = min(wa_poly.items(), key=lambda kv: dist_to_polygon(end, kv[1]), default=None)
                if best and dist_to_polygon(end, best[1]) < 1.5:
                    crossing_ends.setdefault(best[0], []).append((ce.getID(), end))
        n = max(node._foes.keys()) + 1 if node._foes else 0
        rec["resp"] = [node._prohibits.get(i, "0" * n) for i in range(n)]
        rec["foes"] = [node._foes.get(i, "0" * n) for i in range(n)]
        junctions.append(rec)
        for conn in node.getConnections():
            fl, tl_ = conn.getFromLane(), conn.getToLane()
            fe, te = fl.getEdge(), tl_.getEdge()
            if fe.getFunction() == "walkingarea" and te.getFunction() == "crossing":
                cl = tl_
                ends = [w.getID() for w in wa_list
                        if any(c.getTo().getID() == te.getID() for l in w.getLanes() for c in l.getOutgoing())
                        or any(i.getID() == te.getID() for i in w.getIncoming())]
                rec["crossings"].append({
                    "id": te.getID(), "ji": conn.getJunctionIndex(), "tl": conn.getTLSID() or None, "ends": ends,
                    "tli": conn.getTLLinkIndex(), "w": r2(cl.getWidth()), "len": r2(cl.getLength()),
                    "mark": marks.get(te.getID(), "none"),
                    "sh": flat(cl.getShape()), "over": [getattr(x, "getID", lambda: x)() for x in getattr(te, "_crossingEdges", [])]})
                if conn.getTLSID():
                    tls_links.setdefault(conn.getTLSID(), {}).setdefault(conn.getTLLinkIndex(), []).append(
                        {"crossing": te.getID()})
                continue
            if fe.getFunction() or te.getFunction():
                continue
            if fe.getID() not in edge_index or te.getID() not in edge_index:
                continue
            via_ids = []
            v = conn.getViaLaneID()
            while v:
                via_ids.append(v)
                v = internal_next.get(v)
            via = [add_lane(net.getLane(v), "i") for v in via_ids]
            cls = allow_mask(fl) & allow_mask(tl_)
            for v in via:
                cls &= lanes[v]["cls"] if lanes[v]["cls"] else cls
            if not cls & (MOTOR | CLASSES["bicycle"]):
                continue
            # bicycle paths that run over a walkingarea give way to pedestrians on it near their path (as in
            # SUMO): pedestrians stand at crossing ends, so a walkingarea counts with the crossings whose end on it
            # lies within WA_NEAR_M of the path
            wa_foes = []
            if not cls & MOTOR and via:
                acc = 0.0
                path = []
                for v in via:
                    path.extend(net.getLane(lanes[v]["id"]).getShape())
                for v in via:
                    ln = net.getLane(lanes[v]["id"])
                    for wid, poly in wa_poly.items():
                        if any(w["wa"] == wid for w in wa_foes):
                            continue
                        d = entry_distance(ln.getShape(), ln.getLength(), poly)
                        if d is None:
                            continue
                        near = [c for c, end in crossing_ends.get(wid, []) if dist_to_polyline(end, path) <= WA_NEAR_M]
                        if near:
                            wa_foes.append({"wa": wid, "d": r2(acc + d), "near": near})
                    acc += ln.getLength()
            lid = len(links)
            links.append({"from": lane_index[fl.getID()], "to": lane_index[tl_.getID()], "via": via,
                          "j": ji, "ji": conn.getJunctionIndex(), "tl": conn.getTLSID() or None,
                          "tli": conn.getTLLinkIndex(), "dir": conn.getDirection(), "st": conn.getState(),
                          "kc": 1 if keep_clear.get((fe.getID(), fl.getIndex(), te.getID(), tl_.getIndex()), True) else 0,
                          "cls": cls, **({"wa": sorted(wa_foes, key=lambda w: w["d"])} if wa_foes else {}),
                          **({"off": 1} if (fe.getID(), fl.getIndex(), te.getID(), tl_.getIndex()) in against_arrow else {}),
                          **({"cw": r2(net.getLane(via_ids[0]).getLength())}
                             if (node.getID(), conn.getJunctionIndex()) in cont_links and len(via_ids) >= 2 else {})})
            if conn.getTLSID():
                tls_links.setdefault(conn.getTLSID(), {}).setdefault(conn.getTLLinkIndex(), []).append({"link": lid})

    # traffic lights: programmes from net.xml, then the scenario's additional file (the last loaded is active)
    tls = {}
    for t in raw.iter("tlLogic"):
        add_program(tls, t)
    signals_add = scenario_dir / "signals.add.xml"
    if signals_add.exists():
        for t in ET.parse(signals_add).getroot().iter("tlLogic"):
            add_program(tls, t)
    tls_out = []
    for tid, rec in tls.items():
        labels = {}
        for idx, items in tls_links.get(tid, {}).items():
            words = []
            for it in items:
                if "crossing" in it:
                    words.append(crossing_label(net, it["crossing"]))
                else:
                    ln = links[it["link"]]
                    fe = net.getEdge(edges[lanes[ln["from"]]["e"]]["id"])
                    te = net.getEdge(edges[lanes[ln["to"]]["e"]]["id"])
                    words.append(f"{compass(fe, True)} → {compass(te, False)}")
            labels[idx] = sorted(set(words))
        tls_out.append({"id": tid, "active": rec["active"], "programs": rec["programs"],
                        **({"officer": True} if officer and tid == "police_zebra" else {}),  # a person, no lights
                        "labels": {str(k): v for k, v in sorted(labels.items())},
                        "junction": junction_index.get(tid)})

    stops = []
    stops_add = scenario_dir / "stops.add.xml"
    if stops_add.exists():
        for s in ET.parse(stops_add).getroot().iter("busStop"):
            lane = s.get("lane")
            if lane not in lane_index:
                continue
            stops.append({"id": s.get("id"), "name": s.get("name", s.get("id")), "lane": lane_index[lane],
                          "start": float(s.get("startPos", 0)), "end": float(s.get("endPos", 0))})

    xmin, ymin, xmax, ymax = (float(v) for v in loc.get("convBoundary").split(","))
    return net, {
        "meta": {"netOffset": loc.get("netOffset"), "convBoundary": [xmin, ymin, xmax, ymax],
                 "origBoundary": loc.get("origBoundary"), "proj": loc.get("projParameter"),
                 "classes": CLASSES},
        "edges": edges, "lanes": lanes, "links": links, "junctions": junctions,
        "tls": tls_out, "busStops": stops, "cycleBlocks": cycle_blocks(net, net_file),
    }, edge_index
