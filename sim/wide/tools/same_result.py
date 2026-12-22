#!/usr/bin/env python3
"""Proof that a clean-up changed nothing: build each variant and write a checksum of the network and of every
run input made before the simulation (trips, fixed routes, signal programmes, edge list), per window.

    sim/.venv/bin/python sim/wide/tools/same_result.py --store before.json            # all variants in concepts/
    sim/.venv/bin/python sim/wide/tools/same_result.py --compare before.json today k4a_kreisverkehr
    sim/.venv/bin/python sim/wide/tools/same_result.py --store all.json --all          # concepts/ and archive/

XML comments (timestamps, tool versions, paths) are ignored, and so are absolute paths in the text.
The routes of the assignment (duaIterate) are not part of it: that is the simulation itself, which the
five-seed comparison against the stored results covers."""

import argparse
import hashlib
import json
import re
import sys
import tempfile
from pathlib import Path

WIDE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(WIDE))
import wide  # noqa: E402
import build as builder  # noqa: E402

REPO = str(WIDE.parent.parent)


def digest(path):
    data = path.read_bytes().decode("utf-8", "replace")
    data = re.sub(r"<!--.*?-->", "", data, flags=re.S).replace(REPO, "<repo>")
    data = re.sub(r"[\w./-]*/same_result_[\w-]+", "<work>", data)
    return hashlib.sha256(data.encode()).hexdigest()[:16]


def variants(include_archive):
    names = sorted(p.parent.name for p in (WIDE / "concepts").glob("*/concept.json"))  # a name finds archive/ too
    if include_archive:
        names += sorted(p.parent.name for p in (WIDE / "archive").glob("*/concept.json"))
    return names


def inputs(name, work):
    """{file: checksum} for one variant."""
    out = work / name.replace("/", "_")
    net_file, spec = builder.build(name, out)
    model, base_model = wide.load_model()
    rows = wide.base_rows()
    model = wide.overlay(model, spec.get("model_overrides", {}))
    base_model = wide.overlay(base_model, spec.get("base_model_overrides", {}))
    import officer
    import sumolib
    try:
        spec = officer.prepare(spec, wide.sec(wide.SCENARIOS["school_rush"]["begin"]))
    except SystemExit as stop:  # a variant that waits for counts: nothing more can be made, record why
        return {"net.xml": digest(net_file), "stops_here": str(stop)}
    net = sumolib.net.readNet(str(net_file), withInternal=True, withPrograms=True)
    wide.core_edges(net, model, out)
    wide.prune_zones(net, model)
    late_ods = wide.late_choice_ods(net, model)
    plain = {k: v for k, v in spec.items() if k not in ("extends", "uses", "places")}  # how it is composed may change
    sums = {"merged_spec": hashlib.sha256(json.dumps(plain, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16],
            "net.xml": digest(net_file), "speed_rule.json": digest(out / "speed_rule.json"),
            "fcd-edges.txt": digest(out / "fcd-edges.txt")}
    for scenario in wide.SCENARIOS:
        folder = out / scenario
        folder.mkdir(exist_ok=True)
        od = wide.od_table(model, rows, scenario, spec)
        wide.car_trips(model, spec, od, scenario, folder, late_ods=late_ods)
        wide.fixed_routes(net, model, base_model, rows, spec, scenario, folder)
        wide.scenario_signals(net, spec, scenario, folder)
        for f in sorted(folder.iterdir()):
            if f.is_file() and f.suffix in (".xml", ".txt", ".json", ".csv"):
                sums[f"{scenario}/{f.name}"] = digest(f)
    return sums


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*", help="variants (default: all in concepts/)")
    parser.add_argument("--all", action="store_true", help="also the variants in archive/")
    parser.add_argument("--store", type=Path, help="write the checksums here")
    parser.add_argument("--compare", type=Path, help="compare with this earlier file")
    parser.add_argument("--work", type=Path, help="build folder (default: a new temporary one)")
    args = parser.parse_args()
    work = args.work or Path(tempfile.mkdtemp(prefix="same_result_"))
    names = args.names or variants(args.all)
    result = {}
    for name in names:
        print(name, flush=True)
        result[name] = inputs(name, work)
    if args.store:
        args.store.write_text(json.dumps(result, indent=1, sort_keys=True) + "\n")
    if args.compare:
        before = json.loads(args.compare.read_text())
        bad = 0
        for name in names:
            old = before.get(name.split("/")[-1])  # the baseline names variants without their folder
            if old is None:
                print(f"NO BASELINE {name}")
                bad += 1
            elif old != result[name]:
                bad += 1
                for key in sorted(set(old) | set(result[name])):
                    if old.get(key) != result[name].get(key):
                        print(f"DIFFERENT {name} {key}")
        print(f"{len(names) - bad} of {len(names)} variants identical")
        sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
