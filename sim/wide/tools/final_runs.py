#!/usr/bin/env python3
"""All final runs of the versions on the page with one command: five seeds, two more route assignments, every check.

    sim/.venv/bin/python sim/wide/tools/final_runs.py --build-dir sim/wide/build/NEW --results-dir DIR [--sumo 3]
                         [--seeds 5] [--versions NAME ...] [--extra NAME ...] [--sumo-idle 6] [--resume] [--dry-run]

`today` runs first, also in every repeat, because the others read its waits. Never more than --sumo SUMO processes at once, or
--sumo-idle while the computer's load is below 12. --extra: versions that run right after today, seeds only (plans to choose from).
Needs a new build folder: position records of earlier runs are never overwritten. --resume goes on in a folder: jobs with a
result count as done, unless something they are built from has changed since. Writes
    DIR/<version>_school_rush.json                      the seeds
    DIR/assignments/<version>_school_rush_s<N>.json     seed 3876 on routes assigned with seed N (tools/assignment_spread.py)
    DIR/evaluation.json                                 tools/own_green.py for every version and seed
    DIR/logs/
    DIR/state.txt                                       the commit, and what was not committed yet
in the layout of sim/wide/results, and copies nothing there. Ends with an error if a run, one of the four checks (CHECKS) or
the check that result and position records belong together fails; jobs that need a failed one are not started."""
import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import records  # noqa: E402
from common import SEEDS  # noqa: E402

VERSIONS = ["today", "today_ampel_polizeizebra", "today_eigenes_gruen", "today_eigenes_gruen_ampel",
            "k4a_kreisverkehr", "k4a_ohne_polizeizebra", "k4a_ampel_mittelinsel"]
REPEATS = (1, 2)
CHECKS = ("mapped_crossings", "mapped_turns", "site_facts", "people_on_road")


def jobs(versions, extra, seeds, sumo, build, results):
    """[(name, SUMO processes at once, name of the job it needs, command)]: today, the plans to choose from, then the longest first."""
    wide = min(2, seeds, sumo)
    out = [(f"{v} seeds", wide, None if v == "today" else "today seeds",
            [WIDE / "wide.py", "--concept", v, "--scenario", "school_rush", "--seeds", seeds, "--parallel", wide,
             "--build-dir", build, "--results-dir", results]) for v in [versions[0], *extra, *versions[1:]]]
    for n in REPEATS:
        out += [(f"{v} s{n}", 1, None if v == "today" else f"today s{n}",
                 [WIDE / "tools" / "assignment_spread.py", "--assign-seed", n, "--results-dir", results / "repeats",
                  "--build-dir", build, v]) for v in versions]
    return out


def result(name, results):
    """The file a job writes."""
    version, what = name.rsplit(" ", 1)
    return (results if what == "seeds" else results / "repeats" / f"assign_{what}") / f"{version}_school_rush.json"


def finished(todo, results, git):
    """The jobs of an earlier call that still hold: same model, only the tools, texts or the own green phase's plan may differ."""
    before = (results / "state.txt").read_text().split()[0]
    changed = [f for f in git("diff", "--name-only", before, "--", ".").split()
               if not any(x in f for x in ("wide/tools/", "README.md", "wide/archive/"))]
    plan = [f for f in changed if "_parts/eigenes_gruen/" in f]
    if set(changed) - set(plan):
        raise SystemExit(f"The model has changed since {before[:8]}, its runs cannot be continued: {changed}")
    return {name for name, *_ in todo if result(name, results).exists() and not (plan and name.startswith("today_eigenes_gruen"))}


def run(todo, limit, logs, done=()):
    """Starts each job as soon as the one it needs is done and enough SUMO processes are free. Returns the failed ones."""
    todo, running, done, failed = [j for j in todo if j[0] not in done], {}, set(done), []
    try:
        while todo or running:
            for name, (process, weight, start) in list(running.items()):
                if process.poll() is not None:
                    del running[name]
                    (failed.append(name) if process.returncode else done.add(name))
                    print(f"{time.strftime('%H:%M:%S')} {name}: {'FAILED' if process.returncode else 'done'} after "
                          f"{time.time() - start:.0f} s", flush=True)
            for job in list(todo):
                name, weight, needs, command = job
                if needs in failed:
                    todo.remove(job)
                    failed.append(name)
                    print(f"{name}: not started, {needs} failed", flush=True)
                elif (needs is None or needs in done) and weight + sum(w for _, w, _ in running.values()) <= limit():
                    todo.remove(job)
                    with (logs / f"{name.replace(' ', '_')}.log").open("w") as log:
                        running[name] = (subprocess.Popen([sys.executable, *map(str, command)], stdout=log,
                                                          stderr=subprocess.STDOUT), weight, time.time())
            time.sleep(0.5)
    finally:
        for process, *_ in running.values():
            process.terminate()
    return failed


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--build-dir", type=Path, required=True)
    parser.add_argument("--results-dir", type=Path, required=True)
    parser.add_argument("--sumo", type=int, default=3, help="SUMO processes at once, all jobs together")
    parser.add_argument("--sumo-idle", type=int, default=0, help="the same while the load is below 12")
    parser.add_argument("--extra", nargs="+", default=[], help="plans to choose from, seeds only")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--seeds", type=int, default=len(SEEDS))
    parser.add_argument("--versions", nargs="+", default=VERSIONS)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    build, results = args.build_dir.resolve(), args.results_dir.resolve()
    versions = ["today", *[v for v in args.versions if v != "today"]]
    if not args.resume and (next(build.rglob("fcd.xml.gz"), None) or next(results.glob("*_school_rush.json"), None)):
        raise SystemExit("The build or results folder already holds runs. Give new folders; nothing is overwritten.")
    todo = jobs(versions, args.extra, args.seeds, args.sumo, build, results)
    if args.dry_run:
        for name, weight, needs, command in todo:
            print(f"{name} ({weight} SUMO{', after ' + needs if needs else ''}):", *command)
        return
    logs = results / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    git = lambda *words: subprocess.run(["git", "-C", str(WIDE), *words], capture_output=True, text=True, check=True).stdout  # noqa: E731
    done = finished(todo, results, git) if args.resume else set()
    with (results / "state.txt").open("a") as state:
        state.write(git("rev-parse", "HEAD") + git("status", "--short") + git("diff", "HEAD"))
    wrong = run(todo, lambda: max(args.sumo, args.sumo_idle if os.getloadavg()[0] < 12 else 0), logs, done)
    (results / "assignments").mkdir(exist_ok=True)
    for v in versions:
        files = [(f"{v} seeds", results / f"{v}_school_rush.json")]
        files += [(f"{v} s{n}", results / "repeats" / f"assign_s{n}" / f"{v}_school_rush.json") for n in REPEATS]
        for name, file in files:
            if name in wrong:
                continue
            try:
                records.folder_of(file)
            except SystemExit as error:
                wrong.append(f"{name}: {error}")
        for n, (name, file) in zip(REPEATS, files[1:]):
            if name not in wrong:
                shutil.copyfile(file, results / "assignments" / f"{v}_school_rush_s{n}.json")
        for check in CHECKS:
            if (build / v / "net.xml").exists():
                with (logs / f"{v}_{check}.log").open("w") as log:
                    if subprocess.run([sys.executable, WIDE / f"{check}.py", v, build / v / "net.xml"], stdout=log,
                                      stderr=subprocess.STDOUT).returncode:
                        wrong.append(f"{v}: {check}")
    for log in sorted(logs.glob("*.log")):
        for line in log.read_text().splitlines():
            if line.startswith("WARNING"):
                print(f"{log.stem}: {line}")
    good = [v for v in versions + args.extra if f"{v} seeds" not in wrong]
    if good and subprocess.run([sys.executable, WIDE / "tools" / "own_green.py", "--build-dir", build, "--results", results, "--json",
                                results / "evaluation.json", "--workers", str(args.sumo),
                                *[f"{v}:{s}" for v in good for s in SEEDS[:args.seeds]]], stdout=subprocess.DEVNULL).returncode:
        wrong.append("evaluation")
    if wrong:
        raise SystemExit("NOT complete:\n  " + "\n  ".join(wrong))
    print(f"complete: {len(versions)} versions, {args.seeds} seeds, {1 + len(REPEATS)} route assignments; records in {build}")


if __name__ == "__main__":
    main()
