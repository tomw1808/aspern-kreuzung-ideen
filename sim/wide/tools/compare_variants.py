#!/usr/bin/env python3
"""Compare variants side by side on what the police-zebra question needs (school rush), as Markdown tables.

    sim/.venv/bin/python sim/wide/tools/compare_variants.py --results DIR [--seeds 3876 ...] [--json OUT] NAME [NAME ...]

NAME is the name of a result and of its build folder (a variant, or variant_more for the higher level of children).
Figures come from DIR/<NAME>_school_rush.json and from the position records of the same runs in build/<NAME>/:
- children on their way to the Volksschule (groups class_*, police_zebra_child, pt_*_child): time over the whole walk
  (tripinfo duration), seconds standing still on it (< 0.1 m/s, anywhere), roads with cars crossed (the two halves of
  a roundabout arm are one road), and where they cross;
  (zebra_*_child are left out: they only walk the stretch over one crossing);
- pupils on their way to the Gymnasium (pt_*_teen) the same way;
- share of the measured seconds with a car standing (< 0.1 m/s) in the circle, as on the page, and what holds it: the
  school arm is full behind the crossing (a car stands on its first 12 m), else the crossing's own red, else another exit;
- share of seconds in which the southbound queue on the school arm reaches back to the main junction (same 12 m)."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
import gzip
import json
import re
import statistics
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import sumolib  # noqa: E402
from common import STEP  # noqa: E402
from signals import SignalTimeline  # noqa: E402
from watchers import ChildSafety  # noqa: E402

W0, W1 = 600.0, 3600.0  # 07:20-08:10
B = ":cluster_13351099467_1821317132_1976707945_596140421_#4more"
H = ":cluster_1821317081_1976706810_31900571_7159337129_#1more"
LOEWE = "Löwenschule (own line, not in the totals)"
ROADS = [(r":siegesplatz_junction_c3|:k4_x_sw_", "school arm, main junction"),
         (r":siegesplatz_junction_c1|:k4_x_e_", "Siegesplatz arm"),
         (r":siegesplatz_junction_c0|:k4_x_nw_", "north-west arm"),
         (r":police_zebra_c", "police zebra, Biberhaufenweg"),
         (re.escape(B) + "_c6", "Langobardenstraße"),
         (re.escape(B) + r"_c3|:13120839215_c0", "Benjowskigasse"),
         (r":11032330375_c", "Biberhaufenweg at Heustadelgasse"),
         (re.escape(H), "Heustadelgasse"),
         (r":cluster_1033203135_", LOEWE),
         (re.escape(B) + "_c[0245]$", "cycle paths beside the Biberhaufenweg junction"),
         (r":cluster_13522633411_", "Siegesplatz, 170 m east of the junction")]
SCHOOL = re.compile(r"class_|police_zebra_child|pt_.*_child")
PUPIL = re.compile(r"pt_.*_teen")


def road(edge):
    return next((name for pattern, name in ROADS if re.match(pattern, edge)), "other " + edge)


def side_streets(net, run):
    """{street: [cars, km]} on residential and living streets, car trips that start in the window (as residential_vkt)."""
    start = {v.get("id"): float(v.get("depart")) for v in ET.parse(run / "tripinfo.xml").getroot().iter("tripinfo")
             if v.get("vType", "").startswith("car") or v.get("vType") == "truck"}
    streets = defaultdict(lambda: [0, 0.0])
    edges = {e.getID(): (e.getName() or "unnamed", e.getLength()) for e in net.getEdges()
             if e.getType() in ("highway.residential", "highway.living_street")}
    for v in ET.parse(run / "vehroutes.xml").getroot().iter("vehicle"):
        if not W0 <= start.get(v.get("id"), -1) < W1:
            continue
        seen = set()
        routes = v.findall(".//route")
        for e in routes[-1].get("edges").split() if routes else []:
            if e in edges:
                name, length = edges[e]
                streets[name][1] += length / 1000
                streets[name][0] += name not in seen
                seen.add(name)
    return dict(streets)


def one_run(args):
    folder, seed = args
    run = folder / "school_rush" / f"seed{seed}"
    net = sumolib.net.readNet(str(folder / "net.xml"), withInternal=True)
    over_cars = {e.getID(): road(e.getID()) for e in net.getEdges(withInternal=True) if e.getFunction() == "crossing"
                 and any(l.allows("passenger") for x in e.getCrossingEdges() for l in x.getLanes())}
    ring = net.hasEdge("k4_sw_arm")
    arm = "k4_sw_arm" if ring else "85704885"
    timeline = SignalTimeline(run)
    link = None
    if ring:  # the cars' link of the exit crossing
        link = next(i for a, b, i in net.getTLS("k4_x_sw_out").getConnections() if a.getEdge().getID() == "k4_sw_exit")
    crossed, stood, on = defaultdict(list), Counter(), {}
    users = defaultdict(lambda: [set(), set()])  # road -> people, children who step on it in the window, each once
    arm_full = circle = 0
    held = Counter()
    for _, step in ET.iterparse(gzip.open(run / "fcd.xml.gz"), events=("end",)):
        if step.tag != "timestep":
            continue
        t = float(step.get("time"))
        inside, full, in_ring, standing = W0 <= t < W1, False, False, set()
        for a in step:
            slow = float(a.get("speed")) < 0.1
            if a.tag == "person":
                pid, edge = a.get("id"), a.get("edge")
                stood[pid] += STEP * slow
                if edge in over_cars and on.get(pid) != edge:
                    crossed[pid].append((over_cars[edge], t))
                    if inside:
                        users[over_cars[edge]][0].add(pid)
                        if a.get("type") in ChildSafety.CHILD_TYPES:
                            users[over_cars[edge]][1].add(pid)
                on[pid] = edge
            elif inside and slow and not a.get("type", "").startswith(("bicycle", "tram")):
                lane = a.get("lane")
                standing.add(lane.rsplit("_", 1)[0])
                full |= lane.startswith(arm + "_") and float(a.get("pos")) < 12
                in_ring |= lane.startswith(("k4_ring", ":k4_r_"))
        if inside:
            arm_full += full
            circle += in_ring
            if in_ring:
                red = timeline.state("k4_x_sw_out", t)[link] not in "Gg"
                held["school arm full"
                     if full else "own red of the south-west crossing" if red and "k4_sw_exit" in standing
                     else "north-west exit" if standing & {"k4_nw_exit", "k4_nw_out"}
                     else "Siegesplatz exit" if "k4_e_exit" in standing
                     else "south-west exit, other" if "k4_sw_exit" in standing else "giving way and other"] += 1
        step.clear()
    people = {}
    for p in ET.parse(run / "tripinfo.xml").getroot().iter("personinfo"):
        pid = p.get("id")
        walks = list(p.iter("walk"))
        if not (SCHOOL.match(pid) or PUPIL.match(pid)) or pid.endswith("_push"):
            continue
        roads = []
        for name, _ in crossed.get(pid, []):
            if not roads or roads[-1] != name:
                roads.append(name)
        done = all(float(w.get("arrival", -1)) >= 0 for w in walks)
        people[pid] = {"group": pid.split(".")[0], "time": float(p.get("duration")) if done else None,
                       "stood": stood[pid], "length": sum(float(w.get("routeLength")) for w in walks), "roads": roads}
    n = (W1 - W0) / STEP
    return {"people": people, "users": {k: [len(x) for x in v] for k, v in users.items()},
            "streets": side_streets(net, run), "arm_full": 100 * arm_full / n, "circle": 100 * circle / n if ring else None,
            "circle_held": {k: 100 * v / n for k, v in held.most_common()}}


def mean(values, digits=1):
    values = [v for v in values if v is not None]
    return round(statistics.mean(values), digits) if values else None


def summary(people):
    arrived = [p for p in people if p["time"] is not None]  # whoever never arrives has no time; counted on its own
    roads = Counter(r for p in people for r in p["roads"])
    return {"n": len(people), "not_arrived": sum(p["time"] is None for p in people),
            "time_s": mean(p["time"] for p in arrived), "stood_s": mean(p["stood"] for p in arrived),
            "over60": mean(100 * (p["stood"] > 60) for p in arrived), "length_m": mean(p["length"] for p in arrived),
            "roads": mean((len(p["roads"]) for p in arrived), 2), "where": dict(roads.most_common())}


def figures(name, results, seeds, runs):
    d = json.loads((results / f"{name}_school_rush.json").read_text())
    per = [d["per_seed"][str(s)] for s in seeds]
    out = {"seeds": seeds, "way_choice": d.get("way_choice"), "crossing_choice": d.get("volksschule_crossing_choice")}
    kids, pupils, groups = [], [], defaultdict(list)
    for r in runs:
        for pid, p in r["people"].items():
            (kids if SCHOOL.match(pid) else pupils).append(p)
            groups[p["group"]].append(p)
    out["children"], out["pupils"] = summary(kids), summary(pupils)
    moved = [p for p in kids if not p["group"].startswith("class_")]
    out["children_same_start"] = summary(moved)  # the class_* groups start some metres elsewhere with the roundabout
    out["groups"] = {g: summary(v) for g, v in sorted(groups.items())}
    close = defaultdict(lambda: [0, 0, 0, 0])
    for r in per:
        for c, v in r["people"]["children"]["per_crossing"].items():
            for i, k in enumerate(("conflicts", "conflicts_with_children"), 2):
                close[road(c)][i] += v[k] / len(per)
    for r in runs:  # people once per arm: the two halves of a roundabout arm are one road
        for name, counts in r["users"].items():
            for i, n in enumerate(counts):
                close[name][i] += n / len(runs)
    out["crossings"] = {k: [round(x, 1) for x in v] for k, v in close.items() if v[0]}
    t = [r["traffic"] for r in per]
    m = [r["model_check"] for r in per]
    profile = lambda k: mean(q for x in t for q in x["queue_end_m_profile"][k].values())  # noqa: E731
    out["traffic"] = {
        "circle": mean(r["circle"] for r in runs), "arm_full": mean(r["arm_full"] for r in runs),
        "circle_held": {k: mean(r["circle_held"].get(k, 0) for r in runs) for k in
                        dict.fromkeys(k for r in runs for k in r["circle_held"])},
        "queue_southbound_mean_m": profile("sw_arm_south"), "queue_southbound_max_m": mean(x["max_queue_m"]["sw_arm_south"] for x in t),
        "queue_northbound_mean_m": profile("biberhaufenweg_north"),
        "queue_northbound_max_m": mean(x["max_queue_m"]["biberhaufenweg_north"] for x in t),
        "delay": mean(x["mean_delay_s"] for x in t), "cars_junction": mean(x["trips_through_main_junction"] for x in t),
        "approach": {k: mean(x["approach_delay"][k]["mean_delay_s"] for x in t) for k in t[0]["approach_delay"]},
        "unfinished": mean(x["unfinished"] for x in t), "side_km": mean(x["residential_vkt"] for x in t),
        "benjowski": mean(x["bypass_street_trips"].get("Benjowskigasse", 0) for x in t),
        "heustadel": mean(x["bypass_street_trips"].get("Heustadelgasse", 0) for x in t),
        "buses": {k: mean(x["transit_mean_travel_s"].get(k) for x in t) for k in ("26A", "92A", "93A", "97A", "98A")},
        "teleports": mean(x["teleports"] for x in m), "bus_teleports": mean(x["bus_teleports"] for x in m),
        "stands": mean(x["stands_over_limit"] for x in m)}
    out["conflicts"] = {k: mean(r["people"]["children"][k] for r in per) for k in ("conflicts", "conflicts_per_100_children")}
    out["conflicts"]["with_children"] = round(sum(v[3] for k, v in out["crossings"].items() if k != LOEWE), 1)
    names = {n for r in runs for n in r["streets"]}
    out["streets"] = {n: [mean(r["streets"].get(n, [0, 0])[i] for r in runs) for i in (0, 1)] for n in sorted(names)}
    out["people_stuck"] = [r["people"]["children"]["people_stuck"] for r in per]
    out["not_counted"] = [r["people"]["children"]["used_but_not_counted"] for r in per]
    return out


def table(data):
    names = list(data)
    lines = ["| | " + " | ".join(names) + " |", "|---|" + "---|" * len(names)]
    row = lambda label, f: lines.append(f"| {label} | " + " | ".join(str(f(data[n])) for n in names) + " |")  # noqa: E731
    roads = list(dict.fromkeys(k for n in names for k in data[n]["crossings"]))
    for k in roads:
        row(f"{k}: people / children / close passes / with children",
            lambda d: " / ".join(f"{v:g}" for v in d["crossings"][k]) if k in d["crossings"] else "–")
    row("close passes, all / with children", lambda d: f"{d['conflicts']['conflicts']:g} / {d['conflicts']['with_children']:g}")
    for key, label in (("children", "Volksschule children"), ("children_same_start", "of them starting at the same spot"),
                       ("pupils", "Gymnasium pupils")):
        row(f"{label}: n / whole way s / standing s / % standing over 60 s / roads crossed",
            lambda d: "{n} / {time_s} / {stood_s} / {over60} / {roads}".format(**d[key]))
    for g in dict.fromkeys(g for n in names for g in data[n]["groups"]):
        row(f"{g}: n / m / s / standing s / roads", lambda d: "{n} / {length_m} / {time_s} / {stood_s} / {roads}".format(
            **d["groups"][g]) if g in d["groups"] else "–")
    t = lambda k: lambda d: d["traffic"][k]  # noqa: E731
    row("car stands in the circle, % of seconds", t("circle"))
    row("… held by", lambda d: ", ".join(f"{k} {v}" for k, v in d["traffic"]["circle_held"].items()) or "–")
    row("queue on the school arm reaches the main junction, % of seconds", t("arm_full"))
    row("queue southbound before Biberhaufenweg, mean of 5 min peaks / max m",
        lambda d: f"{d['traffic']['queue_southbound_mean_m']} / {d['traffic']['queue_southbound_max_m']}")
    row("queue northbound on Biberhaufenweg, mean of 5 min peaks / max m",
        lambda d: f"{d['traffic']['queue_northbound_mean_m']} / {d['traffic']['queue_northbound_max_m']}")
    row("mean delay s / cars through the junction", lambda d: f"{d['traffic']['delay']} / {d['traffic']['cars_junction']:g}")
    row("delay from north-west / Siegesplatz / south, s", lambda d: " / ".join(
        str(d["traffic"]["approach"][k]) for k in ("aspernstrasse", "siegesplatz", "sw_arm")))
    row("buses 26A / 92A / 93A / 97A / 98A, travel s", lambda d: " / ".join(str(v) for v in d["traffic"]["buses"].values()))
    row("car km in side streets / cars in Benjowskigasse / Heustadelgasse",
        lambda d: f"{d['traffic']['side_km']} / {d['traffic']['benjowski']:g} / {d['traffic']['heustadel']:g}")
    row("not finished / teleports / of buses / stands over the limit", lambda d: " / ".join(
        f"{d['traffic'][k]:g}" for k in ("unfinished", "teleports", "bus_teleports", "stands")))
    first = data[names[0]]["streets"]  # side streets: the first variant is the reference
    gain = lambda n, k: data[n]["streets"].get(k, [0, 0])[1] - first.get(k, [0, 0])[1]  # noqa: E731
    lines += ["", f"Side streets with the largest change of car km against {names[0]} (cars / km per street):", "",
              "| | " + " | ".join(names) + " |", "|---|" + "---|" * len(names)]
    streets = {k for n in names for k in data[n]["streets"]}
    for k in sorted(streets, key=lambda k: -max(abs(gain(n, k)) for n in names))[:16]:
        row(k, lambda d: "{:g} / {:.1f}".format(*d["streets"].get(k, [0, 0])))
    return "\n".join(lines)


def ranges(data):
    """Mean (lowest-highest seed) per variant; data: {name: [figures of one seed, ...]}. The sign compares with the first
    variant: + higher, - lower when the ranges do not overlap, = about equal otherwise."""
    names = list(data)
    lines = ["| | " + " | ".join(names) + " |", "|---|" + "---|" * len(names)]
    out = {}

    def row(label, f):
        cells, first = [], None
        for n in names:
            try:
                v = [f(d) for d in data[n]]
            except (KeyError, TypeError):
                v = [None]
            if any(x is None for x in v):
                cells.append("–")
                continue
            low, high, middle = min(v), max(v), statistics.mean(v)
            sign = "" if n == names[0] or first is None else "+" if low > first[1] else "-" if high < first[0] else "="
            if n == names[0]:
                first = (low, high)
            out.setdefault(label, {})[n] = {"mean": round(middle, 2), "min": low, "max": high, "sign": sign}
            cells.append(f"{middle:.4g} ({low:g}–{high:g}) {sign}".rstrip())
        lines.append(f"| {label} | " + " | ".join(cells) + " |")

    row("close passes, all", lambda d: d["conflicts"]["conflicts"])
    row("close passes with children", lambda d: d["conflicts"]["with_children"])
    for k in dict.fromkeys(k for n in names for d in data[n] for k in d["crossings"]):
        for i, what in enumerate(("people", "children", "close passes", "close passes with children")):
            if any(d["crossings"].get(k, [0] * 4)[i] for n in names for d in data[n]):
                row(f"{k}: {what}", lambda d: d["crossings"].get(k, [0] * 4)[i])
    groups = dict.fromkeys(g for n in names for d in data[n] for g in d["groups"])
    for key, label in (("children", "Volksschule children"), ("children_same_start", "… starting at the same spot"),
                       ("pupils", "Gymnasium pupils")):
        for f, what in (("time_s", "whole way s"), ("stood_s", "standing s"), ("over60", "% standing over 60 s"),
                        ("roads", "roads crossed")):
            row(f"{label}: {what}", lambda d: d[key][f])
    for g in groups:
        row(f"{g}: whole way s", lambda d: d["groups"][g]["time_s"])
    for k, label in (("circle", "car stands in the circle, % of seconds"),
                     ("arm_full", "queue on the school arm reaches the main junction, % of seconds"),
                     ("queue_southbound_mean_m", "queue southbound before Biberhaufenweg, mean of 5 min peaks m"),
                     ("queue_northbound_mean_m", "queue northbound on Biberhaufenweg, mean of 5 min peaks m"),
                     ("delay", "mean delay s"), ("cars_junction", "cars through the main junction"),
                     ("side_km", "car km in side streets"), ("unfinished", "trips not finished"),
                     ("teleports", "teleports"), ("stands", "stands over the limit")):
        row(label, lambda d: d["traffic"][k])
    for k in ("school arm full", "own red of the south-west crossing", "north-west exit", "Siegesplatz exit"):
        row(f"circle held by: {k}, % of seconds", lambda d: d["traffic"]["circle_held"].get(k, 0)
            if d["traffic"]["circle"] is not None else None)
    for k, label in (("aspernstrasse", "north-west"), ("siegesplatz", "Siegesplatz"), ("sw_arm", "south")):
        row(f"delay from {label} s", lambda d: d["traffic"]["approach"][k])
    for k in ("26A", "92A", "93A", "97A", "98A"):
        row(f"bus {k}, travel s", lambda d: d["traffic"]["buses"][k])
    streets = {k for n in names for d in data[n] for k in d["streets"]}
    km = lambda n, k: statistics.mean(d["streets"].get(k, [0, 0])[1] for d in data[n])  # noqa: E731
    for k in sorted(streets, key=lambda k: -max(abs(km(n, k) - km(names[0], k)) for n in names))[:12]:
        row(f"{k}: cars", lambda d: d["streets"].get(k, [0, 0])[0])
        row(f"{k}: car km", lambda d: round(d["streets"].get(k, [0, 0])[1], 1))
    row("people stuck", lambda d: sum(sum(x.values()) for x in d["people_stuck"]))
    return "\n".join(lines), out


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="+")
    parser.add_argument("--results", type=Path, default=WIDE / "results")
    parser.add_argument("--build", type=Path, default=WIDE / "build")
    parser.add_argument("--seeds", type=int, nargs="+", default=[3876])
    parser.add_argument("--json", type=Path)
    parser.add_argument("--ranges", action="store_true", help="mean and range over the seeds, compared with the first NAME")
    args = parser.parse_args()
    jobs = [(args.build / n, s) for n in args.names for s in args.seeds]
    with ProcessPoolExecutor(4) as pool:
        runs = list(pool.map(one_run, jobs))
    if args.ranges:
        k = len(args.seeds)
        text, out = ranges({n: [figures(n, args.results, [s], [runs[i * k + j]]) for j, s in enumerate(args.seeds)]
                            for i, n in enumerate(args.names)})
        if args.json:
            args.json.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
        print(text)
        return
    data = {n: figures(n, args.results, args.seeds, runs[i * len(args.seeds):(i + 1) * len(args.seeds)])
            for i, n in enumerate(args.names)}
    if args.json:
        args.json.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    print(table(data))


if __name__ == "__main__":
    main()
