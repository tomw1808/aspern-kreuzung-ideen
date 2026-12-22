"""Pedestrian crossings on the map (OpenStreetMap) against the crossings in a built network.

    sim/.venv/bin/python sim/wide/mapped_crossings.py today [net.xml]
"""
import gzip
import math
import re
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

import sumolib

MAX_M = 10.0  # a mapped point of the same road against the modelled crossing line
ON_LINE_M = 2.0  # this close it counts whatever way it is mapped on (the SW-arm crossing is on the turning lanes)
OSM = Path(__file__).resolve().parent / "osm/wide.osm.gz"


def utm(lon, lat, zone):
    """WGS84 to UTM (northern hemisphere), accurate to a few millimetres; pyproj is not installed."""
    a, f, k0 = 6378137.0, 1 / 298.257223563, 0.9996
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    phi, lam = math.radians(lat), math.radians(lon - (zone * 6 - 183))
    n = a / math.sqrt(1 - e2 * math.sin(phi) ** 2)
    t, c, b = math.tan(phi) ** 2, ep2 * math.cos(phi) ** 2, math.cos(phi) * lam
    m = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi) - 35 * e2 ** 3 / 3072 * math.sin(6 * phi))
    x = k0 * n * (b + (1 - t + c) * b ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * ep2) * b ** 5 / 120) + 500000
    y = k0 * (m + n * math.tan(phi) * (b * b / 2 + (5 - t + 9 * c + 4 * c * c) * b ** 4 / 24
                                      + (61 - 58 * t + t * t + 600 * c - 330 * ep2) * b ** 6 / 720))
    return x, y


def projection(net_path):
    """lon, lat -> network coordinates, from the net file's own location element."""
    with open(net_path) as stream:
        tag = next(line for line in stream if "<location" in line)
    dx, dy = map(float, re.search(r'netOffset="([^"]+)"', tag)[1].split(","))
    zone = int(re.search(r"\+zone=(\d+)", tag)[1])

    def xy(lon, lat):
        x, y = utm(float(lon), float(lat), zone)
        return x + dx, y + dy
    return xy


def points(net_path):
    """{node id: (x, y)} of every mapped node."""
    xy = projection(net_path)
    return {n.get("id"): xy(n.get("lon"), n.get("lat")) for n in ET.parse(gzip.open(OSM)).getroot().iter("node")}


def mapped(xy):
    """[(x, y, node id, tags, {ids of the ways through it})] of every mapped road crossing."""
    root = ET.parse(gzip.open(OSM)).getroot()
    rows = {}
    for node in root.iter("node"):
        tags = {t.get("k"): t.get("v") for t in node.findall("tag")}
        if tags.get("highway") == "crossing":
            rows[node.get("id")] = (*xy(node.get("lon"), node.get("lat")), node.get("id"), tags, set())
    for way in root.iter("way"):
        for ref in way.findall("nd"):
            if ref.get("ref") in rows:
                rows[ref.get("ref")][4].add(way.get("id"))
    return list(rows.values())


def car_crossings(net):
    return [e for e in net.getEdges(withInternal=True) if e.getFunction() == "crossing" and any(
        l.allows("passenger") or l.allows("bus") for x in e.getCrossingEdges() for l in x.getLanes())]


def same_road(edge, point):
    ways = {re.match(r"-?(\d*)", e.getID())[1] for e in edge.getCrossingEdges()}
    return bool(ways & point[4])  # not by name: two arms of one junction can share a street name


def match(net, net_path):
    """Pairs every crossing over a car or bus lane with at most one mapped crossing: of the same road
    within MAX_M, or right on its line.
    Returns ({edge id: (distance, mapped)}, [crossings without a mapped one], [mapped ones without a crossing])."""
    edges, points = car_crossings(net), mapped(projection(net_path))
    pairs = sorted((sumolib.geomhelper.distancePointToPolygon(p[:2], e.getShape()), i, j)
                   for i, e in enumerate(edges) for j, p in enumerate(points))
    pairs = [(d, i, j) for d, i, j in pairs if d <= ON_LINE_M or d <= MAX_M and same_road(edges[i], points[j])]
    found, taken = {}, set()
    for d, i, j in pairs:
        if i not in found and j not in taken:
            found[i] = (d, points[j])
            taken.add(j)
    return ({edges[i].getID(): v for i, v in found.items()}, [e for i, e in enumerate(edges) if i not in found],
            [p for j, p in enumerate(points) if j not in taken])


def check(net, net_path, reasons):
    """Stops the build when a crossing over car lanes is not on the map and not listed with a reason.
    `reasons`: {crossing id, or the start of one ending in *: why it is there}"""
    listed = lambda i: any(i == k or (k.endswith("*") and i.startswith(k[:-1])) for k in reasons)
    invented = [e for e in match(net, net_path)[1] if not listed(e.getID())]
    if invented:
        raise ValueError("crossings that are not on the map (remove them, or give a reason under crossings_not_mapped): "
                         + "; ".join(describe(e) for e in invented))


def describe(edge):
    s = edge.getShape()
    return (f"{edge.getID()} at {sum(q[0] for q in s) / len(s):.0f},{sum(q[1] for q in s) / len(s):.0f} over "
            f"{sorted({e.getName() for e in edge.getCrossingEdges()})} {[e.getID() for e in edge.getCrossingEdges()]}")


if __name__ == "__main__":
    path = sys.argv[2] if len(sys.argv) > 2 else str(Path(__file__).resolve().parent / f"build/{sys.argv[1]}/net.xml")
    found, invented, missing = match(sumolib.net.readNet(path, withInternal=True), path)
    for e in invented:
        print("NOT ON THE MAP", describe(e))
    for i, (d, p) in sorted(found.items(), key=lambda kv: -kv[1][0]):
        print(f"{d:5.1f} m  {i}  = {p[2]} {p[3].get('crossing')} {p[3].get('crossing:markings', '')}")
