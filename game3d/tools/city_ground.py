"""Per-variant ground surface partitioning from SUMO network, dressing JSON and Vienna city map."""

from __future__ import annotations

import json
import math

from shapely import set_precision
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

from buildings import ROOT
from city_features import as_json, clean, fill_holes, polys

DATA = ROOT / "game3d" / "public" / "data"
DRESSING = ROOT / "game3d" / "dressing"
KERB = 0.15

# city map layer -> surface
SURFACE = {
    "Fahrbahn": "asphalt", "Fahrbahnschwelle": "asphalt", "Zebrastreifen": "asphalt",
    "Schienenbereich": "asphalt", "Gleiskörper Wiener Linien": "asphalt", "Ruhender Verkehr": "parking",
    "Verkehrsinsel": "pave", "Gehsteig": "pave", "Gehweg, Radweg": "path", "Befestigte Fläche": "yard", "Private Verkehrsfläche": "yard",
    "Sonstige Verkehrsfläche": "pave", "Stiege": "pave", "Portal": "pave", "Innenhof": "yard",
    "Grünfläche": "grass", "Sonstige Grünfläche": "grass", "Wiese": "grass", "Wald": "grass", "Sportfeld": "sport",
    "Gräberfeld": "gravel", "Feld, Acker": "field", "Lagerplatz": "gravel",
}
LOW = {"asphalt", "parking"}  # at road level; everything else lies a kerb higher

MIN_SLOT_M = 1.3  # roadway narrower than this between two pavements is a gap in the data, drawn as pavement
MIN_ISLAND_M, MIN_ISLAND_M2 = 1.0, 5.0


def lane_strip(l):
    c = list(zip(l["sh"][::2], l["sh"][1::2]))
    c = [p for i, p in enumerate(c) if i == 0 or math.dist(p, c[i - 1]) > 1e-3]
    return LineString(c).buffer(l["w"] / 2, cap_style="flat", join_style="mitre", mitre_limit=2) if len(c) > 1 else Polygon()


def wide_parts(g, width=MIN_SLOT_M):
    return g.buffer(-width / 2).buffer(width / 2 + 0.01, join_style="mitre", mitre_limit=2).intersection(g)


def ring_poly(sh):
    return Polygon(list(zip(sh[::2], sh[1::2]))).buffer(0) if len(sh) >= 6 else Polygon()


def crossing_strip(c):
    return LineString(list(zip(c["sh"][::2], c["sh"][1::2]))).buffer(c["w"] / 2, cap_style="flat")


def bends(l):
    """Degrees between the first and the last piece of a lane."""
    c = [p for i, p in enumerate(zip(l["sh"][::2], l["sh"][1::2])) if i == 0 or p != (l["sh"][2 * i - 2], l["sh"][2 * i - 1])]
    if len(c) < 3:
        return 0
    a = [math.atan2(q[1] - p[1], q[0] - p[0]) for p, q in ((c[0], c[1]), (c[-2], c[-1]))]
    return abs((math.degrees(a[1] - a[0]) + 180) % 360 - 180)


def street_cycle_lanes(bikes, motor, crossings):
    """Cycle lanes at road level: beside a lane (at most 1 m off) and led to a zebra that runs over the roadway and over them.
    Each is drawn on to that zebra, with the strip up to the lane beside it."""
    out = []
    for l in bikes:
        c = list(zip(l["sh"][::2], l["sh"][1::2]))
        (ax, ay), (bx, by) = c[-2:]
        d = math.dist((ax, ay), (bx, by)) or 1
        on = LineString([(bx, by), (bx + (bx - ax) / d * 7, by + (by - ay) / d * 7)])
        hit = [z for z in crossings if z.intersects(on)]
        strip = lane_strip(l)
        if not hit or motor.distance(Point(bx, by).buffer(l["w"] / 2)) > 1:
            continue
        end = hit[0].intersection(on).representative_point()
        strip = strip.union(LineString([(bx, by), (end.x, end.y)]).buffer(l["w"] / 2, cap_style="flat"))
        beside = motor.intersection(strip.buffer(4))
        out.append(strip.union(strip.union(beside).buffer(0.6, join_style="mitre").buffer(-0.6, join_style="mitre").difference(beside)))
    return out


def network_surfaces(net):
    motor_mask = sum(net["meta"]["classes"][k] for k in ("passenger", "truck", "bus", "tram", "custom1"))
    lanes = net["lanes"]
    motor = [lane_strip(l) for l in lanes if l["cls"] & motor_mask]
    motor_edges = {l["id"].rsplit("_", 1)[0] for l in lanes if l["cls"] & motor_mask}
    bike = [lane_strip(l) for l in lanes if l["k"] == "n" and l["cls"] == 16]
    walk = [lane_strip(l) for l in lanes if l["k"] == "n" and not l["cls"]]
    zebras = [LineString(list(zip(c["sh"][::2], c["sh"][1::2]))) for j in net["junctions"] for c in j["crossings"] if motor_edges & set(c["over"])]
    level = street_cycle_lanes([l for l in lanes if l["k"] == "n" and l["cls"] == 16], unary_union(motor), zebras)
    road, rest, areas = [*motor, *level], [], []
    # a path may end at its own node inside the area of a junction (school corner): its walking area is pavement there too
    on_foot = {j["id"]: unary_union([ring_poly(w["sh"]) for w in j.get("walkingareas", [])]) for j in net["junctions"]}
    feet = STRtree(list(on_foot.values()))
    ids = list(on_foot)
    for j in net["junctions"]:
        wa = unary_union([Polygon(list(zip(w["sh"][::2], w["sh"][1::2]))).buffer(0) if len(w["sh"]) >= 6 else Polygon()
                          for w in j.get("walkingareas", [])])
        areas.append(wa)
        for c in j["crossings"]:  # one that crosses nothing but a cycle path is pavement, not roadway
            if motor_edges & set(c["over"]):
                road.append(crossing_strip(c))
            else:
                wa = wa.union(crossing_strip(c))
        inner = [l for l in lanes if l["k"] == "i" and l["cls"] & motor_mask and l["id"].startswith(f":{j['id']}_")]
        own = unary_union([lane_strip(l) for l in inner])
        area = ring_poly(j["sh"])
        others = [on_foot[ids[i]] for i in feet.query(area) if ids[i] != j["id"]]
        free = area.difference(unary_union([wa, *others]))
        if free.is_empty or own.is_empty:
            rest.append(free)
            continue
        # the part of the junction area that cars can reach; pockets behind a corner are pavement
        core = free.buffer(-0.5).buffer(0.6, join_style="mitre").intersection(free)
        reach = unary_union([p for p in polys(core) if p.intersects(own)] + [own.intersection(free)])
        if j["crossings"] and all(bends(l) < 20 for l in inner):  # cars only drive straight over a zebra: the kerb follows the lane
            reach = reach.intersection(own.buffer(0.3, join_style="mitre"))
            rest.append(free.difference(reach))
            road.append(reach)
            continue
        # clustered junctions can stretch far past the car lanes over real pavements (Biberhaufenweg SW corner):
        # keep only what internal motor lanes actually sweep (plus small enclosed gaps), and let the city map fill the corners
        reach = reach.intersection(fill_holes(own.buffer(0.35, join_style="mitre")))
        road.append(reach)
    road = wide_parts(unary_union(road).buffer(0.02).buffer(-0.02))
    walk = unary_union([*walk, *areas, *rest]).difference(road)
    # scraps of kerb in the roadway that no one can stand on are drawn as roadway
    scraps = unary_union([p for p in polys(walk) if wide_parts(p, MIN_ISLAND_M).area < MIN_ISLAND_M2])
    road, walk = road.union(scraps), walk.difference(scraps)
    bike = unary_union(bike).difference(road).difference(walk)
    # around the junctions: where kerbs are smoothed, and what stays roadway whatever its width
    near = unary_union([g for j, wa in zip(net["junctions"], areas) if j["crossings"] or j["id"].startswith("k4_") for g in (ring_poly(j["sh"]), wa)]).buffer(4)
    used = unary_union([*motor, *level, *(crossing_strip(c) for j in net["junctions"] for c in j["crossings"] if motor_edges & set(c["over"]))])
    return road, walk, bike, near, used


def smooth_kerbs(out, near, used, keep=Polygon()):
    """Takes spikes out of the kerb line at the junctions: slots of roadway no lane uses, and slivers of kerb."""
    for k in out:  # areas only, on a millimetre grid: keeps the cuts below valid
        out[k] = set_precision(unary_union(polys(out[k])).buffer(0), 0.001)
    near, used = set_precision(near, 0.001), set_precision(used, 0.001)
    keep = set_precision(keep, 0.001)
    a = out["asphalt"]
    slots = unary_union(polys(set_precision(a.difference(wide_parts(a, 2.4).union(used)).intersection(near), 0.001)))
    a = a.difference(slots)
    slivers = unary_union(polys(set_precision(a.buffer(1.0).buffer(-1.0).difference(a).intersection(near).difference(keep), 0.001)))
    for k in out:
        if k not in LOW and k not in ("brick", "centre"):
            out[k] = out[k].difference(slivers)
    out["asphalt"] = a.union(slivers.difference(unary_union([out[k] for k in ("parking", "brick", "centre") if k in out])))
    out["walk"] = out["walk"].union(slots)


def ground(variant, city_map, walls_of_buildings, tree_list, wall_list, osm_bike, islands):
    net = json.loads((DATA / variant / "network.json").read_text())
    road, walk, bike, near, used = network_surfaces(net)
    dress_file = DRESSING / f"{variant}.json"
    dress = json.loads(dress_file.read_text()) if dress_file.exists() else {}
    if "_same_as" in dress:  # a combination with an add-on keeps the planting of its main idea
        dress = json.loads((DRESSING / f"{dress['_same_as']}.json").read_text())
    # mapped traffic islands win over junction/smoothed roadway wherever no motor lane or crossing covers them
    kept_islands = islands.difference(Polygon(dress["rebuild_zone"])) if dress else islands
    kept_islands = unary_union([p for p in polys(kept_islands.difference(used)) if p.area >= 3.0])
    road = road.difference(kept_islands)
    extra_bike = osm_bike.difference(Polygon(dress["rebuild_zone"])) if dress else osm_bike
    bike = unary_union([bike, extra_bike]).difference(road).difference(kept_islands)
    walk = walk.difference(bike).difference(kept_islands)
    net_all = unary_union([road, walk, bike, kept_islands])
    if dress:
        (DATA / variant / "dressing.json").write_text(json.dumps({k: v for k, v in dress.items() if k not in ("_note", "beds", "plaza", "rebuild_zone", "brick_poly")}))
    out = {"asphalt": road, "walk": walk, "bike": bike, "pave": kept_islands}
    taken = net_all
    if dress:
        zone = Polygon(dress["rebuild_zone"])
        ring = green = None
        if "brick_poly" in dress and "green_poly" in dress:
            ring = Polygon(dress["brick_poly"]).buffer(0)
            green = Polygon(dress["green_poly"]).buffer(0)
        elif "centre" in dress and "r_brick" in dress and "r_green" in dress:
            cx, cy = dress["centre"]
            ring = Point(cx, cy).buffer(dress["r_brick"], 64)
            green = Point(cx, cy).buffer(dress["r_green"], 64)
        if ring is not None and green is not None:
            out["brick"] = ring.difference(green)
            out["centre"] = green
            overlap = road.intersection(ring).area
            if overlap > 1:
                print(f"  note: the network's lanes cover {overlap:.1f} m2 of the brick ring; the lanes win")
            out["brick"] = out["brick"].difference(road)
            out["bike"] = out["bike"].difference(ring)
            taken = unary_union([taken, ring])
        beds = []
        for b in dress.get("beds", []):
            g = Polygon(b) if isinstance(b[0], list) else Point(b[0], b[1]).buffer(b[2])
            beds.append(g.buffer(-0.6).buffer(0.6))
        beds = unary_union(beds).difference(taken.buffer(0.35)).difference(walls_of_buildings)
        out["bed"] = MultiPolygon([p for p in polys(beds.buffer(-0.5).buffer(0.5)) if p.area > 4])
        taken = unary_union([taken, out["bed"]])
        # old roadway that the new layout no longer uses becomes paving
        old_road = unary_union([g for g, s in city_map if s in LOW]).intersection(zone)
        plaza_raw = dress.get("plaza")
        if not plaza_raw:
            plaza_geom = Polygon()
        elif isinstance(plaza_raw[0][0], list):
            plaza_geom = unary_union([Polygon(p) for p in plaza_raw])
        else:
            plaza_geom = Polygon(plaza_raw)
        out["plaza"] = unary_union([old_road, plaza_geom]).difference(taken).difference(walls_of_buildings)
        # footpaths and forecourt of the rebuilt place share one paving
        out["plaza"] = unary_union([out["plaza"], out["walk"].intersection(zone)])
        out["walk"] = out["walk"].difference(zone)
        taken = unary_union([taken, out["plaza"]])
    over = {}
    for s in sorted({s for _, s in city_map}):
        g = unary_union([q for q, t in city_map if t == s])
        hit = g.intersection(road)
        if s not in LOW and hit.area > 1:
            over[s] = hit
        g = g.difference(taken)
        if s in LOW:  # what the network left of the mapped roadway: narrow strips and scraps become pavement
            keep = unary_union([p for p in polys(wide_parts(g.union(road.intersection(g.buffer(2.0))))) if p.intersection(g).area > 8]).intersection(g)
            out["walk"] = out["walk"].union(g.difference(keep))
            taken = unary_union([taken, g.difference(keep)])
            g = keep
        out[s] = out[s].union(g) if s in out else g
        taken = unary_union([taken, g])
    for s, g in over.items():
        big = sorted((p for p in polys(g) if p.area > 12), key=lambda p: -p.area)[:4]
        if big:
            print(f"  {variant}: the network's roadway lies on '{s}' of the city map, {g.area:.0f} m2 in all; largest at "
                  + ", ".join(f"({p.centroid.x:.0f}, {p.centroid.y:.0f}) {p.area:.0f} m2" for p in big))
    smooth_kerbs(out, near, used, keep=kept_islands)
    low = unary_union(polys(set_precision(unary_union([out[k] for k in LOW if k in out] + ([out["brick"]] if "brick" in out else [])), 0.001))).buffer(0)
    out["kerb"] = unary_union(polys(set_precision(low.buffer(KERB, join_style="mitre", mitre_limit=2).difference(low).intersection(
        unary_union([g for k, g in out.items() if k not in LOW and k != "brick"]).buffer(0.01)), 0.001))).buffer(0)
    for k in out:
        if k not in LOW and k not in ("kerb", "brick"):
            out[k] = unary_union(polys(set_precision(out[k], 0.001))).buffer(0).difference(out["kerb"])
    drop = [i for i, t in enumerate(tree_list) if road.buffer(0.4).contains(Point(t["x"], t["y"]))]
    if drop:
        print(f"  {variant}: {len(drop)} trees of the register stand in the network's roadway and are left out: "
              + ", ".join(f"({tree_list[i]['x']:.0f}, {tree_list[i]['y']:.0f})" for i in drop[:8]))
    # garden walls that stand where the network has its roadway or, in a rebuilt place, its footpaths
    blocked = road if not dress else unary_union([road, net_all.intersection(zone), out.get("brick", Polygon())])
    gone = [i for i, (w, _) in enumerate(wall_list) if Polygon(list(zip(w[::2], w[1::2]))).buffer(0).intersection(blocked).area > 0.3]
    if gone:
        print(f"  {variant}: {len(gone)} garden walls stand in the way and are left out: "
              + ", ".join(f"({wall_list[i][0][0]:.0f}, {wall_list[i][0][1]:.0f})" for i in gone[:8]))
    res = {"source": "Stadt Wien - data.wien.gv.at (CC BY 4.0), OpenStreetMap contributors (ODbL), SUMO network of this variant",
           "surfaces": {k: as_json(clean(g)) for k, g in out.items() if not g.is_empty}, "dropTrees": drop, "dropWalls": gone}
    f = DATA / variant / "ground.json"
    f.write_text(json.dumps(res, separators=(",", ":")))
    print(f"wrote {f.relative_to(ROOT)} {f.stat().st_size / 1e3:.0f} kB: "
          + ", ".join(f"{k} {g.area:.0f} m2" for k, g in out.items() if not g.is_empty))
