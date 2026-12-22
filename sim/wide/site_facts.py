"""Facts Thomas confirmed on site, checked against every built network.

    sim/.venv/bin/python sim/wide/site_facts.py today [net.xml]

A concept that changes one of them on purpose names it under "site_facts_changed": {"fact": "reason"}.
"""
import json
import math
import sys
from pathlib import Path

import sumolib

import mapped_crossings

POLICE_MAX_M = 9.0  # the model's joined junction covers the mapped spot; 8 m is as close as a separate node gets
LIGHT_MAX_M = 10.0
SQUARE_MAX_DEG = 10.0
BESIDE_MAX_M = 4.0  # middle to middle: half of each crossing and a metre between them
BIBER = "cluster_13351099467_1821317132_1976707945_596140421_#4more"
SCHOOL_ARM = {"773655062", "-773655062", "85704885", "-85704885", "30154525#0", "-30154525#0", "30154525#0_s",
              "-30154525#0_s"}


def crossings(net, edges, near=None, radius=60.0):
    """Crossings over any of the edges, with their distance to a point."""
    out = []
    for e in net.getEdges(withInternal=True):
        if e.getFunction() == "crossing" and edges & {x.getID() for x in e.getCrossingEdges()}:
            d = sumolib.geomhelper.distancePointToPolygon(near, e.getShape()) if near else 0.0
            if d <= radius:
                out.append((e.getID(), d))
    return out


def targets(net, edge):
    """{target edge: lanes of `edge` from which cars may go there}."""
    return {to.getID(): {c.getFromLane().getIndex() for c in cons if c.allows("passenger")
                         and c.getFromLane().allows("passenger")}
            for to, cons in net.getEdge(edge).getOutgoing().items()}


def police_zebra(net, at):
    """first visit note 11, 18 Dec note 51: in its mapped place, and the only east-west crossing at this junction"""
    found = crossings(net, SCHOOL_ARM, at["1976707945"])
    return len(found) == 1 and found[0][1] <= POLICE_MAX_M, found


def no_left_from_benjowskigasse(net, at):
    """18 Dec note 43: from Benjowskigasse only straight on or right"""
    lanes = targets(net, "-1424798761#0").get("30154525#0")
    return not lanes, lanes


def loewenschule_crossings(net, at):
    """18 Dec note 54: crossings 2, 3 and 8 with pedestrian lights, none on the west side"""
    signalled = {c.getTo().getID() for e in net.getEdges(withInternal=True) if e.getFunction() == "walkingarea"
                 for cons in e.getOutgoing().values() for c in cons if c.getTLSID()}
    real = {"2 Oberdorfstraße": ({"89038706#4"}, "1033203135"), "3 Asperner Friedhofweg": ({"29281228#3"}, "13351119805"),
            "8 Langobardenstraße": ({"89038708#5"}, "13351099498"), "8 tracks": ({"59984993#1"}, "13351099499")}
    missing = [k for k, (edges, node) in real.items()
               if not any(d <= LIGHT_MAX_M and c in signalled for c, d in crossings(net, edges, at[node]))]
    west = crossings(net, {"89038709#0", "1042430081#0", "59984993#3", "769122260#15", "1455744418#3"},
                     at["1033203149"], 20.0)
    return not missing and not west, {"missing": missing, "west": west}


def loewenschule_friedhofweg_pavement(net, at):
    """18 Dec note 60: no pavement on the east side of Asperner Friedhofweg, so nobody walks there"""
    lanes = [l.getID() for l in net.getEdge("-29281228#3").getLanes() if l.allows("pedestrian")]
    return not lanes, lanes


def loewenschule_crossing_places(net, at):
    """18 Dec note 60: the zebra over Oberdorfstraße runs straight across, the one over Friedhofweg beside the cycle path's"""
    def line(edge):
        (c, _), = crossings(net, {edge})
        return net.getEdge(c).getShape()

    def direction(a, b):
        return math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    north, south = line("89038706#4"), line("29281228#3")
    road = net.getEdge("89038706#4").getLanes()[-1].getShape()
    off = abs((direction(north[0], north[-1]) - direction(road[0], road[1])) % 180 - 90)
    cycle = at["1834959272"]  # the cycle crossing's middle
    middle = [(a + b) / 2 for a, b in zip(south[0][:2], south[-1][:2])]
    apart = math.dist(middle, cycle)
    seen = {"north, degrees off a right angle": round(off, 1), "south, metres from the cycle crossing": round(apart, 1)}
    return off <= SQUARE_MAX_DEG and apart <= BESIDE_MAX_M and middle[1] < cycle[1], seen


def kerb_lane_right_only(net, at):
    """first visit notes 1 and 25: southbound on the school arm the kerb lane only turns right, one lane goes straight"""
    to = targets(net, "773655062")
    return to.get("30154525#0") == {2} and 1 in to.get("4895013#1", set()), to


def stop_5702(net, at):
    """first visit note 13: the bus stop is in the kerb lane just before the Biberhaufenweg junction"""
    import wide  # the stop as the simulation places it
    stop = at["stops"].get("heldenplatz_5702", {})
    placed = wide.fit_stop(net, {**wide.base_stop_5702(), **stop})
    lane = net.getLane(placed["lane"])
    left = lane.getLength() - float(placed["endPos"]) + net.getEdge("773655062").getLength()
    return placed["lane"] == "85704885_1" and left < 25, placed


FACTS = [police_zebra, no_left_from_benjowskigasse, loewenschule_crossings, loewenschule_friedhofweg_pavement,
         loewenschule_crossing_places, kerb_lane_right_only, stop_5702]


# Kerb to kerb along the mapped crossing, measured on the city's surface map (FMZK) with tools/crossing_lengths.py.
MAIN_CROSSINGS_M = {"c0": ("north-west arm, OSM way 354248126", 13.0), "c1": ("Siegesplatz arm, way 354248129", 18.2),
                    "c3": ("school arm, way 1427271100", 23.7)}
MAIN_CROSSINGS_TOLERANCE_M = 1.0


def main_junction_crossings(net, at):
    """18 Dec note 63: the main junction's three crossings are as long as on the city's surface map, within 1 m"""
    seen = {c: round(net.getEdge(f":siegesplatz_junction_{c}").getLength(), 1) for c in MAIN_CROSSINGS_M}
    return all(abs(seen[c] - real) <= MAIN_CROSSINGS_TOLERANCE_M for c, (_, real) in MAIN_CROSSINGS_M.items()), seen


FACTS.append(main_junction_crossings)


# The same for the crossings around it (18 Dec 2026). Oberdorfstraße (8.8 m in the model, 10.3 m on the map) stays as it is: less
# certain, because no crossing way is mapped there. {name: (mapped node, edges crossed, metres)}; an island counts as its own gap.
OTHER_CROSSINGS_M = {
    "Biberhaufenweg junction, west arm": ("596140421", {"4895013#1", "-4895013#1"}, 12.3),
    "Heustadelgasse zebra, southbound half": ("11032330375", {"30154525#1"}, 4.1),
    "Heustadelgasse zebra, northbound half": ("11032330375", {"-30154525#1"}, 5.0),
    "Heustadelgasse, east arm": ("1976706810", {"679519698#2", "-679519698#2"}, 10.3),
    "Langobardenstraße at the Löwenschule": ("13351099498", {"89038708#5"}, 10.3),
    "Aspernstraße north": ("13368083480", {"29286758#1"}, 17.8)}


def other_crossings(net, at):
    """18 Dec 2026: the crossings along Biberhaufenweg and Langobardenstraße are as long as on the city's surface map, within 1 m"""
    seen = {}
    for name, (node, edges, _) in OTHER_CROSSINGS_M.items():
        near = sorted(crossings(net, edges, at[node]), key=lambda c: c[1])
        seen[name] = round(net.getEdge(near[0][0]).getLength(), 1) if near else None
    return all(seen[n] is not None and abs(seen[n] - m) <= MAIN_CROSSINGS_TOLERANCE_M
               for n, (_, _, m) in OTHER_CROSSINGS_M.items()), seen


FACTS.append(other_crossings)


def lane_sign_at_the_petrol_station(net, at):
    """18 Dec 2026, picture of the lane sign: from the school to Erzherzog-Karl-Straße left | straight on | half right + right, buses also
    straight on from the right lane; cars that do it too are behaviour (model.json against_arrow)"""
    to = targets(net, "-1324721875")
    offences = {p["from_lane"] for p in at["against_arrow"] if p["from"] == "-1324721875"}
    bus = any(c.getFromLane().getIndex() == 0 and c.allows("bus")
              for e, cons in net.getEdge("-1324721875").getOutgoing().items() if e.getID() == "23410161#0" for c in cons)
    return (to.get("23410161#0") == {1} | offences and offences <= {0} and bus and to.get("-1342456268#3") == {2}
            and to.get("34697405#0") == {0} and to.get("4861074#0") == {0}), {**to, "against the sign": sorted(offences), "bus": bus}


FACTS.append(lane_sign_at_the_petrol_station)


def zip_merge(net, at):
    """18 Dec 2026, note 69: where a variant has the zip merge before the roundabout, both lanes lead into it with equal rights"""
    if not net.hasNode("k4_zip"):
        return True, "no zip merge in this variant"
    links = {lane.getIndex(): [(c.getToLane().getID(), c.getState()) for c in lane.getOutgoing()]
             for lane in net.getEdge("449054469").getLanes()}
    return (net.getNode("k4_zip").getType() == "zipper" and links == {0: [("1304850217_0", "Z")], 1: [("1304850217_0", "Z")]}), links


FACTS.append(zip_merge)


# Paved width on the city's surface map (FMZK) without the mapped cycle path on the same strip, measured across every 2 m: the width that
# nine tenths of the footway have. Strips that carry two footways of the model are left out: together those fill the real width.
FOOTWAYS_M = {"1188094589#1": 2.8, "1188094589#2": 3.6, "1188094588": 2.5, "1188094597#1": 3.0, "1188094599#1": 3.0}
MOVED_BY_THE_ROUNDABOUT = {"1188094589#2", "1188094597#1"}  # new lines beside the circle: they keep the assumed 2 m


def footway_widths(net, at):
    """18 Dec 2026: the footways of the school groups around the main junction are as wide as on the city's surface map"""
    circle = net.hasNode("k4_f_se")
    seen = {e: round(net.getEdge(e).getLanes()[0].getWidth(), 1) for e in FOOTWAYS_M}
    return all(abs(seen[e] - (2.0 if circle and e in MOVED_BY_THE_ROUNDABOUT else m)) < .05 for e, m in FOOTWAYS_M.items()), seen


FACTS.append(footway_widths)


def results(net, net_path, spec):
    at = mapped_crossings.points(net_path)
    at["stops"] = spec.get("bus_stops", {})
    at["against_arrow"] = spec.get("_against_arrow", [])
    for fact in FACTS:
        try:
            ok, seen = fact(net, at)
        except KeyError as missing:
            ok, seen = False, f"not in the network: {missing}"
        yield fact.__name__, ok, seen, fact.__doc__


def check(net, net_path, spec):
    changed = spec.get("site_facts_changed", {})
    bad = [f"{name} ({doc}): {seen}" for name, ok, seen, doc in results(net, net_path, spec)
           if not ok and name not in changed]
    if bad:
        raise ValueError("the network contradicts what was confirmed on site (correct it, or give a reason under "
                         "site_facts_changed): " + "; ".join(bad))


if __name__ == "__main__":
    import build
    path = sys.argv[2] if len(sys.argv) > 2 else str(Path(__file__).resolve().parent / f"build/{sys.argv[1]}/net.xml")
    spec, _ = build.merged_spec(sys.argv[1])
    spec["_against_arrow"] = json.loads((Path(path).parent / "against_arrow.json").read_text())
    for name, ok, seen, doc in results(sumolib.net.readNet(path, withInternal=True), path, spec):
        print("ok  " if ok else "FAIL", name, "" if ok else seen, f"[{doc}]")
