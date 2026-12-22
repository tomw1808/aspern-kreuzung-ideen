"""Main junction: which part of a crossing the cars of each movement drive over, and how long people need to leave it.

The crossing's line runs from kerb to kerb. Every movement gets the stretch its lanes cover (from, to) in metres along that
line; a stretch beside a kerb reaches to the kerb. Nobody counts as safe on an island of the school arm: both end at the
zebra's edges (concepts/today/places/main_junction/patches/true-crossings.con.xml)."""
import math
import xml.etree.ElementTree as ET

from shapely.geometry import LineString, Point

BOX = "siegesplatz_junction"
WALK_MS = 0.9  # slow child; orchestrator's rule of 18 Dec 2026
HALF_LANE_M = 1.6
CYCLE_LANE_M = 2.7  # at the east end of the school arm: the cycle lane, without cars
CROSSING_OF = {"P_N": "c0", "P_E": "c1", "P_SW": "c3"}


def stretches(net, net_path, groups):
    """{crossing group: (length, {car group: (from, to)})} for the groups of the junction's signal plan."""
    from tools import intergreens
    tree = ET.parse(net_path).getroot()
    out = {}
    for people, name in CROSSING_OF.items():
        line = LineString(net.getEdge(f":{BOX}_{name}").getLanes()[0].getShape())
        found = {}
        for group, entries in groups.items():
            if group.startswith("P_") or group == "CYC_N":
                continue
            marks = []
            for link in intergreens.links_of(tree, entries):
                path = LineString(intergreens.path_points(net, tree, link)[0])
                part = path.buffer(HALF_LANE_M, cap_style=2).intersection(line)
                for piece in getattr(part, "geoms", [part]):
                    marks += [line.project(Point(p)) for p in piece.coords]
            if marks:
                found[group] = [min(marks), max(marks)]
        first, last = min(a for a, _ in found.values()), max(b for _, b in found.values())
        end = line.length - (CYCLE_LANE_M if people == "P_SW" else 0)
        for span in found.values():
            if span[0] - first < 1:
                span[0] = 0.0
            if last - span[1] < 1:
                span[1] = end
        out[people] = (line.length, {g: tuple(round(x, 1) for x in s) for g, s in found.items()})
    return out


def clearing_s(length, stretch):
    """Whole seconds from the end of the people's green until the cars on this stretch may get green: whoever starts in
    the last second at WALK_MS, from either side, has left it."""
    return math.ceil(max(stretch[1], length - stretch[0]) / WALK_MS)


def table(net, net_path, groups):
    """{(people, cars): seconds}"""
    return {(p, g): clearing_s(length, s) for p, (length, cars) in stretches(net, net_path, groups).items()
            for g, s in cars.items()}


def seconds(rows):
    """[{groups with green, full or giving way}] for every second of the cycle."""
    return [set(p.get("G", [])) | set(p.get("g", [])) for p in rows for _ in range(p["dur"])]


def given(rows, people, cars):
    """Seconds from the end of the people's green to the cars' next green; None when they share a green."""
    lit = seconds(rows)
    n = len(lit)
    if any(people in s and cars in s for s in lit):
        return None
    gaps = []
    for t in range(n):
        if people in lit[t] and people not in lit[(t + 1) % n]:
            gaps.append(next(k for k in range(1, n + 1) if cars in lit[(t + k) % n]) - 1)
    return min(gaps)
