#!/usr/bin/env python3
"""Close passes of finished runs under four rules (measure only: reads the position records, changes no figure).

    sim/.venv/bin/python sim/wide/tools/close_passes.py --results DIR [--seeds 3876 ...] [--json OUT] NAME [NAME ...]

Why: the measure in use looks only at people on the same crossing. A crossing in two halves (the roundabout's arms, the
police zebra with a wide island) is two crossings, so people on the other half never count, while on an undivided
crossing somebody walking away on the far side does. The rules below were written down on 18 Dec 2026 before any figure
of theirs was looked at, and are the same for every variant.

An ARM is one road people cross: an undivided crossing, or the two halves of a split one together with the island between.
A VEHICLE is a car, truck or bus (no bicycles, no trams). Each vehicle counts at most once per arm.

in_use  The stored measure, computed again and compared with the stored figures (the tool stops when they differ):
        the vehicle's front is on a junction lane that cuts the crossing, some part of it is over the crossing, and
        somebody is on the same crossing within 10 m of its front.
arm     As in_use, but people on either half of the arm, or on the island between the halves, count.
arm_geo As arm, but the vehicle counts whenever some part of it is over the crossing, whatever lane its front is on.
        On a short junction lane a fast car's front can jump over the lane between two records (every 0.5 s); this row
        shows how much that hides.
strict  Only people in the vehicle's way. Some part of the vehicle is over the crossing (as arm_geo), it moves
        (0.5 m/s or more), and somebody on the arm
        - is not behind its rear and at most 5 m away from its body, and
        - is in the strip the vehicle drives over (its width plus 0.5 m on each side), or walks towards that strip and
          reaches it within 2 s at the present speed.
        People who have left the strip and walk away do not count, nor do people still waiting at the outer kerb.

Added AFTER the first figures were seen (the four rules are unchanged): `strict` split by where the person in the way is.
own_half   on the same half as the vehicle, so on the road it drives over (an undivided crossing is all own half)
moving     only on the island or the other half, and walking at that moment
standing   only on the island or the other half, and standing, like somebody at the outer kerb, whom no rule counts
Each vehicle is in one row only, the first that fits at any moment of its pass.
"""
import argparse
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
import gzip
import json
import math
import re
import statistics
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import sumolib  # noqa: E402
from common import VEH_LENGTH  # noqa: E402
from compare_variants import LOEWE, W0, W1, road  # noqa: E402
from signals import crossing_foes  # noqa: E402
from watchers import ChildSafety, crossing_polygon, footprint, point_in_polygon  # noqa: E402

RULES = ("in_use", "arm", "arm_geo", "strict")
WHERE = ("own_half", "moving", "standing")
GAP_M = ChildSafety.GAP_M
STRICT_M, STRICT_S, SIDE_M, MOVING = 5.0, 2.0, 0.5, 0.5
WIDTH = {"bus": 2.5, "bus18": 2.5, "truck": 2.4}  # else 1.8 m, SUMO's passenger car
SPLIT = re.compile(r":(k4_x_(?:e|nw|sw))_(?:in|out)_c0$|:(police_zebra)_c\d$")
ISLAND = re.compile(r":k4_x_(?:e|nw|sw)_(?:in|out)_w|k4_isl_|:police_zebra_w")


def arm_polygon(net, halves):
    """The strip from one outer kerb to the other, as wide as the wider half."""
    lanes = [net.getEdge(c).getLanes()[0] for c in halves]
    if len(lanes) == 1:
        return crossing_polygon(net, halves[0])
    ends = [p for lane in lanes for p in (lane.getShape()[0], lane.getShape()[-1])]
    a, b = max(((p, q) for p in ends for q in ends), key=lambda x: math.dist(*x))
    half = max(lane.getWidth() for lane in lanes) / 2
    nx, ny = -(b[1] - a[1]) / math.dist(a, b) * half, (b[0] - a[0]) / math.dist(a, b) * half
    return [(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0] - nx, b[1] - ny), (a[0] - nx, a[1] - ny)]


def in_the_way(vehicle, person):
    """The strict rule for one vehicle and one person, in the vehicle's own frame."""
    x, y, heading, length, width, _ = vehicle
    px, py, _, walk, speed = person[:5]
    hx, hy = math.sin(heading), math.cos(heading)
    ahead = (px - x) * hx + (py - y) * hy  # from the front, forwards
    side = (px - x) * hy - (py - y) * hx  # to the right
    if ahead < -length or math.hypot(max(ahead, 0.0), max(abs(side) - width / 2, 0.0)) > STRICT_M:
        return False
    outside = abs(side) - width / 2 - SIDE_M
    if outside <= 0:
        return True
    towards = -math.copysign(1, side) * speed * (math.sin(walk) * hy - math.cos(walk) * hx)
    return towards > 0.05 and outside / towards <= STRICT_S


def one_run(job):
    folder, seed, crossings = job
    net = sumolib.net.readNet(str(folder / "net.xml"), withInternal=True)
    foes = defaultdict(set)
    for node in {c[1:].rsplit("_c", 1)[0] for c in crossings}:
        for lane, cs in crossing_foes(net, node)[0].items():
            foes[lane] |= cs & set(crossings)
    arm_of, halves = {}, defaultdict(list)
    for c in sorted(crossings):
        split = SPLIT.match(c)
        arm_of[c] = next(g for g in split.groups() if g) if split else c
        halves[arm_of[c]].append(c)
    poly = {c: crossing_polygon(net, c) for c in crossings}
    box = {c: (min(p[0] for p in q), max(p[0] for p in q), min(p[1] for p in q), max(p[1] for p in q))
           for c, q in poly.items()}
    arm_poly = {a: arm_polygon(net, cs) for a, cs in halves.items()}
    split_arms = [a for a, cs in halves.items() if len(cs) > 1]
    where = defaultdict(dict)  # (vehicle, arm) -> {place of the person: with a child}
    seen = {r: {} for r in RULES}  # rule -> {(vehicle, crossing or arm): (crossing, with a child)}
    with gzip.open(folder / "school_rush" / f"seed{seed}" / "fcd.xml.gz") as stream:
        for _, step in ET.iterparse(stream, events=("end",)):
            if step.tag != "timestep":
                continue
            if not W0 <= float(step.get("time")) < W1:
                step.clear()
                continue
            on, on_arm, vehicles = defaultdict(list), defaultdict(list), []
            for a in step:
                kind = a.get("type", "")
                if a.tag == "person":
                    edge = a.get("edge")
                    crossing = edge in poly
                    if not crossing and not (split_arms and ISLAND.match(edge)):
                        continue
                    p = (float(a.get("x")), float(a.get("y")), kind in ChildSafety.CHILD_TYPES,
                         math.radians(float(a.get("angle"))), float(a.get("speed")), edge)
                    if crossing:
                        on[edge].append(p)
                        on_arm[arm_of[edge]].append(p)
                    else:
                        for arm in split_arms:
                            if point_in_polygon(p[:2], arm_poly[arm]):
                                on_arm[arm].append(p)
                                break
                elif a.tag == "vehicle" and not kind.startswith(("bicycle", "tram")):
                    vehicles.append(a)
            for a in vehicles if on_arm else ():
                x, y, kind = float(a.get("x")), float(a.get("y")), a.get("type", "")
                length = VEH_LENGTH.get(kind, 18.0 if kind == "bus18" else 12.0)
                near = [c for c, (x0, x1, y0, y1) in box.items() if on_arm.get(arm_of[c])
                        and x0 - length < x < x1 + length and y0 - length < y < y1 + length]
                if not near:
                    continue
                heading = float(a.get("angle"))
                points = footprint(x, y, heading, length)
                cut = foes.get(a.get("lane"), ())
                vehicle = (x, y, math.radians(heading), length, WIDTH.get(kind, 1.8), float(a.get("speed")))
                for c in near:
                    if not any(point_in_polygon(pt, poly[c]) for pt in points):
                        continue
                    arm, vid = arm_of[c], a.get("id")
                    close = lambda people: [p[2] for p in people  # noqa: E731
                                            if (p[0] - x) ** 2 + (p[1] - y) ** 2 <= GAP_M ** 2]
                    found = {"in_use": close(on[c]) if c in cut else (), "arm": close(on_arm[arm]) if c in cut else (),
                             "arm_geo": close(on_arm[arm]),
                             "strict": [p[2] for p in on_arm[arm] if in_the_way(vehicle, p)]
                             if vehicle[5] >= MOVING else ()}
                    if found["strict"]:
                        for p in on_arm[arm]:
                            if in_the_way(vehicle, p):
                                place = "own_half" if p[5] == c else "standing" if p[4] < 0.1 else "moving"
                                where[vid, arm][place] = where[vid, arm].get(place, False) or p[2]
                    for rule, kids in found.items():
                        key = (vid, c if rule == "in_use" else arm)
                        if kids and key not in seen[rule]:
                            seen[rule][key] = (c, any(kids))
                        elif rule == "strict" and kids and any(kids):  # a child in the way at any moment of the pass
                            seen[rule][key] = (seen[rule][key][0], True)
            step.clear()
    out = {r: defaultdict(lambda: [0, 0]) for r in RULES}
    for rule, passes in seen.items():
        for c, kid in passes.values():
            out[rule][c][0] += 1
            out[rule][c][1] += kid
    for place in WHERE:
        out[place] = defaultdict(lambda: [0, 0])
    for key, places in where.items():
        place = next(w for w in WHERE if w in places)
        out[place][seen["strict"][key][0]][0] += 1
        out[place][seen["strict"][key][0]][1] += places[place]
    return {r: dict(v) for r, v in out.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="+")
    parser.add_argument("--results", type=Path, default=WIDE / "results")
    parser.add_argument("--build", type=Path, default=WIDE / "build")
    parser.add_argument("--seeds", type=int, nargs="+", default=[3876])
    parser.add_argument("--json", type=Path)
    parser.add_argument("--check-only", action="store_true", help="only compare the stored measure, print no other figure")
    args = parser.parse_args()
    stored = {n: json.loads((args.results / f"{n}_school_rush.json").read_text())["per_seed"] for n in args.names}
    rows = {(n, s): stored[n][str(s)]["people"]["children"]["per_crossing"] for n in args.names for s in args.seeds}
    with ProcessPoolExecutor(4) as pool:
        runs = dict(zip(rows, pool.map(one_run, [(args.build / n, s, list(r)) for (n, s), r in rows.items()])))
    for key, row in rows.items():
        for c, v in row.items():
            again = runs[key]["in_use"].get(c, [0, 0])
            if again != [v["conflicts"], v["conflicts_with_children"]]:
                raise SystemExit(f"{key} {c}: stored {v['conflicts'], v['conflicts_with_children']}, computed again {again}")
    print(f"stored measure computed again: {sum(map(len, rows.values()))} crossings in {len(rows)} runs, all equal")
    if args.check_only:
        return
    data = {}  # name -> rule -> road or total -> [[all, with children] per seed]
    for n in args.names:
        data[n] = {}
        for rule in RULES + WHERE:
            per = []
            for s in args.seeds:
                by = defaultdict(lambda: [0, 0])
                for c, v in runs[n, s][rule].items():
                    for place in (road(c), *(("total",) if road(c) != LOEWE else ())):
                        by[place][0] += v[0]
                        by[place][1] += v[1]
                per.append(by)
            data[n][rule] = {p: [by[p] if p in by else [0, 0] for by in per] for p in sorted({p for by in per for p in by})}
    if args.json:
        args.json.write_text(json.dumps({"seeds": args.seeds, "close_passes": data}, indent=1, ensure_ascii=False) + "\n")
    cell = lambda v: f"{statistics.mean(v):.3g} ({min(v)}–{max(v)})"  # noqa: E731
    for rule in RULES + WHERE:
        print(f"\n{'strict, ' if rule in WHERE else ''}{rule}: all (lowest–highest seed) | with children\n")
        print("| | " + " | ".join(args.names) + " |\n|---|" + "---|" * len(args.names))
        for place in ["total"] + sorted({p for n in args.names for p in data[n][rule]} - {"total"}):
            values = [data[n][rule].get(place, [[0, 0]] * len(args.seeds)) for n in args.names]
            print(f"| {place} | " + " | ".join(
                cell([v[0] for v in x]) + " \\| " + cell([v[1] for v in x]) for x in values) + " |")


if __name__ == "__main__":
    main()
