"""Writes the network patches and concept.json of k4b_turbo (first sample of a 44 m spiral turbo roundabout).

    sim/.venv/bin/python sim/wide/concepts/k4b_turbo/make.py

All coordinates are SUMO network coordinates (metres, x east, y north), checked against game3d/public/data/city.json
building footprints and the 18 Dec 2026 base network. Everything here is a sketch: ASSUMED until surveyed.
"""
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
(HERE / "patches").mkdir(parents=True, exist_ok=True)

# Optimal open-space centre (max building-free radius 34.9 m at 977,599; same centre as k4a)
CX, CY = 977.4, 600.2
R_GREEN = 10.0         # 20 m green central island (trees)
APRON = 2.5            # mountable brick apron for 18 m articulated buses (R = 10.0 .. 12.5)
LANE = 4.5             # circulating lane width (inner and outer)
DIVIDER = 0.5          # raised kerbed turbo lane divider (R = 17.0 .. 17.5)
R_IN = R_GREEN + APRON + LANE / 2                 # 14.75 m inner lane centreline
R_OUT_LANE = R_GREEN + APRON + LANE + DIVIDER + LANE / 2  # 19.75 m outer lane centreline
R_MID = (R_IN + R_OUT_LANE) / 2                   # 17.25 m midpoint of the 2-lane turbo carriageway
R_OUT = R_GREEN + APRON + 2 * LANE + DIVIDER      # 22.00 m outer asphalt edge (44.0 m outer diameter)

ring = lambda deg, r=R_MID: (CX + r * math.cos(math.radians(deg)), CY + r * math.sin(math.radians(deg)))

# Exit and entry nodes around the turbo ring, counter-clockwise (right-hand traffic)
RING = [("e_out", -20), ("e_in", 28), ("nw_out", 72), ("nw_in", 126), ("sw_out", 218), ("sw_in", 272)]

# Signalled half-crossings set back from the 44 m ring, separated by ~4.5-5 m deep middle islands.
# Kept clear of the north house on Siegesplatz (1012.3,614.1) and the school facade on SW (east of x=974).
X = {
    "e_in": (1016.0, 606.5),
    "e_out": (1015.0, 596.0),
    "nw_in": (954.5, 646.5),
    "nw_out": (965.0, 651.5),
    "sw_out": (956.0, 560.5),
    "sw_in": (965.0, 558.0),
}
F_W = (953.5, 616.0)
F_NE = (992.5, 625.5)
F_SE = (997.5, 586.5)
F_NWE = (974.5, 653.0)
BAY = (956.8, 539.5)

fmt = lambda pts: " ".join(f"{x:.2f},{y:.2f}" for x, y in pts)
nodes, edges, cons = [], [], []
node = lambda i, p, t="priority", extra="": nodes.append(
    f'    <node id="{i}" x="{p[0]:.2f}" y="{p[1]:.2f}" type="{t}"{extra}/>'
)
NOPED = 'disallow="pedestrian tram rail_urban rail rail_electric rail_fast ship"'
NO_LC = 'changeLeft="rail" changeRight="rail"'


def road(i, a, b, pts, lanes=1, speed=8.33, prio=5, width=3.2, spread="center", body="", no_lc=False):
    if no_lc and not body:
        body = "".join(f'<lane index="{k}" {NO_LC}/>' for k in range(lanes))
    edges.append(
        f'    <edge id="{i}" from="{a}" to="{b}" priority="{prio}" numLanes="{lanes}" speed="{speed}" width="{width}" '
        f'spreadType="{spread}" {NOPED} shape="{fmt(pts)}"' + (f">{body}</edge>" if body else "/>")
    )


def path(i, a, b, pts, width=2.0):
    edges.append(
        f'    <edge id="{i}" from="{a}" to="{b}" type="highway.footway" priority="1" numLanes="1" speed="2.78" '
        f'width="{width}" spreadType="center" allow="pedestrian" shape="{fmt(pts)}"/>'
    )


def move(i, pts, a=None, b=None, extra=""):
    ends = (f' from="{a}"' if a else "") + (f' to="{b}"' if b else "")
    edges.append(f'    <edge id="{i}"{ends} shape="{fmt(pts)}"{extra}/>')


# ---- nodes
for name, deg in RING:
    r = R_MID if name.endswith("_in") or name in ("nw_out", "sw_out", "e_out") else R_IN
    node(f"k4_r_{name}", ring(deg, r))
for name, p in X.items():
    node(f"k4_x_{name}", p, "traffic_light", f' tl="k4_x_{name}"')
node("k4_bay", BAY)
for i, p in (("k4_f_w", F_W), ("k4_f_ne", F_NE), ("k4_f_se", F_SE), ("k4_f_nwe", F_NWE)):
    node(i, p)
# Keep west-side footway nodes outside the 22 m outer ring + 2.5 m path (R = 24.5 m)
node("13120839218", (952.0, 608.0))
node("13120839217", (951.5, 599.5))
node("3600010592", (951.0, 616.5))
# Keep south node 3562969299 at its mapped slim shape so bus stop 5702 has full edge length
nodes.append('    <node id="3562969299" shape="941.74,511.60 958.03,507.48 957.99,507.31 941.65,511.21"/>')

# ---- the spiral turbo ring (25 km/h = 6.94 m/s, zero lane changes inside the ring)
# 2-lane kerbed arcs: e_in->nw_out, nw_in->sw_out, sw_in->e_out (R_MID, 2 lanes x 4.5 m, no lane changing)
# 1-lane spiral-out arcs: e_out->e_in (inner R_IN), nw_out->nw_in (spirals R_IN -> R_OUT_LANE),
#                         sw_out->sw_in (spirals R_IN -> R_OUT_LANE)
ring_edges = []
TWO_LANE_ARCS = {"e_in", "nw_in", "sw_in"}
SPIRAL_OUT_ARCS = {"nw_out", "sw_out"}
for (a, da), (b, db) in zip(RING, RING[1:] + RING[:1]):
    span = (db - da) % 360
    n = max(3, round(span / 8))
    eid = f"k4_ring_{a}"
    ring_edges.append(eid)
    if a in TWO_LANE_ARCS:
        pts = [ring(da + span * k / n, R_MID) for k in range(n + 1)]
        road(eid, f"k4_r_{a}", f"k4_r_{b}", pts, lanes=2, speed=6.94, prio=15, width=LANE, no_lc=True)
    elif a in SPIRAL_OUT_ARCS:
        pts = [ring(da + span * k / n, R_IN + (R_OUT_LANE - R_IN) * (k / n)) for k in range(n + 1)]
        road(eid, f"k4_r_{a}", f"k4_r_{b}", pts, lanes=1, speed=6.94, prio=15, width=LANE)
    else:
        # e_out -> e_in stays on the inner lane (SW -> NW)
        pts = [ring(da + span * k / n, R_IN) for k in range(n + 1)]
        road(eid, f"k4_r_{a}", f"k4_r_{b}", pts, lanes=1, speed=6.94, prio=15, width=LANE)
edges.append(f'    <roundabout nodes="{" ".join("k4_r_" + n for n, _ in RING)}" edges="{" ".join(ring_edges)}"/>')

# ---- Siegesplatz (east): 2 lanes in (lane 0 = E->NW outer turbo, lane 1 = E->SW inner turbo), 1 lane out
move("449054471#0", [(1049.3, 595.1), (1035.0, 601.5), X["e_in"]], b="k4_x_e_in",
     extra=' numLanes="2" width="3.2" spreadType="center"')
road("k4_e_entry", "k4_x_e_in", "k4_r_e_in", [X["e_in"], (1006.0, 608.0), (998.0, 608.8), ring(28, R_MID)],
     lanes=2, width=3.2, prio=8, no_lc=True)
road("k4_e_exit", "k4_r_e_out", "k4_x_e_out", [ring(-20, R_OUT_LANE), (1001.0, 594.5), (1008.0, 595.5), X["e_out"]],
     lanes=1, width=3.5, prio=12)
move("-449054471#0", [X["e_out"], (1032.0, 593.5), (1049.3, 591.9)], a="k4_x_e_out",
     extra=' numLanes="1" width="3.5" spreadType="center"')

# ---- Asperner Heldenplatz (north-west): 2 lanes in (0 = NW->SW, 1 = NW->E), 2 lanes out (0 = E->NW, 1 = SW->NW)
move("36504292#0", [(927.8, 693.0), (939.5, 676.0), (948.5, 661.0), X["nw_in"]], b="k4_x_nw_in",
     extra=' numLanes="2" width="3.2" spreadType="center"')
road("k4_nw_entry", "k4_x_nw_in", "k4_r_nw_in", [X["nw_in"], (960.5, 634.0), (964.5, 623.5), ring(126, R_MID)],
     lanes=2, width=3.2, prio=8, no_lc=True)
road("k4_nw_exit", "k4_r_nw_out", "k4_x_nw_out", [ring(72, R_MID), (978.5, 626.5), (972.5, 639.0), X["nw_out"]],
     lanes=2, width=3.2, prio=12, no_lc=True)
move("-36504292#0", [X["nw_out"], (957.0, 665.0), (945.5, 681.5), (933.5, 697.8)], a="k4_x_nw_out",
     extra=' numLanes="2" width="3.2" spreadType="center"')
edges.append('    <edge id="-608086896" numLanes="2" width="3.2"/>')

# ---- SW arm: 1 car lane out (into bay + through lane on 85704885), 2 car lanes in (-85704885: lane 1 SW->E, lane 2 SW->NW)
road("k4_sw_exit", "k4_r_sw_out", "k4_x_sw_out", [ring(218, R_OUT_LANE), (960.5, 578.0), (958.5, 569.0), X["sw_out"]],
     lanes=1, width=3.5, prio=12)
edges.append(
    f'    <edge id="k4_sw_arm" from="k4_x_sw_out" to="k4_bay" type="highway.secondary" name="Asperner Heldenplatz" '
    f'priority="11" numLanes="2" speed="13.89" width="3.5" spreadType="right" '
    f'shape="{fmt([(958.8, 560.0), (957.5, 548.0), BAY])}">'
    f'<lane index="0" allow="pedestrian" width="2.0" speed="2.78"/><lane index="1" {NOPED}/></edge>'
)
move("85704885", [BAY, (949.9, 509.4)], a="k4_bay",
     extra='><lane index="1" allow="bus coach taxi emergency"/></edge')
edges[-1] = edges[-1].replace("</edge/>", "</edge>")
move("-85704885", [(949.9, 509.4), (954.0, 520.0), (961.5, 546.0), X["sw_in"]], b="k4_x_sw_in",
     extra=' numLanes="3"')
road("k4_sw_entry", "k4_x_sw_in", "k4_r_sw_in", [X["sw_in"], (970.5, 569.0), (974.5, 576.0), ring(272, R_MID)],
     lanes=2, width=3.2, prio=8, no_lc=True)

# ---- footpaths: outside the 44 m turbo ring (R ~ 24.5 m), middle islands 6 m wide x ~4.5-5 m deep (~30 children)
path("k4_isl_e", "k4_x_e_in", "k4_x_e_out", [(1015.6, 602.0), (1015.3, 600.2)], 6.0)
path("k4_isl_nw", "k4_x_nw_in", "k4_x_nw_out", [(958.8, 648.6), (960.8, 649.5)], 6.0)
path("k4_isl_sw", "k4_x_sw_out", "k4_x_sw_in", [(960.5, 559.6), (962.5, 559.0)], 6.0)

move("1412952811#2", [(925.5, 693.1), (924.2, 690.5), (934.8, 673.5), (943.5, 658.5), (948.5, 644.5)], b="k4_x_nw_in")
path("k4_fp_w", "k4_x_nw_in", "k4_f_w", [(951.2, 643.5), (951.5, 631.0), (952.5, 623.0), F_W])
move("1427271102", [(951.0, 616.5), F_W], b="k4_f_w")
move("172829788", [F_W, (952.8, 612.0), (952.0, 608.0)], a="k4_f_w")
move("535349103#1", [(952.0, 608.0), (951.5, 599.5)])
move("1192929942", [(937.4, 604.7), (943.5, 603.0), (951.5, 599.5)])
move("535349103#2", [(951.5, 599.5), (952.0, 588.0), (955.0, 576.0)])
path("k4_fp_sw_w", "cluster_13120839219_3600010895", "k4_x_sw_out", [(955.0, 576.0), (953.5, 563.0)])
move("535349103#3", [(953.5, 558.5), (947.6, 543.8)], a="k4_x_sw_out")
# Wide connectors from crossings onto pavements so school groups walking both ways never lock up
path("k4_fp_sw_e", "k4_x_sw_in", "13120839214", [(973.0, 559.5), (974.5, 564.5), (975.4, 567.9)], 3.0)
# Keep 1188094589#1 cleanly outside -85704885_1 kerb and well clear of the school facade (keeps mapped 2.8 m width)
move("1188094589#1", [(957.54, 495.49), (960.00, 507.00), (963.20, 517.00), (970.50, 544.50), (972.50, 555.00), (975.40, 567.90)])
move("1188094589#2", [(975.4, 567.9), (988.5, 576.0), F_SE], b="k4_f_se", extra=' width="2.00"')
move("1188094589#4", [F_SE, (1005.0, 588.5), (1009.1, 589.7)], a="k4_f_se")
path("k4_fp_e_s", "k4_x_e_out", "11032359715", [(1014.5, 593.0), (1009.1, 589.7)], 6.0)
path("k4_fp_n", "k4_f_ne", "k4_x_e_in", [F_NE, (1002.0, 617.5), (1012.5, 610.8)])
move("1188094597#1", [(1018.5, 609.8), (1028.7, 608.4), (1063.4, 601.9), (1079.2, 596.9), (1094.6, 595.3)],
     a="k4_x_e_in", extra=' width="2.00"')
move("1188094597#17", [(937.3, 705.6), (942.4, 698.0), (954.9, 681.8), (965.0, 667.5), F_NWE], b="k4_f_nwe")
path("k4_fp_ne", "k4_f_nwe", "k4_f_ne", [F_NWE, (981.0, 644.0), (987.5, 634.0), F_NE])
path("k4_fp_nw_e", "k4_x_nw_out", "k4_f_nwe", [(969.0, 652.0), F_NWE], 4.0)
move("56759735#1", [F_NE, (988.0, 641.5)], a="k4_f_ne")
move("-56759735#1", [(988.0, 641.5), F_NE], b="k4_f_ne")
for gone in ("354248126#1", "1482249280", "535349100", "535349103#0"):
    edges.append(f'    <delete id="{gone}"/>')
nodes.append('    <delete id="siegesplatz_junction"/>')

# ---- connections and crossings
def con(a, b, fl, tl, extra=""):
    cons.append(f'    <connection from="{a}" to="{b}" fromLane="{fl}" toLane="{tl}"{extra}/>')


# Siegesplatz westbound -> 2 lanes (0=E->NW, 1=E->SW)
con("961013926", "449054470", 0, 0)
con("961013926", "449054470", 1, 0)
con("961013926", "449054470", 2, 1)
con("449054470", "449054471#0", 0, 0)
con("449054470", "449054471#0", 1, 1)
con("449054471#0", "k4_e_entry", 0, 0)
con("449054471#0", "k4_e_entry", 1, 1)
con("k4_e_exit", "-449054471#0", 0, 0)
con("-449054471#0", "-449054470", 0, 0)
con("-449054471#0", "-449054470", 0, 1)

# NW arm: 2 lanes in -> k4_nw_entry (0=NW->SW, 1=NW->E); 2 lanes out -> -36504292#0 -> -608086896 -> -1304850218
con("36504292#0", "k4_nw_entry", 0, 0)
con("36504292#0", "k4_nw_entry", 1, 1)
con("k4_nw_exit", "-36504292#0", 0, 0)
con("k4_nw_exit", "-36504292#0", 1, 1)
con("-36504292#0", "-608086896", 0, 0)
con("-36504292#0", "-608086896", 1, 1)
con("-608086896", "-1304850218", 0, 0)
con("-608086896", "-1304850218", 1, 1)

# SW arm: 1 car lane out into bus bay + through lane; 2 car lanes in (-85704885: 1=SW->E, 2=SW->NW)
con("k4_sw_exit", "k4_sw_arm", 0, 1)
con("k4_sw_arm", "85704885", 1, 1)
con("k4_sw_arm", "85704885", 1, 2)
con("-85704885", "k4_sw_entry", 1, 0)
con("-85704885", "k4_sw_entry", 2, 1)
con("-773655062", "-85704885", 1, 1)
con("-773655062", "-85704885", 2, 2)

# Spiral turbo ring connections (strictly lane-separated, zero lane changes, zero E->NW yield/merge!)
# 1. At k4_r_e_in:
#    - E->NW: k4_e_entry:0 -> k4_ring_e_in:0 (dedicated outer spiral lane, no circulating conflict!)
#    - E->SW: k4_e_entry:1 -> k4_ring_e_in:1 (yields only to 1 inner lane k4_ring_e_out:0)
#    - SW->NW: k4_ring_e_out:0 -> k4_ring_e_in:1
con("k4_e_entry", "k4_ring_e_in", 0, 0)
con("k4_e_entry", "k4_ring_e_in", 1, 1)
con("k4_ring_e_out", "k4_ring_e_in", 0, 1)

# 2. At k4_r_nw_out:
#    - E->NW: k4_ring_e_in:0 -> k4_nw_exit:0 (mandatory outer exit)
#    - SW->NW: k4_ring_e_in:1 -> k4_nw_exit:1 (inner exit, 2-lane exit -> no merge!)
#    - E->SW: k4_ring_e_in:1 -> k4_ring_nw_out:0 (continues around and spirals out to outer lane)
con("k4_ring_e_in", "k4_nw_exit", 0, 0)
con("k4_ring_e_in", "k4_nw_exit", 1, 1)
con("k4_ring_e_in", "k4_ring_nw_out", 1, 0)

# 3. At k4_r_nw_in:
#    - E->SW: k4_ring_nw_out:0 -> k4_ring_nw_in:0 (now on outer lane, exits at SW!)
#    - NW->SW: k4_nw_entry:0 -> k4_ring_nw_in:0 (yields to E->SW on outer lane)
#    - NW->E: k4_nw_entry:1 -> k4_ring_nw_in:1 (crosses outer lane to start inner lane)
con("k4_ring_nw_out", "k4_ring_nw_in", 0, 0)
con("k4_nw_entry", "k4_ring_nw_in", 0, 0)
con("k4_nw_entry", "k4_ring_nw_in", 1, 1)

# 4. At k4_r_sw_out:
#    - E->SW & NW->SW: k4_ring_nw_in:0 -> k4_sw_exit:0 (mandatory outer exit)
#    - NW->E: k4_ring_nw_in:1 -> k4_ring_sw_out:0 (continues around and spirals out to outer lane)
con("k4_ring_nw_in", "k4_sw_exit", 0, 0)
con("k4_ring_nw_in", "k4_ring_sw_out", 1, 0)

# 5. At k4_r_sw_in:
#    - NW->E: k4_ring_sw_out:0 -> k4_ring_sw_in:0 (now on outer lane, exits at E!)
#    - SW->E: k4_sw_entry:0 -> k4_ring_sw_in:0 (yields to NW->E on outer lane)
#    - SW->NW: k4_sw_entry:1 -> k4_ring_sw_in:1 (crosses outer lane to start inner lane)
con("k4_ring_sw_out", "k4_ring_sw_in", 0, 0)
con("k4_sw_entry", "k4_ring_sw_in", 0, 0)
con("k4_sw_entry", "k4_ring_sw_in", 1, 1)

# 6. At k4_r_e_out:
#    - NW->E & SW->E: k4_ring_sw_in:0 -> k4_e_exit:0 (mandatory outer exit)
#    - SW->NW: k4_ring_sw_in:1 -> k4_ring_e_out:0 (continues on inner lane to NW exit)
con("k4_ring_sw_in", "k4_e_exit", 0, 0)
con("k4_ring_sw_in", "k4_ring_e_out", 1, 0)

# Southbound kerb lane at Langobardenstraße stays right-turn-only (site fact kerb_lane_right_only)
con("85704885", "773655062", 1, 1)
con("85704885", "773655062", 2, 2)
con("85704885", "773655062", 2, 1)
cons.append('    <delete from="773655062" to="30154525#0" fromLane="1" toLane="1"/>')

# Six signalled half-crossings (6 m wide)
CROSS = {
    "e_in": "449054471#0",
    "e_out": "-449054471#0",
    "nw_in": "36504292#0",
    "nw_out": "-36504292#0",
    "sw_out": "k4_sw_arm",
    "sw_in": "-85704885",
}
for n, e in CROSS.items():
    if n == "sw_in":
        cons.append(f'    <crossing node="k4_x_{n}" edges="{e}" width="6" shape="963.20,563.05 970.80,560.80"/>')
    else:
        cons.append(f'    <crossing node="k4_x_{n}" edges="{e}" width="6"/>')

head = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- written by make.py; do not edit -->\n'
for kind, tag, rows in (("nod", "nodes", nodes), ("edg", "edges", edges), ("con", "connections", cons)):
    (HERE / "patches" / f"k4b.{kind}.xml").write_text(f"{head}<{tag}>\n" + "\n".join(rows) + f"\n</{tag}>\n")

# ---- signals: six half-crossings, 60 s cycle, strict 0.9 m/s clearance on every half
CYCLE, WALK = 60, 14
# Green wave (+10 s) across the middle island on the way to school
START = {"e_in": 0, "e_out": 10, "sw_out": 30, "sw_in": 40, "nw_in": 48, "nw_out": 54}
# 2-lane halves (~6.4 m): ceil(6.4/0.9) = 8 s -> give 9 s; 1-lane halves (~3.5 m): ceil(3.5/0.9) = 4 s -> give 5 s
CLEAR = {"e_in": 9, "e_out": 5, "nw_in": 9, "nw_out": 9, "sw_out": 5, "sw_in": 9}
MOVES = {
    "e_in": ["449054471#0>k4_e_entry"],
    "e_out": ["k4_e_exit>-449054471#0"],
    "nw_in": ["36504292#0>k4_nw_entry"],
    "nw_out": ["k4_nw_exit>-36504292#0"],
    "sw_out": ["k4_sw_exit>k4_sw_arm"],
    "sw_in": ["-85704885>k4_sw_entry"],
}


def programme(n):
    clear = CLEAR[n]
    cycle = [(WALK, "P", "G"), (clear, None, None), (CYCLE - WALK - clear - 5, "V", "G"), (3, "V", "y"), (2, None, None)]
    seconds = [(g, c) for dur, g, c in cycle for _ in range(dur)]
    seconds = seconds[-START[n] % CYCLE:] + seconds[:-START[n] % CYCLE] if START[n] else seconds
    phases = []
    for g, c in seconds:
        if phases and phases[-1][1:] == [g, c]:
            phases[-1][0] += 1
        else:
            phases.append([1, g, c])
    return [{"dur": d, **({c: [g]} if g else {})} for d, g, c in phases]


signals = {"siegesplatz_junction": None}
for n in X:
    signals[f"k4_x_{n}"] = {
        "groups": {"V": MOVES[n], "P": [f":k4_x_{n}_c0"]},
        "programs": {"0": programme(n), "school_rush": programme(n)},
    }

# Geometry sketch for game3d/ render-only dressing
def arc_pts(da, db, r, steps=8):
    span = (db - da) % 360
    return [[round(ring(da + span * k / steps, r)[0], 2), round(ring(da + span * k / steps, r)[1], 2)]
            for k in range(steps + 1)]

spec = json.loads((HERE / "spec.json").read_text())
spec["signals"] = signals
spec["geometry_sketch"] = {
    "_note": "ASSUMED coordinates (SUMO metres) for game3d/ render-only dressing of the 44 m spiral turbo roundabout",
    "centre": [CX, CY],
    "r_out_m": R_OUT,
    "r_outer_lane_m": R_OUT_LANE,
    "r_divider_m": R_MID,
    "divider_width_m": DIVIDER,
    "r_inner_lane_m": R_IN,
    "lane_m": LANE,
    "apron_m": APRON,
    "r_green_m": R_GREEN,
    "arms_deg": dict(RING),
    "spiral_dividers": [
        {"name": "NE divider (E->NW outer vs SW->NW / E->SW inner)", "points": arc_pts(28, 72, R_MID, 6)},
        {"name": "W divider (E->SW / NW->SW outer vs NW->E inner)", "points": arc_pts(126, 218, R_MID, 10)},
        {"name": "SE divider (NW->E / SW->E outer vs SW->NW inner)", "points": arc_pts(272, 340, R_MID, 8)},
    ],
    "islands": {
        "east": {"centre": [1015.5, 601.2], "width_m": 6.0, "depth_m": 4.8},
        "nw": {"centre": [959.8, 649.0], "width_m": 6.0, "depth_m": 5.0},
        "sw": {"centre": [961.5, 559.3], "width_m": 6.0, "depth_m": 4.5},
    },
    "crossings": {k: [v[0], v[1]] for k, v in X.items()},
    "trees": [
        {"name": "Central island trees", "points": [[CX, CY], [CX - 4.0, CY + 2.5], [CX + 4.0, CY - 2.5]]},
        {"name": "Outer verge trees (remaining forecourt corners)", "points": [[988.0, 574.0], [1002.0, 580.0], [948.0, 628.0]]},
    ],
}
(HERE / "concept.json").write_text(json.dumps(spec, indent=1, ensure_ascii=False) + "\n")
print("wrote k4b_turbo patches and concept.json")
