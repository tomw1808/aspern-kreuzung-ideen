#!/usr/bin/env python3
"""Draw one place from above: the city's aerial photo beside one or more built networks, same extent and scale.

    sim/.venv/bin/python sim/wide/tools/render_place.py OUT.png X0,X1,Y0,Y1 TITLE=NET.xml [TITLE=NET.xml ...]
                         [--tiles FOLDER] [--no-photo] [--cols N]

Coordinates are network metres. Lanes: cars dark grey with white edges, bus lanes brown, cycle paths red, footpaths
beige. Crossings: white stripes; a green frame means a light (or the officer), no frame means a zebra without a light.
Red bars are stop lines with a signal; arrows at the stop lines show where each lane may go. Blue boxes are bus stops
(read from a run's stops.add.xml beside the network, if there is one).
Photo: orthophoto of the City of Vienna (CC BY 4.0, "Datenquelle: Stadt Wien – data.wien.gv.at"), tiles kept in --tiles."""
import argparse
import math
import sys
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Polygon  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
import sumolib  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import mapped_crossings  # noqa: E402

TILES = "https://mapsneu.wien.gv.at/wmts/lb/farbe/google3857/{z}/{y}/{x}.jpeg"
Z = 20


def ribbon(shape, width):
    return sumolib.geomhelper.move2side(shape, width / 2) + sumolib.geomhelper.move2side(shape, -width / 2)[::-1]


def tile_xy(lon, lat):
    n = 2 ** Z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def to_tiles(net_path, view):
    """Affine network metres -> tile coordinates, fitted around the view (exact to centimetres over 300 m)."""
    xy = mapped_crossings.projection(net_path)
    lon, lat = 16.4835, 48.2177
    for _ in range(8):  # Newton steps to the view's centre
        x, y = xy(lon, lat)
        lon += ((view[0] + view[1]) / 2 - x) / 74300
        lat += ((view[2] + view[3]) / 2 - y) / 111200
    d = 0.001
    geo = [(lon + a * d, lat + b * d) for a in (-1, 0, 1) for b in (-1, 0, 1)]
    a = np.array([[*xy(*g), 1] for g in geo])
    b = np.array([tile_xy(*g) for g in geo])
    return np.linalg.lstsq(a, b, rcond=None)[0]


def photo(ax, net_path, view, folder):
    m = to_tiles(net_path, view)
    corners = np.array([[x, y, 1] for x in view[:2] for y in view[2:]]) @ m
    (c0, r0), (c1, r1) = np.floor(corners.min(0)).astype(int), np.floor(corners.max(0)).astype(int)
    folder.mkdir(parents=True, exist_ok=True)
    canvas = Image.new("RGB", ((c1 - c0 + 1) * 256, (r1 - r0 + 1) * 256))
    for c in range(c0, c1 + 1):
        for r in range(r0, r1 + 1):
            path = folder / f"wien_lb_{Z}_{r}_{c}.jpeg"
            if not path.exists():
                request = urllib.request.Request(TILES.format(z=Z, y=r, x=c), headers={"User-Agent": "Mozilla/5.0"})
                path.write_bytes(urllib.request.urlopen(request, timeout=30).read())
            canvas.paste(Image.open(path).convert("RGB"), ((c - c0) * 256, (r - r0) * 256))
    px = 10  # pixels per metre of the resampled picture
    w, h = int((view[1] - view[0]) * px), int((view[3] - view[2]) * px)
    # output pixel (i, j) -> network metres -> tile pixel
    x = lambda i, j: np.array([view[0] + i / px, view[3] - j / px, 1.0]) @ m  # noqa: E731
    o, di, dj = x(0, 0), x(1, 0) - x(0, 0), x(0, 1) - x(0, 0)
    coeff = [di[0] * 256, dj[0] * 256, (o[0] - c0) * 256, di[1] * 256, dj[1] * 256, (o[1] - r0) * 256]
    ax.imshow(canvas.transform((w, h), Image.AFFINE, coeff, Image.BICUBIC), extent=view, zorder=0)


def red_links(net_path):
    """{(signal, link)} that are red at some time, in the network's programme or a window's (signals.add.xml).
    Links that only hang on a signal and always have right of way are zebras or give-way lines, not lights."""
    red = set()
    for path in [Path(net_path), *Path(net_path).parent.glob("*/signals.add.xml")]:
        for logic in ET.parse(path).getroot().iter("tlLogic"):
            for phase in logic.iter("phase"):
                red |= {(logic.get("id"), i) for i, s in enumerate(phase.get("state")) if s == "r"}
    return red


def draw(ax, net, net_path, view):
    inside = lambda shape: any(view[0] - 30 < p[0] < view[1] + 30 and view[2] - 30 < p[1] < view[3] + 30  # noqa: E731
                               for p in shape)
    for node in net.getNodes():
        if len(node.getShape()) > 2 and inside(node.getShape()):
            ax.add_patch(Polygon([p[:2] for p in node.getShape()], fc="#4a4a4a", ec="none", zorder=1))
    red = red_links(net_path)
    lit = {c.getTo().getID() for e in net.getEdges(withInternal=True) if e.getFunction() == "walkingarea"
           for cons in e.getOutgoing().values() for c in cons if (c.getTLSID(), c.getTLLinkIndex()) in red}
    for edge in net.getEdges(withInternal=True):
        kind = edge.getFunction()
        for lane in edge.getLanes():
            shape = [p[:2] for p in lane.getShape()]
            if not inside(shape):
                continue
            if kind == "walkingarea":
                ax.add_patch(Polygon(shape, fc="#c9c5bd", ec="#8d887e", lw=0.5, alpha=0.75, zorder=2.6))
            elif kind == "crossing":
                (x0, y0), (x1, y1) = shape[0], shape[-1]
                n = max(1, round(math.dist(shape[0], shape[-1])))
                for k in range(n):
                    part = [(x0 + (x1 - x0) * s / n, y0 + (y1 - y0) * s / n) for s in (k, k + 0.55)]
                    ax.add_patch(Polygon(ribbon(part, lane.getWidth()), fc="white", ec="none", zorder=4))
                if edge.getID() in lit:
                    ax.add_patch(Polygon(ribbon([shape[0], shape[-1]], lane.getWidth()), fc="none", ec="#12a150", lw=2,
                                         zorder=5))
            elif not kind:
                car, bus = lane.allows("passenger"), lane.allows("bus")
                foot, bike, rail = lane.allows("pedestrian"), lane.allows("bicycle"), lane.allows("tram")
                color = ("#5b5b5b" if car else "#7a5a3a" if bus else "#9a9a9a" if rail and not foot else
                         "#b5533c" if bike and not foot else "#c9c5bd")
                ax.add_patch(Polygon(ribbon(shape, lane.getWidth()), fc=color, ec="white" if car or bus else "#8d887e",
                                     lw=0.6, zorder=3 if car or bus else 2))
                if not (car or bus):
                    continue
                end, before = shape[-1], sumolib.geomhelper.positionAtShapeOffset(
                    lane.getShape(), max(0, lane.getLength() - 1))[:2]
                n = math.dist(end, before) or 1
                ux, uy = (end[0] - before[0]) / n, (end[1] - before[1]) / n
                px, py = -uy * lane.getWidth() / 2, ux * lane.getWidth() / 2
                out = lane.getOutgoing()
                if any((c.getTLSID(), c.getTLLinkIndex()) in red for c in out):
                    ax.plot([end[0] - px, end[0] + px], [end[1] - py, end[1] + py], color="#e0261b", lw=3, zorder=7,
                            solid_capstyle="butt")
                turns = {c.getDirection().lower() for c in out if c.getToLane().allows("passenger") or
                         c.getToLane().allows("bus")}
                if lane.getLength() > 6 and turns:
                    bx, by = end[0] - ux * 4.5, end[1] - uy * 4.5
                    for turn in turns:
                        a = {"s": 0, "l": 60, "r": -60, "t": 170}.get(turn, 0) * math.pi / 180
                        vx, vy = ux * math.cos(a) - uy * math.sin(a), ux * math.sin(a) + uy * math.cos(a)
                        ax.annotate("", (bx + vx * 2.6, by + vy * 2.6), (bx - ux * 1.2, by - uy * 1.2), zorder=6,
                                    arrowprops=dict(arrowstyle="-|>", color="white", lw=1.1, mutation_scale=7))
    stops = sorted(Path(net_path).parent.glob("*/stops.add.xml"))
    for stop in ET.parse(stops[0]).getroot().iter("busStop") if stops else ():
        lane = net.getLane(stop.get("lane"))
        pts = [sumolib.geomhelper.positionAtShapeOffset(lane.getShape(), float(stop.get(k)))[:2]
               for k in ("startPos", "endPos")]
        if inside(pts):
            ax.add_patch(Polygon(ribbon(pts, lane.getWidth() * 0.9), fc="#2f7de1", ec="white", alpha=0.55, zorder=5))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("out")
    parser.add_argument("view", help="X0,X1,Y0,Y1 in network metres")
    parser.add_argument("nets", nargs="+", metavar="TITLE=NET.xml")
    parser.add_argument("--tiles", type=Path, default=Path(tempfile.gettempdir()) / "aspern-ortho-tiles")
    parser.add_argument("--no-photo", action="store_true")
    parser.add_argument("--cols", type=int, default=0)
    args = parser.parse_args()
    view = [float(v) for v in args.view.split(",")]
    items = [item.split("=", 1) for item in args.nets]
    panels = len(items) + (not args.no_photo)
    cols = args.cols or panels
    rows = -(-panels // cols)
    w = 7.0
    fig, axes = plt.subplots(rows, cols, figsize=(w * cols, (w * (view[3] - view[2]) / (view[1] - view[0]) + 0.5) * rows),
                             squeeze=False)
    axes = list(axes.flat)
    for ax in axes[panels:]:
        ax.axis("off")
    if not args.no_photo:
        ax = axes.pop(0)
        photo(ax, items[0][1], view, args.tiles)
        ax.set_title("Aerial photo (Datenquelle: Stadt Wien – data.wien.gv.at)", fontsize=10)
        ax.set_xlim(view[0], view[1]), ax.set_ylim(view[2], view[3])
        ax.set_aspect("equal"), ax.tick_params(labelsize=6)
    for ax, (title, path) in zip(axes, items):
        ax.set_facecolor("#e9efe2")
        draw(ax, sumolib.net.readNet(path, withInternal=True), path, view)
        ax.set_title(title, fontsize=10)
        ax.set_xlim(view[0], view[1]), ax.set_ylim(view[2], view[3])
        ax.set_aspect("equal"), ax.tick_params(labelsize=6)
    fig.tight_layout()
    fig.savefig(args.out, dpi=130)
    print(args.out)


if __name__ == "__main__":
    main()
