"""Turn bans on the map (OpenStreetMap restriction relations) against the connections in a built network.

    sim/.venv/bin/python sim/wide/mapped_turns.py today [net.xml]

Joining junction nodes on import can lose a ban, because the node the ban refers to disappears.
"""
import gzip
import re
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

import sumolib

from mapped_crossings import OSM, points

NEAR_M = 4.0  # the via node against the junction's outline


def bans():
    """[(relation, kind, from way, via node, to way, exempt vehicles)]; relations with a via way are returned apart."""
    root = ET.parse(gzip.open(OSM)).getroot()
    rows, other = [], []
    for rel in root.iter("relation"):
        tags = {t.get("k"): t.get("v") for t in rel.findall("tag")}
        kind = tags.get("restriction") or tags.get("restriction:motorcar") or tags.get("restriction:motor_vehicle")
        if not tags.get("type", "").startswith("restriction") or not kind:
            continue
        member = {}
        for m in rel.findall("member"):
            member.setdefault(m.get("role"), []).append((m.get("type"), m.get("ref")))
        via = member.get("via", [])
        if len(via) == 1 and via[0][0] == "node" and member.get("from") and member.get("to"):
            for _, a in member["from"]:
                for _, b in member["to"]:
                    rows.append((rel.get("id"), kind, a, via[0][1], b, tags.get("except", "")))
        else:
            other.append((rel.get("id"), kind))
    return rows, other


def way(edge):
    return re.match(r"-?(\d*)", edge.getID())[1]


class Map:
    """Ways and node positions, to find the road a ban means after the import has swallowed short pieces of it."""

    def __init__(self, net, net_path):
        root = ET.parse(gzip.open(OSM)).getroot()
        self.at = points(net_path)
        self.nodes, self.name = {}, {}
        for w in root.iter("way"):
            tags = {t.get("k"): t.get("v") for t in w.findall("tag")}
            if "highway" in tags:
                self.nodes[w.get("id")] = [n.get("ref") for n in w.findall("nd")]
                self.name[w.get("id")] = tags.get("name")
        self.present = {way(e) for e in net.getEdges()}

    def road(self, w, via):
        """The ways in the net that way `w` (leaving the via node) stands for: itself, or where it was swallowed by a
        joined junction, the ways of the same street that carry on from its far end."""
        seen, todo, out = {w}, [(w, via)], set()
        while todo:
            w, near = todo.pop()
            ends = self.nodes.get(w, [])
            if w in self.present or not ends:
                out.add(w)
                continue
            far = ends[-1] if ends[0] == near else ends[0]
            for x, nodes in self.nodes.items():
                if x not in seen and far in (nodes[0], nodes[-1]) and self.name[x] == self.name[w]:
                    seen.add(x)
                    todo.append((x, far))
        return out


def banned_but_open(net, net_path):
    """Connections open to cars that the map bans: [(relation, kind, from edge, to edge)]."""
    osm = Map(net, net_path)
    found = set()
    for rel, kind, a, via, b, _ in bans()[0]:
        if via not in osm.at:
            continue
        here = [n for n in net.getNodes() if abs(n.getCoord()[0] - osm.at[via][0]) < 60
                and abs(n.getCoord()[1] - osm.at[via][1]) < 60 and _covers(n, osm.at[via])]
        here = [n for n in here if n.getID() == via] or here  # the junction itself, not a crossing beside it
        from_ways, to_ways = osm.road(a, via), osm.road(b, via)
        for node in here:
            for e in node.getIncoming():
                if way(e) not in from_ways:
                    continue
                for to, cons in e.getOutgoing().items():
                    if not any(c.allows("passenger") and c.getFromLane().allows("passenger")
                               and c.getToLane().allows("passenger") for c in cons):
                        continue
                    back = to.getID().lstrip("-") == e.getID().lstrip("-")
                    if kind == "no_u_turn":
                        bad = back
                    elif kind.startswith("no_"):
                        bad = way(to) in to_ways and not back
                    else:  # only_...: every other way on
                        bad = way(to) not in to_ways
                    if bad:
                        found.add((rel, kind, e.getID(), to.getID()))
    return sorted(found)


def _covers(node, point):
    shape = node.getShape()
    if len(shape) < 3:
        return sumolib.geomhelper.distance(node.getCoord()[:2], point) < NEAR_M
    return (sumolib.geomhelper.isWithin(point, shape)
            or sumolib.geomhelper.distancePointToPolygon(point, shape, perpendicular=False) < NEAR_M)


def check(net, net_path, reasons):
    """Stops the build when a turn that the map bans is open to cars and not listed with a reason under
    banned_turns_open ({"from edge>to edge": reason})."""
    bad = [x for x in banned_but_open(net, net_path) if f"{x[2]}>{x[3]}" not in reasons]
    if bad:
        raise ValueError("turns that are banned on the map but open in the net (close them, or give a reason under "
                         "banned_turns_open): " + "; ".join(f"{a}>{b} ({k}, relation {r})" for r, k, a, b in bad))


if __name__ == "__main__":
    path = sys.argv[2] if len(sys.argv) > 2 else str(Path(__file__).resolve().parent / f"build/{sys.argv[1]}/net.xml")
    the_net = sumolib.net.readNet(path)
    for rel, kind, a, b in banned_but_open(the_net, path):
        print(f"{kind}  {a} ({the_net.getEdge(a).getName()}) > {b} ({the_net.getEdge(b).getName()})  relation {rel}")
