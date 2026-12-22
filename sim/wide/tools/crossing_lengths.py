#!/usr/bin/env python3
"""Every crossing over car lanes in a built network: its length in the model against the city's surface map.

    sim/.venv/bin/python sim/wide/tools/crossing_lengths.py NET [X0,X1,Y0,Y1]

Map length: along the mapped footway (OSM, footway=crossing; ways that continue each other are joined) from the kerb on one
side to the kerb on the other, so over everything that is not pavement: roadway, zebra, islands, parking, cycle lanes on the
roadway. Where no crossing way is mapped, the same is measured along the model's own line, drawn 8 m longer on both sides
("model line"). The surface map (FMZK) is fetched by game3d/tools/city.py. "?" means no surfaces there."""
import gzip
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(WIDE), str(WIDE.parents[1] / "game3d/tools")]
import sumolib  # noqa: E402
from shapely.geometry import LineString, Point  # noqa: E402
from shapely.ops import linemerge  # noqa: E402
import city  # noqa: E402
import mapped_crossings  # noqa: E402

LAYERS = ("FMZKVERKEHR1OGD", "FMZKVERKEHR2OGD", "FMZKGRUEN1OGD", "FMZKGRUEN2OGD")
ROAD = {"Fahrbahn", "Zebrastreifen", "Verkehrsinsel", "Ruhender Verkehr", "Gleiskörper", "Fahrbahn, Gleiskörper"}


def mapped_ways(xy):
    """{node id: the joined mapped crossing line through it}"""
    root = ET.parse(gzip.open(mapped_crossings.OSM)).getroot()
    at = {n.get("id"): xy(n.get("lon"), n.get("lat")) for n in root.iter("node")}
    ways = []
    for w in root.iter("way"):
        tags = {t.get("k"): t.get("v") for t in w.iter("tag")}
        if tags.get("footway") == "crossing" or tags.get("path") == "crossing" or tags.get("highway") == "crossing":
            refs = [r.get("ref") for r in w.iter("nd") if r.get("ref") in at]
            if len(refs) > 1:
                ways.append(refs)
    out = {}
    for refs in ways:
        group, grown = [refs], True
        while grown:
            grown = False
            for other in ways:
                if other not in group and any({other[0], other[-1]} & {g[0], g[-1]} for g in group):
                    group.append(other)
                    grown = True
        line = linemerge([LineString([at[r] for r in g]) for g in group]) if len(group) > 1 else LineString([at[r] for r in refs])
        for r in refs:
            out[r] = line if line.geom_type == "LineString" else LineString([at[x] for x in refs])
    return out


def road_length(line, surfaces):
    """(metres from first to last kerb, the kinds of surface in order)"""
    cuts = []
    for poly, kind in surfaces:
        if not poly.intersects(line):
            continue
        part = poly.intersection(line)
        for piece in getattr(part, "geoms", [part]):
            if piece.length > 0.1:
                ends = sorted(line.project(Point(p)) for p in (piece.coords[0], piece.coords[-1]))
                cuts.append((ends[0], ends[1], kind))
    road = [c for c in cuts if c[2] in ROAD]
    if not road:
        return None, sorted({c[2] for c in cuts})
    return max(c[1] for c in road) - min(c[0] for c in road), [f"{k} {b - a:.1f}" for a, b, k in sorted(cuts)]


def longer(shape, by=8.0):
    """The straight line through a crossing's ends, `by` metres longer on both sides."""
    (x0, y0), (x1, y1) = shape[0], shape[-1]
    n = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
    dx, dy = (x1 - x0) / n * by, (y1 - y0) / n * by
    return LineString([(x0 - dx, y0 - dy), (x1 + dx, y1 + dy)])


def main():
    path = sys.argv[1]
    box = [float(v) for v in sys.argv[2].split(",")] if len(sys.argv) > 2 else None
    net = sumolib.net.readNet(path, withInternal=True)
    xy = mapped_crossings.projection(path)
    ways = mapped_ways(xy)
    surfaces = [(p, q.get("LAYER")) for l in LAYERS for p, q in city.load(Path(tempfile.gettempdir()) / "aspern-city-layers", l, xy)]
    found, _, _ = mapped_crossings.match(net, path)
    print("crossing | street | model m | map m | difference | surfaces along the mapped line")
    for name, (_, node) in sorted(found.items(), key=lambda kv: kv[1][1][0]):
        if box and not (box[0] <= node[0] <= box[1] and box[2] <= node[1] <= box[3]):
            continue
        edge = net.getEdge(name)
        line = ways.get(node[2])
        real, kinds = road_length(line or longer(edge.getShape()), surfaces)
        if not line:
            kinds = ["model line:", *kinds]
        street = sorted({e.getName() for e in edge.getCrossingEdges() if e.getName()})
        print(f"{name} | {', '.join(street)} ({node[0]:.0f}, {node[1]:.0f}) | {edge.getLength():.1f} | "
              + (f"{real:.1f} | {edge.getLength() - real:+.1f}" if real else "? | ?") + f" | {kinds}")


if __name__ == "__main__":
    main()
