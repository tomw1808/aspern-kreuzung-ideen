#!/usr/bin/env python3
"""Print the key numbers of a wide-model result file: show.py <concept> <scenario>, or show.py <file.json>"""
import json, sys
from pathlib import Path
path = Path(sys.argv[1]) if sys.argv[1].endswith(".json") else \
    Path(__file__).resolve().parents[1] / "results" / f"{sys.argv[1]}_{sys.argv[2]}.json"
r = json.loads(path.read_text())["summary"]
m = lambda x: x["mean"] if isinstance(x, dict) and "mean" in x else x
t, p = r["traffic"], r["people"]
print("trips", m(t["car_trips_in_window"]), "arrived", m(t["arrived"]), "unfinished", m(t["unfinished"]),
      "delay", m(t["mean_delay_s"]), "veh_h", m(t["total_delay_veh_h"]), "via junction", m(t["trips_through_main_junction"]))
print("approach delay", {k: (m(v["trips"]), m(v["mean_delay_s"])) for k, v in t["approach_delay"].items()})
print("max queue m", {k: m(v) for k, v in t["max_queue_m"].items()})
for k, v in t["queue_end_m_profile"].items():
    print("  queue", k, {c: round(m(x)) for c, x in v.items()})
print("forced merges", m(t["forced_merges_sw_arm"]), "per cycle", m(t["forced_merges_per_cycle"]))
print("transit", {k: m(v) for k, v in t["transit_mean_travel_s"].items()})
print("bypass", {k: m(v) for k, v in t["bypass_street_trips"].items()}, "res vkt", m(t["residential_vkt"]))
print("ped wait", {k.split("_")[-1] if "siegesplatz" in k else "Z" + k[-2:]: m(v) for k, v in p["ped_wait_mean_s"].items()})
print("child wait", {k.split("_")[-1] if "siegesplatz" in k else "Z" + k[-2:]: m(v) for k, v in p["child_wait_mean_s"].items()})
print("exposure", {k[-12:]: m(v) for k, v in p["conflict_exposure_entries"].items()}, "box", m(p["box_blocking_veh_s"]), "box+people", m(p["box_blocking_with_people_veh_s"]))
fs = p["frontage_speed"]
print("speed pooled v85", m(fs["v85"]), ">30", m(fs.get("above_30")), ">40", m(fs.get("above_40")), ">50", m(fs.get("above_50")))
print("  by dir", {k: (m(v["v85"]), m(v.get("above_30")), m(v.get("above_50"))) for k, v in fs["by_direction"].items()})
print("place", {k: m(v) for k, v in r["place"].items() if k != "notes"})
