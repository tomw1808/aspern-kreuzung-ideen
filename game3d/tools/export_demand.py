"""Vehicle/pedestrian demand, pupil pulses, controller config and SUMO reference export."""

import gzip
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from export_net import WIDE, flat, open_xml, r2, rel

if str(WIDE) not in sys.path:
    sys.path.insert(0, str(WIDE))

import sumolib  # noqa: E402

CHILD_TYPES = ("child", "child_police")
TEEN_TYPES = ("teen",)

LC_DEFAULTS = {"lcStrategic": 1.0, "lcCooperative": 1.0, "lcSpeedGain": 1.0, "lcKeepRight": 1.0,
               "lcLookaheadLeft": 2.0, "lcAssertive": 1.0}

NW_EDGE = "36504292#0"          # stop-line edge of the Nordwest approach to the main junction
MAIN_JUNCTION = "siegesplatz_junction"


def last_alt_routes(scenario_dir):
    assign = scenario_dir / "assign"
    iters = sorted(p for p in assign.iterdir() if p.is_dir() and p.name.isdigit())
    for it in reversed(iters):
        alts = sorted(it.glob("*.rou.alt.xml.gz"))
        if alts:
            return alts[0]
    raise FileNotFoundError(f"no route alternatives under {assign}")


def bike_route_edges(net_file, scenario_dir, seed):
    """Edges used by bicycle trips (scheduled routes and the seed's chosen routes)."""
    edges = set()
    bike_types = set()
    paths = [last_alt_routes(scenario_dir), scenario_dir / "fixed.rou.xml"]
    for path in paths:
        if not Path(path).exists():
            continue
        for el in open_xml(path).getroot():
            if el.tag == "vType" and el.get("vClass") == "bicycle":
                bike_types.add(el.get("id"))
            elif el.tag == "vehicle" and (el.get("type") in bike_types or el.get("type") == "bicycle"):
                for r in el.iter("route"):
                    edges.update(r.get("edges", "").split())
    vr = scenario_dir / f"seed{seed}" / "vehroutes.xml"
    if vr.exists():
        for v in ET.parse(vr).getroot().iter("vehicle"):
            if v.get("type") in bike_types or v.get("type") == "bicycle":
                for r in v.iter("route"):
                    edges.update(r.get("edges", "").split())
    return edges


# ---------------------------------------------------------------- pedestrians as agents

def person_tracks(fcd_path):
    """Per person from SUMO's FCD: type, first time, the sequence of edges walked (normal edges, walkingareas,
    crossings) with the first and last position seen on each, and the walking speeds.
    If SUMO teleports a pedestrian (> 15 m jump in one step), the track is split so no straight chord is drawn across the roadway."""
    tracks = {}
    active = {}
    t = 0.0
    for ev, el in ET.iterparse(gzip.open(fcd_path), events=("start", "end")):
        if ev == "start" and el.tag == "timestep":
            t = float(el.get("time"))
        elif ev == "end" and el.tag == "person":
            pid = el.get("id")
            e = el.get("edge")
            pos = float(el.get("pos"))
            xy = (float(el.get("x")), float(el.get("y")))
            key = active.get(pid, pid)
            tr = tracks.get(key)
            if tr is not None and tr["seq"][-1][0] != e and math.dist(xy, tr["xy"]) > 15.0:
                part = int(key.rsplit("#", 1)[1]) + 1 if "#" in key else 2
                key = f"{pid}#{part}"
                active[pid] = key
                tr = None
            if tr is None:
                tr = tracks[key] = {"type": el.get("type"), "t0": t, "seq": [], "speeds": [], "xy": xy}
            if not tr["seq"] or tr["seq"][-1][0] != e:
                tr["seq"].append([e, pos, pos])
            else:
                tr["seq"][-1][2] = pos
            tr["xy"] = xy
            sp = float(el.get("speed"))
            if sp > 0.2:
                tr["speeds"].append(sp)
            el.clear()
        elif ev == "end" and el.tag == "timestep":
            el.clear()
    return tracks


def polyline_len(pts):
    return sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def polyline_cut(pts, a, b):
    """part of a polyline between distances a <= b from its start"""
    out = []
    acc = 0.0
    for i in range(len(pts) - 1):
        p0, p1 = pts[i], pts[i + 1]
        L = math.dist(p0, p1)
        if L == 0:
            continue
        s0, s1 = acc, acc + L
        if s1 >= a and s0 <= b:
            fa = max(0.0, (a - s0) / L)
            fb = min(1.0, (b - s0) / L)
            q0 = (p0[0] + (p1[0] - p0[0]) * fa, p0[1] + (p1[1] - p0[1]) * fa)
            q1 = (p0[0] + (p1[0] - p0[0]) * fb, p0[1] + (p1[1] - p0[1]) * fb)
            if not out or math.dist(out[-1], q0) > 1e-6:
                out.append(q0)
            out.append(q1)
        acc = s1
    return out or [pts[0]]


def pedestrian_demand(net, run_dir, edge_index):
    """Pedestrians as agents: every person of the SUMO run with the path it walked (as a polyline), the crossings on
    it (gates where it may have to wait) and the walkingareas it passes, its type and free walking speed."""
    fcd = run_dir / "fcd.xml.gz"
    if not fcd.exists():
        return [], [], set()
    tracks = person_tracks(fcd)
    ped_lane = {}
    for e in net.getEdges(withInternal=True):
        for l in e.getLanes():
            if l.allows("pedestrian"):
                ped_lane.setdefault(e.getID(), l)
                break

    def centroid(poly):
        return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))

    paths, path_key, persons, used_edges = [], {}, [], set()
    for pid in sorted(tracks, key=lambda k: (tracks[k]["t0"], k)):
        tr = tracks[pid]
        seq = [x for x in tr["seq"] if x[0] in ped_lane]
        if not seq:
            continue
        key = tuple((x[0], round(x[1]) if i == 0 else None, round(x[2]) if i == len(seq) - 1 else None)
                    for i, x in enumerate(seq))
        if key not in path_key:
            items = []
            for i, (eid, p0, p1) in enumerate(seq):
                lane = ped_lane[eid]
                func = net.getEdge(eid).getFunction()
                shape = [tuple(q) for q in lane.getShape()]
                items.append({"id": eid, "func": func, "shape": shape, "p0": p0, "p1": p1, "len": lane.getLength(),
                              "first": i == 0, "last": i == len(seq) - 1})
            # orient lanes and crossings along the walk: their start lies towards the previous item
            for i, it in enumerate(items):
                if it["func"] == "walkingarea":
                    it["anchor"] = centroid(it["shape"])
            for i, it in enumerate(items):
                if it["func"] == "walkingarea":
                    continue
                sh = it["shape"]
                prev_pt = items[i - 1]["anchor"] if i > 0 and items[i - 1]["func"] == "walkingarea" else None
                next_pt = items[i + 1]["anchor"] if i + 1 < len(items) and items[i + 1]["func"] == "walkingarea" else None
                fwd = rev = 0.0
                if prev_pt:
                    fwd += math.dist(prev_pt, sh[0])
                    rev += math.dist(prev_pt, sh[-1])
                if next_pt:
                    fwd += math.dist(sh[-1], next_pt)
                    rev += math.dist(sh[0], next_pt)
                if not prev_pt and not next_pt:
                    forward = it["p1"] >= it["p0"]
                else:
                    forward = fwd <= rev
                geo = polyline_len(sh)
                scale = geo / it["len"] if it["len"] > 0 else 1.0
                if it["func"] == "" and (it["first"] or it["last"]):
                    # cut the first and last lane at the positions SUMO reports (lane coordinates)
                    a_pos = it["p0"] if it["first"] else (0.0 if forward else it["len"])
                    b_pos = it["p1"] if it["last"] else (it["len"] if forward else 0.0)
                    lo, hi = sorted((a_pos * scale, b_pos * scale))
                    part = polyline_cut(sh, lo, hi)
                    it["pts"] = part if forward else part[::-1]
                else:
                    it["pts"] = sh if forward else sh[::-1]
                it["dir"] = 1 if forward else -1
            pts, gates, was = [], [], []

            def add(points):
                for q in points:
                    if not pts or math.dist(pts[-1], q) > 0.05:
                        pts.append(q)

            def s_now():
                return polyline_len(pts)

            for i, it in enumerate(items):
                if it["func"] == "walkingarea":
                    s0 = s_now()
                    if i == 0 or i == len(items) - 1:
                        add([it["anchor"]])
                    # the straight connection to the next item is added with it
                    nxt = items[i + 1]["pts"][0] if i + 1 < len(items) and "pts" in items[i + 1] else None
                    if nxt:
                        add([nxt])
                    was.append({"s0": r2(s0), "s1": r2(s_now()), "wa": it["id"],
                                "pc": items[i - 1]["id"] if i > 0 and items[i - 1]["func"] == "crossing" else None,
                                "nc": items[i + 1]["id"] if i + 1 < len(items) and items[i + 1]["func"] == "crossing" else None})
                    continue
                if it["func"] == "crossing":
                    s0 = s_now() if pts else 0.0
                    add(it["pts"])
                    gates.append({"s": r2(s0), "c": it["id"], "len": r2(s_now() - s0), "dir": it["dir"]})
                else:
                    add(it["pts"])
                    if it["func"] == "":
                        used_edges.add(it["id"])
            if len(pts) < 2:
                continue
            path_key[key] = len(paths)
            paths.append({"pts": flat(pts), "gates": gates, "was": was})
        sp = sorted(tr["speeds"])
        v = sp[int(0.85 * (len(sp) - 1))] if sp else 1.2
        person = {"id": pid, "t": r2(tr["t0"]), "k": 1 if tr["type"] in CHILD_TYPES else 2 if tr["type"] in TEEN_TYPES else 0,
                  "v": r2(min(max(v, 0.5), 2.2)), "p": path_key[key]}
        m = re.match(r"pt_.+_(?:child|parent|teen)\.(\d+)\.\d+$", pid)
        if m:
            person["b"] = int(m.group(1))  # released by pupil pulse b (traci_run.py PtBursts)
        persons.append(person)
    return persons, paths, used_edges


def pupil_pulses(run_dir):
    """traci_run.py PtBursts pulses of the run (controllers.json): index, trigger (stop: dwell start, edge: the
    vehicle enters the stop edge, timetable), vehicle, stop edge and timetable time. The engine releases each
    group on its own vehicle's arrival."""
    cfg = run_dir / "controllers.json"
    if not cfg.exists():
        return []
    pulses = json.loads(cfg.read_text()).get("pt_bursts") or []
    return [{"k": k, "trigger": p["trigger"], "vehicle": p.get("vehicle"), "edge": p.get("edge"), "time": p["time"]}
            for k, p in enumerate(pulses)]


def pedestrian_edges(run_dir):
    """normal edges SUMO's pedestrians walk on (drawn as footpaths)"""
    fcd = run_dir / "fcd.xml.gz"
    if not fcd.exists():
        return set()
    out = set()
    for _, el in ET.iterparse(gzip.open(fcd), events=("end",)):
        if el.tag == "person":
            e = el.get("edge")
            if e and not e.startswith(":"):
                out.add(e)
        el.clear()
    return out


# ---------------------------------------------------------------- vehicle demand

def vtype_defaults(net_file, route_files, add_files, type_ids):
    """Ask SUMO itself for every vType's resolved parameters (defaults of its vClass included)."""
    import traci
    cmd = [sumolib.checkBinary("sumo"), "-n", str(net_file), "-r", ",".join(map(str, route_files)),
           "-a", ",".join(map(str, add_files)), "--begin", "0", "--end", "1", "--no-step-log",
           "--no-warnings", "--route-steps", "0", "--default.carfollowmodel", "Krauss", "--ignore-route-errors"]
    traci.start(cmd, label="game3d-export")
    try:
        out = {}
        for tid in type_ids:
            v = traci.vehicletype
            out[tid] = {"length": v.getLength(tid), "minGap": v.getMinGap(tid), "accel": v.getAccel(tid),
                        "decel": v.getDecel(tid), "emergencyDecel": v.getEmergencyDecel(tid), "tau": v.getTau(tid),
                        "sigma": v.getImperfection(tid), "maxSpeed": v.getMaxSpeed(tid),
                        "vClass": v.getVehicleClass(tid), "speedDev": v.getSpeedDeviation(tid),
                        "width": v.getWidth(tid)}
        return out
    finally:
        traci.close()


def export_demand(net_file, scenario_dir, seed, edge_index):
    alt = last_alt_routes(scenario_dir)
    fixed = scenario_dir / "fixed.rou.xml"
    seed_dir = scenario_dir / f"seed{seed}"
    chosen = {}
    vr = seed_dir / "vehroutes.xml"
    if vr.exists():
        for v in ET.parse(vr).getroot().iter("vehicle"):
            r = v.find("route")
            if r is None:
                r = v.find("routeDistribution/route[last()]")
            chosen[v.get("id")] = {"edges": r.get("edges").split() if r is not None else None,
                                   "sf": float(v.get("speedFactor", 1))}

    types = {}
    vehicles = []
    skipped = {"pedestrian": 0, "unknown_edges": 0}
    for path in (alt, fixed):
        root = open_xml(path).getroot()
        for el in root:
            if el.tag == "vType":
                attrs = dict(el.attrib)
                lc = {k: float(attrs.get(k, d)) for k, d in LC_DEFAULTS.items()}
                types[attrs["id"]] = {"xml": attrs, "lc": lc}
            elif el.tag == "vehicle":
                vid, tid = el.get("id"), el.get("type")
                vclass = types.get(tid, {}).get("xml", {}).get("vClass", "passenger")
                if vclass == "pedestrian":
                    skipped["pedestrian"] += 1
                    continue
                route_el = el.find("route")
                if route_el is None:
                    dist = el.find("routeDistribution")
                    rs = dist.findall("route")
                    last = int(dist.get("last", len(rs) - 1))
                    route_el = rs[last]
                edges_ = route_el.get("edges").split()
                sf = 1.0
                if vid in chosen:
                    if chosen[vid]["edges"]:
                        edges_ = chosen[vid]["edges"]
                    sf = chosen[vid]["sf"]
                if any(e not in edge_index for e in edges_):
                    skipped["unknown_edges"] += 1
                    continue
                stops = [{"busStop": s.get("busStop"), "dur": float(s.get("duration", 0))}
                         for s in el.findall("stop") if s.get("busStop")]
                vehicles.append({"id": vid, "t": float(el.get("depart")), "type": tid,
                                 "r": [edge_index[e] for e in edges_], "sf": round(sf, 4),
                                 "dl": el.get("departLane", "first"), "ds": el.get("departSpeed", "0"),
                                 "line": el.get("line"), "stops": stops or None,
                                 "chosen": vid in chosen})
    vehicles.sort(key=lambda v: (v["t"], v["id"]))
    used = sorted({v["type"] for v in vehicles})
    resolved = vtype_defaults(net_file, [alt, fixed],
                              [scenario_dir / "stops.add.xml", scenario_dir / "signals.add.xml"], used)
    vtypes = {tid: {**resolved[tid], **types[tid]["lc"],
                    "guiShape": types[tid]["xml"].get("guiShape", "")} for tid in used}
    return {"seed": seed, "routeSource": {"scheduled": rel(alt),
                                          "chosen": rel(vr) if vr.exists() else None},
            "skipped": skipped, "vTypes": vtypes, "vehicles": vehicles}


# ---------------------------------------------------------------- measurement setup and SUMO reference

def controllers_config(net, scenario_dir, seed):
    """The TraCI controllers of the measured runs (traci_run.py). merge_courtesy comes from the seed's
    controllers.json; the stop-departure and right-turn-queue constants mirror traci_run.py, active under
    the same condition (the SW arm keeps its through lane 85704885_2)."""
    lanes = {l.getID() for e in net.getEdges() for l in e.getLanes()}
    cfg_file = scenario_dir / f"seed{seed}" / "controllers.json"
    cfg = json.loads(cfg_file.read_text()) if cfg_file.exists() else {}
    stop_departure = [{"stop": "heldenplatz_8590", "target_lane": "-30154525#0_s_1",
                       "prefixes": ["93A_west.", "98A_west."], "change_from_stop": False}]
    right_turn = None
    if "85704885_2" in lanes:
        stop_departure.append({"stop": "heldenplatz_5702", "target_lane": "85704885_2",
                               "prefixes": ["92A_south."], "change_from_stop": True})
        right_turn = {"stop": "heldenplatz_5702", "kerb_lane": "85704885_1", "through_lane": "85704885_2",
                      "bus_prefix": "92A_south.", "bus_length": 18.0, "turn_edge": "4895013#1"}
    if cfg.get("bus_priority"):
        print("warning: bus_priority controller is not ported to the browser engine yet", file=sys.stderr)
    return {"merge_courtesy": cfg.get("merge_courtesy"), "stop_departure": stop_departure,
            "right_turn_queue": right_turn, "source": "sim/wide/traci_run.py"}


def concept_model(concept):
    """model.json with the concept's own changes (model_overrides), as wide.run_concept() uses it"""
    import wide
    import build as builder
    model, _ = wide.load_model()
    spec, _ = builder.merged_spec(concept)
    return wide.overlay(model, spec.get("model_overrides", {})), spec


def export_measure(net, concept, scenario, edge_index, scenario_dir, seed):
    import wide
    model, spec = concept_model(concept)
    s = wide.SCENARIOS[scenario]
    begin = wide.sec(s["begin"])
    m0, m1 = (wide.sec(t) - begin for t in s["measure"])
    end = wide.sec(s["end_demand"]) - begin + wide.CLEARANCE
    chains = {}
    for name, a in model["approaches"].items():
        chains[name] = [[e, r2(off), r2(net.getEdge(e).getLength())]
                        for e, off in wide.approach_chain(net, a["stop_edge"])]
    return {"concept": concept, "scenario": scenario, "beginClock": begin, "end": end,
            "window": [m0, m1], "step": wide.STEP, "timeToTeleport": 300,
            "ignoreJunctionBlocker": model.get("junction_blocker_ASSUMED", {}).get("ignore_after_s"),
            "mainJunction": model["box_junction"],
            "mainApproaches": model["main_junction_approaches"],
            "queueChains": chains, "queueSpeed": 2.0, "queueGap": 15.0,
            "motorTypes": "car*, truck", "transitTypes": ["bus", "bus18", "tram"],
            "controllers": controllers_config(net, scenario_dir, seed)}


def nw_bike_block_seconds(fcd_path, motor_window):
    """Seconds that motor trips of the window stand on the Nordwest stop-line edge while a bicycle stands inside
    the main junction (summed over trips). CHECK.md subtracts them to show the Nordwest delay without the
    cyclists that SUMO lets wait inside the junction."""
    if not fcd_path.exists():
        return None
    total = 0.0
    dt = None
    last_t = None
    standing_nw = 0
    bike_inside = False
    for ev, el in ET.iterparse(gzip.open(fcd_path), events=("start", "end")):
        if ev == "start" and el.tag == "timestep":
            t = float(el.get("time"))
            if last_t is not None and dt is None:
                dt = t - last_t
            last_t = t
            standing_nw = 0
            bike_inside = False
        elif ev == "end" and el.tag == "vehicle":
            lane = el.get("lane", "")
            if float(el.get("speed")) < 0.1:
                if lane.startswith(f":{MAIN_JUNCTION}_") and el.get("type", "") == "bicycle":
                    bike_inside = True
                elif lane.rsplit("_", 1)[0] == NW_EDGE and el.get("id") in motor_window:
                    standing_nw += 1
            el.clear()
        elif ev == "end" and el.tag == "timestep":
            if bike_inside:
                total += standing_nw * (dt or 0.5)
            el.clear()
    return round(total, 1)


def export_reference(net, concept, scenario, scenario_dir, seed, measure_cfg):
    import wide
    run = scenario_dir / f"seed{seed}"
    if not (run / "tripinfo.xml").exists():
        return None
    model, spec = concept_model(concept)
    traffic = wide.measure(net, model, spec, scenario_dir, run, scenario)["traffic"]
    # whole-run totals from tripinfo (motor traffic = car* and truck, as in measure())
    trips = ET.parse(run / "tripinfo.xml").getroot()
    durations = []
    for t in trips.iter("tripinfo"):
        vt = t.get("vType", "")
        if (vt.startswith("car") or vt == "truck") and float(t.get("arrival")) >= 0:
            durations.append(float(t.get("duration")))
    stats = ET.parse(run / "stats.xml").getroot()
    tele = stats.find("teleports")
    window = (600.0, 3600.0)
    motor_window = {t.get("id") for t in trips.iter("tripinfo")
                    if (t.get("vType", "").startswith("car") or t.get("vType") == "truck")
                    and window[0] <= float(t.get("depart")) < window[1]}
    bike_block = nw_bike_block_seconds(run / "fcd.xml.gz", motor_window)
    return {"seed": seed, "source": rel(run),
            "arrivals_total": len(durations),
            "mean_travel_time_s": round(sum(durations) / len(durations), 1) if durations else None,
            "teleports": {k: int(v) for k, v in tele.attrib.items()},
            "nw_bike_block_s": bike_block,
            "traffic": {k: traffic[k] for k in ("car_trips_in_window", "arrived", "arrivals_in_window",
                                                "unfinished", "mean_delay_s", "approach_delay",
                                                "max_queue_m", "trips_through_main_junction")}}
