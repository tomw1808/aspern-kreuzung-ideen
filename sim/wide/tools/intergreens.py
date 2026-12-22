#!/usr/bin/env python3
"""Intergreens at the main junction: what a concept's plan gives against what the clearing formula needs.
    sim/.venv/bin/python sim/wide/tools/intergreens.py CONCEPT [WINDOW]
Formula (RiLSA form t_z = t_ü + t_r - t_e; values ASSUMED, RVS 05.04.32 to be checked), see INTERGREEN below:
  car clearing before a crossing's green: 3 s amber + (distance stop line -> far edge of the crossing + car length)
      / clearing speed (7 m/s turning, 10 m/s straight); people step on at the kerb (t_e = 0);
  pedestrians clearing before a car's green: crossing length / 0.8 m/s (groups of school children; observed
      10-11.5 s on the 9.3 m crossing c3) - time a car needs from its stop line to the near edge of the crossing
      when it arrives at speed (flying entry, 7 m/s turning, 10 m/s straight; a car starting from the stop line
      would need longer, so this is the safe side).
The build in sim/wide/build/CONCEPT must exist (net.xml)."""
import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import sumolib  # noqa: E402
import build as builder  # noqa: E402
import wide  # noqa: E402

INTERGREEN = {"amber_s": 3.0, "clear_turning_ms": 7.0, "clear_straight_ms": 10.0, "car_length_m": 4.5,
              "walk_ms": 0.8}
BOX = "siegesplatz_junction"


def links_of(tree, entries):
    out = set()
    for entry in entries:
        if entry.startswith(":"):
            out |= {int(c.get("linkIndex")) for c in tree.iter("connection") if c.get("to") == entry and c.get("tl") == BOX}
            continue
        frm, to = entry.split(">")
        frm, lane = (frm.split(":") + [None])[:2]
        out |= {int(c.get("linkIndex")) for c in tree.iter("connection")
                if c.get("tl") == BOX and c.get("from") == frm and c.get("to") == to
                and (lane is None or c.get("fromLane") == lane)}
    return out


def path_points(net, tree, link):
    conn = next(c for c in tree.iter("connection") if c.get("tl") == BOX and int(c.get("linkIndex")) == link and c.get("via"))
    pts, via = [], conn.get("via")
    while via:
        pts += net.getLane(via).getShape()
        edge, lane = via.rsplit("_", 1)
        nxt = [c for c in tree.iter("connection") if c.get("from") == edge and c.get("fromLane") == lane and c.get("via")]
        via = nxt[0].get("via") if nxt else None
    out_lane = net.getEdge(conn.get("to")).getLanes()[int(conn.get("toLane"))]
    pts += [p for p in out_lane.getShape()][:2]
    return pts, conn.get("dir")


def overlap(points, poly):
    d, inside, prev = 0.0, [], points[0]
    for p in points[1:]:
        seg = math.dist(prev, p)
        n = max(1, int(seg / 0.2))
        for k in range(1, n + 1):
            q = (prev[0] + (p[0] - prev[0]) * k / n, prev[1] + (p[1] - prev[1]) * k / n)
            if wide.point_in_polygon(q, poly):
                inside.append(d + seg * k / n)
        d += seg
        prev = p
    return (min(inside), max(inside)) if inside else None


def green_intervals(phases, group):
    starts, t = [], 0.0
    total = sum(p["dur"] for p in phases)
    on = [group in (p.get("G") or []) + (p.get("g") or []) for p in phases]
    out = []
    for i, p in enumerate(phases):
        if on[i] and not on[i - 1]:
            j, end = i, t
            while on[j % len(phases)] and j < i + len(phases):
                end += phases[j % len(phases)]["dur"]
                j += 1
            out.append((t, end))
        t += p["dur"]
    return out, total


def gap(phases, a, b):
    """Shortest time from the end of a green of group a to the start of a green of group b (cyclic)."""
    ia, total = green_intervals(phases, a)
    ib, _ = green_intervals(phases, b)
    best = None
    for _, end in ia:
        for start, _ in ib:
            g = (start - end) % total
            best = g if best is None else min(best, g)
    return best


def check(concept, window="school_rush", phases=None, folder=None):
    """phases: a candidate plan to check instead of the concept's own; folder: where its net.xml lies."""
    out = Path(folder) if folder else WIDE / "build" / concept
    net = sumolib.net.readNet(str(out / "net.xml"), withInternal=True)
    tree = ET.parse(out / "net.xml").getroot()
    spec, _ = builder.merged_spec(concept)
    plan = spec["signals"][BOX]
    phases = phases or plan["programs"].get(window, plan["programs"]["0"])
    junction = next(j for j in tree.iter("junction") if j.get("id") == BOX)
    foes = {int(r.get("index")): r.get("foes")[::-1] for r in junction.iter("request")}
    groups = {g: links_of(tree, e) for g, e in plan["groups"].items()}
    peds = {g: l for g, l in groups.items() if all(x.startswith(":") for x in plan["groups"][g])}
    cars = {g: l for g, l in groups.items() if g not in peds and not g.startswith("CYC")}
    rows = []
    for pg, plinks in peds.items():
        crossing = next(x for x in plan["groups"][pg])
        poly = wide.crossing_polygon(net, crossing)
        length = net.getEdge(crossing).getLength()
        for cg, clinks in cars.items():
            if not any(foes[c][p] == "1" for c in clinks for p in plinks if c in foes and p < len(foes[c])):
                continue
            ov = None
            for c in clinks:
                pts, direction = path_points(net, tree, c)
                ov = overlap(pts, poly) or ov
                if ov:
                    break
            near, far = ov if ov else (0.0, 0.0)
            v = INTERGREEN["clear_straight_ms"] if direction == "s" else INTERGREEN["clear_turning_ms"]
            need_cp = INTERGREEN["amber_s"] + (far + INTERGREEN["car_length_m"]) / v
            need_pc = length / INTERGREEN["walk_ms"] - near / v
            have_cp, have_pc = gap(phases, cg, pg), gap(phases, pg, cg)
            rows.append({"car": cg, "crossing": pg, "car_to_ped_have": have_cp, "car_to_ped_need": math.ceil(need_cp),
                         "ped_to_car_have": have_pc, "ped_to_car_need": math.ceil(max(need_pc, 0)),
                         "near_m": round(near, 1), "far_m": round(far, 1), "crossing_m": round(length, 1)})
    return rows, sum(p["dur"] for p in phases)


if __name__ == "__main__":
    rows, cycle = check(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "school_rush")
    print("cycle", cycle)
    for r in rows:
        flag = " SHORT" if (r["car_to_ped_have"] is not None and r["car_to_ped_have"] < r["car_to_ped_need"]) or \
            (r["ped_to_car_have"] is not None and r["ped_to_car_have"] < r["ped_to_car_need"]) else ""
        print(json.dumps(r) + flag)
