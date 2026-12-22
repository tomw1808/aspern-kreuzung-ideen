#!/usr/bin/env python3
"""Run a variant with another random seed in the route assignment, to see how far its routes depend on chance.

    sim/.venv/bin/python sim/wide/tools/assignment_spread.py --assign-seed 1 --results-dir DIR NAME [NAME ...]

The cars' routes are computed once per variant (duaIterate), so the five seeds of a result all drive the same routes and
say nothing about the spread of side-street figures. This repeats the assignment with another seed for duaIterate's
router and simulation and runs one seed (3876) of the school rush on it. Network, trips and everything else stay the
same. Builds go to build/assign_s<N>/, figures to DIR/assign_s<N>/; run `today` first, the others read its waits."""
import argparse
import subprocess
import sys
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import cars  # noqa: E402
import running  # noqa: E402

parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
parser.add_argument("names", nargs="+")
parser.add_argument("--assign-seed", type=int, required=True)
parser.add_argument("--results-dir", type=Path, required=True)
parser.add_argument("--build-dir", type=Path, default=WIDE / "build", help="gets a folder assign_s<N>")
args = parser.parse_args()
real_run = subprocess.run
used = []


def seeded(command, **options):
    if len(command) > 1 and command[1] == cars.dua_tool():
        command = [*command, "duarouter--seed", str(args.assign_seed), "sumo--seed", str(args.assign_seed)]
        used.append(command)
    return real_run(command, **options)


cars.subprocess.run = seeded
results = args.results_dir / f"assign_s{args.assign_seed}"
results.mkdir(parents=True, exist_ok=True)
for name in args.names:
    used.clear()
    running.run_concept(name, ["school_rush"], running.SEEDS[:1], True, False, args.build_dir / f"assign_s{args.assign_seed}",
                        results)
    if not used:
        raise SystemExit(f"{name}: the route assignment did not run with the seed")
