"""Settings and small helpers shared by the other modules of the wide model: windows, constants, model.json."""

import json
from pathlib import Path
import statistics
import sys

WIDE = Path(__file__).resolve().parent
sys.path.insert(0, str(WIDE))
import build as builder  # noqa: E402

base = builder.base


# begin of simulation, start/end of the measured window (local time); warm-up and clearance.
SCENARIOS = {
    # base_window = the 30 min that sim/demand/flows.csv describes (07:35-08:05 since the narrow model's
    # recalibration of 13 Dec; bus minute times in that file lie in it).
    "school_rush": {"begin": "07:10", "measure": ("07:20", "08:10"), "base_window": ("07:35", "08:05"),
                    "end_demand": "08:10", "queue_every_s": 300},
    "evening_peak": {"begin": "16:20", "measure": ("16:30", "17:30"), "base_window": ("16:30", "17:30"),
                     "end_demand": "17:30", "queue_every_s": 600},
    "night": {"begin": "21:50", "measure": ("22:00", "23:00"), "base_window": ("22:00", "23:00"),
              "end_demand": "23:00", "queue_every_s": 1200},
}
CLEARANCE = 600
STEP = 0.5
SEEDS = [3876, 3877, 3878, 3879, 3880]
ASSIGN_ITERATIONS = 8
MAX_PARALLEL = 4
# vehicle lengths (m) by vType id, used for the vType definitions and for footprints in measure()
VEH_LENGTH = {"car": 4.5, "car_late": 4.5, "car_vlate": 4.5, "car_jump": 4.5, "truck": 10.0,
              "bus18": 18.0, "bus": 12.0, "tram": 35.0, "bicycle": 1.6}


def sec(clock):
    return base.minute(clock) * 60


def load_model():
    return json.loads((WIDE / "model.json").read_text()), json.loads((base.SIM / "model.json").read_text())


def overlay(base_values, changes):
    """A concept's model_overrides / base_model_overrides laid over model.json; dicts merge, null removes a key."""
    out = dict(base_values)
    for key, value in changes.items():
        if value is None:
            out.pop(key, None)
        elif isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = overlay(out[key], value)
        else:
            out[key] = value
    return out


def base_rows():
    """Fixed demand rows from sim/demand/flows.csv (shared with the narrow model), with the wide model's
    own counts where model.json `fixed_counts_ASSUMED` overrides them."""
    rows = base.demand_rows(base.SIM / "demand/flows.csv")
    overrides = json.loads((WIDE / "model.json").read_text()).get("fixed_counts_ASSUMED", {})
    for scenario, counts in overrides.items():
        if scenario.startswith("_"):
            continue
        for movement, count in counts.items():
            rows[(scenario, movement)] = {**rows[(scenario, movement)], "count": str(count)}
    return rows


def mean(values):
    return round(statistics.mean(values), 1) if values else None
