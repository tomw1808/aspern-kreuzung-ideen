#!/usr/bin/env python3
"""What an own green for the children does at the school arm, beside other versions of the school rush.

    sim/.venv/bin/python sim/wide/tools/own_green.py --results DIR [--results DIR2] --json OUT NAME[:SEED] ...

Reads result files and position records (sim/wide/build/<NAME>/school_rush/seed<SEED>/), writes nothing but OUT.
Children at the school arm, each child once per crossing of the arm, window 07:20-08:10:
- start with cars: they step on while a car movement that crosses their way has green;
- caught: they step on protected, but such a movement gets green before they have left the crossing;
  strict: it counts children who are already past the lanes of that movement too. tools/clearance.py counts per lane group;
- own green: neither.
Wait, whole way and circle come from the tools the page uses (game3d/tools/figures.py, compare_variants.py)."""
import argparse
import gzip
import json
import statistics
import sys
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(WIDE), str(WIDE / "tools"), str(WIDE.parents[1] / "game3d" / "tools")]
import sumolib  # noqa: E402
import compare_variants as cv  # noqa: E402
import figures as page  # noqa: E402
from signals import SignalTimeline, crossing_foes  # noqa: E402

W0, W1 = cv.W0, cv.W1


def school_arm(folder, run):
    """Every child's crossing of the school arm: seconds of entering and leaving, and whether cars across had green."""
    net = sumolib.net.readNet(str(folder / "net.xml"), withInternal=True, withPrograms=True)
    tree = ET.parse(folder / "net.xml").getroot()
    arm = {c for c in page.SCHOOL_ARM if net.hasEdge(c)}
    cars = {}  # crossing -> [(signal, link)] of the car movements over it
    for c in arm:
        foes, _ = crossing_foes(net, c[1:].rsplit("_c", 1)[0])
        lanes = {lane for lane, cs in foes.items() if c in cs}
        via = {x.get("via"): x for x in tree.iter("connection") if x.get("via")}
        links = set()
        for lane in lanes:
            seen = lane
            for _ in range(4):  # later pieces of a path belong to the movement that starts it
                x = via.get(seen)
                if x is None or x.get("tl"):
                    break
                seen = f"{x.get('from')}_{x.get('fromLane')}"
            if x is not None and x.get("tl"):
                links.add((x.get("tl"), int(x.get("linkIndex"))))
        cars[c] = links
    timeline = SignalTimeline(run)
    on, walks = {}, []
    for _, step in ET.iterparse(gzip.open(run / "fcd.xml.gz"), events=("end",)):
        if step.tag != "timestep":
            continue
        t = float(step.get("time"))
        now = {p.get("id"): p.get("edge") for p in step.iter("person") if p.get("edge") in arm and p.get("type", "").startswith("child")}
        for p, e in list(on.items()):
            if now.get(p) != e[0]:
                walks.append((e[0], e[1], t))
                del on[p]
        for p, e in now.items():
            if p not in on:
                on[p] = (e, t)
        step.clear()
    out = {"children": 0, "own": 0, "start_with_cars": 0, "caught": 0}
    for c, t0, t1 in walks:
        if not W0 <= t0 < W1:
            continue
        green = lambda t: any((timeline.state(tl, t) or "")[i:i + 1] in ("G", "g") for tl, i in cars[c])  # noqa: E731
        kind = "start_with_cars" if green(t0) else "caught" if any(green(t0 + 0.5 * k) for k in range(int(2 * (t1 - t0)) + 1)) else "own"
        out["children"] += 1
        out[kind] += 1
    return {**out, "seconds_on_crossing": round(statistics.mean(b - a for _, a, b in walks), 1), "car_links": {c: len(v) for c, v in cars.items()}}


def one(job):
    name, seed, result, builds = job
    folder = builds / name
    run = folder / "school_rush" / f"seed{seed}"
    d = json.loads(Path(result).read_text())["per_seed"][str(seed)]
    t, m = d["traffic"], d["model_check"]
    r = cv.one_run((folder, seed))
    times = {k: p["time"] for k, p in r["people"].items() if cv.SCHOOL.match(k) and p["time"] is not None}
    wait = page.wait_per_child(run / "fcd.xml.gz")
    queue = lambda k: [round(statistics.mean(t["queue_end_m_profile"][k].values())), t["max_queue_m"][k]]  # noqa: E731
    return name, seed, {
        "school_arm": school_arm(folder, run),
        "wait": round(wait["mean"], 1), "over60": round(wait["over60"], 1), "wait_max": wait["max"], "children_junction": wait["children"],
        "way": round(statistics.mean(v for k, v in times.items() if not k.startswith("class_")), 1),
        "way_zebra": round(statistics.mean(v for k, v in times.items() if k.startswith("police_zebra_child")), 1),
        "children_where": {k: v[1] for k, v in r["users"].items() if v[1]},
        "delay": t["mean_delay_s"], "cars_junction": t["trips_through_main_junction"], "unfinished": t["unfinished"],
        "arrivals": t["arrivals_in_window"], "approach": {k: [v["mean_delay_s"], v["trips"]] for k, v in t["approach_delay"].items()},
        "queue": {k: queue(k) for k in ("aspernstrasse", "siegesplatz", "sw_arm_north", "sw_arm_south", "biberhaufenweg_north") if k in t["max_queue_m"]},
        "buses": {k: t["transit_mean_travel_s"].get(k) for k in ("26A", "92A", "93A", "97A", "98A")},
        "streets": {k: [v[0], round(v[1], 1)] for k, v in sorted(r["streets"].items(), key=lambda x: -x[1][1])},
        "through": t["bypass_street_trips"],
        "side_km": t["residential_vkt"], "teleports": m["teleports"], "stuck": d["people"]["children"]["people_stuck"],
        "circle": round(wait["circle"], 1) if "k4a" in name else None}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--results", type=Path, action="append", required=True, help="looked through in this order")
    ap.add_argument("--json", type=Path, required=True)
    ap.add_argument("names", nargs="+")
    ap.add_argument("--build-dir", type=Path, default=WIDE / "build")
    ap.add_argument("--workers", type=int, default=2)
    a = ap.parse_args()
    jobs = []
    for n in a.names:
        name, _, seed = n.partition(":")
        jobs.append((name, int(seed or 3876), next(r / f"{name}_school_rush.json" for r in a.results if (r / f"{name}_school_rush.json").exists()), a.build_dir.resolve()))
    data = json.loads(a.json.read_text()) if a.json.exists() else {}
    with ProcessPoolExecutor(a.workers) as pool:
        for name, seed, values in pool.map(one, jobs):
            data[f"{name}:{seed}"] = values
            print(name, seed, "done", flush=True)
    a.json.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
