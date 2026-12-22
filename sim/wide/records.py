"""Which position records belong to a result file, so that nothing is made from runs of an older state."""
import hashlib
import json
from pathlib import Path

WIDE = Path(__file__).resolve().parent
GOOD_ROUTES = "signals of the run"


def fingerprint(run):
    """sha256 of a run's position records; SUMO writes the time of the run into them, so no two runs share one."""
    with (Path(run) / "fcd.xml.gz").open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def describe(folder, runs):
    """For the result file: the variant's build folder (relative to sim/wide if inside it) and the fingerprint per seed."""
    folder = Path(folder).resolve()
    return {"folder": str(folder.relative_to(WIDE) if folder.is_relative_to(WIDE) else folder),
            "sha256": {str(seed): fingerprint(run) for seed, run in runs.items()}}


def check_routes(result, name):
    if result.get("routes_chosen_with") != GOOD_ROUTES:
        raise SystemExit(f"{name}: routes_chosen_with is {result.get('routes_chosen_with')!r}, not {GOOD_ROUTES!r}. This result is "
                         "from before the correction of the route choice; run the variant again.")


def folder_of(path, seeds=None):
    """The build folder a result was measured from. Stops if the result has the old route choice or if the records there
    are not the ones it was measured from."""
    path = Path(path)
    result = json.loads(path.read_text())
    check_routes(result, path.name)
    if "records" not in result:
        raise SystemExit(f"{path.name}: the result does not name its position records; measure it again (--measure-only).")
    folder = WIDE / result["records"]["folder"]
    for seed in seeds or result["seeds"]:
        run = folder / result["scenario"] / f"seed{seed}"
        if not (run / "fcd.xml.gz").exists():
            raise SystemExit(f"{path.name}: no position records in {run}")
        if fingerprint(run) != result["records"]["sha256"].get(str(seed)):
            raise SystemExit(f"{path.name}: the position records in {run} are from another run than this result.")
    return folder
