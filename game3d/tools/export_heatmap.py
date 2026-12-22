#!/usr/bin/env python3
"""Export 5-seed SUMO edge traffic flow heatmaps (heatmap.json) for the 3D zoom-out view.

Usage:
    python3 game3d/tools/export_heatmap.py \\
        --sumo-build sim/wide/build/final5 \\
        --out-dir game3d/public/data

Reads each scenario's 5-seed SUMO vehroutes.xml (with exitTimes) alongside the exported
network.json edge lengths & speed limits, filters traversals to the 07:40–08:00 window,
and writes compact game3d/public/data/<scenario>/heatmap.json:
    {
      "seeds": 5,
      "window": ["07:40", "08:00"],
      "edges": {
        "<edge_id>": { "f": 0.42, "n": 87, "d": 14.3 }
      }
    }
"""

from __future__ import annotations

import argparse
import json
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MOTOR_MASK = 1 | 2 | 4 | 32  # passenger, truck, bus, custom1 (non-bicycle/non-tram-only)
DEFAULT_BEGIN_CLOCK = 7 * 3600 + 10 * 60  # 07:10:00 -> 25800 s
DEFAULT_WINDOW = ("07:40", "08:00")


def hhmm_to_sec(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 3600 + int(m) * 60


def motor_edge_freeflow(network: dict) -> dict[str, float]:
    """Return {edge_id: free_flow_time_s} for every normal motor edge in network.json."""
    lanes = network["lanes"]
    out: dict[str, float] = {}
    for edge in network["edges"]:
        motor_lanes = [lanes[i] for i in edge["lanes"] if lanes[i].get("k") == "n" and (lanes[i].get("cls", 0) & MOTOR_MASK)]
        if not motor_lanes:
            continue
        length = max(float(l.get("len", 0.0)) for l in motor_lanes)
        speed = max(float(l.get("spd", 0.0)) for l in motor_lanes)
        if length > 0.0 and speed > 0.5:
            out[edge["id"]] = length / speed
    return out


def parse_vehroutes(
    vehroutes_xml: Path,
    freeflow: dict[str, float],
    t_start: float,
    t_end: float,
) -> dict[str, tuple[int, float]]:
    """Parse one seed's vehroutes.xml and return {edge_id: (count, sum_travel_time_s)} within [t_start, t_end)."""
    counts: dict[str, int] = {}
    sums: dict[str, float] = {}

    for _ev, el in ET.iterparse(vehroutes_xml, events=("end",)):
        if el.tag != "vehicle":
            continue
        vtype = (el.get("type") or "").lower()
        if "bike" in vtype or "bicycle" in vtype or "tram" in vtype or "ped" in vtype:
            el.clear()
            continue
        depart_s = el.get("depart")
        if depart_s is None:
            el.clear()
            continue
        try:
            depart = float(depart_s)
        except ValueError:
            el.clear()
            continue

        # Take the last <route> that carries exitTimes (in case of routeDistribution)
        route_el = None
        for r in el.iter("route"):
            if r.get("edges") and r.get("exitTimes"):
                route_el = r
        if route_el is None:
            el.clear()
            continue

        edges = route_el.get("edges", "").split()
        exit_strs = route_el.get("exitTimes", "").split()
        n = min(len(edges), len(exit_strs))
        prev_t = depart
        for i in range(n):
            try:
                t_exit = float(exit_strs[i])
            except ValueError:
                break
            eid = edges[i]
            if eid in freeflow and t_exit >= t_start and prev_t < t_end:
                dt = max(0.0, t_exit - prev_t)
                counts[eid] = counts.get(eid, 0) + 1
                sums[eid] = sums.get(eid, 0.0) + dt
            prev_t = t_exit
        el.clear()

    return {eid: (counts[eid], sums[eid]) for eid in counts}


def aggregate_seeds(
    seed_stats: list[dict[str, tuple[int, float]]],
    freeflow: dict[str, float],
) -> dict[str, dict[str, float | int]]:
    """Average flow ratio f, vehicle count n, and extra delay d across all seeds."""
    n_seeds = len(seed_stats)
    if n_seeds == 0:
        return {}
    all_edges = sorted({eid for st in seed_stats for eid in st})
    out: dict[str, dict[str, float | int]] = {}
    for eid in all_edges:
        ff = freeflow[eid]
        total_n = 0
        f_vals: list[float] = []
        d_vals: list[float] = []
        for st in seed_stats:
            if eid in st:
                cnt, s_tt = st[eid]
                total_n += cnt
                mean_tt = s_tt / cnt if cnt > 0 else ff
                f_vals.append(min(1.0, max(0.0, ff / mean_tt)) if mean_tt > 0.0 else 1.0)
                d_vals.append(max(0.0, mean_tt - ff))
        if not f_vals:
            continue
        mean_f = sum(f_vals) / len(f_vals)
        mean_n = round(total_n / n_seeds)
        mean_d = sum(d_vals) / len(d_vals)
        out[eid] = {
            "f": round(mean_f, 2),
            "n": mean_n,
            "d": round(mean_d, 1),
        }
    return out


def export_scenario(
    concept_dir: Path,
    scenario_data_dir: Path,
    scenario_name: str = "school_rush",
    window: tuple[str, str] = DEFAULT_WINDOW,
) -> Path | None:
    net_path = scenario_data_dir / "network.json"
    if not net_path.exists():
        return None
    measure_path = scenario_data_dir / "measure.json"
    begin_clock = DEFAULT_BEGIN_CLOCK
    if measure_path.exists():
        begin_clock = int(json.loads(measure_path.read_text()).get("beginClock", DEFAULT_BEGIN_CLOCK))

    t_start = float(hhmm_to_sec(window[0]) - begin_clock)
    t_end = float(hhmm_to_sec(window[1]) - begin_clock)

    run_root = concept_dir / scenario_name
    seed_files = sorted(run_root.glob("seed*/vehroutes.xml"))
    if not seed_files:
        return None

    network = json.loads(net_path.read_text())
    freeflow = motor_edge_freeflow(network)
    seed_stats = [parse_vehroutes(vf, freeflow, t_start, t_end) for vf in seed_files]
    edges = aggregate_seeds(seed_stats, freeflow)

    payload = {
        "seeds": len(seed_files),
        "window": [window[0], window[1]],
        "edges": edges,
    }
    out_path = scenario_data_dir / "heatmap.json"
    out_path.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
    return out_path


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sumo-build", type=Path, required=True, help="SUMO final5 build folder containing <concept>/<scenario>/seed*/vehroutes.xml")
    ap.add_argument("--out-dir", type=Path, default=ROOT / "game3d" / "public" / "data", help="game3d/public/data folder")
    ap.add_argument("--scenarios", nargs="*", help="optional scenario IDs (e.g. today_school_rush); defaults to all simulated entries in scenarios.json")
    ap.add_argument("--window", nargs=2, default=list(DEFAULT_WINDOW), metavar=("FROM", "TO"), help="HH:MM time window (default: 07:40 08:00)")
    args = ap.parse_args()

    if args.scenarios:
        todo = list(args.scenarios)
    else:
        sc_json = json.loads((args.out_dir / "scenarios.json").read_text())
        todo = [s["data"] for s in sc_json["scenarios"] if s.get("status") == "simulated" and s.get("data")]

    window = (args.window[0], args.window[1])
    for variant in todo:
        if variant.endswith("_school_rush"):
            concept = variant.removesuffix("_school_rush")
            sc_name = "school_rush"
        else:
            concept, sc_name = variant, "school_rush"
        concept_dir = args.sumo_build / concept
        out = export_scenario(concept_dir, args.out_dir / variant, sc_name, window)
        if out:
            obj = json.loads(out.read_text())
            congested = sum(1 for v in obj["edges"].values() if v["n"] >= 5 and v["f"] <= 0.35)
            rel = out.resolve().relative_to(ROOT) if out.resolve().is_relative_to(ROOT) else out
            print(f"wrote {rel} ({out.stat().st_size / 1024:.1f} kB): {len(obj['edges'])} edges, {obj['seeds']} seeds, {congested} congested (f<=0.35, n>=5)")
        else:
            print(f"skipped {variant}: missing {concept_dir / sc_name / 'seed*/vehroutes.xml'} or network.json")


if __name__ == "__main__":
    main()
