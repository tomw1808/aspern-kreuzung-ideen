#!/usr/bin/env python3
"""Main junction: clearance after the people's green, per lane group, and the children still on the road when cars get green.

    sim/.venv/bin/python sim/wide/tools/clearance.py CONCEPT NET [FCD ...]

Rule (orchestrator, 18 Dec 2026): whoever starts in the last second of green at 0.9 m/s is off the lanes before cars on
THOSE lanes get green, in both walking directions (lane_groups.py). FCD files (fcd.xml.gz of school_rush runs) are counted
from 07:20 to 08:10 (seconds 600 to 3600): children on a lane group, or with it still ahead, at the moment its cars get
green, and children on it at any time while its cars have green."""
import gzip
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import sumolib  # noqa: E402
from shapely.geometry import LineString, Point  # noqa: E402
import build as builder  # noqa: E402
import lane_groups  # noqa: E402

WINDOW = (600, 3600)


def walks(net, fcd):
    """{crossing group: {(child, time of stepping on): [(t, metres along the crossing)]}}"""
    lines = {f":{lane_groups.BOX}_{c}": (p, LineString(net.getEdge(f":{lane_groups.BOX}_{c}").getLanes()[0].getShape()))
             for p, c in lane_groups.CROSSING_OF.items()}
    out, now = {p: {} for p in lane_groups.CROSSING_OF}, {}
    for _, e in ET.iterparse(gzip.open(fcd), events=("end",)):
        if e.tag != "timestep":
            continue
        t = float(e.get("time"))
        here = {}
        for p in e.iter("person"):
            if p.get("edge") in lines and "child" in p.get("type", ""):
                key = (p.get("id"), p.get("edge"))
                here[key] = now.get(key, t)
                group, line = lines[p.get("edge")]
                out[group].setdefault((p.get("id"), here[key]), []).append(
                    (t, line.project(Point(float(p.get("x")), float(p.get("y"))))))
        now = here
        e.clear()
    return {p: {k: v for k, v in w.items() if WINDOW[0] <= k[1] < WINDOW[1]} for p, w in out.items()}


def count(tracks, stretch, cars, lit):
    """(children not yet past the lanes when the cars' green starts, children on the lanes while it lasts)"""
    late, during, n = set(), set(), len(lit)
    for who, track in tracks.items():
        forward = track[-1][1] >= track[0][1]
        for t, d in track:
            s = int(t) % n
            if cars not in lit[s]:
                continue
            if stretch[0] <= d <= stretch[1]:
                during.add(who)
            if t % 1 == 0 and cars not in lit[s - 1] and t > track[0][0] and (d < stretch[1] if forward else d > stretch[0]):
                late.add(who)
    return len(late), len(during)


def main():
    concept, net_path, fcds = sys.argv[1], sys.argv[2], sys.argv[3:]
    net = sumolib.net.readNet(net_path, withInternal=True, withPedestrianConnections=True)
    plan = builder.merged_spec(concept)[0]["signals"][lane_groups.BOX]
    rows = plan["programs"]["school_rush"]
    lit = lane_groups.seconds(rows)
    seen = [walks(net, f) for f in fcds]
    for people, (length, cars) in lane_groups.stretches(net, net_path, plan["groups"]).items():
        print(f"{people} ({lane_groups.CROSSING_OF[people]}), {length:.1f} m, children per run {[len(w[people]) for w in seen]}")
        for group, stretch in sorted(cars.items(), key=lambda kv: kv[1]):
            need, have = lane_groups.clearing_s(length, stretch), lane_groups.given(rows, people, group)
            counts = [count(w[people], stretch, group, lit) for w in seen]
            print(f"   {group}: lanes {stretch[0]:4.1f} to {stretch[1]:4.1f} m, needs {need:2d} s, has "
                  f"{'the same green' if have is None else str(have) + ' s'}{'' if have is None or have >= need else '  TOO SHORT'}"
                  + (f"; not past it at the cars' green {[a for a, _ in counts]}, on it during their green {[b for _, b in counts]}"
                     if counts else ""))


if __name__ == "__main__":
    main()
