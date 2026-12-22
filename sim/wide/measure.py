"""Results: the measurement of one run (measure) and the summary over seeds (aggregate)."""

from collections import Counter
from collections import defaultdict
import gzip
import json
import math
import re
import statistics
import xml.etree.ElementTree as ET

from common import SCENARIOS, STEP, mean, sec
from people import WAYS, base_stop_5702, fit_stop
from signals import approach_chain, car_cycle, crossing_foes
from watchers import ChildSafety, SwCrossingWatch
import build as builder
import officer


def measure(net, model, spec, folder, run, scenario):
    s = SCENARIOS[scenario]
    begin = sec(s["begin"])
    m0, m1 = (sec(t) - begin for t in s["measure"])
    duration = m1 - m0
    # --- static
    boxes = model.get("box_junctions", [model["box_junction"]])  # a roundabout consists of several nodes
    foes, crossing_lengths = crossing_foes(net, boxes[0])
    nodes = {n.getID() for n in net.getNodes()}
    more = [n for n in model.get("counted_crossing_nodes", []) if n in nodes]  # further crossings people use
    for zebra in [*boxes[1:], *model["zebra_junctions"], *more]:
        zfoes, zebra_lengths = crossing_foes(net, zebra)
        foes.update(zfoes)
        crossing_lengths.update(zebra_lengths)
    own_line = {}
    for name, own_nodes in model.get("own_line_crossing_nodes", {}).items():  # counted, but not part of the totals
        for node in [n for n in own_nodes if n in nodes]:
            zfoes, zebra_lengths = crossing_foes(net, node)
            over_cars = {c for c in zebra_lengths if any(l.allows("passenger") for e in net.getEdge(c).getCrossingEdges()
                                                         for l in e.getLanes())}
            for lane, cs in zfoes.items():
                foes.setdefault(lane, type(cs)()).update(set(cs) & over_cars)
            crossing_lengths.update({c: zebra_lengths[c] for c in sorted(over_cars)})  # sorted: same file every time
            own_line.update(dict.fromkeys(sorted(over_cars), name))
    chains = {}
    for name, a in model["approaches"].items():
        stop = net.getEdge(a["stop_edge"])
        chains[name] = {eid: (off, net.getEdge(eid).getLength()) for eid, off in approach_chain(net, a["stop_edge"])}
    frontage = {}
    for direction, det in model["frontage"].items():
        for lane in net.getEdge(det["edge"]).getLanes():
            if lane.allows("passenger"):
                frontage[lane.getID()] = (direction, det["position_m"])
    merge_lanes = {e: True for e in model["merge_edges"]}
    # --- trips
    trips = ET.parse(run / "tripinfo.xml").getroot()
    info = {t.get("id"): t.attrib for t in trips.findall("tripinfo")}
    routes = {}
    for v in ET.parse(run / "vehroutes.xml").getroot().iter("vehicle"):
        r = v.find("route")
        if r is None:
            r = v.find("routeDistribution/route[last()]")
        routes[v.get("id")] = (r.get("edges") if r is not None else "").split()
    # motor traffic = cars and trucks (assigned demand); buses and trams are counted as transit
    cars = {k: v for k, v in info.items() if v.get("vType", "").startswith("car") or v.get("vType") == "truck"}
    in_window = {k: v for k, v in cars.items() if m0 <= float(v["depart"]) < m1}
    # cars scheduled in the window but never inserted are missing from tripinfo when unfinished? they
    # are written with write-unfinished; arrival = -1 marks unfinished.
    arrived = [v for v in in_window.values() if float(v["arrival"]) >= 0]
    unfinished = [v for v in in_window.values() if float(v["arrival"]) < 0]
    arrivals_in_window = sum(1 for v in cars.values() if m0 <= float(v["arrival"]) < m1)
    timeloss = [float(v["timeLoss"]) + float(v.get("departDelay", 0)) for v in arrived]
    approach_delay = {}
    jappr = model["main_junction_approaches"]
    through_junction = 0
    for name, edge in jappr.items():
        group = [float(v["timeLoss"]) + float(v.get("departDelay", 0)) for k, v in in_window.items()
                 if float(v["arrival"]) >= 0 and edge in routes.get(k, [])]
        approach_delay[name] = {"trips": len(group), "mean_delay_s": mean(group)}
        through_junction += len(group)
    buses = defaultdict(list)
    for k, v in info.items():
        if v.get("vType") in ("bus", "bus18", "tram") and m0 <= float(v["depart"]) < m1 and float(v["arrival"]) >= 0:
            line = "25" if k.startswith("tram25") else k.split("_")[0]
            buses[line].append(float(v["duration"]))
    # --- edge flows for bypass and noise (vehroutes with exit times)
    street_flow = Counter()
    vkt_residential = 0.0
    edge_types = {e.getID(): (e.getName(), e.getType(), e.getLength()) for e in net.getEdges()}
    noise_counts = Counter()
    for k, r in routes.items():
        if not k.split(".")[0] or k not in cars or not (m0 <= float(cars[k]["depart"]) < m1):
            continue
        seen = set()
        for e in r:
            name, etype, length = edge_types.get(e, ("", "", 0))
            if name in model["bypass_streets"] and name not in seen:
                street_flow[name] += 1
                seen.add(name)
            if etype in ("highway.residential", "highway.living_street"):
                vkt_residential += length / 1000
            if e in model["noise_edges"]:
                noise_counts[e] += 1
    # --- lane changes (forced merges on the SW arm southbound)
    merges = 0
    merge_bins = Counter()
    arm_offset = {}
    acc = 0.0
    for e in model["merge_edges"]:
        arm_offset[e] = acc
        acc += net.getEdge(e).getLength()
    for lc in ET.parse(run / "lanechanges.xml").getroot().iter("change"):
        t = float(lc.get("time"))
        if not m0 <= t < m1:
            continue
        frm, to = lc.get("from"), lc.get("to")
        edge = frm.rsplit("_", 1)[0]
        if edge in merge_lanes and frm.endswith("_1") and to.endswith("_2"):
            where = arm_offset[edge] + float(lc.get("pos"))
            merge_bins[f"{int(where // 20) * 20:03d}-{int(where // 20) * 20 + 20:03d}m"] += 1
            if float(lc.get("speed")) < 5.0:
                merges += 1
    # --- trajectories
    speeds = defaultdict(list)
    passed, prev = set(), {}
    box_stop_s = 0.0
    box_stop_with_people_s = 0.0
    exposure = Counter()
    entered = {}
    queue_samples = defaultdict(dict)
    max_queue = Counter()
    ped_on = defaultdict(set)
    curb_waits = defaultdict(list)
    crossing_waits = defaultdict(list)
    child_waits = defaultdict(list)
    prev_cross = {}
    crossing_ends = {}
    for e in net.getEdges(withInternal=True):
        if e.getFunction() == "crossing" and e.getID() in crossing_lengths:
            sh = e.getLanes()[0].getShape()
            crossing_ends[e.getID()] = (sh[0], sh[-1])
    every = s["queue_every_s"]
    check = model["blocking_check"]
    plan = spec["signals"][check.get("signal", "siegesplatz_junction")]
    phases = plan["programs"].get(scenario, plan["programs"]["0"])
    cycle = sum(ph["dur"] for ph in phases)
    green_windows, t_acc = [], 0
    for ph in phases:
        if check["crossing_group"] in ph.get("G", []):
            green_windows.append((t_acc, t_acc + ph["dur"]))
        t_acc += ph["dur"]
    box_prefixes = tuple(f":{j}_" for j in boxes)
    block_lanes = set()
    for edge in net.getEdges():
        for conn in edge.getOutgoing().get(net.getEdge(check["into_edge"]), []):
            via = conn.getViaLaneID()
            if via:
                block_lanes.add(via.rsplit("_", 1)[0])
    block_cross = set(check["crossings"])
    green_slots = {}
    blocked_veh_s = 0.0
    blocked_by_dir = Counter()
    green_dirs = defaultdict(set)
    box_spill_s = 0.0
    kids_blocked = set()
    zebra_wait = {c: 0.0 for c in model["zebra_turner_wait"]}
    zebra_lanes = {lane: c for c, lanes in model["zebra_turner_wait"].items() for lane in lanes}
    lane_len = {lane: net.getLane(lane).getLength() for lane in zebra_lanes}
    stop_lane, stop_end = model["bus_stop_check"]["lane"], model["bus_stop_check"]["end_pos"]
    stop_spec = {**base_stop_5702(), **spec.get("bus_stops", {}).get("heldenplatz_5702", {})}
    if stop_spec.get("lane") == stop_lane:
        stop_end = float(fit_stop(net, stop_spec)["endPos"])
    watch = SwCrossingWatch(net, model)
    for lane, cs in foes.items():  # a car drives up to 7 m per step: it would jump over a crossing on so short a lane
        if net.getLane(lane).allows("passenger") and net.getLane(lane).getLength() < 1 and set(cs) & set(crossing_lengths):
            raise ValueError(f"{lane} is only {net.getLane(lane).getLength():.1f} m long: cars would pass "
                             f"{sorted(cs)} uncounted. Give the junction a shape as deep as the crossing is wide.")
    child_safety = ChildSafety(net, run, foes, crossing_lengths, m0, m1, begin, own_line)
    sw_link = (child_safety.crossing_link.get(check["crossings"][0])
               if check["crossings"][0] in child_safety.crossing_link and child_safety.timeline.changes else None)
    sw_onset = None
    police_red = []
    officer_plan = spec.get("signals", {}).get("police_zebra", {})
    if officer_plan.get("is_light"):  # a real light in the officer's place: no officer stops to report
        officer_plan = {}
    pz_prog = officer_plan.get("programs", {}).get(scenario)
    if pz_prog:
        t_acc = 0.0  # simulation time starts at 0 = scenario begin
        for ph in pz_prog:
            if ph.get("G") == ["P"] and not ph.get("g"):
                police_red.append((t_acc, t_acc + ph["dur"]))
            t_acc += ph["dur"]
    demand_stops = None
    if scenario == "school_rush" and spec.get("officer", {}).get("mode") == "on_demand":
        # the stops as they happened: cars red, people green
        rows = json.loads((run / "tls_states.json").read_text())["states"][officer.TLS]
        index = child_safety.crossing_link[":police_zebra_c0"][1]
        groups = builder.link_groups(net, officer.TLS, spec["signals"][officer.TLS]["groups"])
        cars = [i for i, g in enumerate(groups) if g == "V"]
        stopped = lambda st: st[index] == "G" and all(st[i] == "r" for i in cars)  # noqa: E731
        police_red = [(t0, t1) for (t0, st), (t1, _) in zip(rows, rows[1:]) if stopped(st)]
        demand_stops = [b - a for a, b in police_red]
    double_block_s = 0.0
    stops_with_bus = set()
    police_stops = None
    pz = pz_prog
    if pz:
        stops = [ph["dur"] for ph in pz if ph.get("G") == ["P"] and not ph.get("g")]
        stops = stops if demand_stops is None else demand_stops or [0]
        police_stops = {"stops": len(stops), "per_15_min": round(len(stops) / (1800 / 900), 1),
                        "stop_s_min": min(stops), "stop_s_max": max(stops),
                        "window": "07:35-08:05" if "officer" not in spec else "officer.stops_per_5_min"}
    longest_red = {}
    for tls_id, plan in spec.get("signals", {}).items():
        phases = plan["programs"].get(scenario, plan["programs"]["0"])
        for group, entries in plan["groups"].items():
            crossings = [e for e in entries if e.startswith(":")]
            if not crossings:
                continue
            green = [any(group in ph.get(k, []) for k in ("G", "g")) for ph in phases]
            durations = [ph["dur"] for ph in phases]
            best = run_ = 0
            for is_green, dur in list(zip(green, durations)) * 2:
                run_ = 0 if is_green else run_ + dur
                best = max(best, run_)
            for crossing in crossings:
                longest_red[crossing] = min(best, sum(durations))
    # model check: a vehicle standing still longer than 120 s, or behind a signal longer than one cycle of
    # that signal + 10 s (a car that arrives early in a long red is slow, not stuck; the design rows show it)
    node_cycle, car_links = {}, {}
    for tl in net.getTrafficLights():
        car_links[tl.getID()] = {i for in_lane, _, i in tl.getConnections() if in_lane.allows("passenger")}
        phases_tl = child_safety.logics.get(tl.getID())
        cycle_tl = car_cycle(phases_tl, car_links[tl.getID()]) if phases_tl else 0
        for in_lane, _, _ in tl.getConnections():
            node = in_lane.getEdge().getToNode().getID()
            node_cycle[node] = max(node_cycle.get(node, 0), cycle_tl)
    limit_cache = {}

    def stand_limit(edge_id):
        if edge_id not in limit_cache:
            if edge_id.startswith(":"):
                found = [node_cycle.get(edge_id[1:].rsplit("_", 1)[0], 0)]
            else:
                found, todo, seen = [], [(edge_id, 0.0)], set()
                while todo:
                    eid, dist = todo.pop()
                    if eid in seen or dist > 300:
                        continue
                    seen.add(eid)
                    edge_ = net.getEdge(eid)
                    node = edge_.getToNode().getID()
                    if node in node_cycle:
                        found.append(node_cycle[node])
                        continue
                    todo += [(o.getID(), dist + edge_.getLength()) for o in edge_.getOutgoing() if not o.getFunction()]
            limit_cache[edge_id] = max([120.0] + [c + 10 for c in found if c])
        return limit_cache[edge_id]

    # design: cars standing longer than one cycle in total on a main-junction approach (they missed a green)
    box = model["box_junction"]
    main_plan = spec.get("signals", {}).get(box)
    main_cycle = car_cycle(child_safety.logics[box], car_links.get(box, ())) if box in child_safety.logics else None
    approach_of = {}
    for name, chain in chains.items():
        if net.getEdge(model["approaches"][name]["stop_edge"]).getToNode().getID() != box:
            continue
        for eid, _ in sorted(chain.items(), key=lambda x: x[1][0]):  # up to the next signal upstream
            if eid != model["approaches"][name]["stop_edge"] and net.getEdge(eid).getToNode().getID() in node_cycle:
                break
            approach_of[eid] = name
    approach_wait = Counter()
    stand_since, stands, stands_raw = {}, Counter(), Counter()
    blocker_s = model.get("junction_blocker_ASSUMED", {}).get("ignore_after_s")
    blockers = Counter()  # junction -> vehicles that stood inside it for blocker_s or longer (others may go round)

    def count_blocker(lane0, seconds):
        if blocker_s and lane0.startswith(":") and seconds >= blocker_s:
            blockers[lane0[1:].rsplit("_", 2)[0]] += 1

    with gzip.open(run / "fcd.xml.gz", "rb") as stream:
        events = ET.iterparse(stream, events=("start", "end"))
        _, root = next(events)
        for event, step in events:
            if event != "end" or step.tag != "timestep":
                continue
            t = float(step.get("time"))
            inside = m0 <= t < m1
            persons_on = defaultdict(set)
            for a in step:
                if a.tag == "person" and a.get("edge") in crossing_lengths:
                    persons_on[a.get("edge")].add(a.get("id"))
            current_lane = {}
            queue_pos = defaultdict(list)
            if sw_link:  # recorded states: a green window is identified by its onset time
                green_now = child_safety.state(*sw_link, t)[1] in "Gg"
                if green_now and sw_onset is None:
                    sw_onset = t
                elif not green_now:
                    sw_onset = None
                window_id = int(sw_onset * 10) if sw_onset is not None else None
            else:
                phase_t = t % cycle
                window_id = next((int(t // cycle) * 10 + i for i, (a0, a1) in enumerate(green_windows)
                                  if a0 <= phase_t < a1), None)
            on_crossing_now = 0
            dirs_now = set()
            red_now = next((i for i, (r0, r1) in enumerate(police_red) if r0 <= t < r1), None)
            bus_at_stop = False
            vehicles_now = []
            for a in step:
                aid = a.get("id")
                sp = float(a.get("speed"))
                if a.tag == "vehicle":
                    lane = a.get("lane")
                    current_lane[aid] = lane
                    if sp < 0.1:
                        stand_since.setdefault(aid, (t, lane))
                        appr = approach_of.get(lane.rsplit("_", 1)[0])
                        if appr and inside and not a.get("type", "").startswith(("bicycle", "tram")):
                            approach_wait[(aid, appr)] += STEP
                    elif aid in stand_since:
                        t0, lane0 = stand_since.pop(aid)
                        edge0 = lane0.rsplit("_", 1)[0]
                        count_blocker(lane0, t - t0)
                        if t - t0 > 120:
                            stands_raw[edge0] += 1
                        if t - t0 > stand_limit(edge0):
                            stands[edge0] += 1
                    vehicles_now.append((aid, a.get("type", ""), lane, float(a.get("x")), float(a.get("y")),
                                         float(a.get("angle")), sp, float(a.get("pos"))))
                    cr = foes.get(lane)
                    if cr and inside and not a.get("type", "").startswith(("bicycle", "tram")):
                        if entered.get(aid) != lane:
                            if any(persons_on[c] for c in cr):
                                exposure[sorted(cr)[0]] += 1
                        if sp < 0.1 and lane.startswith(box_prefixes):
                            box_stop_s += STEP
                            if any(persons_on[c] for c in cr):
                                box_stop_with_people_s += STEP
                    entered[aid] = lane
                    if inside and sp < 0.5:
                        zc = zebra_lanes.get(lane)
                        if zc and float(a.get("pos")) > lane_len[lane] - 15 and persons_on[zc]:
                            zebra_wait[zc] += STEP
                        for zc in (cr or ()):
                            if zc in zebra_wait and lane.startswith(":") and persons_on[zc]:
                                zebra_wait[zc] += STEP
                    if lane == stop_lane and a.get("type") in ("bus", "bus18") and sp < 0.1 \
                            and float(a.get("pos")) > stop_end - 20:
                        bus_at_stop = True
                    lane_edge = lane.rsplit("_", 1)[0]
                    if inside and (lane_edge in block_lanes or block_cross & (foes.get(lane) or set())) \
                            and lane_edge.startswith(box_prefixes) and sp < 0.5:
                        if lane_edge in block_lanes:
                            box_spill_s += STEP
                        if window_id is not None and block_cross & (foes.get(lane) or set()):
                            on_crossing_now += 1
                            blocked_veh_s += STEP
                            direction = "southbound" if lane_edge in block_lanes else "northbound_or_other"
                            blocked_by_dir[direction] += STEP
                            dirs_now.add(direction)
                    det = frontage.get(lane)
                    if det and not a.get("type", "").startswith(("bicycle", "tram")):
                        direction, target = det
                        key = (aid, direction)
                        pos = float(a.get("pos"))
                        if key not in passed:
                            op, osp = prev.get(key, (0.0, sp))
                            if pos >= target > op:
                                f = (target - op) / max(pos - op, 1e-6)
                                if inside:
                                    speeds[direction].append(3.6 * (osp + f * (sp - osp)))
                                passed.add(key)
                            prev[key] = (pos, sp)
                    edge = lane.rsplit("_", 1)[0]
                    if sp < 2.0:
                        for name, chain in chains.items():
                            if edge in chain:
                                off, length = chain[edge]
                                queue_pos[name].append(off + length - float(a.get("pos")))
                elif a.tag == "person":
                    edge = a.get("edge")
                    if edge in crossing_lengths:
                        if prev_cross.get(aid) != edge:
                            ends = crossing_ends[edge]
                            w = sum(STEP for x, y in curb_waits.pop(aid, [])
                                    if any((x - cx) ** 2 + (y - cy) ** 2 <= 36 for cx, cy in ends))
                            if inside:
                                crossing_waits[edge].append(w)
                                if a.get("type", "").startswith("child"):
                                    child_waits[edge].append(w)
                        prev_cross[aid] = edge
                    elif edge.startswith(":") and sp < 0.1:
                        curb_waits[aid].append((float(a.get("x")), float(a.get("y"))))
                        prev_cross[aid] = None
                    elif not edge.startswith(":"):
                        curb_waits.pop(aid, None)
                        prev_cross[aid] = None
            if sw_link:
                onset = sw_onset
            else:
                onset = green_windows[window_id % 10][0] + int(t // cycle) * cycle if window_id is not None else None
            watch.step(t, vehicles_now, window_id, onset, inside, persons_on[check["crossings"][0]])
            child_safety.step(t, step)
            if inside and bus_at_stop and red_now is not None:
                double_block_s += STEP
                stops_with_bus.add(red_now)
            if inside and window_id is not None:
                green_slots[window_id] = green_slots.get(window_id, False) or on_crossing_now > 0
                green_dirs[window_id] |= dirs_now
                if on_crossing_now:
                    for c in block_cross:
                        kids_blocked.update(pid for pid in persons_on[c] if "child" in pid or "class" in pid)
            for name, positions in queue_pos.items():
                q = queue_end(positions)
                if inside:
                    max_queue[name] = max(max_queue[name], q)
                    slot = int((t - m0) // every)
                    queue_samples[name][slot] = max(queue_samples[name].get(slot, 0), q)
            root.clear()
    slots = int(duration // every)
    clock0 = sec(s["measure"][0])
    queue_profile = {name: {f"{(clock0 + (i + 1) * every) // 3600:02d}:{(clock0 + (i + 1) * every) % 3600 // 60:02d}":
                            round(queue_samples[name].get(i, 0)) for i in range(slots)} for name in chains}
    # noise proxy (RLS-90 passenger-car emission): L = 10 lg(Q) + 27.7 + 10 lg(1 + (0.02 v)^3)
    pooled = [v for d, vals in speeds.items() if d.startswith("b3_") for v in vals]
    v_mean = statistics.mean(pooled) if pooled else 30
    q_hour = sum(noise_counts.values()) * 3600 / duration
    noise = 10 * math.log10(max(q_hour, 1)) + 27.7 + 10 * math.log10(1 + (0.02 * max(v_mean, 30)) ** 3)
    teleports = re.findall(r"Teleporting vehicle '([^']+)'; [^(]*\((\w+)\), lane='([^']+)'",
                           (run / "sumo.warnings.log").read_text() if (run / "sumo.warnings.log").exists() else "")
    ways = {}
    for name, (a, b) in WAYS.items():
        taken = Counter()
        for vid, r in routes.items():
            if vid in cars and a in r and b in r[r.index(a):]:
                taken[" ".join(r[r.index(a) + 1:r.index(a) + r[r.index(a):].index(b)]) or "direct"] += 1
        ways[name] = dict(taken.most_common())
    model_check = {
        "ways": ways,
        "teleports": len(teleports),
        "bus_teleports": sum(1 for vid, _, _ in teleports if re.match(r"\d+A_|tram", vid)),
        "bus_teleport_places": sorted(lane for vid, _, lane in teleports if re.match(r"\d+A_|tram", vid)),
        "teleports_by_reason": dict(Counter(why for _, why, _ in teleports)),
        "stands_over_120s": sum(stands_raw.values()),
        "stands_over_limit": sum(stands.values()),
        "stands_over_limit_top_places": dict(stands.most_common(5)),
        "_stands_over_limit": "standing still longer than 120 s, or behind a signal longer than its cycle + 10 s",
    }
    if blocker_s:
        named = {"main_junction": model["box_junction"], "police_zebra_junction": model["zebra_junctions"][0]}
        model_check["junction_blockers"] = {
            "ignore_after_s": blocker_s, **{k: blockers[j] for k, j in named.items()},
            "other_junctions": sum(n for j, n in blockers.items() if j not in named.values()),
            "other_junctions_top_places": dict(Counter({j: n for j, n in blockers.items()
                                                        if j not in named.values()}).most_common(5)),
            "_why": "ASSUMED: vehicles that stood this long inside a junction, whole run, waits at a red inside the "
                    "junction included; from then on other vehicles no longer wait for them"}
    # design: the longest red a car movement sees at the main junction (plan, and as shown in the run)
    car_red = {}
    if main_plan:
        phases_b = main_plan["programs"].get(scenario, main_plan["programs"]["0"])
        durations = [ph["dur"] for ph in phases_b]
        for group, entries in main_plan["groups"].items():
            froms = [re.split(r"[:>]", e)[0] for e in entries if not e.startswith(":")]
            if not froms or not all(net.hasEdge(f) and any(l.allows("passenger") for l in net.getEdge(f).getLanes())
                                    for f in froms):
                continue
            green = [any(group in ph.get(k, []) for k in ("G", "g")) for ph in phases_b]
            if not any(green):
                continue
            best = run_ = 0
            for is_green, dur in list(zip(green, durations)) * 2:
                run_ = 0 if is_green else run_ + dur
                best = max(best, run_)
            car_red[group] = best
    actual_red = None
    if box in child_safety.timeline.changes:
        times, states = child_safety.timeline.changes[box]
        links = sorted({i for in_lane, _, i in net.getTLS(box).getConnections() if in_lane.allows("passenger")})
        actual_red = 0.0
        for i in links:
            red_from = None
            for t_c, st in zip(times, states):
                if st[i] in "Gg":
                    if red_from is not None and m0 <= t_c <= m1:
                        actual_red = max(actual_red, t_c - red_from)
                    red_from = None
                elif red_from is None:
                    red_from = t_c
    over_cycle = Counter(appr for (_, appr), w in approach_wait.items() if main_cycle and w > main_cycle)
    design = {
        "main_cycle_s": main_cycle,
        "longest_car_red_s": max(car_red.values()) if car_red else None,
        "longest_car_red_movement": max(car_red, key=car_red.get) if car_red else None,
        "car_red_by_group_s": car_red,
        "longest_car_red_in_run_s": round(actual_red, 1) if actual_red is not None else None,
        "cars_waiting_over_one_cycle": sum(over_cycle.values()),
        "cars_waiting_over_one_cycle_by_approach": dict(over_cycle),
    }
    return {
        "model_check": model_check,
        "signal_design": design,
        "traffic": {
            "car_trips_in_window": len(in_window),
            "arrived": len(arrived),
            "arrivals_in_window": arrivals_in_window,
            "unfinished": len(unfinished),
            "mean_delay_s": mean(timeloss),
            "total_delay_veh_h": round(sum(timeloss) / 3600, 1),
            "trips_through_main_junction": through_junction,
            "approach_delay": approach_delay,
            "max_queue_m": {k: round(v) for k, v in max_queue.items()},
            "queue_end_m_profile": queue_profile,
            "forced_merges_sw_arm": merges,
            "merges_sw_arm_by_position": dict(sorted(merge_bins.items())),
            "merges_sw_arm_total": sum(merge_bins.values()),
            "forced_merges_per_cycle": round(merges / (duration / 120), 2),
            "transit_mean_travel_s": {k: mean(v) for k, v in sorted(buses.items())},
            "bypass_street_trips": dict(sorted(street_flow.items())),
            "residential_vkt": round(vkt_residential, 1),
        },
        "people": {
            "crossing_length_m": crossing_lengths,
            "ped_wait_mean_s": {k: mean(v) for k, v in crossing_waits.items()},
            "ped_wait_max_s": {k: max(v) for k, v in crossing_waits.items()},
            "child_wait_mean_s": {k: mean(v) for k, v in child_waits.items()},
            "ped_wait_p95_s": {k: round(statistics.quantiles(v, n=20, method="inclusive")[18], 1)
                               for k, v in crossing_waits.items() if len(v) > 1},
            "child_seconds_waiting": {k: round(sum(v)) for k, v in child_waits.items()},
            "longest_ped_red_s": longest_red,
            "police_officer_stops": police_stops,
            "turner_wait_at_zebra_veh_s": {c: round(v, 1) for c, v in zebra_wait.items()},
            "bus_at_stop_during_officer_stop_s": round(double_block_s, 1),
            "officer_stops_with_bus_at_stop": len(stops_with_bus),
            "crossing_blocked_at_ped_green": {
                "nw_s_turning_conflicts_c3": len(watch.turning_conflicts),
                "green_phases": len(green_slots),
                "share_green_phases_blocked": round(sum(green_slots.values()) / len(green_slots), 3) if green_slots else None,
                "vehicle_s_on_crossing_during_green": round(blocked_veh_s, 1),
                "vehicle_s_by_direction": {k: round(blocked_by_dir[k], 1) for k in ("southbound", "northbound_or_other")},
                "share_green_phases_blocked_by_direction": {
                    k: round(sum(k in green_dirs[w] for w in green_slots) / len(green_slots), 3) if green_slots else None
                    for k in ("southbound", "northbound_or_other")},
                "children_crossing_while_blocked": len(kids_blocked),
                "box_vehicle_s_from_sw_spillback": round(box_spill_s, 1)},
            "sw_crossing_at_green_onset": watch.result(),
            "children": child_safety.result(),
            "crossings_observed": {k: len(v) for k, v in crossing_waits.items()},
            "conflict_exposure_entries": dict(exposure),
            "box_blocking_veh_s": round(box_stop_s, 1),
            "box_blocking_with_people_veh_s": round(box_stop_with_people_s, 1),
            "frontage_speed": {**speed_stats(pooled), "by_direction": {d: speed_stats(v) for d, v in speeds.items()}},
        },
        "place": {"noise_proxy_dBA_frontage": round(noise, 1), "frontage_flow_veh_h": round(q_hour),
                  **spec.get("place", {})},
    }


def queue_end(positions, gap=15.0):
    """Distance from the stop line to the end of the contiguous slow queue."""
    end = 0.0
    for p in sorted(positions):
        if p - end > gap + 7.5 and end > 0 or (end == 0 and p > gap + 7.5):
            break
        end = p
    return end


def speed_stats(values):
    if not values:
        return {"n": 0, "v85": None}
    v85 = statistics.quantiles(values, n=100, method="inclusive")[84] if len(values) > 1 else values[0]
    return {"n": len(values), "v85": round(v85, 1), "mean": round(statistics.mean(values), 1),
            "above_30": round(sum(v > 30 for v in values) / len(values), 3),
            "above_40": round(sum(v > 40 for v in values) / len(values), 3),
            "above_50": round(sum(v > 50 for v in values) / len(values), 3)}


def aggregate(per_seed):
    """Mean/min/max over seeds for every numeric leaf."""
    first = per_seed[0]
    if isinstance(first, dict):
        keys = set().union(*(p.keys() for p in per_seed if isinstance(p, dict)))
        return {k: aggregate([p.get(k) for p in per_seed if isinstance(p, dict)]) for k in sorted(keys)}
    nums = [v for v in per_seed if isinstance(v, (int, float)) and not isinstance(v, bool)]
    if nums and len(nums) == len([v for v in per_seed if v is not None]):
        return {"mean": round(statistics.mean(nums), 2), "min": min(nums), "max": max(nums)}
    return first
