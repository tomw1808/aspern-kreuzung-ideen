"""Cars: origin-destination tables, trips of the through traffic and the dynamic assignment (duaIterate)."""

from collections import Counter
import csv
import math
from pathlib import Path
import random
import subprocess
import sys
import xml.etree.ElementTree as ET

import sumolib

from common import ASSIGN_ITERATIONS, SCENARIOS, VEH_LENGTH, base, sec
from signals import programmes


# ---------------------------------------------------------------- demand

ARMS = {"B3 NW": "NW", "B3 E": "E", "SW:": "SW"}


def arm_totals(scenario):
    """Vehicles per hour towards / away from the junction per arm, from data/flows.csv."""
    totals = {}
    with (base.SIM.parent / "data/flows.csv").open(newline="") as stream:
        for row in csv.DictReader(stream):
            arm = next((a for prefix, a in ARMS.items() if row["approach"].startswith(prefix)), None)
            if arm and row["period"] == scenario:
                totals[(arm, row["direction"])] = float(row["vehicles_per_hour"])
    return totals


def furness(seed, rows_target, cols_target, iterations=50):
    """Biproportional fit of a seed OD matrix to row (origin) and column (destination) totals."""
    od = dict(seed)
    for _ in range(iterations):
        for o, target in rows_target.items():
            total = sum(v for (a, _), v in od.items() if a == o)
            for key in [k for k in od if k[0] == o]:
                od[key] *= target / total if total else 0
        for d, target in cols_target.items():
            total = sum(v for (_, b), v in od.items() if b == d)
            for key in [k for k in od if k[1] == d]:
                od[key] *= target / total if total else 0
    return od


def arm_od_per_hour(model, rows, scenario, spec):
    """Junction OD per hour between the three arms: inbound arm totals from data/flows.csv,
    distributed over the other two arms in proportion to their outbound totals (destination
    weights, no U-turns). Since note 15 (morning tide 70/30 towards the city) this makes
    Siegesplatz -> Aspernstrasse the dominant morning movement. flows.csv is not balanced
    (school rush in 1,630 / out 2,090 veh/h on the three arms), so outbound totals are an output."""
    totals = arm_totals(scenario)
    for arm, value in spec.get("demand", {}).get("inbound_overrides", {}).get(scenario, {}).items():
        totals[(arm, "toward_junction")] = value
    arms = ("NW", "E", "SW")
    od = {}
    for o in arms:
        weights = {d: totals[(d, "away_from_junction")] for d in arms if d != o}
        for d, wgt in weights.items():
            od[(o, d)] = totals[(o, "toward_junction")] * wgt / sum(weights.values())
    return od


def od_table(model, rows, scenario, spec):
    """Car OD counts for the whole demand period (warm-up + window), per (origin zone, dest zone)."""
    s = SCENARIOS[scenario]
    period = sec(s["end_demand"]) - sec(s["begin"])
    split = model["split_ASSUMED"]
    od = Counter()
    scale = spec.get("demand", {}).get("car_scale", 1.0)
    zones_of = {"NW": split["NW"], "E": {"E": 1.0}}
    for (o, d), per_hour in arm_od_per_hour(model, rows, scenario, spec).items():
        origins = split["SW_origins"] if o == "SW" else zones_of[o]
        dests = split["SW_destinations"] if d == "SW" else zones_of[d]
        if d == "SW":  # diagnostic: another split for one origin arm (demand.sw_destinations_by_origin)
            dests = spec.get("demand", {}).get("sw_destinations_by_origin", {}).get(o, dests)
        for oz, of in origins.items():
            for dz, df in dests.items():
                if oz != dz:
                    od[(oz, dz)] += per_hour * period / 3600 * of * df * scale
    for pair, per_hour in model.get("extra_od_per_hour_ASSUMED", {}).get(scenario, {}).items():
        if pair.startswith("_"):
            continue
        o, d = pair.split(">")
        od[(o, d)] += per_hour * period / 3600 * scale
    per_hour = split["local_per_zone_per_hour"][scenario]
    weights = split["local_destination_weights"]
    for zone, z in model["zones"].items():
        if z["kind"] != "local":
            continue
        for target, weight in weights.items():
            targets = split["NW"] if target == "NW" else {target: 1.0}
            for tz, tf in targets.items():
                n = per_hour * period / 3600 * weight * tf * scale
                od[(zone, tz)] += n
                od[(tz, zone)] += n
    return od


def late_choice_ods(net, model):
    """OD pairs whose free-flow car path uses the edge where late lane choice is observed (the SW arm
    southbound, notes 5 and 19). Late and very-late lane choosers are only drawn for these pairs: elsewhere
    the exact lane connections (e.g. the north approach) would let two late choosers block each other."""
    rule = model.get("late_lane_choice_edge_ASSUMED")
    if not rule:
        return None
    edge = rule["edge"]
    zones = model["zones"]
    pairs = set()
    for o, zo in zones.items():
        for d, zd in zones.items():
            if o == d:
                continue
            for src in zo["src"]:
                for snk in zd["snk"]:
                    path, _ = net.getShortestPath(net.getEdge(src), net.getEdge(snk), vClass="passenger")
                    if path and any(e.getID() == edge for e in path):
                        pairs.add((o, d))
    return pairs


def car_trips(model, spec, od, scenario, folder, seed=3876, late_ods=None):
    s = SCENARIOS[scenario]
    period = sec(s["end_demand"]) - sec(s["begin"])
    w0 = sec(s["base_window"][0]) - sec(s["begin"])
    w1 = sec(s["base_window"][1]) - sec(s["begin"])
    behaviour = spec.get("behaviour", {})
    rng = random.Random(f"{seed}:{scenario}:cars")
    night = scenario == "night"
    factor = "normc(1.13,0.22,0.75,1.8)" if night else "normc(1,0.09,0.75,1.3)"
    root = ET.Element("routes")
    common = {"speedFactor": factor, "lcCooperative": "1.0"}
    # Per-type lane-change parameters from the concept (behaviour.vtype_params, e.g. Thomas note 19:
    # no zipper on the SW arm); "all" applies to every car and truck type.
    extra = behaviour.get("vtype_params", {})
    def vtype(type_id, **attrs):
        merged = {**common, "length": str(VEH_LENGTH[type_id]), **attrs,
                  **{k: str(v) for k, v in extra.get("all", {}).items()},
                  **{k: str(v) for k, v in extra.get(type_id, {}).items()}}
        ET.SubElement(root, "vType", id=type_id, **merged)
    vtype("car", vClass="passenger")
    vtype("car_late", vClass="passenger", lcStrategic="0.1", lcLookaheadLeft="0.5")
    vtype("car_vlate", vClass="passenger", lcStrategic="0.01", lcLookaheadLeft="0.2")
    trucks = model.get("truck_share_ASSUMED", {})
    truck_share = trucks.get(scenario, 0.0)
    if truck_share:
        vtype("truck", vClass="truck", **{k: str(v) for k, v in trucks.get("vtype", {}).items()})
    truck_rng = random.Random(f"{seed}:{scenario}:trucks")
    trips = []
    zones = model["zones"]
    peak_profile = scenario == "school_rush"
    for (o, d), count in sorted(od.items()):
        n = int(count) + (1 if rng.random() < count - int(count) else 0)
        for i in range(n):
            # School rush: the base 30-min window carries its counted rate; 85 % before/after.
            while True:
                t = rng.uniform(0, period)
                if not peak_profile or w0 <= t < w1 or rng.random() < 0.85:
                    break
            vtype = "car"
            if o in model["split_ASSUMED"]["NW"] and d == "E" and rng.random() < behaviour.get("legacy_nw_draw_share", 0):
                # Preserve the old random draw sequence and OD schedule. All use marked lanes.
                vtype = "car"
            else:
                draw = rng.random()  # drawn for every trip, so the sequence stays paired across rule changes
                late = behaviour.get("late_lane_choice_share", 0)
                if late_ods is not None and (o, d) not in late_ods:
                    pass
                elif draw < late:
                    vtype = "car_late"
                elif draw < late + behaviour.get("very_late_lane_choice_share", 0):
                    vtype = "car_vlate"
            # trucks on through (major-zone) trips; own random stream, so the car draws above stay unchanged
            if truck_share and zones[o]["kind"] == "major" and zones[d]["kind"] == "major" \
                    and truck_rng.random() < truck_share:
                vtype = "truck"
            trips.append((t, f"{o}-{d}.{i}", vtype, rng.choice(zones[o]["src"]), rng.choice(zones[d]["snk"])))
    for t, tid, vtype, f, to in sorted(trips):
        ET.SubElement(root, "trip", id=tid, type=vtype, depart=f"{t:.2f}", attrib={"from": f, "to": to},
                      departLane="best", departSpeed="max")
    base.write_xml(root, folder / "cars.trips.xml")
    return len(trips)


def tool(name):
    return str(Path(sumolib.__file__).resolve().parent.parent / "sumo" / "tools" / name) \
        if (Path(sumolib.__file__).resolve().parent.parent / "sumo" / "tools" / name).exists() \
        else str(Path(sys.executable).resolve().parent.parent / "lib")


def dua_tool():
    import sumo  # the eclipse-sumo wheel
    return str(Path(sumo.__file__).parent / "tools" / "assign" / "duaIterate.py")


def assign(net_file, folder, end, net_signals_only=False):
    """Dynamic user assignment of the car trips (duaIterate, ASSIGN_ITERATIONS steps), with the signal file of the run.
    Cars only: no people, buses or bicycles, so no giving way at zebras, and none of the controllers of traci_run.py.
    net_signals_only: the old fault, drivers meet programme 0 of the net. Only to reproduce results made before the
    correction of 18 Dec 2026 (they have no "routes_chosen_with")."""
    work = folder / "assign"
    work.mkdir(exist_ok=True)
    log = folder / "assign.log"
    command = [sys.executable, dua_tool(), "-n", str(net_file), "-t", str(folder / "cars.trips.xml"),
               "-l", str(ASSIGN_ITERATIONS), "-b", "0", "-e", str(end), "--clean-alt",
               "--disable-summary", "--disable-tripinfos", "--time-to-teleport", "120",
               *(["--additional", str(folder / "signals.add.xml")] if not net_signals_only else [])]
    env = dict(**__import__("os").environ)
    env["PATH"] = str(Path(sys.executable).parent) + ":" + env.get("PATH", "")
    with log.open("w") as stream:
        result = subprocess.run(command, cwd=work, stdout=stream, stderr=subprocess.STDOUT, env=env)
    if result.returncode:
        raise ValueError(f"duaIterate failed, see {log}")
    last = sorted(work.glob(f"{ASSIGN_ITERATIONS - 1:03d}/cars_*.rou.alt.xml.gz"))
    if not last:
        last = sorted(work.glob("*/cars_*.rou.alt.xml.gz"))
    return last[-1]


def assignment_signals(net_file, folder):
    """"signals of the run" if the route assignment in folder/assign met the programmes the run loads, else what differs."""
    last = sorted((folder / "assign").glob("[0-9]*/*.sumocfg"))[-1]
    files = [last.parent / f for v in ET.parse(last).getroot().iter("additional-files") for f in v.get("value").split(",")]
    chosen = programmes(net_file, [f.resolve() for f in files if f.exists()])
    driven = programmes(net_file, [folder / "signals.add.xml"])
    wrong = sorted(tls for tls in driven if chosen.get(tls) != driven[tls])
    return f"other signals at {', '.join(wrong)}" if wrong else "signals of the run"


def prune_zones(net, model):
    """Keep only zone edges that connect (for cars) to the B3 junction approaches."""
    hub_in = net.getEdge("36504292#0")
    hub_out = net.getEdge("-36504292#0")
    for name, zone in model["zones"].items():
        zone["src"] = [e for e in zone["src"]
                       if net.getShortestPath(net.getEdge(e), hub_in, vClass="passenger")[0]]
        zone["snk"] = [e for e in zone["snk"]
                       if net.getShortestPath(hub_out, net.getEdge(e), vClass="passenger")[0]]
        if not zone["src"] or not zone["snk"]:
            raise ValueError(f"Zone {name} has no connected source or sink edge")


def core_edges(net, model, folder):
    jx, jy = net.getNode(model.get("centre_node", "siegesplatz_junction")).getCoord()
    keep = set()
    names = {}
    for edge in net.getEdges(withInternal=True):
        shape = edge.getShape()
        if any(math.hypot(x - jx, y - jy) < 520 for x, y in shape):
            keep.add(edge.getID())
    path = folder / "fcd-edges.txt"
    path.write_text("".join(f"edge:{e}\n" for e in sorted(keep)))
    return path
