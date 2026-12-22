"""Signals: the programmes of a window, the timeline of signal states and the geometry of conflicting movements."""

import bisect
from collections import defaultdict
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET

from common import STEP, base
import build as builder


def scenario_signals(net, spec, scenario, folder):
    """Additional tlLogic file for this window: concept programmes named after the scenario,
    and pedestrian-only (scramble) phases added to netconvert's guessed programmes."""
    root = ET.Element("additional")
    for tls_id, plan in spec.get("signals", {}).items():
        if scenario in plan["programs"]:
            order = builder.link_groups(net, tls_id, plan["groups"])
            logic = ET.SubElement(root, "tlLogic", id=tls_id, type="static", programID=scenario,
                                  offset=str(plan.get("offset", 0)))
            for phase in plan["programs"][scenario]:
                ET.SubElement(logic, "phase", duration=str(phase["dur"]), state=builder.state(order, phase))
    for tls_id, scramble in spec.get("ped_scramble", {}).items():
        seconds = scramble.get(scenario)
        if not seconds:
            continue
        tls = net.getTLS(tls_id)
        programs = tls.getPrograms()
        program = programs[sorted(programs)[0]]
        links = sorted(tls.getConnections(), key=lambda c: c[2])
        size = max(c[2] for c in links) + 1
        ped = {c[2] for c in links if c[1].getEdge().getFunction() == "crossing"}
        logic = ET.SubElement(root, "tlLogic", id=tls_id, type="static", programID=f"{scenario}_scramble", offset="0")
        for phase in program.getPhases():
            ET.SubElement(logic, "phase", duration=str(phase.duration), state=phase.state)
        ET.SubElement(logic, "phase", duration="3", state="".join("r" for _ in range(size)))
        ET.SubElement(logic, "phase", duration=str(seconds),
                      state="".join("G" if i in ped else "r" for i in range(size)))
        ET.SubElement(logic, "phase", duration="5", state="".join("r" for _ in range(size)))
    path = folder / "signals.add.xml"
    base.write_xml(root, path)
    return path


def programmes(net_file, additional):
    """{signal: its programme} as SUMO uses them: the net's, replaced by the last one loaded from the additional files."""
    out = {}
    for path in (net_file, *additional):
        for logic in ET.parse(path).getroot().iter("tlLogic"):
            out[logic.get("id")] = (logic.get("type"), float(logic.get("offset", 0)),
                                    [(float(p.get("duration")), p.get("state")) for p in logic.iter("phase")])
    return out


def segments_intersect(p1, p2, q1, q2):
    def ccw(a, b, c):
        return (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0])
    return (ccw(p1, q1, q2) * ccw(p2, q1, q2) < 0) and (ccw(p1, p2, q1) * ccw(p1, p2, q2) < 0)


def crossing_foes(net, junction_id):
    """Internal vehicle lanes of a junction mapped to the crossings their path cuts."""
    node = net.getNode(junction_id)
    crossings = [e for e in net.getEdges(withInternal=True)
                 if e.getFunction() == "crossing" and e.getID().startswith(f":{junction_id}_c")]
    foes = defaultdict(set)
    for edge in net.getEdges(withInternal=True):
        if edge.getFunction() != "internal" or not edge.getID().startswith(f":{junction_id}_"):
            continue
        for lane in edge.getLanes():
            if not (lane.allows("passenger") or lane.allows("bus") or lane.allows("custom1")):
                continue
            shape = lane.getShape()
            for crossing in crossings:
                cshape = crossing.getLanes()[0].getShape()
                width = crossing.getLanes()[0].getWidth()
                # widen the crossing centre line into its two edges
                (ax, ay), (bx, by) = cshape[0], cshape[-1]
                length = math.hypot(bx - ax, by - ay) or 1
                nx, ny = -(by - ay) / length * width / 2, (bx - ax) / length * width / 2
                lines = [((ax, ay), (bx, by)), ((ax + nx, ay + ny), (bx + nx, by + ny)),
                         ((ax - nx, ay - ny), (bx - nx, by - ny))]
                if any(segments_intersect(shape[i], shape[i + 1], a, b)
                       for i in range(len(shape) - 1) for a, b in lines):
                    foes[lane.getID()].add(crossing.getID())
    return foes, {c.getID(): round(c.getLength(), 1) for c in crossings}


def approach_chain(net, stop_edge, length=600):
    """Upstream chain from a stop-line edge, following the straightest predecessor."""
    chain = [(stop_edge, 0.0)]
    edge = net.getEdge(stop_edge)
    offset = 0.0
    while offset < length:
        preds = [p for p in edge.getIncoming() if not p.getFunction() and p.getFromNode() != edge.getToNode()
                 and any(l.allows("passenger") for l in p.getLanes())]
        if not preds:
            break
        h = builder.speedrule.heading(edge.getShape(), at_end=False)
        pred = min(preds, key=lambda p: (builder.speedrule.angle(builder.speedrule.heading(p.getShape(), True), h),
                                         -p.getLaneNumber()))
        offset += edge.getLength()
        chain.append((pred.getID(), offset))
        edge = pred
    return chain


def car_cycle(phases, links):
    """The cycle a car movement sees: the longest gap between successive green starts of any of the given
    link indices in the cyclic programme [(duration, state)]. A programme that repeats its car phases twice
    (with pedestrian greens only every other time) has a car cycle of half its length."""
    total = sum(d for d, _ in phases)
    best = 0.0
    for i in links:
        starts, t, prev = [], 0.0, phases[-1][1][i] in "Gg" if i < len(phases[-1][1]) else False
        for dur, st in phases:
            green = i < len(st) and st[i] in "Gg"
            if green and not prev:
                starts.append(t)
            prev, t = green, t + dur
        if starts:
            gaps = [b - a for a, b in zip(starts, starts[1:])] + [starts[0] + total - starts[-1]]
            best = max(best, max(gaps))
    return best or total


class SignalTimeline:
    """The signal states a run actually showed (tls_states.json, written by traci_run.py at every change).
    Bus priority and any actuated or timed logic move phases at run time; the static programme clock
    (t mod cycle) is only the fallback for runs made before the recording existed."""

    def __init__(self, run):
        path = Path(run) / "tls_states.json"
        self.changes = {}
        if path.exists():
            data = json.loads(path.read_text())
            # the first recordings (no "states" key) stamped each state with the step's end time, one step late
            shift = 0.0 if "states" in data else STEP
            for tl, rows in data.get("states", data).items():
                self.changes[tl] = ([t - shift for t, _ in rows], [st for _, st in rows])

    def state(self, tl, t):
        if tl not in self.changes:
            return None
        times, states = self.changes[tl]
        i = bisect.bisect_right(times, t) - 1
        return states[max(i, 0)]
