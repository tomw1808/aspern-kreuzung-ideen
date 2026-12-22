#!/usr/bin/env python3
"""Export a SUMO wide-model build folder into compact JSON for the browser traffic engine.

    sim/.venv/bin/python game3d/tools/export.py                       # today, school_rush, seed 3876
    sim/.venv/bin/python game3d/tools/export.py --concept k1_ordnen --scenario school_rush
    sim/.venv/bin/python game3d/tools/export.py --no-reference        # skip SUMO's measure() (faster)

Reads (never writes) the build folder that sim/wide/results/<concept>_<scenario>.json names as its "records", and stops if
that result has the old route choice or if the seed's records are not its own: net.xml and <scenario>/
(fixed.rou.xml, assign/<last>/*.rou.alt.xml.gz, signals.add.xml, stops.add.xml, seed<N>/).
Writes game3d/public/data/<concept>_<scenario>/{network,demand,measure,reference}.json and updates
game3d/public/data/index.json. A variant is just another export folder.

Nothing in the network is patched here: faults in the SUMO network are reported, not repaired.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_net import OUT_ROOT, ROOT, WIDE, export_network  # noqa: E402
from export_demand import (  # noqa: E402
    bike_route_edges,
    concept_model,
    export_demand,
    export_measure,
    export_reference,
    pedestrian_demand,
    pedestrian_edges,
    pupil_pulses,
)

if str(WIDE) not in sys.path:
    sys.path.insert(0, str(WIDE))

import records  # noqa: E402


def dump(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    print(f"{path.relative_to(ROOT)}  {path.stat().st_size / 1e6:.2f} MB")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--concept", default="today")
    p.add_argument("--scenario", default="school_rush")
    p.add_argument("--seed", type=int, default=3876)
    p.add_argument("--build", help="explicit build folder (default: folder named in stored result's records)")
    p.add_argument("--no-reference", action="store_true", help="skip SUMO's measure() on the seed run")
    a = p.parse_args()
    build = Path(a.build) if a.build else records.folder_of(WIDE / "results" / f"{a.concept}_{a.scenario}.json", [a.seed])
    net_file = build / "net.xml"
    scenario_dir = build / a.scenario
    if not net_file.exists() or not scenario_dir.exists():
        sys.exit(f"missing build: {net_file} / {scenario_dir}. Run sim/wide/wide.py --concept {a.concept} "
                 f"--scenario {a.scenario} first.")
    variant = f"{a.concept}_{a.scenario}"
    out = OUT_ROOT / variant
    out.mkdir(parents=True, exist_ok=True)
    run_dir = scenario_dir / f"seed{a.seed}"
    keep = bike_route_edges(net_file, scenario_dir, a.seed) | pedestrian_edges(run_dir)
    net, network, edge_index = export_network(net_file, scenario_dir, keep,
                             officer=not (concept_model(a.concept)[1].get("signals", {}).get("police_zebra") or {}).get("is_light"))
    dump(out / "network.json", network)
    demand = export_demand(net_file, scenario_dir, a.seed, edge_index)
    demand["persons"], demand["pedPaths"], _ = pedestrian_demand(net, run_dir, edge_index)
    demand["bursts"] = pupil_pulses(run_dir)
    dump(out / "demand.json", demand)
    measure_cfg = export_measure(net, a.concept, a.scenario, edge_index, scenario_dir, a.seed)
    dump(out / "measure.json", measure_cfg)
    if not a.no_reference:
        ref = export_reference(net, a.concept, a.scenario, scenario_dir, a.seed, measure_cfg)
        if ref:
            dump(out / "reference.json", ref)
    index_path = OUT_ROOT / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {"variants": []}
    index["variants"] = sorted({*index["variants"], variant})
    index.setdefault("default", variant)
    index_path.write_text(json.dumps(index, indent=1) + "\n")
    print(f"exported {variant}: {len(network['lanes'])} lanes, {len(network['links'])} links, "
          f"{len(network['junctions'])} junctions, {len(network['tls'])} signals, "
          f"{len(demand['vehicles'])} vehicles, {len(demand['persons'])} pedestrians on "
          f"{len(demand['pedPaths'])} paths ({demand['skipped']})")


if __name__ == "__main__":
    main()
