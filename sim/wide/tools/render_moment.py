#!/usr/bin/env python3
"""Draw one moment of a wide-model run around the SW arm, from its FCD output (seed 3876 by default).
Stands in for a sumo-gui screenshot where no display is available (sumo-gui needs X11 on macOS).

    sim/.venv/bin/python sim/wide/tools/render_moment.py today school_rush 2556 sim/wide/results/today-merge-stall.png 3877

The optional last argument is the seed. In today's school rush the SW arm fills from about 07:48 on; the pedestrian
green that starts at 07:52:32 (2552 s) is the first with the southbound queue standing on the crossing in all 5 runs.

Time in seconds after the scenario begin (school rush: 0 = 07:10). Vehicles are drawn as rectangles at
their FCD position and heading: standing (< 0.5 m/s) red, slow (< 3 m/s) orange, moving grey; buses
blue outline, trucks brown outline. Pedestrians are dots. The long SW crossing is outlined, green
while its pedestrian signal shows green."""
import gzip
import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Polygon  # noqa: E402
import sumolib  # noqa: E402

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import wide  # noqa: E402


def state_at(net, folder, tls_id, program, t):
    """Signal state at time t: the scenario programme from signals.add.xml if there is one, else the
    net's programme "0" (both start at time 0 with offset 0)."""
    phases = None
    for logic in ET.parse(folder / "signals.add.xml").getroot().iter("tlLogic"):
        if logic.get("id") == tls_id and logic.get("programID") == program:
            phases = [(float(p.get("duration")), p.get("state")) for p in logic.iter("phase")]
    if phases is None:
        phases = [(p.duration, p.state) for p in net.getTLS(tls_id).getPrograms()["0"].getPhases()]
    t = t % sum(d for d, _ in phases)
    for duration, state in phases:
        if t < duration:
            return state
        t -= duration
    return None


def main(concept, scenario, at, target, seed=wide.SEEDS[0]):
    folder = WIDE / "build" / concept / scenario
    net = sumolib.net.readNet(str(WIDE / "build" / concept / "net.xml"), withInternal=True, withPrograms=True)
    model = json.loads((WIDE / "model.json").read_text())
    lane = net.getLane("85704885_1")
    cx, cy = sumolib.geomhelper.positionAtShapeOffset(lane.getShape(), lane.getLength() * 0.5)
    half_w, half_h = 75, 95
    box = (cx - half_w, cx + half_w, cy - half_h, cy + half_h)

    def near(shape):
        return any(box[0] - 20 <= x <= box[1] + 20 and box[2] - 20 <= y <= box[3] + 20 for x, y in shape)

    fig, ax = plt.subplots(figsize=(7.5, 9.5), dpi=110)
    ax.set_facecolor("#dfe6d8")
    for edge in net.getEdges(withInternal=True):
        for ln in edge.getLanes():
            shape = ln.getShape()
            if not near(shape):
                continue
            xs, ys = zip(*shape)
            fn = edge.getFunction()
            if fn == "walkingarea":
                ax.add_patch(Polygon(shape, closed=True, color="#c9c9c9", lw=0))
                continue
            if fn == "crossing":
                color = "#ffffff"
            elif ln.allows("passenger") or ln.allows("bus"):
                color = "#6d6d6d"
            elif ln.allows("bicycle") and not ln.allows("pedestrian"):
                color = "#b5655b"
            else:
                color = "#c9c9c9"
            width_pt = ln.getWidth() * 72 / (2 * half_w) * 7.5 * 0.98
            ax.plot(xs, ys, color=color, lw=width_pt, solid_capstyle="butt", zorder=1)
    # SW crossing outline, green while the pedestrian signal is green
    check = model["blocking_check"]
    tls = net.getTLS("siegesplatz_junction")
    state = state_at(net, folder, "siegesplatz_junction", scenario, at)
    green = False
    if state:
        for in_lane, out_lane, index in tls.getConnections():
            if in_lane.getEdge().getID() == check["crossings"][0] or out_lane.getEdge().getID() == check["crossings"][0]:
                green = green or state[index] in "Gg"
    for crossing in check["crossings"]:
        poly = wide.crossing_polygon(net, crossing)
        ax.add_patch(Polygon(poly, closed=True, fill=False, ec="#1a9850" if green else "#d73027", lw=2.2, zorder=3))
    stop = wide.fit_stop(net, {**wide.base_stop_5702(),
                               **wide.builder.merged_spec(concept)[0].get("bus_stops", {}).get("heldenplatz_5702", {})})
    stop_lane = net.getLane(stop["lane"])
    sx, sy = sumolib.geomhelper.positionAtShapeOffset(stop_lane.getShape(), float(stop["endPos"]))
    ax.annotate("Haltestelle 5702", (sx, sy), xytext=(sx - 62, sy - 6), fontsize=8,
                arrowprops={"arrowstyle": "-", "color": "#333333", "lw": 0.6})
    counts = {"standing": 0}
    with gzip.open(folder / f"seed{seed}" / "fcd.xml.gz", "rb") as stream:
        for _, step in ET.iterparse(stream):
            if step.tag != "timestep":
                continue
            if abs(float(step.get("time")) - at) > 1e-6:
                step.clear()
                continue
            for a in step:
                x, y = float(a.get("x")), float(a.get("y"))
                if not (box[0] <= x <= box[1] and box[2] <= y <= box[3]):
                    continue
                if a.tag == "person":
                    ax.plot(x, y, "o", ms=2.2, color="#253494", zorder=5)
                    continue
                vtype = a.get("type", "")
                length = wide.VEH_LENGTH.get(vtype, 4.5)
                width = 2.5 if vtype in ("bus", "bus18", "truck", "tram") else (0.7 if vtype == "bicycle" else 1.8)
                ang = math.radians(float(a.get("angle")))
                dx, dy = math.sin(ang), math.cos(ang)
                nx, ny = dy * width / 2, -dx * width / 2
                rear = (x - dx * length, y - dy * length)
                corners = [(x + nx, y + ny), (x - nx, y - ny), (rear[0] - nx, rear[1] - ny), (rear[0] + nx, rear[1] + ny)]
                speed = float(a.get("speed"))
                face = "#d73027" if speed < 0.5 else ("#fc8d59" if speed < 3 else "#f0f0f0")
                counts["standing"] += speed < 0.5
                edge_color = {"bus": "#2166ac", "bus18": "#2166ac", "truck": "#8c510a", "tram": "#542788"}.get(vtype, "#222222")
                ax.add_patch(Polygon(corners, closed=True, fc=face, ec=edge_color,
                                     lw=1.6 if vtype in ("bus", "bus18", "truck", "tram") else 0.5, zorder=4))
            break
    begin = wide.sec(wide.SCENARIOS[scenario]["begin"]) + at
    clock = f"{int(begin // 3600):02d}:{int(begin % 3600 // 60):02d}:{int(begin % 60):02d}"
    ax.set_xlim(box[0], box[1])
    ax.set_ylim(box[2], box[3])
    ax.set_aspect("equal")
    ax.set_xticks([])
    ax.set_yticks([])
    ax.set_title(f"{concept}, {scenario}, Lauf {seed}, {clock} – Fußgängerampel Südwest "
                 f"{'grün' if green else 'rot'}\nrot = steht, orange = langsam, blau umrandet = Bus, braun = Lkw "
                 f"(Simulation, aus FCD gezeichnet)", fontsize=8)
    fig.tight_layout()
    fig.savefig(target, dpi=110)
    from PIL import Image
    Image.open(target).convert("RGB").quantize(colors=96).save(target, optimize=True)
    print(target, Path(target).stat().st_size // 1024, "KB,", counts["standing"], "standing vehicles in view")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4], *(int(a) for a in sys.argv[5:6]))
