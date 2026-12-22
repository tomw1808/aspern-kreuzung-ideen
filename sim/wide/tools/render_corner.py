#!/usr/bin/env python3
"""Draw a part of one or more nets around the main junction: road, paths, zebras, stop lines and lane links.

    sim/.venv/bin/python sim/wide/tools/render_corner.py OUT.png VIEW TITLE=NET.xml [TITLE=NET.xml ...]

VIEW is "se" (south-east corner) or "sw" (entry to the SW arm). Red bars are signalised stop lines. Blue and orange
arrows (view "sw") are the links from the north-west (36504292#0) and from Siegesplatz (449054471#0)."""
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Polygon  # noqa: E402
import sumolib  # noqa: E402

J = "siegesplatz_junction"
VIEWS = {"se": (966, 1004, 574, 618), "sw": (945, 1010, 560, 636)}


def ribbon(shape, width):
    left = sumolib.geomhelper.move2side(shape, width / 2)
    right = sumolib.geomhelper.move2side(shape, -width / 2)
    return left + right[::-1]


def draw(ax, net, view):
    for node in net.getNodes():
        if len(node.getShape()) > 2:
            ax.add_patch(Polygon([p[:2] for p in node.getShape()], fc="#4a4a4a", ec="none", zorder=1))
    for edge in net.getEdges(withInternal=True):
        kind = edge.getFunction()
        for lane in edge.getLanes():
            shape = [p[:2] for p in lane.getShape()]
            if kind == "walkingarea":
                ax.add_patch(Polygon(shape, fc="#c9c5bd", ec="#8d887e", lw=0.6, zorder=2))
            elif kind == "crossing":
                (x0, y0), (x1, y1) = shape[0], shape[-1]
                length = lane.getLength()
                for k in range(int(length)):
                    a, b = k / length, min(1, (k + 0.5) / length)
                    part = [(x0 + (x1 - x0) * s, y0 + (y1 - y0) * s) for s in (a, b)]
                    ax.add_patch(Polygon(ribbon(part, lane.getWidth()), fc="white", ec="none", zorder=4))
                if edge.getID().startswith(f":{J}_"):
                    ax.annotate(edge.getID().rsplit("_", 1)[1], ((x0 + x1) / 2, (y0 + y1) / 2), zorder=9, ha="center",
                                va="center", bbox=dict(boxstyle="round", fc="white", ec="black", lw=0.6), fontsize=9,
                                annotation_clip=True)
            elif not kind:
                foot, bike = lane.allows("pedestrian"), lane.allows("bicycle")
                car = lane.allows("passenger")
                color = "#5b5b5b" if car else "#b5533c" if bike else "#c9c5bd"
                ax.add_patch(Polygon(ribbon(shape, lane.getWidth()), fc=color, ec="white" if car else "#8d887e",
                                     lw=0.6, zorder=3 if car else 2.5 if bike and not foot else 2))
    for start, _, _ in net.getTLS(J).getConnections():
        if start.getEdge().getFunction():
            continue
        a, b = start.getShape()[-2][:2], start.getShape()[-1][:2]
        n = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5
        dx, dy = -(b[1] - a[1]) / n * start.getWidth() / 2, (b[0] - a[0]) / n * start.getWidth() / 2
        ax.plot([b[0] - dx, b[0] + dx], [b[1] - dy, b[1] + dy], color="#e0261b", lw=3.5, zorder=7, solid_capstyle="butt")
    if view == "sw":
        for source, color in (("36504292#0", "#2f7de1"), ("449054471#0", "#f29a1f")):
            for link in net.getEdge(source).getOutgoing().get(net.getEdge("85704885"), []):
                via, pts = link.getViaLaneID(), []
                while via:
                    lane = net.getLane(via)
                    pts += [p[:2] for p in lane.getShape()]
                    following = lane.getOutgoing()
                    via = following[0].getToLane().getID() if following and following[0].getToLane().getID().startswith(":") else None
                pts += [p[:2] for p in sumolib.geomhelper.getSubpart(link.getToLane().getShape(), 0, 14)] \
                    if hasattr(sumolib.geomhelper, "getSubpart") else [p[:2] for p in link.getToLane().getShape()[:1]]
                ax.plot(*zip(*pts), color=color, lw=2.4, zorder=8)
                ax.annotate("", pts[-1], pts[-2], arrowprops=dict(arrowstyle="-|>", color=color, lw=2.4), zorder=8)
        for index, text in ((1, "1: right turn only"), (2, "2: straight on")):
            x, y = sumolib.geomhelper.positionAtShapeOffset(net.getLane(f"85704885_{index}").getShape(), 27)
            ax.annotate(text, (x, y), (948, y + (5 if index == 1 else -6)), color="black", fontsize=8.5, zorder=9, va="center",
                        bbox=dict(fc="white", ec="none", pad=1.5), arrowprops=dict(arrowstyle="-", color="white", lw=1.2))


def main(out, view, *items):
    x0, x1, y0, y1 = VIEWS[view]
    fig, axes = plt.subplots(1, len(items), figsize=(6.2 * len(items), 6.2 * (y1 - y0) / (x1 - x0) + 0.5), squeeze=False)
    for ax, item in zip(axes[0], items):
        title, path = item.split("=", 1)
        draw(ax, sumolib.net.readNet(path, withInternal=True, withPrograms=True, withPedestrianConnections=True), view)
        ax.set(xlim=(x0, x1), ylim=(y0, y1), aspect="equal", xticks=[], yticks=[], facecolor="#eef0ea")
        ax.set_title(title, fontsize=11)
    fig.tight_layout()
    fig.savefig(out, dpi=130)


if __name__ == "__main__":
    main(*sys.argv[1:])
