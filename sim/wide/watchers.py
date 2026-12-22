"""Watchers that read a finished run: conflicts at the SW-arm crossing and the safety of the children."""

from collections import Counter
from collections import defaultdict
import math
from pathlib import Path
import statistics
import xml.etree.ElementTree as ET

from common import STEP, VEH_LENGTH, mean
from build import SHARED_SIGNALS
from signals import SignalTimeline


# ---------------------------------------------------------------- measurement

def crossing_polygon(net, crossing_id, margin=0.0):
    """Quadrilateral of a crossing (centre line widened to its width, plus margin on each side)."""
    lane = net.getEdge(crossing_id).getLanes()[0]
    (ax, ay), (bx, by) = lane.getShape()[0], lane.getShape()[-1]
    length = math.hypot(bx - ax, by - ay) or 1
    half = lane.getWidth() / 2 + margin
    nx, ny = -(by - ay) / length * half, (bx - ax) / length * half
    return [(ax + nx, ay + ny), (bx + nx, by + ny), (bx - nx, by - ny), (ax - nx, ay - ny)]


def point_in_polygon(point, polygon):
    x, y = point
    hit = False
    for (x1, y1), (x2, y2) in zip(polygon, polygon[1:] + polygon[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def footprint(x, y, angle, length):
    """Points along a vehicle's axis from its front (x, y) backwards (SUMO angle: 0 = north, clockwise)."""
    a = math.radians(angle)
    dx, dy = math.sin(a), math.cos(a)
    n = max(2, int(length) + 1)
    return [(x - dx * length * i / (n - 1), y - dy * length * i / (n - 1)) for i in range(n)]


def via_chain(net, connection):
    """Internal lanes a connection drives through, in order."""
    lanes, via = [], connection.getViaLaneID()
    while via:
        lanes.append(via)
        out = net.getLane(via).getOutgoing()
        via = out[0].getViaLaneID() if out else None
    return lanes


class SwCrossingWatch:
    """Thomas notes 12 and 19 at the long SW-arm crossing, per pedestrian-green phase: which vehicles
    stand on the crossing (speed < 0.5 m/s, footprint on it) and why, at the onset (first 2 s) and at any
    time during the green; and whether a bus or truck still on the south -> east slip lane hides the far
    signal head at the onset.
    Causes of a standing vehicle:
      spillback_south      southbound, entered the junction while the SW arm had room; the queue grew back.
      follow_in_siegesplatz / follow_in_north
                           southbound, entered while the first metres of the SW arm were already full
                           (no keep-clear), from Siegesplatz westbound or from the north approach.
      slip_lane_or_north   northbound (south -> east slip lane or south -> north), held in the junction.
      other                anything else (bicycles and trams excluded).
    For southbound queues at the onset, the queue head says where the queue starts: past the
    Biberhaufenweg junction (police zebra, Biberhaufenweg) or on the SW arm itself (merge, bus stop)."""

    ONSET_S = 2.0
    CAUSES = ("spillback_south", "follow_in_siegesplatz", "follow_in_north", "follow_in_other",
              "slip_lane_or_north", "other")

    def __init__(self, net, model):
        check = model["blocking_check"]
        self.crossings = [crossing_polygon(net, c) for c in check["crossings"] if net.hasEdge(c)]
        self.sight = crossing_polygon(net, check["crossings"][0], check.get("sight_margin_m", 2.0))
        into = net.getEdge(check["into_edge"])
        self.south_entry, self.south = {}, set(l.getID() for l in into.getLanes())
        for edge in net.getEdges():
            for conn in edge.getOutgoing().get(into, []):
                chain = via_chain(net, conn)
                if chain:
                    self.south_entry[chain[0]] = (edge.getID(), conn.getToLane().getID())
                    self.south.update(chain)
        self.origin_name = {model["main_junction_approaches"]["siegesplatz"]: "follow_in_siegesplatz",
                            model["main_junction_approaches"]["aspernstrasse"]: "follow_in_north"}
        self.north, self.slip = set(), set()
        if net.hasEdge(check.get("from_edge", "")):
            src = net.getEdge(check["from_edge"])
            self.north.update(l.getID() for l in src.getLanes())
            for to_edge, conns in src.getOutgoing().items():
                for conn in conns:
                    chain = via_chain(net, conn)
                    self.north.update(chain)
                    if to_edge.getID() == check.get("slip_to_edge"):
                        self.slip.update(chain)
        self.arm_offset, acc = {}, 0.0
        for eid in check.get("arm_chain", [check["into_edge"]]):
            if net.hasEdge(eid):
                for lane in net.getEdge(eid).getLanes():
                    self.arm_offset[lane.getID()] = acc
                acc += net.getEdge(eid).getLength()
        self.arm_lane_length = net.getEdge(check["into_edge"]).getLength()
        self.arm_junction_m = sum(net.getEdge(e).getLength() for e in check.get("arm_chain", [])[:2] if net.hasEdge(e))
        self.through_lane = check.get("through_lane")
        self.turning_conflicts = set()
        self.entered_blocked = {}
        self.windows = {}
        self.open_sight = {}
        self.spill_s = Counter()
        self.head_hist = Counter()
        self.courtesy_s, self.courtesy_stops, self.courtesy_now = 0.0, 0, set()

    def queue_head(self, vehicles):
        """Furthest point (m from the arm start) of the standing queue that starts at the crossing."""
        spans = sorted((self.arm_offset[lane] + pos - VEH_LENGTH.get(vtype, 4.5), self.arm_offset[lane] + pos)
                       for vid, vtype, lane, x, y, ang, sp, pos in vehicles
                       if lane in self.arm_offset and sp < 2.0)
        reach = 0.0
        for rear, front in spans:
            if rear - reach > 10.0:
                break
            reach = max(reach, front)
        return reach

    def step(self, t, vehicles, window, window_start, counting, pedestrians_on_c3):
        """vehicles: (id, type, lane, x, y, angle, speed, pos). window: id of the current green or None."""
        tail = {}
        for vid, vtype, lane, x, y, ang, sp, pos in vehicles:
            if lane in self.south and not lane.startswith(":") and sp < 2.0:
                tail[lane] = min(tail.get(lane, 1e9), pos - VEH_LENGTH.get(vtype, 4.5))
        for vid, vtype, lane, x, y, ang, sp, pos in vehicles:
            if lane in self.south_entry and vid not in self.entered_blocked:
                origin, target = self.south_entry[lane]
                self.entered_blocked[vid] = (origin, tail.get(target, 1e9) < VEH_LENGTH.get(vtype, 4.5) + 2.5)
            # Count a moving NW→S vehicle once while its footprint overlaps occupied c3.
            if counting and pedestrians_on_c3 and sp >= 0.5 and lane in self.south:
                origin = self.entered_blocked.get(vid, (None,))[0]
                if self.origin_name.get(origin) == "follow_in_north" and any(
                        point_in_polygon(p, self.crossings[0])
                        for p in footprint(x, y, ang, VEH_LENGTH.get(vtype, 4.5))):
                    self.turning_conflicts.add(vid)
        heavy_on_slip = any(vtype in ("bus", "bus18", "truck") and lane in self.slip
                            and any(point_in_polygon(p, self.sight) for p in footprint(x, y, ang, VEH_LENGTH[vtype]))
                            for vid, vtype, lane, x, y, ang, sp, pos in vehicles)
        for wid, since in list(self.open_sight.items()):
            if not heavy_on_slip:
                self.windows[wid]["sight_clear_s"] = t - since
                del self.open_sight[wid]
        if counting:
            self.track_arm(vehicles)
        if window is None or not counting:
            return
        w = self.windows.setdefault(window, {"onset": {}, "during": {}, "any_vehicle": False, "sight": False})
        at_onset = t - window_start < self.ONSET_S
        if at_onset and t == window_start and heavy_on_slip:
            w["sight"] = True
            self.open_sight[window] = t
        for vid, vtype, lane, x, y, ang, sp, pos in vehicles:
            if vtype.startswith(("bicycle", "tram")):
                continue
            if not any(point_in_polygon(p, poly) for poly in self.crossings
                       for p in footprint(x, y, ang, VEH_LENGTH.get(vtype, 4.5))):
                continue
            if at_onset:
                w["any_vehicle"] = True
            if sp >= 0.5:
                continue
            if lane in self.south:
                origin, blocked = self.entered_blocked.get(vid, (None, False))
                cause = self.origin_name.get(origin, "follow_in_other") if blocked else "spillback_south"
            elif lane in self.north:
                cause = "slip_lane_or_north"
            else:
                cause = "other"
            w["during"].setdefault(vid, cause)
            if at_onset:
                w["onset"].setdefault(vid, cause)
                if lane in self.south and "head_m" not in w:
                    w["head_m"] = self.queue_head(vehicles)

    def track_arm(self, vehicles):
        """Seconds the southbound queue reaches back to the crossing, by where its head is; and courtesy
        stops in the through lane (a through-lane vehicle standing with 12 m or more free ahead of it)."""
        first = [pos - VEH_LENGTH.get(vtype, 4.5) for vid, vtype, lane, x, y, ang, sp, pos in vehicles
                 if lane in self.arm_offset and self.arm_offset[lane] == 0.0 and sp < 2.0]
        on_box = any(lane in self.south and lane.startswith(":") and sp < 2.0
                     for vid, vtype, lane, x, y, ang, sp, pos in vehicles)
        if (first and min(first) < 8.0) or on_box:
            head = self.queue_head(vehicles)
            if head < 20.0:
                kind = "box_only"
            elif head > self.arm_junction_m + 5:
                kind = "beyond_biberhaufenweg_junction"
            else:
                kind = "merge_or_stop"
            self.spill_s[kind] += STEP
            self.head_hist[f"{min(int(head // 10) * 10, 150):03d}"] += STEP
        if not self.through_lane:
            return
        lane_veh = sorted((pos, VEH_LENGTH.get(vtype, 4.5), sp, vid) for vid, vtype, lane, x, y, ang, sp, pos in vehicles
                          if lane == self.through_lane)
        stopped = set()
        for i, (pos, length, sp, vid) in enumerate(lane_veh):
            if sp >= 0.5 or pos < 5.0:
                continue
            gap = lane_veh[i + 1][0] - lane_veh[i + 1][1] - pos if i + 1 < len(lane_veh) else 1e9
            end_gap = self.arm_lane_length - pos
            if gap >= 12.0 and end_gap >= 12.0:
                stopped.add(vid)
        self.courtesy_s += STEP * len(stopped)
        self.courtesy_stops += len(stopped - self.courtesy_now)
        self.courtesy_now = stopped

    def split(self, key):
        n = len(self.windows)
        blocked = [w[key] for w in self.windows.values() if w[key]]
        primary = Counter()
        for vehicles in blocked:
            tally = Counter(vehicles.values())
            primary[max(self.CAUSES, key=lambda c: (tally[c], -self.CAUSES.index(c)))] += 1
        return {
            "share_greens_with_vehicles_standing": round(len(blocked) / n, 3) if n else None,
            "share_by_cause": {c: round(sum(c in v.values() for v in blocked) / n, 3) if n else None for c in self.CAUSES},
            "primary_cause_share": {c: round(primary[c] / n, 3) if n else None for c in self.CAUSES},
            "standing_vehicles_by_cause": {c: sum(Counter(v.values())[c] for v in blocked) for c in self.CAUSES},
        }

    def result(self):
        n = len(self.windows)
        heads = [w["head_m"] for w in self.windows.values() if "head_m" in w]
        sight = [w for w in self.windows.values() if w["sight"]]
        clear = [w.get("sight_clear_s", 0.0) for w in sight]
        return {
            "green_phases": n,
            "at_onset": {**self.split("onset"),
                         "share_any_vehicle_on_crossing": round(sum(w["any_vehicle"] for w in self.windows.values()) / n, 3) if n else None},
            "during_green": self.split("during"),
            "southbound_spillback_s": {k: round(self.spill_s[k], 1) for k in ("merge_or_stop", "beyond_biberhaufenweg_junction", "box_only")},
            "southbound_spillback_head_m_histogram_s": dict(sorted(self.head_hist.items())),
            "through_lane_courtesy_stops": self.courtesy_stops,
            "through_lane_courtesy_stop_s": round(self.courtesy_s, 1),
            "southbound_queue_at_onset": {
                "greens": len(heads),
                "head_beyond_biberhaufenweg_junction": sum(h > self.arm_junction_m + 5 for h in heads),
                "head_on_sw_arm_merge_or_stop": sum(h <= self.arm_junction_m + 5 for h in heads),
                "head_m_mean": mean(heads)},
            "sight_blocked": {
                "share_greens_bus_or_truck_on_slip_lane": round(len(sight) / n, 3) if n else None,
                "greens": len(sight),
                "seconds_until_clear_mean": mean(clear),
                "seconds_until_clear_max": max(clear) if clear else None},
        }


class ChildSafety:
    """Child-side measures per crossing (Thomas's success test: safe passage for children in large groups).
    - conflicts: a vehicle (not bicycle or tram) passes the crossing area while a person on that crossing is
      within jmCrossingGap of its front; once per vehicle and crossing, split turning / straight;
    - kerb wait of children before stepping onto a crossing (median, 95th percentile);
    - group fit at signalised crossings: people standing at green start vs. those of them who cross in that green;
    - cars standing on the crossing at pedestrian green start;
    - share of children fully protected: they step on at their own green, and from the first to the last moment on the
      crossing no vehicle movement across it has green. (Until 18 Dec 2026 only the moment of stepping on counted.)
    Signal states come from the programmes loaded in the run (signals.add.xml, else the net)."""
    GAP_M = 10.0  # SUMO default jmCrossingGap
    KERB_M = 6.0
    STUCK_S = 180.0  # longer than any red: people who block each other (SUMO's own jam resolution is off)
    CHILD_TYPES = ("child", "child_police")

    def __init__(self, net, run, foes, crossing_lengths, m0, m1, clock0=0, own_line=None):
        self.own_line = own_line or {}  # crossing -> name of the line it is counted under, outside the totals
        self.m0, self.m1, self.clock0 = m0, m1, clock0
        self.crossings = sorted(crossing_lengths)
        self.poly = {c: crossing_polygon(net, c) for c in self.crossings}
        self.ends = {}
        # every other crossing over a car lane: people on it are noted, so that none goes uncounted unnoticed
        car_edges = {e.getID() for e in net.getEdges() if any(l.allows("passenger") for l in e.getLanes())}
        self.other = {e.getID(): set() for e in net.getEdges(withInternal=True)
                      if e.getFunction() == "crossing" and e.getID() not in self.poly
                      and any(x.getID() in car_edges for x in e.getCrossingEdges())}
        self.still, self.stuck = {}, {}  # person -> standing since; person -> (edge, longest stand)
        for c in self.crossings:
            sh = net.getEdge(c).getLanes()[0].getShape()
            self.ends[c] = (sh[0], sh[-1])
        self.foes = foes
        tree = ET.parse(Path(run).parents[1] / "net.xml").getroot()
        self.direction, self.movement, via_link, crossing_link = {}, {}, {}, {}
        for conn in tree.iter("connection"):
            via, tl = conn.get("via"), conn.get("tl")
            if conn.get("to", "") in crossing_lengths and tl:
                crossing_link[conn.get("to")] = (tl, int(conn.get("linkIndex")))
            if via and not conn.get("from", "").startswith(":"):
                self.direction[via] = conn.get("dir")
                self.movement[via] = f"{conn.get('from')}>{conn.get('to')}"
                if tl:
                    via_link[via] = (tl, int(conn.get("linkIndex")))
        for _ in range(3):  # second and third parts of internal lanes inherit the first part's movement
            for conn in tree.iter("connection"):
                src = f"{conn.get('from')}_{conn.get('fromLane')}"
                via = conn.get("via")
                if via and src in self.direction:
                    self.direction.setdefault(via, self.direction[src])
                    self.movement.setdefault(via, self.movement[src])
                    if src in via_link:
                        via_link.setdefault(via, via_link[src])
        logics = {}
        added = Path(run).parent / "signals.add.xml"
        for source in ([ET.parse(added).getroot()] if added.exists() else []) + [tree]:
            for logic in source.iter("tlLogic"):
                logics.setdefault(logic.get("id"), [(float(ph.get("duration")), ph.get("state"))
                                                    for ph in logic.iter("phase")])
        self.logics = logics
        self.timeline = SignalTimeline(run)
        self.crossing_link = {c: crossing_link[c] for c in self.crossings if crossing_link.get(c, (None,))[0] in logics}
        # cars that are held before the junction in front of the crossing (SHARED_SIGNALS) have no stop line at it: their
        # link over the crossing always shows g, so the links that let them in decide
        held = defaultdict(set)
        for tl, shared in SHARED_SIGNALS.items():
            for conn in tree.iter("connection"):
                if conn.get("tl") == tl and conn.get("to") == shared["into"] and not conn.get("from").startswith(":"):
                    held[tl, shared["into"]].add((tl, int(conn.get("linkIndex"))))
        self.conflict_links = defaultdict(set)
        for lane, cs in foes.items():
            if lane in via_link:
                tl, edge = via_link[lane][0], self.movement[lane].split(">")[0]
                for c in cs:
                    self.conflict_links[c] |= held.get((tl, edge)) or {via_link[lane]}
        self.conflicts = {c: Counter() for c in self.crossings}
        self.conflict_seen = set()
        self.conflict_log = defaultdict(list)  # crossing -> [(movement, kind, clock minute, child within gap)]
        self.children = defaultdict(set)
        self.entries = []  # (crossing, person, type, t_enter, wait_s, wait_start)
        self.standing = {}  # person -> [(t, x, y)]
        self.on = {}
        self.entered = {}  # person -> when they stepped on the crossing they are on
        self.last_on = {}  # (crossing, person, time of stepping on) -> last moment on it
        self.green_prev = {}
        self.greens = defaultdict(list)  # crossing -> [start, end]
        self.blocked_at_start = Counter()

    def state(self, tl, index, t):
        actual = self.timeline.state(tl, t)
        if actual is not None:
            return actual, actual[index] if index < len(actual) else "r"
        phases = self.logics[tl]
        cycle = sum(d for d, _ in phases)
        x = t % cycle
        for dur, st in phases:
            if x < dur:
                return st, st[index] if index < len(st) else "r"
            x -= dur
        return phases[-1][1], phases[-1][1][index]

    def protected(self, entry):
        c, person, t = entry[0], entry[1], entry[3]
        if c not in self.crossing_link:
            return False
        tl, index = self.crossing_link[c]
        if self.state(tl, index, t)[1] not in "Gg":
            return False
        while t <= self.last_on[c, person, entry[3]]:
            st = self.state(tl, index, t)[0]
            if any(st[i] in "Gg" for t2, i in self.conflict_links[c] if t2 == tl and i < len(st)):
                return False
            t += STEP
        return True

    def step(self, t, elements):
        inside = self.m0 <= t < self.m1
        persons_on = defaultdict(list)
        vehicles = []
        for a in elements:
            if a.tag == "person":
                pid, edge, sp = a.get("id"), a.get("edge"), float(a.get("speed"))
                x, y = float(a.get("x")), float(a.get("y"))
                if inside and edge in self.other:
                    self.other[edge].add(pid)
                if sp < 0.1:
                    stand = t - self.still.setdefault(pid, t)
                    if stand > self.STUCK_S:
                        self.stuck[pid] = (edge, stand)
                else:
                    self.still.pop(pid, None)
                if edge in self.poly:
                    persons_on[edge].append((x, y, a.get("type", "") in self.CHILD_TYPES))
                    if self.on.get(pid) != edge:
                        self.entered[pid] = t
                        near = [(tt, xx, yy) for tt, xx, yy in self.standing.pop(pid, [])
                                if any((xx - cx) ** 2 + (yy - cy) ** 2 <= self.KERB_M ** 2 for cx, cy in self.ends[edge])]
                        wait = len(near) * STEP
                        if inside:
                            self.entries.append((edge, pid, a.get("type", ""), t, wait, near[0][0] if near else t))
                            if a.get("type", "") in self.CHILD_TYPES:
                                self.children[edge].add(pid)
                    self.on[pid] = edge
                    self.last_on[edge, pid, self.entered[pid]] = t
                elif edge.startswith(":") and sp < 0.1:
                    self.standing.setdefault(pid, []).append((t, x, y))
                    self.on[pid] = None
                else:
                    if not edge.startswith(":"):
                        self.standing.pop(pid, None)
                    self.on[pid] = None
            elif a.tag == "vehicle" and not a.get("type", "").startswith(("bicycle", "tram")):
                vehicles.append(a)
        starts = []
        for c, (tl, index) in self.crossing_link.items():
            green = self.state(tl, index, t)[1] in "Gg"
            if green and not self.green_prev.get(c):
                self.greens[c].append([t, t])
                if inside:
                    starts.append(c)
            elif green:
                self.greens[c][-1][1] = t
            self.green_prev[c] = green
        if not inside:
            return
        for a in vehicles:
            lane, sp = a.get("lane"), float(a.get("speed"))
            cs = self.foes.get(lane)
            if not cs and not starts:
                continue
            x, y, ang = float(a.get("x")), float(a.get("y")), float(a.get("angle"))
            length = VEH_LENGTH.get(a.get("type", ""), 18.0 if a.get("type") == "bus18" else 12.0)
            points = footprint(x, y, ang, length)
            for c in cs or ():
                key = (a.get("id"), c)
                if key in self.conflict_seen or not any(point_in_polygon(pt, self.poly[c]) for pt in points):
                    continue
                near = [kid for px, py, kid in persons_on[c] if (px - x) ** 2 + (py - y) ** 2 <= self.GAP_M ** 2]
                if near:
                    self.conflict_seen.add(key)
                    kind = "straight" if self.direction.get(lane) == "s" else "turning"
                    self.conflicts[c][kind] += 1
                    clock = int((self.clock0 + t) // 600 * 10)
                    self.conflict_log[c].append((self.movement.get(lane, lane), kind,
                                                 f"{clock // 60:02d}:{clock % 60:02d}", any(near)))
            if sp < 0.1:
                for c in starts:
                    if any(point_in_polygon(pt, self.poly[c]) for pt in points):
                        self.blocked_at_start[c] += 1
                        starts.remove(c)
                        break

    def result(self):
        out = {}
        for c in self.crossings:
            entries = [e for e in self.entries if e[0] == c]
            child_waits = sorted(e[4] for e in entries if e[2] in self.CHILD_TYPES)
            n_children = len(self.children[c])
            conflicts = self.conflicts[c]
            row = {"children": n_children, "people": len(entries),
                   "conflicts": sum(conflicts.values()), "conflicts_turning": conflicts["turning"],
                   "conflicts_straight": conflicts["straight"],
                   "conflicts_per_100_children": round(100 * sum(conflicts.values()) / n_children, 1)
                   if n_children else None,
                   "conflicts_with_children": sum(1 for *_, kid in self.conflict_log[c] if kid),
                   "conflicts_by_movement": dict(Counter(f"{mv} ({kind})" for mv, kind, _, _ in self.conflict_log[c])),
                   "conflicts_with_children_by_movement": dict(Counter(f"{mv} ({kind})"
                                                                       for mv, kind, _, kid in self.conflict_log[c] if kid)),
                   "conflicts_by_10_min": dict(sorted(Counter(tm for _, _, tm, _ in self.conflict_log[c]).items())),
                   "child_kerb_wait_median_s": statistics.median(child_waits) if child_waits else None,
                   "child_kerb_wait_p95_s": round(statistics.quantiles(child_waits, n=20, method="inclusive")[18], 1)
                   if len(child_waits) > 1 else None}
            if c in self.crossing_link:
                greens = [(a, b) for a, b in self.greens[c] if self.m0 <= a < self.m1]
                waiting, left = [], []
                for a, b in greens:
                    w = [e for e in entries if e[5] <= a < e[3]]
                    waiting.append(len(w))
                    left.append(sum(1 for e in w if e[3] > b + STEP))
                kids = [e for e in entries if e[2] in self.CHILD_TYPES]
                row.update({
                    "greens": len(greens),
                    "waiting_at_green_start_mean": round(statistics.mean(waiting), 2) if waiting else None,
                    "waiting_at_green_start_max": max(waiting) if waiting else None,
                    "left_over_per_green_mean": round(statistics.mean(left), 2) if left else None,
                    "left_over_per_green_max": max(left) if left else None,
                    "share_greens_with_left_over": round(sum(1 for x in left if x) / len(left), 3) if left else None,
                    "greens_with_car_standing_on_crossing_at_start": self.blocked_at_start[c],
                    "share_children_fully_protected": round(sum(self.protected(e) for e in kids) / len(kids), 3)
                    if kids else None})
            else:
                row["share_children_fully_protected"] = 0.0 if n_children else None
            out[c] = row
        counted = [c for c in self.crossings if c not in self.own_line]
        total_children = sum(len(self.children[c]) for c in counted)
        total_conflicts = sum(sum(self.conflicts[c].values()) for c in counted)
        protected = [self.protected(e) for e in self.entries if e[2] in self.CHILD_TYPES and e[0] not in self.own_line]
        apart = {}
        for name in sorted(set(self.own_line.values())):
            rows = [out[c] for c in self.crossings if self.own_line.get(c) == name]
            waits = [e[4] for e in self.entries if self.own_line.get(e[0]) == name and e[2] in self.CHILD_TYPES]
            apart[name] = {**{k: sum(r[k] for r in rows) for k in ("people", "children", "conflicts",
                                                                  "conflicts_with_children")},
                           "child_kerb_wait_mean_s": round(statistics.mean(waits), 1) if waits else None}
        return {"per_crossing": out,
                "own_line": apart,
                "people_stuck": {e: sum(1 for e2, _ in self.stuck.values() if e2 == e)
                                 for e in sorted({e for e, _ in self.stuck.values()})},
                "used_but_not_counted": {c: len(p) for c, p in sorted(self.other.items()) if p},
                "child_crossings": total_children,
                "conflicts": total_conflicts,
                "conflicts_turning": sum(self.conflicts[c]["turning"] for c in counted),
                "conflicts_per_100_children": round(100 * total_conflicts / total_children, 1) if total_children else None,
                "share_children_fully_protected": round(sum(protected) / len(protected), 3) if protected else None}
