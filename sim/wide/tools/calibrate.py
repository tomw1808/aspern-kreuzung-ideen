#!/usr/bin/env python3
"""Calibrate the speed-rule constant so today's night v85 at the school frontage (B3, both
directions pooled) matches the base model's 59.1 km/h (sim/results/comparison.md on the
simulate-the-options branch, five seeds). Writes sim/wide/calibration.json."""
import json
import sys
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import wide  # noqa: E402

TARGET = 59.1
path = WIDE / "calibration.json"
factor = json.loads(path.read_text())["factor"] if path.exists() else 1.0
history = []
for step in range(6):
    path.write_text(json.dumps({"factor": round(factor, 4), "target_v85_kmh": TARGET}) + "\n")
    wide.run_concept("today", ["night"], wide.SEEDS[:3])
    result = json.loads((WIDE / "results/today_night.json").read_text())
    v85 = result["summary"]["people"]["frontage_speed"]["v85"]["mean"]
    print(f"step {step}: factor {factor:.4f} -> night v85 {v85}")
    if abs(v85 - TARGET) < 0.5:
        break
    history.append((factor, v85))
    if len(history) >= 2 and history[-1][1] != history[-2][1]:
        (f0, v0), (f1, v1) = history[-2:]
        factor = f1 + (TARGET - v1) * (f1 - f0) / (v1 - v0)   # secant step
    else:
        factor *= TARGET / v85
path.write_text(json.dumps({"factor": round(factor, 4), "target_v85_kmh": TARGET,
                            "achieved_v85_kmh": v85}) + "\n")
