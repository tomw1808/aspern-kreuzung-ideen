"""Running: configuration of SUMO and TraCI, one simulation run and run_concept (build, inputs, runs, results)."""

from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import math
from pathlib import Path
import re
import subprocess
import sys
import threading
import xml.etree.ElementTree as ET

import sumolib

from common import (ASSIGN_ITERATIONS, CLEARANCE, MAX_PARALLEL, SCENARIOS, SEEDS, STEP, WIDE, base, base_rows,
                    load_model, overlay, sec)
from cars import assign, assignment_signals, car_trips, core_edges, late_choice_ods, od_table, prune_zones
from people import fixed_routes
from signals import scenario_signals
from watchers import ChildSafety
from measure import aggregate, measure
import build as builder
import officer
import records


# People who walk towards each other at a narrow corner can lock for good. After this time they squeeze past. ASSUMED:
# longer than any red light, so nobody waiting at one is taken for jammed, and longer than ChildSafety.STUCK_S, so
# every lock is still reported. (An hour until 18 Dec 2026: one lock then spoiled the rest of a run.)
PEOPLE_JAM_S = 200
# Points per line people walk on at a corner (SUMO's own value: 4). With 4 the line at the west corner of the Biberhaufenweg
# junction runs past the crossing and turns back, and two who reached that tip together locked for good (18 Dec 2026). Test
# with pairs who meet there, no cars: 21 locks in 8035 meetings with 4, none in 8003 with 10.
PEOPLE_LINE_POINTS = 10


def write_gui_config(net_file, folder, routes, seed, end, blocker_s=None):
    """A sumo-gui configuration for looking at one run (same inputs as the measured run)."""
    root = ET.Element("configuration")
    inputs = ET.SubElement(root, "input")
    ET.SubElement(inputs, "net-file", value=str(net_file))
    ET.SubElement(inputs, "route-files", value=f"{routes},{folder / 'fixed.rou.xml'}")
    ET.SubElement(inputs, "additional-files", value=f"{folder / 'stops.add.xml'},{folder / 'signals.add.xml'}")
    time = ET.SubElement(root, "time")
    ET.SubElement(time, "begin", value="0")
    ET.SubElement(time, "end", value=str(end))
    ET.SubElement(time, "step-length", value=str(STEP))
    ET.SubElement(ET.SubElement(root, "random_number"), "seed", value=str(seed))
    processing = ET.SubElement(root, "processing")
    ET.SubElement(processing, "time-to-teleport", value="300")
    ET.SubElement(processing, "pedestrian.striping.jamtime", value=str(PEOPLE_JAM_S))
    ET.SubElement(processing, "pedestrian.striping.jamtime.crossing", value=str(PEOPLE_JAM_S))
    ET.SubElement(processing, "pedestrian.striping.walkingarea-detail", value=str(PEOPLE_LINE_POINTS))
    if blocker_s:
        ET.SubElement(processing, "ignore-junction-blocker", value=str(blocker_s))
    base.write_xml(root, folder / "gui.sumocfg")


def traci_config(net, spec, scenario, model, folder=None):
    """Controllers for traci_run.py: behaviour.merge_courtesy (Thomas note 19) if the concept's net still
    has both southbound lanes, behaviour.bus_priority (bus-actuated green) if set for this window.
    Stop departure priority applies in every window."""
    behaviour = spec.get("behaviour", {})
    lanes = {lane.getID() for edge in net.getEdges() for lane in edge.getLanes()}
    merge = behaviour.get("merge_courtesy")
    if not merge or not merge.get("yield_share") or not {merge["kerb_lane"], merge["through_lane"]} <= lanes:
        merge = None
    bus = behaviour.get("bus_priority")
    if bus and scenario in bus.get("windows", [scenario]):
        plan = spec["signals"][bus["tls"]]
        phases = plan["programs"].get(scenario, plan["programs"]["0"])
        green = [set(ph.get("G", [])) | set(ph.get("g", [])) for ph in phases]
        bus = {**{k: v for k, v in bus.items() if k not in ("bus_group", "early_cut_groups", "windows")},
               "bus_phases": [i for i, g in enumerate(green) if bus["bus_group"] in g],
               "early_phases": [i for i, (g, ph) in enumerate(zip(green, phases))
                                if g and g <= set(bus.get("early_cut_groups", [])) and not ph.get("y")]}
    else:
        bus = None
    bursts = folder / "pt_bursts.json" if folder else None
    on_call = []
    for group in behaviour.get("crossings_on_call", []):
        plans = {tls: spec["signals"][tls]["programs"] for tls in group["tls"]}
        plans = {tls: p.get(scenario, p["0"]) for tls, p in plans.items()}
        greens = {tls: [i for i, ph in enumerate(p) if group["cars"] in ph.get("G", [])] for tls, p in plans.items()}
        cycles = {sum(ph["dur"] for ph in p) for p in plans.values()}
        if any(len(g) != 1 for g in greens.values()) or len(cycles) != 1:
            raise ValueError(f"crossings_on_call {group['tls']}: needs one green phase for cars and one cycle time")
        entry = {"tls": group["tls"], "green_phase": {tls: g[0] for tls, g in greens.items()},
                 "cycle_s": cycles.pop()}
        for opt in ("nodes", "max_wait_s", "min_car_green_s", "sync_period_s", "sync_offsets"):
            if opt in group:
                entry[opt] = group[opt]
        on_call.append(entry)
    return {"crossings_on_call": on_call,
            "merge_courtesy": merge, "bus_priority": bus,
            "bike_entry": model.get("bike_entry_ASSUMED"),
            "pt_bursts": json.loads(bursts.read_text()) if bursts and bursts.exists() else None,
            "lane_discovery": behaviour.get("lane_discovery"),
            "officer": officer.controller(spec.get("officer"), sec(SCENARIOS[scenario]["begin"]))
            if scenario == "school_rush" else None}


def sumo_run(net_file, folder, routes, seed, end, fcd_filter, controllers=None, blocker_s=None):
    out = folder / f"seed{seed}"
    out.mkdir(exist_ok=True)
    if seed == SEEDS[0]:
        write_gui_config(net_file, folder, routes, seed, end, blocker_s)
    arguments = [
        "-n", net_file, "-r", f"{routes},{folder / 'fixed.rou.xml'}",
        "-a", f"{folder / 'stops.add.xml'},{folder / 'signals.add.xml'}",
        "--begin", 0, "--end", end, "--step-length", STEP, "--seed", seed,
        "--time-to-teleport", 300, "--no-step-log", "--duration-log.statistics",
        "--tripinfo-output", out / "tripinfo.xml", "--tripinfo-output.write-unfinished",
        "--vehroute-output", out / "vehroutes.xml", "--vehroute-output.exit-times",
        "--fcd-output", out / "fcd.xml.gz", "--fcd-output.filter-edges.input-file", fcd_filter,
        "--lanechange-output", out / "lanechanges.xml",
        "--statistic-output", out / "stats.xml",
        "--default.carfollowmodel", "Krauss", "--ignore-route-errors",
        "--pedestrian.striping.jamtime", PEOPLE_JAM_S, "--pedestrian.striping.jamtime.crossing", PEOPLE_JAM_S,
        "--pedestrian.striping.walkingarea-detail", PEOPLE_LINE_POINTS,
    ]
    if blocker_s:  # junction_blocker_ASSUMED in model.json: vehicles only, people on crossings keep their priority
        arguments += ["--ignore-junction-blocker", blocker_s]
    if not controllers:
        base.run_command("sumo", arguments, out / "sumo.log")
        return out
    # SUMO under the TraCI controllers in traci_run.py (non-zipper merge, bus priority)
    (out / "controllers.json").write_text(json.dumps(controllers, indent=1))
    command = [sys.executable, str(WIDE / "traci_run.py"), str(out / "controllers.json"), str(out / "sumo.log"),
               "--", *map(str, arguments)]
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if result.returncode:
        raise ValueError(f"traci_run.py failed for {out}:\n{result.stdout[-2000:]}")
    return out


# ---------------------------------------------------------------- driver

ROUTING_LOCK = threading.Lock()


def route_wait_difference(summary, rule):
    """Thomas note 28: main-route minus southern-route child wait (mean kerb wait, children-weighted over routes;
    a route's wait is the sum over its crossings, its weight the children on its first crossing)."""
    people = summary.get("people", {})
    waits = people.get("child_wait_mean_s", {})
    crossings = people.get("children", {}).get("per_crossing", {})

    def value(x):
        return x.get("mean") if isinstance(x, dict) else x

    def route_wait(routes):
        total = weight = 0.0
        for route in routes:
            n = value(crossings.get(route[0], {}).get("children")) or 0
            w = [value(waits.get(c)) for c in route]
            if n and all(v is not None for v in w):
                total += n * sum(w)
                weight += n
        return total / weight if weight else None

    main, south = route_wait(rule["main_route"]), route_wait(rule["southern_route"])
    return None if main is None or south is None else main - south


def way_shares(model, plans, folders, summary):
    """way_choice_ASSUMED: the share of each way by total time, from a finished run. Length: mean walk of the people who
    took it; waits: mean wait of children (pupils: of all people) at the crossings on it.
    plans: pt_bursts.json; folders: the seed folders. Returns ({stop: {kind: {way: share}}}, the figures behind it)."""
    rule = model["way_choice_ASSUMED"]
    lengths, used = defaultdict(list), defaultdict(Counter)
    for folder in folders:
        on = defaultdict(list)  # person -> crossings walked on, from the position record (a walk lists no crossings)
        for _, a in ET.iterparse(gzip.open(folder / "fcd.xml.gz"), events=("end",)):
            if a.tag == "person" and a.get("id").startswith("pt_") and "_c" in a.get("edge") and a.get("edge")[0] == ":":
                if a.get("edge") not in on[a.get("id")]:
                    on[a.get("id")].append(a.get("edge"))
            elif a.tag == "timestep":
                a.clear()
        walked = {p.get("id"): sum(float(w.get("routeLength")) for w in p.iter("walk"))
                  for p in ET.parse(folder / "tripinfo.xml").getroot().iter("personinfo")}
        for pid, w in json.loads((folder / "ways.json").read_text()).items():
            if w["kind"] != "parent" and walked.get(pid, 0) > 0:
                lengths[w["stop"], w["kind"], w["way"]].append(walked[pid])
                used[w["stop"], w["kind"], w["way"]][tuple(on[pid])] += 1
    crossings = {k: list(c.most_common(1)[0][0]) for k, c in used.items()}
    value = lambda x: (x.get("mean") if isinstance(x, dict) else x) or 0.0  # noqa: E731
    people = summary["people"]
    shares, why = {}, {}
    for stop, kind in sorted({(p["stop"], k) for p in plans for k, ways in p.get("ways", {}).items()}):
        names = [w["name"] for p in plans if p["stop"] == stop for w in p.get("ways", {}).get(kind, [])]
        names = [n for n in dict.fromkeys(names) if (stop, kind, n) in lengths]
        if not names:
            continue
        waits = people["child_wait_mean_s" if kind == "child" else "ped_wait_mean_s"]
        rows = {}
        for n in names:
            metres = sum(lengths[stop, kind, n]) / len(lengths[stop, kind, n])
            wait = sum(value(waits.get(c)) for c in crossings[stop, kind, n])
            rows[n] = {"length_m": round(metres, 1), "wait_s": round(wait, 1),
                       "total_s": round(metres / rule["speed_ms"][kind] + wait, 1), "crossings": crossings[stop, kind, n]}
        best = min(r["total_s"] for r in rows.values())
        weight = {n: math.exp(-(r["total_s"] - best) / rule["spread_s"]) for n, r in rows.items()}
        for n in names:
            rows[n]["share"] = round(weight[n] / sum(weight.values()), 3)
        shares.setdefault(stop, {})[kind] = {n: rows[n]["share"] for n in names}
        why.setdefault(stop, {})[kind] = rows
    return shares, why


def run_concept(concept, scenarios, seeds, rebuild=True, measure_only=False, build_dir=WIDE / "build",
                results_dir=WIDE / "results", children="present", net_signals_only=False):
    """results_dir: where the figures go and where today's are read from (a trial run keeps the stored ones).
    children: a level of children_levels_ASSUMED in model.json; builds and figures get its name behind the variant's."""
    results_dir = Path(results_dir).resolve()
    level = "" if children == "present" else f"_{children}"
    model, base_model = load_model()
    rows = base_rows()
    if level:
        model = overlay(model, model["children_levels_ASSUMED"][children])
    out = Path(build_dir).resolve() / f"{concept}{level}"
    net_file = out / "net.xml"
    spec, _ = builder.merged_spec(concept)
    model = overlay(model, spec.get("model_overrides", {}))
    base_model = overlay(base_model, spec.get("base_model_overrides", {}))
    if (rebuild and not measure_only) or not net_file.exists():
        net_file, spec = builder.build(concept, out)
    if "school_rush" in scenarios:
        spec = officer.prepare(spec, sec(SCENARIOS["school_rush"]["begin"]))
    net = sumolib.net.readNet(str(net_file), withInternal=True, withPrograms=True)
    fcd_filter = core_edges(net, model, out)
    prune_zones(net, model)
    late_ods = late_choice_ods(net, model)

    assigned = {}

    def prepare(scenario):
        folder = out / scenario
        end = sec(SCENARIOS[scenario]["end_demand"]) - sec(SCENARIOS[scenario]["begin"]) + CLEARANCE
        if measure_only:
            return scenario, folder, None, end, len(ET.parse(folder / "cars.trips.xml").getroot().findall("trip"))
        folder.mkdir(exist_ok=True)
        od = od_table(model, rows, scenario, spec)
        n = car_trips(model, spec, od, scenario, folder, late_ods=late_ods)
        with ROUTING_LOCK:  # sumolib's shortest-path search on the shared net is not thread-safe
            fixed_routes(net, model, base_model, rows, spec, scenario, folder)
        scenario_signals(net, spec, scenario, folder)
        end = sec(SCENARIOS[scenario]["end_demand"]) - sec(SCENARIOS[scenario]["begin"]) + CLEARANCE
        if scenario not in assigned:  # people do not take part in the assignment: a rerun with other ways keeps it
            assigned[scenario] = assign(net_file, folder, end, net_signals_only)
        routes = assigned[scenario]
        met = assignment_signals(net_file, folder)
        if met != "signals of the run" and not net_signals_only:
            raise SystemExit(f"{concept} {scenario}: the route assignment met {met}. Routes and run would not fit together.")
        if (spec.get("officer") or {}).get("mode") == "on_demand":
            print(f"WARNING {concept}: the route assignment does not see the stops of an officer who stops on demand")
        return scenario, folder, routes, end, n

    def evaluate(job):
        sc, folder, routes, end, seed = job
        run = folder / f"seed{seed}" if measure_only else \
            sumo_run(net_file, folder, routes, seed, end, fcd_filter, traci_config(net, spec, sc, model, folder),
                     model.get("junction_blocker_ASSUMED", {}).get("ignore_after_s"))
        return sc, seed, measure(net, model, spec, folder, run, sc)

    def run_windows(windows):
        with ThreadPoolExecutor(min(MAX_PARALLEL, len(windows))) as pool:
            prepared = list(pool.map(prepare, windows))
        jobs = [(sc, folder, routes, end, seed) for sc, folder, routes, end, _ in prepared for seed in seeds]
        with ThreadPoolExecutor(MAX_PARALLEL) as pool:
            results = list(pool.map(evaluate, jobs))
        summaries = {}
        for sc, folder, routes, end, n in prepared:
            per_seed = {seed: r for s2, seed, r in results if s2 == sc}
            summaries[sc] = {"concept": concept, "scenario": sc, "title": spec.get("title"), "children_level": children,
                             "window": SCENARIOS[sc]["measure"], "seeds": list(per_seed),
                             "car_trips_scheduled_total": n, "assignment_iterations": ASSIGN_ITERATIONS,
                             "routes_chosen_with": assignment_signals(net_file, folder),
                             "against_arrow": json.loads((out / "against_arrow.json").read_text())
                             if (out / "against_arrow.json").exists() else None,
                             "records": records.describe(out, {s: folder / f"seed{s}" for s in per_seed}),
                             "summary": aggregate(list(per_seed.values())),
                             "per_seed": {str(k): v for k, v in per_seed.items()}}
            missed = defaultdict(list)
            for seed, r in per_seed.items():
                for crossing, people in r["people"]["children"]["used_but_not_counted"].items():
                    missed[crossing].append(f"{people} (seed {seed})")
                failed = re.search(r"failed spawns ([1-9]\d*)", (folder / f"seed{seed}" / "sumo.log").read_text())
                if failed:
                    print(f"WARNING {concept} {sc} seed {seed}: {failed[1]} people of the buses and trams could not be "
                          f"placed and are missing (spawn outside its edge?). Not comparable with other variants.")
                stuck = r["people"]["children"]["people_stuck"]
                if stuck:
                    print(f"WARNING {concept} {sc} seed {seed}: people stand longer than {ChildSafety.STUCK_S:.0f} s and "
                          f"may block each other: {stuck}. Look at this run before using its figures.")
            for crossing, people in missed.items():
                print(f"WARNING {concept} {sc}: people use {crossing}, a crossing over a car lane whose conflicts are "
                      f"not counted: {', '.join(people)}. Add its node to counted_crossing_nodes or remove it.")
        return summaries

    summaries = run_windows(scenarios)
    plan = model.get("pedestrian_demand_ASSUMED")
    if plan and plan["scenario"] in summaries:
        sc = plan["scenario"]
        base_share = plan["volksschule_main_junction_share"]
        choice = {"main_junction_share": spec.get("_pedestrian_main_junction_share", base_share)}
        today = results_dir / f"today{level}_{sc}.json"
        stored = results_dir / f"{concept}{level}_{sc}.json"
        if measure_only and stored.exists():  # the runs keep the share they were simulated with
            choice = json.loads(stored.read_text()).get("volksschule_crossing_choice", choice)
        def at_split(summary, share):
            """Child protection with the families split as in the first run (design effect without route choice)."""
            ch = summary["summary"]["people"]["children"]
            return {"main_junction_share": share, "share_children_fully_protected": ch["share_children_fully_protected"],
                    "conflicts_per_100_children": ch["conflicts_per_100_children"]}
        fixed = None if measure_only else at_split(summaries[sc], choice["main_junction_share"])
        rerun = False
        if concept != "today" and not measure_only and today.exists():
            rule = plan["crossing_choice"]
            d_today = route_wait_difference(json.loads(today.read_text())["summary"], rule)
            d_concept = route_wait_difference(summaries[sc]["summary"], rule)
            if d_today is not None and d_concept is not None:
                dw = d_concept - d_today
                share = min(rule["share_max"], max(rule["share_min"], base_share - rule["families_with_choice"]
                                                   * rule["shift_per_10s"] * dw / 10))
                choice = {"main_junction_share": round(share, 3), "first_run_share": base_share,
                          "wait_difference_change_s": round(dw, 1)}
                if abs(share - base_share) >= 0.005:
                    print(f"{concept}: crossing choice, main-junction share {share:.3f} (dW {dw:+.1f} s), rerun {sc}")
                    spec["_pedestrian_main_junction_share"] = share
                    rerun = True
        plans = json.loads((out / sc / "pt_bursts.json").read_text())
        ways = json.loads(stored.read_text()).get("way_choice") if measure_only and stored.exists() else None
        if not measure_only and any(len(w) > 1 for p in plans for w in p.get("ways", {}).values()):
            spec["_way_shares"], ways = way_shares(model, plans, [out / sc / f"seed{s}" for s in seeds],
                                                   summaries[sc]["summary"])
            print(f"{concept}: ways by total time {spec['_way_shares']}, rerun {sc}")
            rerun = True
        if rerun:
            summaries.update(run_windows([sc]))
        if ways:
            summaries[sc]["way_choice"] = ways
        if fixed:
            choice["at_first_run_share"] = fixed
        summaries[sc]["volksschule_crossing_choice"] = choice
    results_dir.mkdir(parents=True, exist_ok=True)
    for sc, summary in summaries.items():
        path = results_dir / f"{concept}{level}_{sc}.json"
        path.write_text(json.dumps(summary, indent=1, ensure_ascii=False) + "\n")
        print(path)
