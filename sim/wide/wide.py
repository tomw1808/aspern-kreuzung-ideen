#!/usr/bin/env python3
"""Wide Aspern model: build, assign (duaIterate) and evaluate a concept over three windows.

    sim/.venv/bin/python sim/wide/wide.py --concept today            # all windows, 5 seeds
    sim/.venv/bin/python sim/wide/wide.py --concept today --scenario night --seeds 1
Results: sim/wide/results/<concept>_<scenario>.json (per seed and mean/min/max).

The code is split by task; this file is the command line and keeps the old names (wide.measure, wide.SCENARIOS, ...):
    common.py    windows, constants, model.json          cars.py      origin-destination, trips, assignment
    people.py    pedestrians, cyclists, buses, trams     signals.py   programmes of a window, signal timeline
    watchers.py  conflicts and children's safety         measure.py   measure() one run, aggregate() the seeds
    running.py   SUMO and TraCI set-up, run_concept()
"""

import argparse
from pathlib import Path

import sumolib  # noqa: F401  (kept for tools that use wide.sumolib)

import running
from common import *  # noqa: F401,F403
from cars import *  # noqa: F401,F403
from people import *  # noqa: F401,F403
from signals import *  # noqa: F401,F403
from watchers import *  # noqa: F401,F403
from measure import *  # noqa: F401,F403
from running import *  # noqa: F401,F403
from common import WIDE, SCENARIOS, SEEDS, builder  # noqa: F401


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--concept", default="today")
    parser.add_argument("--signal-plan", choices=("separate", "note21"), help="today only, default separate")
    parser.add_argument("--scenario", choices=list(SCENARIOS), action="append")
    parser.add_argument("--seeds", type=int, default=5)
    parser.add_argument("--no-rebuild", action="store_true")
    parser.add_argument("--measure-only", action="store_true", help="re-measure the existing runs in build/")
    parser.add_argument("--build-dir", type=Path, default=WIDE / "build", help="other folder for net and runs")
    parser.add_argument("--results-dir", type=Path, default=WIDE / "results", help="other folder for the figures")
    parser.add_argument("--children", default="present", choices=("present", "more"),
                        help="number of children: as in model.json, or its children_levels_ASSUMED")
    parser.add_argument("--parallel", type=int, default=running.MAX_PARALLEL, help="SUMO processes at once")
    parser.add_argument("--old-routes-net-signals", action="store_true",
                        help="old fault, only to reproduce results made before the correction of 18 Dec 2026: routes are "
                             "chosen with programme 0 of the net instead of the signals of the run")
    args = parser.parse_args()
    running.MAX_PARALLEL = args.parallel
    if args.signal_plan and args.concept != "today":
        parser.error("--signal-plan applies only to today")
    if args.signal_plan == "note21":
        args.concept = "today_note21"
    run_concept(args.concept, args.scenario or list(SCENARIOS), SEEDS[:args.seeds], not args.no_rebuild,
                args.measure_only, args.build_dir, args.results_dir,
                args.children, args.old_routes_net_signals)


if __name__ == "__main__":
    main()
