"""Audit the connected filters on built networks and report five-seed comparisons."""
from collections import defaultdict
import argparse
import json
import sys
from pathlib import Path
from statistics import mean, stdev
import xml.etree.ElementTree as ET

import sumolib

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import build as builder  # noqa: E402
BUILD = WIDE / "build"
RESULTS = WIDE / "results"
PEAKS = ("school_rush", "evening_peak")
STREETS = ("Bienefeldgasse", "Wacquantgasse", "Zachgasse")


def movements(net, mode):
    return {(edge.getID(), dest.getID()) for edge in net.getEdges() if edge.allows(mode)
            for dest, links in edge.getOutgoing().items() if dest.allows(mode)
            and any(c.allows(mode) for c in links)}


def reachable(links, start):
    following = defaultdict(set)
    for a, b in links:
        following[a].add(b)
    todo, seen = [start], {start}
    while todo:
        more = following[todo.pop()] - seen
        todo.extend(more)
        seen.update(more)
    return seen


def access(concept, parent):
    old, new = [sumolib.net.readNet(str(BUILD / c / "net.xml")) for c in (parent, concept)]
    for mode in ("bicycle", "bus", "emergency"):
        assert not movements(old, mode) - movements(new, mode), mode
    # Compare both directions of access for each drivable edge, including one-way streets.
    for reverse in (False, True):
        def connected(net):
            links = movements(net, "passenger")
            if reverse:
                links = {(b, a) for a, b in links}
            return reachable(links, "1297599720")
        lost = connected(old) - connected(new)
        assert not lost, (concept, reverse, lost)
    for window in (*PEAKS, "night"):
        for filename in ("cars.trips.xml", "fixed.rou.xml"):
            def contents(c):
                return (BUILD / c / window / filename).read_bytes()
            assert contents(concept) == contents(parent), (window, filename)
    print(concept, "access and fixed routes OK")


def load(concept, window):
    return json.loads((RESULTS / f"{concept}_{window}.json").read_text())["per_seed"]


def traffic(concept, window):
    rows = [r["traffic"] for r in load(concept, window).values()]
    data = {key: mean(r[key] for r in rows) for key in
            ("arrived", "mean_delay_s", "unfinished", "car_trips_in_window", "residential_vkt")}
    data.update({street: mean(r["bypass_street_trips"].get(street, 0) for r in rows) for street in STREETS})
    data.update({line: mean(r["transit_mean_travel_s"][line] for r in rows)
                 for line in ("25", "26A", "92A", "93A", "97A", "98A")})
    return data


def school(row):
    p = row["people"]
    return {**p["child_wait_mean_s"],
            "blocked_pp": 100 * p["crossing_blocked_at_ped_green"]["share_green_phases_blocked"],
            "onset_pp": 100 * p["sw_crossing_at_green_onset"]["at_onset"]["share_greens_with_vehicles_standing"]}


def compare(concept, reference):
    a, b = [load(c, PEAKS[0]) for c in (concept, reference)]
    assert len(a) == 5 and a.keys() == b.keys()
    print(concept, "vs", reference, "mean [min,max], paired difference [95% CI]")
    for key in school(next(iter(a.values()))):
        values = [school(a[s])[key] for s in a]
        diff = [school(a[s])[key] - school(b[s])[key] for s in a]
        delta, half = mean(diff), 2.776445 * stdev(diff) / len(diff)**0.5
        print(key.split("_")[-1] if key.startswith(":cluster") else key,
              f"{mean(values):.2f} [{min(values):.2f},{max(values):.2f}]",
              f"{delta:+.2f} [{delta-half:.2f},{delta+half:.2f}]" + (" FAIL" if delta > half else ""))


def previous(name):
    """The variant this one was built on: the last part it uses (the last of a named list of parts), else what it extends."""
    spec = json.loads((builder.concept_folder(name) / "concept.json").read_text())
    last = (spec.get("uses") or [spec["extends"]])[-1]
    while (builder.WIDE / "concepts" / "_parts" / last).is_dir():
        last = json.loads((builder.WIDE / "concepts" / "_parts" / last / "concept.json").read_text())["uses"][-1]
    return last


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, default=RESULTS)
    parser.add_argument("concepts", nargs="+")
    args = parser.parse_args()
    RESULTS = args.results
    for name in args.concepts:
        parent = previous(name)
        access(name, parent)
        base = name.split("_zelle")[0]
        for window in PEAKS:
            for c in ("today", base, parent, name):
                print(c, window, traffic(c, window))
        compare(name, parent)
        compare(name, base)
