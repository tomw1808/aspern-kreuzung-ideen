"""Nobody walks in a lane open to cars where a mapped footway runs beside it (OpenStreetMap against the routes people took).

    sim/.venv/bin/python sim/wide/people_on_road.py today [net.xml]        the runs beside the net (school_rush/seed*)
    sim/.venv/bin/python sim/wide/people_on_road.py --walk OUT today ...   builds the variants in OUT and lets only the people walk

The import opens the car lanes of a street to people when the map names no sidewalk on it, also where the footway is mapped as a way
of its own. A concept names an exception under "walks_on_road": {"edge": "reason"}. Streets without a mapped footway are listed, not
refused: there people really have only the road, or the map has a gap.
"""
import argparse
import gzip
import math
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import sumolib

from mapped_crossings import OSM, projection

BESIDE_M = 8.0  # middle of the lane to the line of the footway
MAX_DEG = 25.0
STEP_M = 3.0


def footways(net_path):
    """[(way, [(x, y), ...])] of every mapped way for people that is not a crossing."""
    root, xy = ET.parse(gzip.open(OSM)).getroot(), projection(net_path)
    at = {n.get("id"): (n.get("lon"), n.get("lat")) for n in root.iter("node")}
    rows = []
    for w in root.iter("way"):
        t = {x.get("k"): x.get("v") for x in w.findall("tag")}
        for_people = t.get("highway") in ("footway", "pedestrian") or (
            t.get("highway") in ("path", "cycleway") and t.get("foot") in ("yes", "designated"))
        if for_people and t.get("foot") != "no" and "crossing" not in (t.get("footway"), t.get("cycleway"), t.get("path")):
            rows.append((w.get("id"), [xy(*at[n.get("ref")]) for n in w.findall("nd") if n.get("ref") in at]))
    return rows


def beside(shape, ways):
    """{way: share of the lane it runs beside}."""
    points = []
    for (x0, y0), (x1, y1) in zip(shape, shape[1:]):
        length, angle = math.dist((x0, y0), (x1, y1)), math.atan2(y1 - y0, x1 - x0)
        n = max(1, round(length / STEP_M))
        points += [((x0 + (x1 - x0) * (k + .5) / n, y0 + (y1 - y0) * (k + .5) / n), angle) for k in range(n)]
    found = {}
    for way, line in ways:
        hits = 0
        for p, angle in points:
            for a, b in zip(line, line[1:]):
                turn = abs(math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]) - angle)) % 180
                if min(turn, 180 - turn) <= MAX_DEG and sumolib.geomhelper.distancePointToLine(p, a, b, perpendicular=True) not in (
                        sumolib.geomhelper.INVALID_DISTANCE,) and sumolib.geomhelper.distancePointToLine(p, a, b) <= BESIDE_M:
                    hits += 1
                    break
        if hits:
            found[way] = hits / len(points)
    return found


def walked(files):
    """{edge: {person}} of every walk in SUMO's route files."""
    on = defaultdict(set)
    for seed, file in files:
        for p in ET.parse(file).getroot().iter("person"):
            for w in p.iter("walk"):
                for e in (w.get("edges") or "").split():
                    on[e].add((seed, p.get("id")))
    return on


def check(net, net_path, files, exceptions):
    on = walked(files)
    if not on:
        raise SystemExit(f"{net_path}: no walks found in {len(files)} route files")
    ways, wrong = footways(net_path), []
    for e in sorted(on):
        lanes = [l for l in net.getEdge(e).getLanes() if l.allows("pedestrian")] if net.hasEdge(e) else []
        if not lanes or not all(l.allows("passenger") for l in lanes):
            continue  # a footway of its own, or a lane for people beside the cars
        near = {w: s for w, s in beside(lanes[0].getShape(), ways).items() if s >= .5}
        text = f"{e} ({net.getEdge(e).getName() or 'no name'}, {net.getEdge(e).getLength():.0f} m): {len(on[e])} walks in {len(files)} runs"
        if e in exceptions:
            print(f"  exception, {text}: {exceptions[e]}")
        elif near:
            wrong.append(f"{text}; mapped footway beside it: {', '.join(near)}")
        else:
            print(f"  on the road, no mapped footway beside it: {text}")
    if wrong:
        raise SystemExit("People walk in car lanes beside a mapped footway:\n  " + "\n  ".join(wrong))
    print(f"people on the road: none beside a mapped footway ({len(files)} runs)")


def walk(job):
    """Only the people, buses and bicycles of the school rush, no cars: gives the routes people take in a variant."""
    name, out = job
    import build as builder
    import officer
    from cars import core_edges, prune_zones
    from common import CLEARANCE, SCENARIOS, SEEDS, base_rows, load_model, overlay, sec
    from people import fixed_routes
    from running import sumo_run, traci_config
    from signals import scenario_signals
    model, base_model = load_model()
    net_file, spec = builder.build(name, out)
    model, base_model = overlay(model, spec.get("model_overrides", {})), overlay(base_model, spec.get("base_model_overrides", {}))
    begin, end = (sec(SCENARIOS["school_rush"][k]) for k in ("begin", "end_demand"))
    spec = officer.prepare(spec, begin)
    net = sumolib.net.readNet(str(net_file), withInternal=True, withPrograms=True)
    fcd = core_edges(net, model, out)
    prune_zones(net, model)
    folder = out / "school_rush"
    folder.mkdir(exist_ok=True)
    fixed_routes(net, model, base_model, base_rows(), spec, "school_rush", folder)
    scenario_signals(net, spec, "school_rush", folder)
    (folder / "no_cars.rou.xml").write_text('<routes><vType id="car"/><vType id="truck" vClass="truck"/></routes>')
    sumo_run(net_file, folder, folder / "no_cars.rou.xml", SEEDS[0], end - begin + CLEARANCE, fcd,
             traci_config(net, spec, "school_rush", model, folder))
    return name


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--walk", type=Path, metavar="OUT")
    parser.add_argument("names", nargs="+")
    args = parser.parse_args()
    import build as builder
    if args.walk:
        jobs = [(n, (args.walk / n).resolve()) for n in args.names]
        with ProcessPoolExecutor(3) as pool:
            list(pool.map(walk, jobs))
        jobs = [(n, out / "net.xml") for n, out in jobs]
    else:
        jobs = [(args.names[0], Path(args.names[1]) if len(args.names) > 1 else builder.WIDE / "build" / args.names[0] / "net.xml")]
    failed = False
    for name, net_path in jobs:
        print(name)
        files = [(f.parent.name, f) for f in sorted(net_path.parent.glob("school_rush/seed*/vehroutes.xml"))]
        try:
            check(sumolib.net.readNet(str(net_path)), net_path, files, builder.merged_spec(name)[0].get("walks_on_road", {}))
        except SystemExit as error:
            failed = True
            print(error)
    sys.exit(failed)


if __name__ == "__main__":
    main()
