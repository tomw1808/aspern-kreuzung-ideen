"""People and public transport: pedestrians, cyclists, buses and trams as fixed routes with their stops."""

from collections import defaultdict
import json
import random
import xml.etree.ElementTree as ET

from common import SCENARIOS, base, sec


def open_ways(net, stop, shares):
    """{kind: [way]} of a stop's pupils who can choose (way_choice_ASSUMED): the ways whose crossing exists, with
    their shares (equal before the first run has measured the waits). Parents go with the children."""
    out = {}
    for kind, ways in stop.get("ways", {}).items():
        there = {n: w for n, w in ways.items() if (not w.get("needs") or net.hasEdge(w["needs"]))
                 and not (w.get("without") and net.hasEdge(w["without"]))}
        share = shares.get(kind) or {n: 1 / len(there) for n in there}
        out[kind] = [{"name": n, "spawn": w.get("spawn", stop["spawn"]), "via": w.get("via"),
                      "share": round(share[n], 4)} for n, w in there.items()]
    return out


def pt_burst_plan(net, model, plan, routes, begin, sample, shares=()):
    """Thomas note 27: public-transport pupils released in bursts when a bus or tram arrives at its stop
    (traci_run.py PtBursts). One group per arrival; a stop's share of the pupils is spread over its arrivals,
    weighted by the school or Gymnasium profile at the arrival time and by the line's relative load."""
    cfg, shares = model["pt_bursts_ASSUMED"], dict(shares)
    win0, win1 = (sec(t) - begin for t in plan["window"])
    vs = plan["volksschule_children"] * plan["volksschule_pt_share"]
    parents = plan["parents"] * plan["volksschule_pt_share"]
    gym = plan["gymnasium_students"] * plan["gymnasium_pass_share"]

    def weight(profile, t):
        for a, b, w in profile:
            if sec(a) - begin <= t < sec(b) - begin:
                return w / (sec(b) - sec(a))
        return 0.0

    vehicles = defaultdict(list)
    for v in routes.iter("vehicle"):
        vehicles[v.get("id").rsplit(".", 1)[0]].append(v)
    pulses = []
    for stop, sc in cfg["stops"].items():
        arrivals = []
        for line, lc in sc["lines"].items():
            sim = []
            for v in vehicles.get(line, []):
                edges = v.find("route").get("edges").split()
                if lc["edge"] not in edges:
                    continue
                travel = sum(net.getEdge(e).getLength() / net.getEdge(e).getSpeed()
                             for e in edges[:edges.index(lc["edge"])])
                sim.append((float(v.get("depart")) + travel * 1.3, v.get("id")))
            teen = lc.get("gymnasium_line_weight", lc["line_weight"])
            h = lc["headway_s"]  # timetable pulses before and after the simulated vehicles
            first, last = (min(t for t, _ in sim), max(t for t, _ in sim)) if sim else (win0 - 1, win0 - h)
            for t, vid in sim:
                arrivals.append({"line": line, "vehicle": vid, "trigger": lc["trigger"], "edge": lc["edge"],
                                 "expected": round(t, 1), "line_weight": lc["line_weight"], "teen_weight": teen})
            t = first - h
            while t >= win0:
                arrivals.append({"line": line, "trigger": "timetable", "expected": round(t, 1),
                                 "line_weight": lc["line_weight"], "teen_weight": teen})
                t -= h
            t = last + h if sim else win0 + h / 2
            while t < win1:
                arrivals.append({"line": line, "trigger": "timetable", "expected": round(t, 1),
                                 "line_weight": lc["line_weight"], "teen_weight": teen})
                t += h
        arrivals.sort(key=lambda a: a["expected"])
        for kind, total, profile in (("child", vs * sc["volksschule_share"], plan["school_profile"]),
                                     ("parent", parents * sc["volksschule_share"], plan["school_profile"]),
                                     ("teen", gym * sc["gymnasium_share"], plan["gymnasium_profile"])):
            weights = [a["teen_weight" if kind == "teen" else "line_weight"] * weight(profile, a["expected"]) for a in arrivals]
            norm = sum(weights)
            acc = done = 0
            for a, w in zip(arrivals, weights):
                acc += total * w / norm if norm else 0
                a[kind] = round(acc) - done
                done += a[kind]
        dest = {"child": plan["volksschule_destination"], "parent": plan["volksschule_destination"],
                "teen": plan["gymnasium_destination"]}
        ways = open_ways(net, sc, shares.get(stop, {}))
        for a in arrivals:
            if a["child"] + a["parent"] + a["teen"]:
                pulses.append({"stop": stop, "spawn": sc["spawn"], "time": max(a["expected"], 0.0)
                               if a["expected"] >= 0 else round(sample([["07:00", "07:10", 1]]), 1),
                               **a, "destinations": dest, **({"ways": ways} if ways else {})})
    pulses.sort(key=lambda p: p["time"])
    return pulses


def fixed_routes(net, model, base_model, rows, spec, scenario, folder):
    """Buses, tram 25, bicycles and pedestrians (not assigned)."""
    s = SCENARIOS[scenario]
    begin = sec(s["begin"])
    w0, w1 = (sec(t) for t in s["base_window"])
    duration = w1 - w0
    offset = w0 - begin
    root = ET.Element("routes")
    ET.SubElement(root, "vType", id="bus", vClass="bus", length="12", speedFactor="1")
    # ASSUMED articulated bus acceleration and service braking (m/s²).
    ET.SubElement(root, "vType", id="bus18", vClass="bus", length="18", speedFactor="1",
                  accel="1.0", decel="3.5")
    ET.SubElement(root, "vType", id="tram", vClass="tram", length="35", speedFactor="1", maxSpeed="13.9")
    ET.SubElement(root, "vType", id="bicycle", vClass="bicycle", speedFactor="normc(1,0.1,0.7,1.3)")
    ET.SubElement(root, "vType", id="pedestrian", vClass="pedestrian")
    ET.SubElement(root, "vType", id="child", vClass="pedestrian", maxSpeed="1.15")
    police = model["police_zebra_ASSUMED"]
    ET.SubElement(root, "vType", id="child_police", vClass="pedestrian", maxSpeed=str(police["walk_speed_ms"]))
    entries = []
    zones = model["zones"]
    movements = dict(base_model["movements"])
    # Thomas note 26: interim pedestrian demand over 07:00-08:10 (model.json pedestrian_demand_ASSUMED).
    plan = model.get("pedestrian_demand_ASSUMED")
    plan = plan if plan and plan.get("scenario") == scenario else None
    prng = random.Random(f"3876:{scenario}:note26")
    groups = []  # (source, t0, size, departPos, walk attrib) of child groups, for the parents
    if plan:
        ET.SubElement(root, "vType", id="parent", vClass="pedestrian", maxSpeed=str(plan["parent_walk_speed_ms"]))
        ET.SubElement(root, "vType", id="teen", vClass="pedestrian", maxSpeed=str(plan["gymnasium_walk_speed_ms"]))
        win0, win1 = (sec(t) - begin for t in plan["window"])
        home = plan["volksschule_children"] * (1 - plan["volksschule_pt_share"])
        home_main = round(home * spec.get("_pedestrian_main_junction_share", plan["volksschule_main_junction_share"]))
        home_side = round((home - home_main) * plan["southern_side_zebra_share"])
        home_police = round(home) - home_main - home_side

        def start(t):
            """Departures before the model starts are placed in its first 2 minutes (start loaded)."""
            return t if t >= 0 else prng.uniform(0, 120)

        def sample(profile):
            bins = [(sec(a) - begin, sec(b) - begin, w) for a, b, w in profile]
            r, acc = prng.random() * sum(w for *_, w in bins), 0.0
            for a, b, w in bins:
                acc += w
                if r <= acc:
                    return start(prng.uniform(a, b))
            return start(prng.uniform(bins[-1][0], bins[-1][1]))

        base_main = sum(int(r["count"]) for (win, mv), r in rows.items() if win == scenario and mv in movements
                        and movements[mv]["mode"] in ("child", "child_police")
                        and mv not in model.get("base_movements_replaced", []))
        main_factor = home_main / base_main if base_main else 0
        side_base = sum(z["children"] for k, z in model["side_zebras_ASSUMED"].items() if not k.startswith("_"))
        side_factor = home_side / side_base
    for (window, movement), row in rows.items():
        if window != scenario or movement not in movements or movement in model.get("base_movements_replaced", []):
            continue
        mspec = movements[movement]
        mode = mspec["mode"]
        gen_mode = "child" if mode == "child_police" else mode
        # base.SEED keeps the fixed (non-assigned) demand identical across the five SUMO seeds, as before
        # sim/run.py gained its seed argument.
        times = base.departures(row, gen_mode, base.minute(s["base_window"][0]), duration, scenario, movement,
                                base.SEED)
        if mode == "car" or not times:
            continue
        if mode == "bus":
            o, d = model["bus_lines"][movement]
            anchors = [zones[o]["src"][0], *mspec["edges"], zones[d]["snk"][0]]
            path = base.vehicle_path(net, anchors, "bus")
            for i, t in enumerate(times):
                v = ET.Element("vehicle", id=f"{movement}.{i}", type="bus18" if mspec["line"] == "92A" else "bus",
                               depart=f"{t + offset:.2f}",
                               line=mspec["line"], departLane="best")
                ET.SubElement(v, "route", edges=" ".join(path))
                dwell = spec.get("behaviour", {}).get("bus_dwell_s", {}).get(scenario, {})
                extra = [k for k, x in model.get("extra_bus_stops", {}).items()
                         if not k.startswith("_") and movement in x["movements"]]
                for stop in extra:
                    default = model["extra_bus_stops"][stop]["dwell_s_ASSUMED"].get(scenario, 15)
                    ET.SubElement(v, "stop", busStop=stop, duration=str(dwell.get(stop, default)))
                for stop in mspec.get("stops", []):
                    ET.SubElement(v, "stop", busStop=stop, duration=str(dwell.get(stop, 15)))
                entries.append((t + offset, v))
        elif mode == "bicycle":
            on_foot = model.get("cycle_path_end_ASSUMED", {}).get(movement)  # Thomas note 35
            path = base.vehicle_path(net, on_foot["ride"] if on_foot else mspec["edges"], "bicycle")
            for i, t in enumerate(times):
                v = ET.Element("vehicle", id=f"{movement}.{i}", type="bicycle", depart=f"{t + offset:.2f}")
                ET.SubElement(v, "route", edges=" ".join(path))
                entries.append((t + offset, v))
                if on_foot:
                    at = t + offset + sum(net.getEdge(e).getLength() for e in path) / on_foot["ride_speed_ms"]
                    p = ET.Element("person", id=f"{movement}_push.{i}", type="pedestrian", depart=f"{at:.2f}",
                                   departPos=str(net.getEdge(on_foot["walk_from"]).getLength() - 1))
                    ET.SubElement(p, "walk", {"from": on_foot["walk_from"], "to": on_foot["walk_to"]})
                    entries.append((at, p))
        else:
            walk = {"arrivalPos": str(mspec.get("arrival_pos_m", 1))}
            if "walk" in mspec:
                gone = model.get("cycle_path_end_ASSUMED", {}).get("gone_from_walks", [])
                walk["edges"] = " ".join(e for e in mspec["walk"] if e not in gone)
            else:
                walk.update({"from": mspec["edges"][0], "to": mspec["edges"][-1]})
            if plan and mode == "pedestrian":
                n = round(int(row["count"]) * (win1 - win0) / duration)
                times = sorted(start(prng.uniform(win0, win1)) - offset for _ in range(n))
            elif plan:
                n, g = round(int(row["count"]) * main_factor), int(row["group_size"] or "1")
                times = []
                for first in range(0, n, g):
                    t0 = sample(plan["school_profile"])
                    size = min(g, n - first)
                    groups.append(("main", t0, size, str(mspec.get("depart_pos_m", 1)), walk))
                    times.extend(t0 + k - offset for k in range(size))
            for i, t in enumerate(times):
                p = ET.Element("person", id=f"{movement}.{i}", type=mode, depart=f"{t + offset:.2f}",
                               departPos=str(mspec.get("depart_pos_m", 1)))
                ET.SubElement(p, "walk", walk)
                entries.append((t + offset, p))
    rng = random.Random(f"3876:{scenario}:extra-peds")
    for name, extra in model["extra_pedestrians_ASSUMED"].get(scenario, {}).items():
        g = extra["group_size"]
        for first in range(0, extra["count"], g):
            t0 = offset + rng.betavariate(3, 2) * (duration - g) if extra["child"] else offset + rng.random() * duration
            if plan:
                t0 = sample(plan["school_profile"]) if extra["child"] else start(prng.uniform(win0, win1))
            for k in range(min(g, extra["count"] - first)):
                p = ET.Element("person", id=f"{name}.{first + k}", type="child" if extra["child"] else "pedestrian",
                               depart=f"{t0 + k:.2f}")
                ET.SubElement(p, "walk", attrib={"from": extra["from"], "to": extra["to"]})
                entries.append((t0 + k, p))
    if scenario == "school_rush":
        pz = police
        t_start, t_end, t_peak = (sec(pz[k]) - begin for k in ("start", "end", "peak"))
        g = pz["group_size"]
        children = pz["children"]
        if plan:
            children = home_police
        counted = spec.get("_police_children", [])  # site count (officer.py): (start, end, children), else empty
        batches = []  # (first id, start, children)
        for first in range(0, children, g):
            t0 = rng.triangular(t_start, t_end - g, t_peak)
            if plan:
                t0 = sample(plan["school_profile"])
            if not counted or not counted[0][0] - begin <= t0 < counted[-1][1] - begin:
                batches.append((first, t0, min(g, children - first)))
        crng, first = random.Random("3876:police_count"), children
        for a, b, n in counted:
            for k in range(0, n, g):
                batches.append((first, crng.uniform(a, b) - begin, min(g, n - k)))
                first += min(g, n - k)
        for first, t0, size in batches:
            if plan:
                groups.append(("police", t0, size, str(pz["walk_from"][1]),
                               {"from": pz["walk_from"][0], "to": pz["walk_to"][0], "arrivalPos": str(pz["walk_to"][1])}))
            for k in range(size):
                p = ET.Element("person", id=f"police_zebra_child.{first + k}", type="child_police",
                               depart=f"{t0 + k:.2f}", departPos=str(pz["walk_from"][1]))
                ET.SubElement(p, "walk", attrib={"from": pz["walk_from"][0], "to": pz["walk_to"][0],
                                                 "arrivalPos": str(pz["walk_to"][1])})
                entries.append((t0 + k, p))
    if scenario == "school_rush":
        for name, sz in model["side_zebras_ASSUMED"].items():
            if name.startswith("_"):
                continue
            t_start, t_end, t_peak = (sec(sz[k]) - begin for k in ("start", "end", "peak"))
            g = sz["group_size"]
            children = round(sz["children"] * side_factor) if plan else sz["children"]
            for first in range(0, children, g):
                t0 = rng.triangular(t_start, t_end - g, t_peak)
                walk = sz["walks"][(first // g) % len(sz["walks"])]
                if plan:
                    t0 = sample(plan["school_profile"])
                    groups.append(("side", t0, min(g, children - first), str(walk[1]),
                                   {"from": walk[0], "to": walk[2], "arrivalPos": str(walk[3])}))
                for k in range(min(g, children - first)):
                    p = ET.Element("person", id=f"{name}_child.{first + k}", type="child",
                                   depart=f"{t0 + k:.2f}", departPos=str(walk[1]))
                    ET.SubElement(p, "walk", attrib={"from": walk[0], "to": walk[2], "arrivalPos": str(walk[3])})
                    entries.append((t0 + k, p))
    if plan:
        # Parents walk with child groups, one per group drawn in proportion to the groups' children.
        weights = [group[2] for group in groups]
        for i in range(round(plan["parents"] * (1 - plan["volksschule_pt_share"])) if groups else 0):
            src, t0, size, pos, walk = prng.choices(groups, weights=weights)[0]
            p = ET.Element("person", id=f"parent_{src}.{i}", type="parent", depart=f"{t0 + size:.2f}", departPos=pos)
            ET.SubElement(p, "walk", walk)
            entries.append((t0 + size, p))
    tram = model["tram"]
    path = base.vehicle_path(net, [tram["route_from"], *tram["via"], tram["route_to"]], "bus") \
        if False else tram_path(net, tram)
    headway = tram["headway_s_ASSUMED"][scenario]
    end = sec(s["end_demand"]) - begin
    t, i = 30.0, 0
    while t < end:
        v = ET.Element("vehicle", id=f"tram25.{i}", type="tram", depart=f"{t:.2f}", line="25")
        ET.SubElement(v, "route", edges=" ".join(path))
        entries.append((t, v))
        t += headway
        i += 1
    for _, element in sorted(entries, key=lambda e: e[0]):
        root.append(element)
    base.write_xml(root, folder / "fixed.rou.xml")
    bursts = folder / "pt_bursts.json"
    if plan:
        bursts.write_text(json.dumps(pt_burst_plan(net, model, plan, root, begin, sample,
                                                spec.get("_way_shares", {})), indent=1))
    elif bursts.exists():
        bursts.unlink()
    stops = ET.Element("additional")
    extra = {k: {a: x[a] for a in ("name", "lane", "startPos", "endPos")}
             for k, x in model.get("extra_bus_stops", {}).items() if not k.startswith("_")}
    for stop_id, attrs in {**base_model["bus_stops"], **extra}.items():
        attrs = fit_stop(net, {**attrs, **spec.get("bus_stops", {}).get(stop_id, {})})
        ET.SubElement(stops, "busStop", id=stop_id, **attrs)
    base.write_xml(stops, folder / "stops.add.xml")


def fit_stop(net, attrs):
    """A stop that would run past its lane's end (a concept with a shorter edge) is moved back so that it
    ends 0.6 m before the lane end, keeping its length."""
    length = net.getLane(attrs["lane"]).getLength()
    start, end = float(attrs["startPos"]), float(attrs["endPos"])
    if end > length - 0.6:
        shift = end - (length - 0.6)
        attrs = {**attrs, "startPos": f"{start - shift:.1f}", "endPos": f"{end - shift:.1f}"}
    return attrs


def tram_path(net, tram):
    path = [net.getEdge(tram["route_from"])]
    for anchor in [*tram["via"], tram["route_to"]]:
        leg, _ = net.getShortestPath(path[-1], net.getEdge(anchor), vClass="tram")
        if leg is None:
            raise ValueError(f"No tram path to {anchor}")
        path.extend(leg[1:])
    return [e.getID() for e in path]


# ---------------------------------------------------------------- assignment and runs

# cars of the whole run per way between two edges: shows drivers who pass a lane the layout means for them
WAYS = {"siegesplatz_to_north_west": ("449054471#0", "-36504292#0")}


def base_stop_5702():
    return json.loads((base.SIM / "model.json").read_text())["bus_stops"]["heldenplatz_5702"]
