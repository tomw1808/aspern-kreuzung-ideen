"""The figures on the page, taken from SUMO's results. Nothing is typed by hand.

    sim/.venv/bin/python game3d/tools/figures.py                              # every simulated scenario of scenarios.json
    sim/.venv/bin/python game3d/tools/figures.py --concept today              # one

Reads sim/wide/results/<concept>_school_rush.json (five seeds) and, for the wait per child over the whole way across,
the position records the result names (its "records"; a result with the old route choice or with other records stops). Writes
game3d/public/data/<concept>_school_rush/figures.json: every figure as mean, min, max over the seeds.

Wait per child at the main junction: every second a child stands still (< 0.1 m/s) within 60 m of the junction, on
kerbs and middle islands alike, for children who use a crossing of the main junction and reach it within the measured
time. A crossing in two steps therefore counts once, with both waits.

Children without a green of their own (children_shared_green): children at the crossing in front of the school (the
junction's south-west arm) who start to cross while a car movement across it has green too. Of a crossing in two halves the
less protected half counts.

Whole way of the same children (way_child): from the first step to the school door, for the children who start at the same
spot in every variant (compare_variants.py, children_same_start).

Around the police zebra: whole way of the children who live beside it (way_home, group police_zebra_child) and how many
children cross Langobardenstraße, which has no light for them (children_langobarden, each child once).

Side streets (residential_km, streets): mean and range over THREE ROUTE ASSIGNMENTS, not over the five seeds, whose cars
all follow nearly the same routes: seed 3876 of the result and sim/wide/results/assignments/<concept>_school_rush_s1, _s2.

Cars standing in the circle: share of the half seconds of the measured time with at least one car standing
(< 0.1 m/s) on the roundabout's own lanes.
"""

import argparse
import gzip
import json
import math
import statistics
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WIDE = ROOT / "sim" / "wide"
sys.path[:0] = [str(WIDE / "tools"), str(WIDE)]
import compare_variants  # noqa: E402
import records  # noqa: E402

DATA = ROOT / "game3d" / "public" / "data"
NEAR_M = 60.0
CENTRE = (980.0, 603.0)  # between today's junction node and the circle's centre
WINDOW = (600.0, 3600.0)  # 07:20-08:10, seconds after 07:10
STEP = 0.5
SHARED = ":siegesplatz_junction_c3"  # note 39 of 18 Dec 2026: today's south-west crossing: people and cars from the north-west on one green
MAIN = (":siegesplatz_junction_c", ":k4_x_")
SCHOOL_ARM = (SHARED, ":k4_x_sw_in_c0", ":k4_x_sw_out_c0")
SCHOOL_ARM_FALLBACK = (":3562969299_c0",)
LANGOBARDEN = ":cluster_13351099467_1821317132_1976707945_596140421_#4more_c6"


def wait_per_child(fcd):
    stand, used, t = {}, {}, 0.0
    standing = set()  # moments with a car standing in the circle
    langobarden = set()
    child_types = compare_variants.ChildSafety.CHILD_TYPES
    for ev, el in ET.iterparse(gzip.open(fcd), events=("start", "end")):
        if ev == "start":
            if el.tag == "timestep":
                t = float(el.get("time"))
            continue
        if el.tag == "person":
            ptype = el.get("type", "")
            pid = el.get("id")
            edge = el.get("edge")
            if ptype.startswith("child"):
                if edge.startswith(MAIN) and "_c" in edge and pid not in used:
                    used[pid] = t
                if float(el.get("speed")) < 0.1 and math.hypot(float(el.get("x")) - CENTRE[0], float(el.get("y")) - CENTRE[1]) <= NEAR_M:
                    stand[pid] = stand.get(pid, 0.0) + STEP
            if ptype in child_types and edge == LANGOBARDEN and WINDOW[0] <= t < WINDOW[1]:
                langobarden.add(pid)
        if el.tag == "vehicle" and el.get("lane").startswith(("k4_ring", ":k4_r_")) and float(el.get("speed")) < 0.1 and WINDOW[0] <= t < WINDOW[1]:
            standing.add(t)
        if el.tag in ("person", "vehicle", "timestep"):
            el.clear()
    waits = sorted(stand.get(p, 0.0) for p, at in used.items() if WINDOW[0] <= at < WINDOW[1])
    return {"children": len(waits), "mean": sum(waits) / len(waits), "max": waits[-1],
            "circle": 100 * len(standing) / ((WINDOW[1] - WINDOW[0]) / STEP),
            "over60": 100 * sum(w > 60 for w in waits) / len(waits),
            "langobarden": len(langobarden)}


def school_walk_times(run_dir):
    times = {}
    for p in ET.parse(run_dir / "tripinfo.xml").getroot().iter("personinfo"):
        pid = p.get("id")
        if not compare_variants.SCHOOL.match(pid) or pid.endswith("_push"):
            continue
        walks = list(p.iter("walk"))
        if all(float(w.get("arrival", -1)) >= 0 for w in walks):
            times[pid] = float(p.get("duration"))
    return times


def spread(values):
    return {"mean": round(sum(values) / len(values), 1), "min": round(min(values), 1), "max": round(max(values), 1)}


def figures(concept):
    stored = WIDE / "results" / f"{concept}_school_rush.json"
    folder = records.folder_of(stored)
    res = json.loads(stored.read_text())
    s = res["summary"]
    tr, kids = s["traffic"], s["people"]["children"]
    pick = lambda d: {k: d[k] for k in ("mean", "min", "max")}
    waits = [wait_per_child(folder / "school_rush" / f"seed{seed}" / "fcd.xml.gz") for seed in res["seeds"]]
    through = tr["approach_delay"]
    per = list(res["per_seed"].values())
    arm = [
        [c for k, c in d["people"]["children"]["per_crossing"].items() if k in SCHOOL_ARM]
        or [c for k, c in d["people"]["children"]["per_crossing"].items() if k in SCHOOL_ARM_FALLBACK]
        for d in per
    ]
    ways = [d["model_check"]["ways"]["siegesplatz_to_north_west"] for d in per]
    same, home = [], []
    for seed in res["seeds"]:
        times = school_walk_times(folder / "school_rush" / f"seed{seed}")
        same.append(statistics.mean(t for k, t in times.items() if not k.startswith("class_")))
        home.append(statistics.mean(t for k, t in times.items() if k.startswith("police_zebra_child")))
    langobarden = [w["langobarden"] for w in waits]
    routes = [res["per_seed"][str(res["seeds"][0])]["traffic"]]
    for n in (1, 2):
        repeat = WIDE / "results" / "assignments" / f"{concept}_school_rush_s{n}.json"
        again = json.loads(repeat.read_text())
        records.check_routes(again, repeat.name)
        routes.append(again["per_seed"]["3876"]["traffic"])
    streets = {k: spread([t["bypass_street_trips"].get(k, 0) for t in routes]) for k in tr["bypass_street_trips"]}
    return {
        "source": f"sim/wide/results/{concept}_school_rush.json and position records, seeds {res['seeds']}",
        "seeds": len(res["seeds"]), "assignments": len(routes), "window": res["window"],
        "values": {
            "children_school_crossing": spread([min(c["children"] for c in a) for a in arm]),
            "children_shared_green": spread([round(max(c["children"] * (1 - c["share_children_fully_protected"]) for c in a)) for a in arm]),
            "way_child": spread(same),
            "way_home": spread(home),
            "children_langobarden": spread(langobarden),
            "wait_child": spread([w["mean"] for w in waits]),
            "wait_child_over60": spread([w["over60"] for w in waits]),
            "wait_child_count": spread([w["children"] for w in waits]),
            **({"ways_shortcut": spread([w.get("k4_bypass k4_nw_out", 0) for w in ways]),
                "ways_circle": spread([sum(n for k, n in w.items() if "k4_ring" in k) for w in ways]),
                "circle_standing": spread([w["circle"] for w in waits])} if any("k4_" in k for w in ways for k in w) else {}),
            "residential_km": spread([t["residential_vkt"] for t in routes]),
            "delay_mean": pick(tr["mean_delay_s"]),
            "delay_siegesplatz": pick(through["siegesplatz"]["mean_delay_s"]),
            "delay_northwest": pick(through["aspernstrasse"]["mean_delay_s"]),
            "delay_southwest": pick(through["sw_arm"]["mean_delay_s"]),
            "cars_junction": pick(tr["trips_through_main_junction"]),
            "cars_siegesplatz": pick(through["siegesplatz"]["trips"]),
            "cars_northwest": pick(through["aspernstrasse"]["trips"]),
            "queue_south": pick(tr["max_queue_m"]["sw_arm_north"]),
            "teleports": pick(s["model_check"]["teleports"]),
            "bus_teleports": pick(s["model_check"]["bus_teleports"]),
        },
        "streets": streets,
        "buses": {k: pick(v) for k, v in tr["transit_mean_travel_s"].items() if k in ("26A", "92A", "93A", "97A", "98A")},
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--concept", action="append")
    ap.add_argument("--wide", type=Path, help="sim/wide folder holding the build/ position records (default: this worktree's sim/wide)")
    a = ap.parse_args()
    if a.wide:
        records.WIDE = a.wide.resolve()
    todo = a.concept or [x["data"].removesuffix("_school_rush") for x in json.loads((DATA / "scenarios.json").read_text())["scenarios"] if x.get("data")]
    for c in todo:
        out = DATA / f"{c}_school_rush" / "figures.json"
        out.write_text(json.dumps(figures(c), ensure_ascii=False, indent=1) + "\n")
        print("wrote", out.relative_to(ROOT), json.loads(out.read_text())["values"])


if __name__ == "__main__":
    main()
