#!/usr/bin/env python3
"""Run SUMO under TraCI with the wide model's behaviour controllers. Called by wide.py instead of the
plain sumo command for all measured runs:

    traci_run.py --gui path/to/seed3876
    traci_run.py <config.json> <log> -- <sumo arguments>

config.json: {"merge_courtesy", "bus_priority", "bike_entry": {...} or null}. Every decision depends
only on the seed, the simulation state and vehicle ids, so a run is reproducible.

merge_courtesy (Thomas note 19, today and every concept that keeps the two southbound lanes):
  a bus stands at stop 5702 in the kerb lane; kerb-lane drivers who want to go straight on drive up to
  it (or to the end of their turn-only lane), stop and wait to force their way into the one through
  lane; through-lane drivers do not zip but stop to let them in, so the through lane stalls. SUMO's own
  lane changing merges like a zipper in a queue, so the stopping is added explicitly:
  - a merger is a vehicle on `kerb_lane` at or beyond `zone_start_m`, slower than `merger_speed_ms`,
    whose route continues on `straight_edge`;
  - the nearest through-lane vehicle level with it or up to `behind_m` behind it decides once whether
    it lets the merger in (seeded draw, probability `yield_share`); if so it stops (setSpeed 0, within
    its normal deceleration) until the merger has left the kerb lane, or at most `max_yield_s`;
  - a driver yields to the same merger only once (`once_per_pair`, default true); then the next one
    behind it is asked. Without it, a driver level with a merger that cannot get in was stopped again
    after every release (fixed 16 Dec 2026; the report counts such repeat stops).

bus_priority (bus-actuated priority at a fixed-time signal, K2d):
  a bus on one of `approach_edges` whose route continues on `to_edge` and that is at most `detect_m`
  from the stop line requests priority for the bus phases `bus_phases`:
  - green extension: while the bus phase is green and the bus would not reach the stop line before
    it ends, the phase is extended, by at most `max_extension_s` per cycle;
  - early green: if a phase listed in `early_phases` is running (car-only phases, never a pedestrian
    green), it is ended once it has run `min_green_s`, so the cycle moves on towards the bus phase
    through its normal yellow and all-red phases.
"""
import argparse
import fcntl
import json
import os
import random
import sys
import tempfile
from pathlib import Path

import xml.etree.ElementTree as ET

import traci
import traci.constants as tc


def path_distance(point, shape):
    px, py = point
    best = float("inf")
    for (ax, ay), (bx, by) in zip(shape, shape[1:]):
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        f = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length2)) if length2 else 0.0
        best = min(best, ((px - ax - f * dx) ** 2 + (py - ay - f * dy) ** 2) ** 0.5)
    return best


class BikeEntry:
    """ASSUMED (approved fallback, main junction): a cyclist on `approach` bound for `exit` does not
    enter the junction on its green while a person stands on the landing. The landing is any
    walking area of the junction touching the end of the bike's path through the junction. A person
    occupies it when standing within the bike's width + `clearance_m` of that path. This is
    the distance at which SUMO makes a vehicle yield to a walking-area pedestrian. The cyclist waits at the
    stop line instead of inside the junction. Signals, foes and pedestrian priority stay SUMO's own;
    on red nothing is done. Inactive in nets without that bicycle link.
    ASSUMED cap (orchestrator, 15 Dec 2026): a cyclist is held for at most `max_held_greens` greens
    (default 1). At its next green it rides on, and SUMO's own yielding applies, possibly inside the
    junction. Until Thomas's site check, this bounds the wait to about one extra cycle."""

    def __init__(self, cfg):
        self.lane, self.exit, self.tls = cfg["approach"], cfg["exit"], cfg["tls"]
        self.clearance = cfg.get("clearance_m", 1.0)
        self.max_greens = cfg.get("max_held_greens", 1)
        self.held, self.since, self.waits = set(), {}, []
        self.greens = {}  # rider -> greens in which it was held
        self.released_by_cap = 0
        self.index = self.via = None
        if self.lane not in traci.lane.getIDList() or self.tls not in traci.trafficlight.getIDList():
            return
        for index, links in enumerate(traci.trafficlight.getControlledLinks(self.tls)):
            for in_lane, out_lane, via in links:
                if in_lane == self.lane and out_lane.rsplit("_", 1)[0] == self.exit:
                    self.index, self.via = index, via
        if self.via is None:
            return
        self.path = traci.lane.getShape(self.via)
        end = self.path[-1]
        self.landing = [e for e in traci.edge.getIDList() if e.startswith(f":{self.tls}_w")
                        and path_distance(end, traci.lane.getShape(f"{e}_0")) < 2.0]
        self.limit = traci.lane.getLength(self.lane)

    def occupied(self, width):
        return any(path_distance(traci.person.getPosition(p), self.path) < width + self.clearance
                   for e in self.landing for p in traci.edge.getLastStepPersonIDs(e))

    def step(self, t, dt):
        if self.via is None:
            return
        v = traci.vehicle
        green = traci.trafficlight.getRedYellowGreenState(self.tls)[self.index] in "Gg"
        hold = set()
        riders = [r for r in traci.lane.getLastStepVehicleIDs(self.lane)
                  if v.getVehicleClass(r) == "bicycle" and self.exit in v.getRoute(r)[v.getRouteIndex(r):]]
        if green and riders and self.occupied(max(v.getWidth(r) for r in riders)):
            for r in riders:
                if self.greens.get(r, 0) >= self.max_greens and r not in self.held:
                    continue
                speed = v.getSpeed(r)
                distance = self.limit - v.getLanePosition(r)
                # Brake within the normal deceleration, one step early, to stand at the line.
                if r in self.held or distance <= speed * dt + speed ** 2 / (2 * v.getDecel(r)) + 1.0:
                    hold.add(r)
        alive = set(traci.vehicle.getIDList())
        for r in sorted(self.held - hold):
            if r in alive:
                v.setSpeed(r, -1)
            self.waits.append(t - self.since.pop(r))
            if not green:  # held to the end of this green
                self.greens[r] = self.greens.get(r, 0) + 1
                if self.greens[r] >= self.max_greens:
                    self.released_by_cap += 1
        for r in sorted(hold - self.held):
            v.setSpeed(r, 0)
            self.since[r] = t
        self.held = hold

    def report(self):
        if self.via is None:
            return "bike_entry: inactive (no such bicycle link)"
        longest = max(self.waits, default=0.0)
        return (f"bike_entry: {len(self.waits)} holds at the line on green, longest {longest:.1f} s, "
                f"total {sum(self.waits):.1f} s, {self.released_by_cap} riders reached the cap of "
                f"{self.max_greens} green(s), landing {self.landing}")


class MergeCourtesy:
    def __init__(self, cfg, seed):
        self.kerb, self.through, self.straight = cfg["kerb_lane"], cfg["through_lane"], cfg["straight_edge"]
        self.zone_start, self.merger_speed = cfg.get("zone_start_m", 20.0), cfg.get("merger_speed_ms", 1.0)
        self.behind, self.share = cfg.get("behind_m", 25.0), cfg["yield_share"]
        self.max_yield = cfg.get("max_yield_s", 6.0)
        self.seed = seed
        self.decided, self.yielding, self.straight_on = {}, {}, {}
        self.stops = 0
        self.held_s = 0.0
        self.skip = set()  # mergers another controller handles (LaneDiscovery changers)
        self.reserved = set()  # through-lane drivers another controller is holding (LaneDiscovery forced entries)
        # A through driver up to 2 m ahead of a stuck merger counts as its follower. Before 16 Dec 2026 the same
        # driver was stopped again right after each release, for as long as the merger stood next to it (a model
        # fault, up to 300 s and a teleport). Now a driver yields to the same merger once (once_per_pair, default).
        self.once = cfg.get("once_per_pair", True)
        self.yielded, self.repeat_holds = set(), 0

    def step(self, t, dt):
        kerb_order = traci.lane.getLastStepVehicleIDs(self.kerb)  # lane order: deterministic, unlike a set
        kerb_ids = set(kerb_order)
        for follower, (merger, since) in list(self.yielding.items()):
            if merger not in kerb_ids or t - since >= self.max_yield:
                try:
                    traci.vehicle.setSpeed(follower, -1)
                except traci.TraCIException:
                    pass
                del self.yielding[follower]
        self.held_s += dt * len(self.yielding)
        through_pos = None
        busy = {m for m, _ in self.yielding.values()}
        for merger in kerb_order:
            if merger.startswith("92A_south.") or merger in self.skip:
                continue  # stop departures and lane-discovery changers have their own controllers
            if merger not in self.straight_on:
                route = traci.vehicle.getRoute(merger)
                self.straight_on[merger] = self.straight in route[traci.vehicle.getRouteIndex(merger):]
            if not self.straight_on[merger] or merger in busy:
                continue
            pos = traci.vehicle.getLanePosition(merger)
            if pos < self.zone_start or traci.vehicle.getSpeed(merger) > self.merger_speed:
                continue
            if through_pos is None:
                through_pos = {v: traci.vehicle.getLanePosition(v)
                               for v in traci.lane.getLastStepVehicleIDs(self.through)}
            candidates = [(pos - p, v) for v, p in through_pos.items()
                          if -2.0 <= pos - p <= self.behind and v not in self.yielding and v not in self.reserved
                          and not (self.once and (v, merger) in self.yielded)]
            if not candidates:
                continue
            follower = min(candidates)[1]
            key = (follower, merger)
            if key not in self.decided:
                self.decided[key] = random.Random(f"{self.seed}:{follower}:{merger}").random() < self.share
            if self.decided[key]:
                if key in self.yielded:
                    self.repeat_holds += 1
                self.yielded.add(key)
                traci.vehicle.setSpeed(follower, 0.0)
                self.yielding[follower] = (merger, t)
                busy.add(merger)
                self.stops += 1

    def report(self):
        return (f"merge_courtesy: {self.stops} courtesy stops, {self.held_s:.1f} vehicle-seconds held, "
                f"{self.repeat_holds} repeat stops of a driver for the same merger"
                f"{' (once per pair)' if self.once else ''}")


class LaneDiscovery:
    """ASSUMED (Thomas note 31, to be counted on site): drivers turning from `approach` into `edge` learn the lane
    use only after the turn. A share `unaware_share` of them pick one of `turn_lanes` before the turn: at random,
    or (with `wrong_pick_share`) the lane that is wrong for their route with that probability. The share can be
    given per needed lane ({"2": 0.2, "1": 0}: a fifth of those going straight take the right lane, nobody who
    turns right takes the left one); `wrong_unintended` then counts drivers who missed the lane they picked.
    `discover_m` after the turn they see the sign; if they are in the wrong lane for their route (`need`: next
    edge -> lane index on `edge`) they brake to `changer_speed_ms` and ask for the other lane.
    - Cooperation (`cooperation_scope`): "neighbours" (default) - only the drivers in the target lane next to an
      actual changer (from `behind_m` behind to `ahead_m` ahead of it) are uncooperative (lcCooperative
      `cooperation`), except those who let this changer in (share `courtesy_share`, drawn per pair); "edge" - the
      first version: every driver on `edge` drawn once.
    - Not across `give_up_m` before the end of `edge` (null: never): the driver stays in its lane and takes that
      lane's way on, then the fastest route to its destination (no stop at the lane split).
    - `stop_at_m` (null: no forced stop): stop there until a gap; `max_stop_s` (null: no limit): then force in.
      A forced entry makes the nearest driver behind in the target lane hold (`yield_hold_s` at most), so the
      next time that queue moves a gap opens ("with horns and lights"); null: no one holds, the changer waits
      for a gap of its own. The changer stays under control on `also_edges` (the short stub to the lane split).
    - `swap_pairs` (default false): two changers standing side by side, each in the lane the other needs, block
      each other for good in a lane-based model (neither fits in beside the other). After both stood
      `max_stop_s` they exchange lanes in one step: a stand-in for the diagonal squeeze real drivers manage.
    The note-19 merge courtesy (MergeCourtesy) leaves these changers alone, and a driver it holds for another
    merger is not also made uncooperative here, so no driver is handled twice. No zipper: a normal lane change
    into a moving lane. The report lists every standstill of a changer."""
    FORCE_MODE = 0b010101010101 & ~0b1100000000 | 0b0100000000  # TraCI change avoids only immediate collisions

    def __init__(self, cfg, seed, courtesy=None):
        self.approach, self.edge = cfg["approach"], cfg["edge"]
        self.turn_lanes, self.need = cfg["turn_lanes"], cfg["need"]
        self.share, self.discover, self.stop_at = cfg["unaware_share"], cfg.get("discover_m", 5.0), cfg.get("stop_at_m")
        self.max_stop, self.give_up = cfg.get("max_stop_s"), cfg.get("give_up_m")
        self.wrong_pick = cfg.get("wrong_pick_share")  # null: an unaware driver picks either turn lane at random
        self.scope = cfg.get("cooperation_scope", "neighbours")
        self.yield_hold, self.also = cfg.get("yield_hold_s"), list(cfg.get("also_edges", []))
        self.swap = cfg.get("swap_pairs", False)
        self.picked = {}  # driver -> (lane its route needs, lane it picked), if wrong_pick_share is given per lane
        self.held = {}  # target-lane driver -> (changer, since) held for a forced entry
        self.held_pairs = set()  # (changer, driver): each driver holds at most once for each changer
        self.behind, self.ahead = cfg.get("behind_m", 30.0), cfg.get("ahead_m", 5.0)
        self.changer_speed, self.coop = cfg.get("changer_speed_ms", 3.0), str(cfg.get("cooperation", 0.0))
        self.courtesy = cfg.get("courtesy_share", 0.3)
        self.merge = courtesy
        self.seed = seed
        self.seen, self.unaware, self.changing, self.on_edge = set(), {}, {}, set()
        self.uncoop = {}  # driver -> its own lcCooperative, restored when no changer is next to it any more
        self.stand_since, self.stands, self.forced = {}, [], 0
        self.stats = {"turners": 0, "unaware": 0, "wrong_after_turn": 0, "changed": 0, "stopped": 0,
                      "rerouted": 0, "stall_s": 0.0, "not_changed": 0, "uncooperative_neighbours": 0,
                      "let_in_draws": 0}
        self.stopped, self.forcing, self.made_uncoop = set(), set(), set()
        lanes = set(traci.lane.getIDList())
        self.length = traci.lane.getLength(f"{self.edge}_0") if f"{self.edge}_0" in lanes else None

    def target(self, vid):
        route = traci.vehicle.getRoute(vid)[traci.vehicle.getRouteIndex(vid):]
        if self.edge not in route:
            return None
        return next((lane for e, lane in self.need.items() if e in route), None)

    def finish(self, vid, counter):
        v = traci.vehicle
        if vid in self.stand_since:
            self.stands.append(traci.simulation.getTime() - self.stand_since.pop(vid))
        self.changing.pop(vid, None)
        self.unaware.pop(vid, None)
        if self.merge:
            self.merge.skip.discard(vid)
        for f, (changer, _) in list(self.held.items()):
            if changer == vid:
                self.release(f)
        self.stats[counter] = self.stats.get(counter, 0) + 1
        try:
            v.setSpeed(vid, -1)
            v.setLaneChangeMode(vid, 1621)
        except traci.TraCIException:
            pass

    def release(self, f):
        self.held.pop(f, None)
        if self.merge:
            self.merge.reserved.discard(f)
        try:
            traci.vehicle.setSpeed(f, -1)
        except traci.TraCIException:
            pass

    def hold_follower(self, vid, idx, need, t):
        """The nearest driver behind the changer in the target lane holds, once per changer and driver."""
        v = traci.vehicle
        if any(c == vid for c, _ in self.held.values()):
            return
        side = v.getLeftFollowers(vid) if need > idx else v.getRightFollowers(vid)
        side = [(d, f) for f, d in side if f and f not in self.held and (vid, f) not in self.held_pairs
                and v.getLaneIndex(f) == need]
        held_by_merge = set(self.merge.yielding) if self.merge else set()
        side = [(d, f) for d, f in side if f not in held_by_merge]
        if not side:
            return
        f = min(side)[1]
        self.held_pairs.add((vid, f))
        v.setSpeed(f, 0.0)
        self.held[f] = (vid, t)
        if self.merge:
            self.merge.reserved.add(f)
        self.stats["held_for_entry"] = self.stats.get("held_for_entry", 0) + 1

    def swap_pairs(self, t):
        v = traci.vehicle
        wait = self.max_stop or 0.0
        standing = sorted(x for x in self.changing if x in self.stand_since and t - self.stand_since[x] >= wait)
        done = set()
        for i, a in enumerate(standing):
            for b in standing[i + 1:]:
                if a in done or b in done:
                    continue
                ra, rb = v.getRoadID(a), v.getRoadID(b)
                if ra != rb or ra.startswith(":"):
                    continue
                la, lb = v.getLaneIndex(a), v.getLaneIndex(b)
                pa, pb = v.getLanePosition(a), v.getLanePosition(b)
                if la == self.changing[b] and lb == self.changing[a] and \
                        abs(pa - pb) < max(v.getLength(a), v.getLength(b)):
                    v.moveTo(a, f"{ra}_{lb}", pa)
                    v.moveTo(b, f"{ra}_{la}", pb)
                    done |= {a, b}
                    self.stats["swapped_pairs"] = self.stats.get("swapped_pairs", 0) + 1

    def reroute(self, vid, idx):
        """Stay in the lane: take the edge that lane leads to, then the fastest way to the destination."""
        v = traci.vehicle
        route = v.getRoute(vid)
        here = v.getRouteIndex(vid)
        lane_next = next((e for e, lane in self.need.items() if lane == idx), None)
        if lane_next is None:
            return False
        try:
            rest = route[here:]
            split = next(k for k, e in enumerate(rest) if e in self.need)  # the edge after the lane split
            head = rest[:split]
            tail = traci.simulation.findRoute(lane_next, route[-1], vType=v.getTypeID(vid)).edges
            if not tail:
                return False
            v.setRoute(vid, list(head) + list(tail))
            v.changeLane(vid, idx, 0.0)
        except (StopIteration, traci.TraCIException):
            return False
        return True

    def neighbours(self, t):
        """Target-lane drivers next to each changer; returns the set that is uncooperative this step."""
        v = traci.vehicle
        held = set(self.merge.yielding) if self.merge else set()
        out = set()
        for vid, need in self.changing.items():
            try:
                pos = v.getLanePosition(vid)
            except traci.TraCIException:
                continue
            lane = f"{self.edge}_{need}"
            for n in traci.lane.getLastStepVehicleIDs(lane):
                d = pos - v.getLanePosition(n)
                if not -self.ahead <= d <= self.behind or n in held:
                    continue
                self.stats["let_in_draws"] += 1
                if random.Random(f"{self.seed}:{n}:{vid}:courtesy").random() >= self.courtesy:
                    out.add(n)
        return out

    def step(self, t, dt):
        v = traci.vehicle
        for vid in traci.edge.getLastStepVehicleIDs(self.approach):
            if vid in self.seen or v.getVehicleClass(vid) != "passenger":
                continue
            self.seen.add(vid)
            if self.target(vid) is None:
                continue
            self.stats["turners"] += 1
            r = random.Random(f"{self.seed}:{vid}:lane_discovery")
            if r.random() < self.share:
                if self.wrong_pick is None:
                    lane = r.choice(self.turn_lanes)
                else:
                    need = self.target(vid)
                    others = [x for x in self.turn_lanes if x != need]
                    share = self.wrong_pick.get(str(need), 0.0) if isinstance(self.wrong_pick, dict) else self.wrong_pick
                    lane = r.choice(others) if r.random() < share and others else need
                    if isinstance(self.wrong_pick, dict):
                        self.picked[vid] = (need, lane)
                self.unaware[vid] = lane
                self.stats["unaware"] += 1
                v.changeLane(vid, lane, 300.0)  # holds the lane through the turn; strategic changes yield to it
        now = set(traci.edge.getLastStepVehicleIDs(self.edge))
        area = set(now)
        for e in self.also:
            area |= set(traci.edge.getLastStepVehicleIDs(e))
        for f, (changer, since) in list(self.held.items()):
            if changer not in self.changing or t - since >= self.yield_hold:
                self.release(f)
        if self.swap:
            self.swap_pairs(t)
        if self.scope == "edge":
            for vid in now - self.on_edge:
                if v.getVehicleClass(vid) in ("passenger", "truck") and \
                        random.Random(f"{self.seed}:{vid}:courtesy").random() >= self.courtesy:
                    v.setParameter(vid, "laneChangeModel.lcCooperative", self.coop)
        self.on_edge = now
        for vid, lane in list(self.unaware.items()):
            if vid not in area:
                if vid in self.changing:
                    try:
                        if v.getRoadID(vid).startswith(":") and self.also:
                            continue  # crossing the node to the stub
                    except traci.TraCIException:
                        pass
                    self.finish(vid, "left_without_change")  # left the edge (or the network) without getting across
                continue
            if vid not in now and vid not in self.changing:
                continue
            pos = v.getLanePosition(vid) + (0.0 if vid in now else (self.length or 0.0))
            idx = v.getLaneIndex(vid)
            # on the stub the arm is behind the route index, so keep the lane chosen at discovery
            need = self.changing[vid] if vid in self.changing else self.target(vid)
            if vid not in self.changing:
                if pos < self.discover:
                    continue
                del self.unaware[vid]
                if need is None or idx == need:
                    v.changeLane(vid, idx, 0.0)  # release the hold
                    continue
                self.stats["wrong_after_turn"] += 1
                if self.picked.get(vid, (None, idx))[1] != idx:
                    self.stats["wrong_unintended"] = self.stats.get("wrong_unintended", 0) + 1
                self.changing[vid] = need
                self.unaware[vid] = lane
                if self.merge:
                    self.merge.skip.add(vid)
                v.changeLane(vid, need, 120.0)
                v.setSpeed(vid, self.changer_speed)
                continue
            speed = v.getSpeed(vid)
            if speed < 0.1:
                self.stand_since.setdefault(vid, t)
            elif vid in self.stand_since:
                self.stands.append(t - self.stand_since.pop(vid))
            if idx == need:
                self.finish(vid, "changed")
                continue
            if self.give_up is not None and self.length and pos >= self.length - self.give_up:
                if self.reroute(vid, idx):
                    self.finish(vid, "rerouted")
                    continue
            if self.stop_at is not None and pos >= self.stop_at and vid not in self.stopped:
                self.stopped.add(vid)
                self.stats["stopped"] += 1
                v.setSpeed(vid, 0.0)
            if speed < 0.1:
                self.stats["stall_s"] += dt
                if self.max_stop is not None and t - self.stand_since[vid] >= self.max_stop and vid not in self.forcing:
                    self.forcing.add(vid)
                    self.forced += 1
                    v.setLaneChangeMode(vid, self.FORCE_MODE)
                    v.changeLane(vid, need, 600.0)
                    v.setSpeed(vid, self.changer_speed)
                if vid in self.forcing and self.yield_hold:
                    self.hold_follower(vid, idx, need, t)
        if self.scope == "neighbours":
            alive = set(v.getIDList())
            current = self.neighbours(t)
            for n in current - set(self.uncoop):
                self.uncoop[n] = v.getParameter(n, "laneChangeModel.lcCooperative") or "1.0"
                v.setParameter(n, "laneChangeModel.lcCooperative", self.coop)
                if n not in self.made_uncoop:
                    self.made_uncoop.add(n)
                    self.stats["uncooperative_neighbours"] += 1
            for n in set(self.uncoop) - current:
                old = self.uncoop.pop(n)
                if n in alive:
                    v.setParameter(n, "laneChangeModel.lcCooperative", old)

    def report(self):
        self.stats["not_changed"] = len(self.changing)
        stands = sorted(self.stands)
        self.stats.update({"forced_in": self.forced, "standstills": len(stands),
                           "standstill_median_s": stands[len(stands) // 2] if stands else 0,
                           "standstill_p95_s": stands[min(len(stands) - 1, int(0.95 * len(stands)))] if stands else 0,
                           "standstill_max_s": stands[-1] if stands else 0,
                           "standstill_hist_s": {f"{lo}-{hi}": sum(lo <= x < hi for x in stands)
                                                 for lo, hi in ((0, 5), (5, 10), (10, 15), (15, 30), (30, 10**6))}})
        return "lane_discovery: " + json.dumps({k: round(x, 1) if isinstance(x, float) else x for k, x in self.stats.items()})


def rear_clear(v, bus, follower):
    return v.getLanePosition(bus) - v.getLength(bus) - v.getLanePosition(follower) >= 3


class RightTurnQueue:
    """ASSUMED: drivers pulling out around the 92A leave 3 m behind its rear
    when there is no room ahead to turn back. They still block the through
    lane, but SUMO need not swap a car and an 18 m bus at the lane end."""
    def __init__(self, courtesy):
        self.courtesy = courtesy
        self.limit = traci.busstop.getEndPos("heldenplatz_5702") - 18 - 3
        self.waiting = {}
        self.durations = []
        self.returned = {}

    def step(self, t, dt):
        v = traci.vehicle
        keep = set()
        kerb = traci.lane.getLastStepVehicleIDs("85704885_1")
        bus_present = any(i.startswith("92A_south.") and v.getLanePosition(i) >= self.limit for i in kerb)
        if bus_present:
            for i in traci.lane.getLastStepVehicleIDs("85704885_2"):
                pos = v.getLanePosition(i)
                if pos > self.limit + 1 or "4895013#1" not in v.getRoute(i)[v.getRouteIndex(i):]:
                    continue
                speed = v.getSpeed(i)
                if i in self.waiting or pos + speed * dt + speed**2 / (2 * v.getDecel(i)) >= self.limit - 0.5:
                    self.waiting.setdefault(i, t)
                    keep.add(i)
                    v.setSpeed(i, 0)
                    v.changeLane(i, 1, dt)
        for i in sorted(self.waiting.keys() - keep):
            self.durations.append(t - self.waiting.pop(i))
            if bus_present and i in kerb:
                # A driver who made it back stays in the turn lane behind this bus.
                self.returned[i] = v.getLaneChangeMode(i)
                v.setLaneChangeMode(i, 512)
            if not self.courtesy or i not in self.courtesy.yielding:
                v.setSpeed(i, -1)

        if not bus_present:
            for i, mode in self.returned.items():
                v.setLaneChangeMode(i, mode)
            self.returned.clear()

    def report(self):
        return f"right-turn waits at 5702 (s): {self.durations}"


class StopDeparture:
    """ASSUMED signal in the last 2 s of dwell, nearest follower within 35 m of
    the rear yields until the bus merges. At inline 8590 this is the same lane."""
    def __init__(self, courtesy):
        self.courtesy = courtesy
        lanes = set(traci.lane.getIDList())
        stop_lane = traci.busstop.getLaneID("heldenplatz_8590")
        self.targets = {"heldenplatz_8590": (stop_lane, ("93A_west.", "98A_west."))}
        if "85704885_2" in lanes:
            self.targets["heldenplatz_5702"] = ("85704885_2", ("92A_south.",))
        self.active = {}
        self.count = dict.fromkeys(self.targets, 0)
        self.held = set()
        self.signals = {}

    def step(self, t, dt):
        v = traci.vehicle
        for stop, (lane, prefixes) in self.targets.items():
            for bus in traci.busstop.getVehicleIDs(stop):
                if bus.startswith(prefixes) and bus not in self.active:
                    stops = v.getStops(bus, 1)
                    if stops and stops[0].duration <= 2:
                        self.signals[bus] = t
                        self.active[bus] = (stop, lane, None)
        hold = set()
        for bus, (stop, lane, follower) in list(self.active.items()):
            # On the single-lane approach release once the bus clears the stop.
            if (v.getLaneID(bus) != traci.busstop.getLaneID(stop)
                    or (stop == "heldenplatz_8590" and v.getLanePosition(bus) > traci.busstop.getEndPos(stop) + 2)):
                v.setSignals(bus, -1)
                del self.active[bus]
                continue
            v.setSignals(bus, v.getSignals(bus) & ~5 | 2)  # left indicator
            if stop == "heldenplatz_5702":
                # Only 0.64 m remains before the internal link. Wait here rather
                # than entering the right-turn lane and getting teleported.
                hold.add(bus)
                if not v.isStopped(bus):
                    v.changeLane(bus, 2, dt)  # default SUMO safety checks
            ids = traci.lane.getLastStepVehicleIDs(lane)
            if follower not in ids or not rear_clear(v, bus, follower):
                rear = v.getLanePosition(bus) - v.getLength(bus)
                candidates = [(rear - v.getLanePosition(i), i) for i in ids if i != bus]
                follower = min((pair for pair in candidates if 3 <= pair[0] <= 35),
                               default=(None, None))[1]
                if follower:
                    self.count[stop] += 1
                    self.active[bus] = (stop, lane, follower)
            if follower is not None:
                hold.add(follower)
        for i in sorted(self.held - hold):
            if not self.courtesy or i not in self.courtesy.yielding:
                v.setSpeed(i, -1)
        for i in sorted(hold):
            v.setSpeed(i, 0)
        self.held = hold

    def report(self):
        return f"stop_departure: {self.count}, signals: {self.signals}"


class OfficerOnDemand:
    """The officer at the police zebra stops traffic only when somebody waits (concept today_officer_demand).
    Programme phases: 0 zebra, 1 cars go, 2 amber, 3 people cross, 4 all stop (crossing clears), 5 zebra. During the officer's time (phase 1 at
    its start until `end`) this controller switches 1 -> 2 -> 3 -> 4 -> 1: after `react_s` with somebody waiting, but
    not before cars had `release_min_s`; 3 ends once nobody waits and nobody is on the crossing, or after
    `stop_max_s`; cars go only when the crossing is clear."""

    def __init__(self, cfg):
        self.tls, self.crossing, self.end = cfg["tls"], cfg["crossing"], cfg["end"]
        self.react, self.release, self.longest = cfg["react_s"], cfg["release_min_s"], cfg["stop_max_s"]
        self.amber = cfg["amber_s"]
        self.areas = cfg["walking_areas"]
        self.active, self.since, self.waiting_since, self.stops = False, 0.0, None, []

    def go(self, phase, t):
        traci.trafficlight.setPhase(self.tls, phase)
        traci.trafficlight.setPhaseDuration(self.tls, 100000)
        self.phase, self.since = phase, t

    def step(self, t, dt):
        if not self.active:
            if t < self.end and traci.trafficlight.getPhase(self.tls) == 1:
                self.active = True
                self.go(1, t)
            return
        on = traci.edge.getLastStepPersonIDs(self.crossing)
        waiting = [p for a in self.areas for p in traci.edge.getLastStepPersonIDs(a)
                   if traci.person.getNextEdge(p) == self.crossing]
        self.waiting_since = (self.waiting_since if self.waiting_since is not None else t) if waiting else None
        held = t - self.since
        if self.phase == 1:
            if t >= self.end:
                self.active = False
                self.go(5, t)
            elif waiting and t - self.waiting_since >= self.react and held >= self.release:
                self.go(2, t)
        elif self.phase == 2 and held >= self.amber:
            self.go(3, t)
        elif self.phase == 3 and (held >= self.longest or (not waiting and not on and held >= self.react)):
            self.started = self.since
            self.go(4, t)
        elif self.phase == 4 and not on:
            self.stops.append((self.started, round(t - self.started, 1)))
            self.go(1, t)

    def report(self):
        lengths = [s for _, s in self.stops]
        mean = round(sum(lengths) / len(lengths), 1) if lengths else None
        return "officer_on_demand: " + json.dumps({"stops": len(lengths), "stop_s_mean": mean, "log": self.stops})


class CrossingsOnCall:
    """Crossings whose people's green comes only when somebody waits (behaviour.crossings_on_call).
    Two modes:
    - fixed-slot skip (default): fixed programmes run on; when car green is about to end and nobody waits,
      it lasts one cycle longer so step with other signals stays.
    - demand-actuated + synced (when max_wait_s is set): rests in car green indefinitely while nobody waits;
      once somebody waits, triggers amber/pedestrian green after min_car_green_s at the next synced offset
      (sync_period_s / sync_offsets), or at latest max_wait_s - 5 s after button press."""

    def __init__(self, cfg):
        self.groups, self.log = [], {}
        for group in cfg:
            crossings, areas = set(), set()
            nodes = group.get("nodes") or {}
            for tls in group["tls"]:
                node = nodes.get(tls, tls)
                crossings |= {e for e in traci.edge.getIDList() if e.startswith(f":{node}_c")}
                areas |= {e for e in traci.edge.getIDList() if e.startswith(f":{node}_w")}
                self.log[tls] = [0, 0]  # cycles with people's green, cycles without
            state = {"in_green": False, "green_since": 0.0, "call_since": None}
            self.groups.append((group, crossings, areas, state))

    def _waiting(self, crossings, areas, include_on_crossing=True):
        if include_on_crossing and any(traci.edge.getLastStepPersonIDs(c) for c in crossings):
            return True
        return any(
            traci.person.getNextEdge(p) in crossings
            for a in areas for p in traci.edge.getLastStepPersonIDs(a))

    def step(self, t, dt):
        for group, crossings, areas, st in self.groups:
            signals, green, cycle = group["tls"], group["green_phase"], group["cycle_s"]
            if "max_wait_s" in group:
                tls = signals[0]
                ph = traci.trafficlight.getPhase(tls)
                ped_green = green[tls] + 3
                if ph == ped_green:
                    st["call_since"] = None
                elif self._waiting(crossings, areas, include_on_crossing=False):
                    if st["call_since"] is None:
                        st["call_since"] = t
                if ph == green[tls]:
                    if not st["in_green"]:
                        st["in_green"], st["green_since"] = True, t
                    if not self._waiting(crossings, areas, include_on_crossing=False):
                        st["call_since"] = None
                    min_g = group.get("min_car_green_s", 25.0)
                    max_w = group["max_wait_s"]
                    period = group.get("sync_period_s")
                    offsets = group.get("sync_offsets") or []
                    trigger = False
                    if st["call_since"] is not None and t - st["green_since"] >= min_g:
                        if t - st["call_since"] >= max_w - 5.0:
                            trigger = True
                        elif period and any(abs((t % period) - o) < dt for o in offsets):
                            trigger = True
                    if trigger:
                        self.log[tls][0] += 1
                        st["in_green"] = False
                        st["call_since"] = None
                        for s_tls in signals:
                            traci.trafficlight.setPhase(s_tls, green[s_tls] + 1)
                    elif traci.trafficlight.getNextSwitch(tls) - t <= 2 * dt:
                        self.log[tls][1] += 1
                        for s_tls in signals:
                            traci.trafficlight.setPhaseDuration(s_tls, 60.0)
                else:
                    st["in_green"] = False
                continue
            called = None
            for tls in signals:
                if traci.trafficlight.getPhase(tls) != green[tls] or traci.trafficlight.getNextSwitch(tls) - t > dt:
                    continue
                if called is None:
                    called = self._waiting(crossings, areas)
                self.log[tls][0 if called else 1] += 1
                if not called:
                    traci.trafficlight.setPhaseDuration(tls, traci.trafficlight.getNextSwitch(tls) - t + cycle)

    def report(self):
        return "crossings_on_call: " + json.dumps({k: {"cycles_called": a, "cycles_skipped": b}
                                                   for k, (a, b) in self.log.items()})


class BusPriority:
    def __init__(self, cfg):
        self.tls, self.edges, self.to_edge = cfg["tls"], cfg["approach_edges"], cfg["to_edge"]
        self.detect = cfg.get("detect_m", 120.0)
        self.bus_phases = cfg["bus_phases"] if "bus_phases" in cfg else [cfg["bus_phase"]]
        self.early, self.min_green = set(cfg.get("early_phases", [])), cfg.get("min_green_s", 10.0)
        self.max_ext = cfg.get("max_extension_s", 12.0)
        self.lengths = {e: traci.lane.getLength(f"{e}_0") for e in self.edges}
        self.phase, self.phase_start, self.extended = None, 0.0, 0.0
        self.calls = self.extensions = self.early_greens = 0
        self.ext_s = 0.0
        self.served = set()
        self.wants = {}

    def requesting(self):
        """Distance (m) to the stop line of the nearest bus that wants the bus phase, or None."""
        best = None
        for i, edge in enumerate(self.edges):
            for v in traci.edge.getLastStepVehicleIDs(edge):
                if traci.vehicle.getVehicleClass(v) != "bus" or v in self.served:
                    continue
                if v not in self.wants:
                    route = traci.vehicle.getRoute(v)
                    self.wants[v] = self.to_edge in route[traci.vehicle.getRouteIndex(v):]
                if not self.wants[v]:
                    continue
                dist = self.lengths[edge] - traci.vehicle.getLanePosition(v) + sum(self.lengths[e] for e in self.edges[i + 1:])
                if dist <= self.detect and (best is None or dist < best[0]):
                    best = (dist, v)
        return best

    def step(self, t, dt):
        phase = traci.trafficlight.getPhase(self.tls)
        if phase != self.phase:
            if self.phase in self.bus_phases:
                self.extended = 0.0
            self.phase, self.phase_start = phase, t
        # a bus that reached the junction is served
        for v in traci.edge.getLastStepVehicleIDs(self.to_edge):
            self.served.add(v)
        request = self.requesting()
        if request is None:
            return
        dist, bus = request
        remaining = traci.trafficlight.getNextSwitch(self.tls) - t
        if phase in self.bus_phases:
            needed = dist / max(traci.vehicle.getSpeed(bus), 4.0) + 1.0
            if remaining < needed and remaining <= dt + 1e-6 and self.extended < self.max_ext:
                step = min(needed - remaining, 2.0, self.max_ext - self.extended)
                traci.trafficlight.setPhaseDuration(self.tls, remaining + step)
                self.extended += step
                self.ext_s += step
                if self.extended == step:
                    self.extensions += 1
        elif phase in self.early and t - self.phase_start >= self.min_green and remaining > dt + 1e-6:
            traci.trafficlight.setPhaseDuration(self.tls, dt)
            self.early_greens += 1

    def report(self):
        return (f"bus_priority: {self.extensions} green extensions ({self.ext_s:.1f} s), "
                f"{self.early_greens} early greens")


class PtBursts:
    """Thomas note 27: pupils leave arriving buses and trams in droves. Each pulse of pt_bursts.json (built by
    wide.py) releases one group at its stop: at dwell start (trigger stop), when the vehicle enters the stop
    edge (trigger edge, lines without a modelled stop) or at its timetable time (U2, and buses outside the
    simulated bus window). A vehicle that never gets there releases its group 15 minutes after its expected
    arrival. Spawn positions are spread over the stop with a draw seeded by the run seed and the pulse."""
    LATE_S = 900

    def __init__(self, pulses, seed):
        self.pending = list(pulses)
        self.seed = seed
        self.released = []
        self.failed = 0
        self.ways = {}  # person -> chosen way, for way_choice_ASSUMED and the reports
        self.dealt = {}  # (stop, kind) -> [people so far, {way: people so far}]

    def pick(self, stop, kind, ways):
        """Deals people to the ways one by one, always to the way furthest behind its share: no draw, so a small
        group splits as the shares say and every run of a variant splits alike."""
        dealt = self.dealt.setdefault((stop, kind), [0, {w["name"]: 0 for w in ways}])
        dealt[0] += 1
        way = max(ways, key=lambda w: w["share"] * dealt[0] - dealt[1][w["name"]])
        dealt[1][way["name"]] += 1
        return way

    def release(self, t, k, pulse, cause):
        rng = random.Random(f"{self.seed}:burst:{k}")
        n = 0
        for kind in ("child", "parent", "teen"):
            ways = pulse.get("ways", {}).get("child" if kind == "parent" else kind)
            dest_edge, dest_pos = pulse["destinations"][kind]
            for i in range(pulse[kind]):
                pid = f"pt_{pulse['stop']}_{kind}.{k}.{i}"
                way = self.pick(pulse["stop"], kind, ways) if ways else None
                edge, p0, p1 = (way or pulse)["spawn"]
                try:
                    pos = rng.uniform(p0, p1)
                    traci.person.add(pid, edge, pos, depart=-3, typeID=kind)
                    if way and way["via"]:
                        points, edges = [edge, *way["via"], dest_edge], [edge]
                        for a, b in zip(points, points[1:]):  # each leg starts with the edge the last one ended on
                            here = {"departPos": pos} if len(edges) == 1 else {}  # else they walk back to the edge's start
                            edges += [e for s in traci.simulation.findIntermodalRoute(a, b, modes="", pType=kind, **here)
                                      for e in s.edges][1:]
                        traci.person.appendWalkingStage(pid, edges, dest_pos)
                    else:
                        stages = traci.simulation.findIntermodalRoute(edge, dest_edge, modes="", pType=kind,
                                                                      departPos=pos, arrivalPos=dest_pos)
                        for stage in stages:
                            traci.person.appendStage(pid, stage)
                    if way:
                        self.ways[pid] = {"stop": pulse["stop"], "kind": kind, "way": way["name"]}
                    n += 1
                except traci.TraCIException:
                    self.failed += 1
        self.released.append({"stop": pulse["stop"], "line": pulse["line"], "time": round(t, 1),
                              "expected": pulse["expected"], "cause": cause, "people": n})

    def step(self, t, dt):
        if not self.pending:
            return
        alive = None
        keep = []
        for k, pulse in self.pending:
            trigger = pulse["trigger"]
            if trigger == "timetable" or t >= pulse["time"] + self.LATE_S:
                if t >= pulse["time"]:
                    self.release(t, k, pulse, "timetable" if trigger == "timetable" else "late")
                    continue
            else:
                if alive is None:
                    alive = set(traci.vehicle.getIDList())
                vid = pulse["vehicle"]
                if vid in alive and traci.vehicle.getRoadID(vid) == pulse["edge"] and \
                        (trigger == "edge" or traci.vehicle.isAtBusStop(vid)):
                    self.release(t, k, pulse, trigger)
                    continue
            keep.append((k, pulse))
        self.pending = keep

    def report(self):
        groups = [r["people"] for r in self.released]
        causes = {}
        for r in self.released:
            causes[r["cause"]] = causes.get(r["cause"], 0) + 1
        return (f"PtBursts: {len(self.released)} groups, {sum(groups)} people, largest {max(groups, default=0)}, "
                f"by cause {causes}, not released {len(self.pending)}, failed spawns {self.failed}\n"
                + "PtBurstsJSON " + json.dumps(self.released))


def main():
    gui = "--gui" in sys.argv[1:]
    if gui:
        if sys.platform == "darwin" and not os.getenv("DISPLAY"):
            os.environ["DISPLAY"] = ":0"  # XQuartz started outside the terminal
        parser = argparse.ArgumentParser(description="Replay a built seed with the scored controllers")
        parser.add_argument("--gui", type=Path, required=True, metavar="SEED_FOLDER")
        run = parser.parse_args().gui.resolve()
        config_file = run / "controllers.json"
        log_file = run / "gui.log"
        config = run.parent / "gui.sumocfg"
        seed = str(int(run.name.removeprefix("seed")))
        end = float(ET.parse(config).find("time/end").get("value"))
        arguments = ["-c", str(config), "--seed", seed, "--start", "false",
                     "--default.carfollowmodel", "Krauss", "--ignore-route-errors",
                     "--no-step-log", "--time-to-teleport", "300"]
    else:
        config_file, log_file = sys.argv[1], sys.argv[2]
        arguments = sys.argv[sys.argv.index("--") + 1:]
        seed = arguments[arguments.index("--seed") + 1]
        end = float(arguments[arguments.index("--end") + 1])
    arguments.extend(["--stop-output", str(Path(log_file).with_suffix(".stops.xml"))])
    arguments.extend(["--error-log", str(Path(log_file).with_suffix(".warnings.log"))])
    cfg = json.loads(Path(config_file).read_text())
    sumo = str(Path(sys.executable).parent / ("sumo-gui" if gui else "sumo"))
    # traci.start picks a free port and then launches SUMO; parallel runs could pick the same port and
    # drive each other's simulation. A machine-wide lock around the start keeps every run on its own port.
    with open(Path(tempfile.gettempdir()) / "aspern-wide-traci-start.lock", "w") as lock, open(log_file, "w") as log:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            traci.start([sumo, *arguments], stdout=log, **({"numRetries": 3} if gui else {}))
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)
    dt = traci.simulation.getDeltaT()
    controllers = []
    courtesy = MergeCourtesy(cfg["merge_courtesy"], seed) if cfg.get("merge_courtesy") else None
    if courtesy:
        controllers.append(courtesy)
    if cfg.get("bike_entry"):
        controllers.append(BikeEntry(cfg["bike_entry"]))
    if cfg.get("bus_priority"):
        controllers.append(BusPriority(cfg["bus_priority"]))
    if cfg.get("crossings_on_call"):
        controllers.append(CrossingsOnCall(cfg["crossings_on_call"]))
    if "85704885_2" in traci.lane.getIDList():
        controllers.append(RightTurnQueue(courtesy))
    controllers.append(StopDeparture(courtesy))
    if cfg.get("officer"):
        controllers.append(OfficerOnDemand(cfg["officer"]))
    if cfg.get("pt_bursts"):
        controllers.append(PtBursts(list(enumerate(cfg["pt_bursts"])), seed))
    if cfg.get("lane_discovery"):
        controllers.append(LaneDiscovery(cfg["lane_discovery"], seed, courtesy))
    # The actual signal states, recorded at every change. Controllers (bus priority, later actuated or timed
    # plans) move phases at run time, so the measures must not read the static programme clock.
    tls_ids = traci.trafficlight.getIDList()
    for tl in tls_ids:
        traci.trafficlight.subscribe(tl, [tc.TL_RED_YELLOW_GREEN_STATE])
    tls_states = {tl: [] for tl in tls_ids}
    while traci.simulation.getTime() < end:  # TraCI does not stop at --end by itself
        traci.simulationStep()
        t = traci.simulation.getTime()
        for controller in controllers:
            controller.step(t, dt)
        for tl, values in traci.trafficlight.getAllSubscriptionResults().items():
            state = values[tc.TL_RED_YELLOW_GREEN_STATE]
            changes = tls_states[tl]
            if not changes or changes[-1][1] != state:
                changes.append([t - dt, state])  # getTime() is the step's end; the state applied during it
    traci.close()
    if not gui:
        (Path(log_file).parent / "tls_states.json").write_text(
            json.dumps({"time": "step_start", "states": tls_states}, separators=(",", ":")))
        ways = {pid: w for c in controllers if isinstance(c, PtBursts) for pid, w in c.ways.items()}
        (Path(log_file).parent / "ways.json").write_text(json.dumps(ways, indent=0))
    with open(log_file, "a") as log:
        for controller in controllers:
            log.write(controller.report() + "\n")


if __name__ == "__main__":
    main()
