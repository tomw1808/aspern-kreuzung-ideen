"""Checks the green times a run really showed (tls_states.json) against the table measured on 18 Dec 2026
(data/observations/2026-12-18-thomas/README.md), and prints what the run shows of the two queues Thomas saw.

    sim/.venv/bin/python sim/wide/tools/check_signal_plan.py [--concept today] [--seed 3876]

A green time passes inside the measured range +- 2 s (tapped by hand, good to about 2 s)."""
import argparse
import gzip
import json
import statistics
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import build as builder  # noqa: E402
import sumolib  # noqa: E402

LOEWEN = "cluster_1033203135_1033203149_13338310166_13338310167_#22more"
MAIN = "siegesplatz_junction"
TAP_S = 2.0
# group: measured shortest and longest green; cycle: start to start
MEASURED = {
    MAIN: {"S_N": (29.0, 35.7), "S_E": (28.9, 30.2), "E_S": (27.1, 31.5), "N_S": (48.8, 70.1), "N_E": (48.8, 70.1),
           "E_N": (48.8, 72.6), "P_SW": (33.7, 53.8), "cycle": (122, 147)},
    LOEWEN: {"N_CAR": (21.0, 21.0), "E_CAR": (16.1, 16.1), "W_MAIN": (24.3, 24.3), "W_LEFT": (20.7, 20.7),
             "P_NORTH": (12.9, 12.9), "P_SOUTH": (20.9, 24.4), "cycle": (73, 73)},
}
# approach: last road piece before the stop line, and how many metres upstream belong to it alone and are recorded
QUEUES = {
    "Löwenschule, from the east (Langobardenstraße)": ("89038708#5", 165),
    "Löwenschule, from the west (Langobardenstraße)": ("1042430081#0", 220),
    "Police zebra, from the junction": ("30154525#0", 115),
    "Police zebra, from the south": ("-30154525#0_s", 350),
}
CLOCK0 = 7 * 3600 + 600
SEEN = (7 * 3600 + 49 * 60 - CLOCK0, 8 * 3600 + 4 * 60 - CLOCK0)  # 07:49-08:04, the site visit


def greens(rows, index, t0, t1):
    out, since = [], None
    for t, state in rows:
        on = state[index] in "Gg"
        if on and since is None:
            since = t
        elif not on and since is not None:
            if t0 <= since and t <= t1:
                out.append((since, t))
            since = None
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--concept", default="today")
    ap.add_argument("--seed", default="3876")
    a = ap.parse_args()
    folder = WIDE / "build" / a.concept
    run = folder / "school_rush" / f"seed{a.seed}"
    spec, _ = builder.merged_spec(a.concept)
    net = sumolib.net.readNet(str(folder / "net.xml"), withInternal=True)
    states = json.loads((run / "tls_states.json").read_text())["states"]
    bad = 0
    for tls, groups in MEASURED.items():
        if tls not in spec["signals"]:
            continue
        order = builder.link_groups(net, tls, spec["signals"][tls]["groups"])
        starts = None
        for group, (low, high) in groups.items():
            if group == "cycle":
                value = statistics.mean(b - x for x, b in zip(starts, starts[1:]))
            else:
                found = greens(states[tls], order.index(group), 600, 3600)
                starts = starts or [s for s, _ in found]
                value = statistics.mean(e - s for s, e in found)
            ok = low - TAP_S <= value <= high + TAP_S
            bad += not ok
            print(f"{'PASS' if ok else 'FAIL'}  {tls[:12]:12} {group:8} {value:6.1f} s   measured {low}-{high} s")
    # standing queue per approach, followed upstream through the roads that lead straight into it
    chain = {}
    for name, (edge, reach) in QUEUES.items():
        pieces, length = [net.getEdge(edge)], net.getEdge(edge).getLength()
        while length < reach:
            before = [e for e in pieces[-1].getIncoming() if e.allows("passenger") and not e.getID().startswith(":")
                      and e not in pieces]
            if not before:
                break
            before.sort(key=lambda e: (e.getName() != pieces[-1].getName(), -e.getSpeed()))
            pieces.append(before[0])
            length += before[0].getLength()
        for p in pieces:
            chain[p.getID()] = name
    count, longest = defaultdict(int), defaultdict(list)
    t = 0.0
    for ev, el in ET.iterparse(gzip.open(run / "fcd.xml.gz"), events=("start", "end")):
        if ev == "start":
            if el.tag == "timestep":
                t = float(el.get("time"))
                count = defaultdict(int)
            continue
        if el.tag == "vehicle" and SEEN[0] <= t <= SEEN[1] and float(el.get("speed")) < 2.0:
            name = chain.get(el.get("lane").rsplit("_", 1)[0])
            if name and not el.get("type", "").startswith(("bicycle", "tram")):
                count[name] += 1
        if el.tag == "timestep" and SEEN[0] <= t <= SEEN[1]:
            for name in QUEUES:
                longest[name].append(count[name])
        if el.tag in ("person", "vehicle", "timestep"):
            el.clear()
    print("\nStanding or crawling vehicles (< 2 m/s) on the approach, 07:49-08:04")
    for name, values in longest.items():
        print(f"  {name:48} within {QUEUES[name][1]:3d} m: most {max(values):3d}   mean {statistics.mean(values):5.1f}")
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
