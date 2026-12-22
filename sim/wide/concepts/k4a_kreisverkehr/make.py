"""Writes the network patches and concept.json of k4a_kreisverkehr (first sample of K4).

    sim/.venv/bin/python sim/wide/concepts/k4a_kreisverkehr/make.py [version]

Versions of the way from Siegesplatz to the north-west. The chosen one is written here, every other one into its own
concept folder k4a_<version>, for comparison:
    zip            right-turn shortcut; it and the circle's exit take turns (zip merge)
    exit_yields    right-turn shortcut with priority; the circle's exit gives way to it
    no_shortcut    one lane in from Siegesplatz, everyone through the circle

All coordinates are SUMO network coordinates (metres, x east, y north), read off the OSM import and the City of
Vienna base map. Everything here is a sketch: ASSUMED until a survey and a design office confirm it.
"""
import json
import math
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CHOSEN = "zip"
VERSION = sys.argv[1] if len(sys.argv) > 1 else CHOSEN
if VERSION not in ("zip", "exit_yields", "no_shortcut"):
    raise SystemExit(f"unknown version {VERSION}")
SHORTCUT = VERSION != "no_shortcut"
OUT = HERE if VERSION == CHOSEN else HERE.parent.parent / "archive" / f"k4a_{VERSION}"
(OUT / "patches").mkdir(parents=True, exist_ok=True)
CX, CY = 977.4, 600.2      # 6 m west and 6 m south of today's junction node
R_OUT = 17.5               # outer edge of the circulating lane: 35 m across
LANE = 5.0                 # circulating lane (cars); the 18 m bus also uses the brick ring inside it
R = R_OUT - LANE / 2       # centre line of the circulating lane
R_GREEN = 8.0              # green centre; between R_GREEN and R_OUT - LANE lies the brick ring (4.5 m)

ring = lambda deg, r=R: (CX + r * math.cos(math.radians(deg)), CY + r * math.sin(math.radians(deg)))
# exit and entry of each arm, counter-clockwise (right-hand traffic)
RING = [("e_out", -22), ("e_in", 38), ("nw_out", 62), ("nw_in", 127), ("sw_out", 222), ("sw_in", 275)]
X = {"e_in": (1013.6, 607.3), "e_out": (1012.5, 597.6), "nw_in": (958.7, 647.1), "nw_out": (964.3, 650.2),
     "sw_out": (959.0, 565.0), "sw_in": (968.3, 562.6)}
LANE_DROP = "4460253889"  # start of 449054471#0, 29 m before the crossing
# Zip on the way in from the north-west (Thomas, 18 Dec 2026, note 69): Aspernstraße's two lanes become one on a place of their own,
# before Eisenhutgasse. Until then they joined inside that junction and the right lane gave way to the left one. Here, because
# between the driveway at (868, 747) and Eisenhutgasse there is no side street, driveway or bus stop on this side; because one lane
# goes on for 12 m before the junction; and because 140 m with two lanes stay behind it for the queue. Both lanes move half a
# lane's width to the middle over 28 m (ASSUMED: 25-35 m). The kerbs stay, the spare width is hatched.
ZIP_FROM = [(888.0, 732.6), (890.2, 735.0)]  # right and left lane where the taper starts; the outline of k4_zip cuts them there
ZIP_TO = (908.8, 715.2)                      # the one lane where it ends
ZIP_SEES = 40.0                              # m before the end of the lanes where drivers sort themselves in; ASSUMED
NW_MERGE = (974.9, 632.4)  # close to the circle, so that the one lane before the crossing is as long as possible
F_W, F_NE, F_SE = (964.3, 620.5), (990.0, 623.5), (995.0, 589.0)
BAY = (957.3, 538.6)

fmt = lambda pts: " ".join(f"{x:.2f},{y:.2f}" for x, y in pts)
nodes, edges, cons = [], [], []
node = lambda i, p, t="priority", extra="": nodes.append(f'    <node id="{i}" x="{p[0]:.2f}" y="{p[1]:.2f}" type="{t}"{extra}/>')
NOPED = 'disallow="pedestrian tram rail_urban rail rail_electric rail_fast ship"'


def road(i, a, b, pts, lanes=1, speed=8.33, prio=5, width=3.5, spread="center", body=""):
    edges.append(f'    <edge id="{i}" from="{a}" to="{b}" priority="{prio}" numLanes="{lanes}" speed="{speed}" width="{width}" '
                 f'spreadType="{spread}" {NOPED} shape="{fmt(pts)}"' + (f">{body}</edge>" if body else "/>"))


def path(i, a, b, pts, width=2.0):
    edges.append(f'    <edge id="{i}" from="{a}" to="{b}" type="highway.footway" priority="1" numLanes="1" speed="2.78" '
                 f'width="{width}" spreadType="center" allow="pedestrian" shape="{fmt(pts)}"/>')


def move(i, pts, a=None, b=None, extra=""):
    ends = (f' from="{a}"' if a else "") + (f' to="{b}"' if b else "")
    edges.append(f'    <edge id="{i}"{ends} shape="{fmt(pts)}"{extra}/>')


# ---- nodes
for name, deg in RING:
    node(f"k4_r_{name}", ring(deg))
for name, p in X.items():
    node(f"k4_x_{name}", p, "traffic_light", f' tl="k4_x_{name}"')
if SHORTCUT:
    node("k4_nw_merge", NW_MERGE, "zipper" if VERSION == "zip" else "priority")
else:
    nodes.append('    <node id="%s" type="zipper"/>' % LANE_DROP)  # two lanes become one before the crossing
# the junction with Eisenhutgasse keeps the outline it had with two lanes; the corner at the footpath is set back a little, else
# netconvert leads the footpath across the junction
nodes.append('    <node id="cluster_11032396275_12984948019_13096403608_322062414_#1more" shape="934.30,716.82 942.17,714.08 942.04,713.27 942.15,712.96 942.36,712.72 942.69,712.54 943.12,712.43 942.48,708.48 937.71,704.12 935.91,705.00 937.55,705.21 927.43,696.45 925.24,698.63 923.35,699.91 921.59,700.73 919.78,701.51 917.75,702.67 915.35,704.63 926.00,713.82 929.30,712.40 930.18,714.62 931.15,714.59 932.16,714.94 933.21,715.68 934.30,716.82"/>')
node("k4_bay", BAY)
node("k4_zip", (899.0, 724.4), "zipper",
     f' shape="{fmt([(886.9, 731.4), (891.3, 736.2), (909.9, 716.4), (907.7, 714.0), (886.9, 731.4)])}"')
for i, p in (("k4_f_w", F_W), ("k4_f_ne", F_NE), ("k4_f_se", F_SE)):
    node(i, p)
node("13120839218", (959.9, 609.8))
node("13120839217", (957.0, 603.2))

# ---- the circle
ring_edges = []
for (a, da), (b, db) in zip(RING, RING[1:] + RING[:1]):
    span = (db - da) % 360
    n = max(2, round(span / 8))
    eid = f"k4_ring_{a}"
    ring_edges.append(eid)
    road(eid, f"k4_r_{a}", f"k4_r_{b}", [ring(da + span * k / n) for k in range(n + 1)], speed=6.94, prio=15, width=LANE)
edges.append(f'    <roundabout nodes="{" ".join("k4_r_" + n for n, _ in RING)}" edges="{" ".join(ring_edges)}"/>')

# ---- Siegesplatz (east)
move("449054471#0", [(1049.3, 595.1), (1034.0, 601.3), (1013.6, 605.5)], b="k4_x_e_in",
     extra=f' numLanes="{2 if SHORTCUT else 1}"')
road("k4_e_entry", "k4_x_e_in", "k4_r_e_in", [(1013.3, 607.1), (1004.0, 608.9), (997.0, 610.2), ring(38)])
if SHORTCUT:
    road("k4_bypass", "k4_x_e_in", "k4_nw_merge",
         [(1013.9, 610.3), (1003.0, 612.5), (997.3, 614.0), (992.3, 616.3), (987.2, 619.8), (982.6, 624.6), (978.6, 628.9),
          NW_MERGE], prio=12)
road("k4_e_exit", "k4_r_e_out", "k4_x_e_out", [ring(-22), (995.2, 598.2), (1001.0, 599.4), (1012.5, 597.6)])
move("-449054471#0", [(1012.5, 597.6), (1030.0, 594.1), (1049.3, 591.9)], a="k4_x_e_out",
     extra=' numLanes="1" spreadType="center"')

# ---- Asperner Heldenplatz (north-west)
move("36504292#0", [(928.0, 693.4), (940.8, 676.4), (949.6, 663.2), (954.5, 654.8), X["nw_in"]], b="k4_x_nw_in",
     extra=' numLanes="1" spreadType="center"')
edges.append('    <edge id="608086896" numLanes="1"/>')
edges.append('    <edge id="449054469" to="k4_zip"/>')
edges.append(f'    <edge id="1304850217" from="k4_zip" numLanes="1" spreadType="center" shape="{fmt([ZIP_TO, (916.2, 708.25)])}"/>')
edges.append(f'    <edge id="1304850218" numLanes="1" spreadType="center" shape="{fmt([(916.4, 708.05), (917.8, 706.75)])}"/>')
road("k4_nw_entry", "k4_x_nw_in", "k4_r_nw_in", [X["nw_in"], (964.7, 635.5), (967.2, 627.0), (967.4, 619.0), ring(127)])
EXIT = [ring(62), (980.6, 617.6), (977.6, 623.5), (976.0, 628.5), NW_MERGE]
if SHORTCUT:
    road("k4_nw_exit", "k4_r_nw_out", "k4_nw_merge", EXIT, prio=3 if VERSION == "exit_yields" else 12)
    road("k4_nw_out", "k4_nw_merge", "k4_x_nw_out", [NW_MERGE, (970.3, 639.6), X["nw_out"]], prio=12)
else:
    road("k4_nw_exit", "k4_r_nw_out", "k4_x_nw_out", [*EXIT, (970.3, 639.6), X["nw_out"]], prio=12)
move("-36504292#0", [X["nw_out"], (960.1, 657.9), (955.1, 666.6), (946.0, 680.1), (933.1, 697.2)], a="k4_x_nw_out",
     extra=' spreadType="center"')

# ---- SW arm
road("k4_sw_exit", "k4_r_sw_out", "k4_x_sw_out", [ring(222), (965.3, 584.0), (962.6, 575.0), X["sw_out"]])
edges.append(f'    <edge id="k4_sw_arm" from="k4_x_sw_out" to="k4_bay" type="highway.secondary" name="Asperner Heldenplatz" '
             f'priority="11" numLanes="2" speed="13.89" width="3.2" spreadType="right" '
             f'shape="{fmt([(960.6, 564.6), (959.3, 553.0), BAY])}">'
             f'<lane index="0" allow="pedestrian" width="2.0" speed="2.78"/><lane index="1" {NOPED}/></edge>')
move("85704885", [BAY, (949.9, 509.4)], a="k4_bay",
     extra='><lane index="1" allow="bus coach taxi emergency"/></edge')
edges[-1] = edges[-1].replace("</edge/>", "</edge>")
edges.append('    <edge id="-773655062" numLanes="2"/>')
move("-85704885", [(949.9, 509.4), (955.6, 518.0), (966.7, 563.0)], b="k4_x_sw_in", extra=' numLanes="2"')
road("k4_sw_entry", "k4_x_sw_in", "k4_r_sw_in", [X["sw_in"], (971.2, 573.5), (974.2, 580.6), ring(275)])

# ---- footpaths: outside the circle, and the middle islands (6 m wide, 5 m deep; north-west only 3 m deep)
path("k4_isl_e", "k4_x_e_in", "k4_x_e_out", [(1013.0, 603.0), (1012.8, 601.8)], 6.0)
path("k4_isl_nw", "k4_x_nw_in", "k4_x_nw_out", [(961.2, 648.5), (961.8, 648.8)], 6.0)
path("k4_isl_sw", "k4_x_sw_out", "k4_x_sw_in", [(963.0, 564.0), (964.3, 563.7)], 6.0)
move("1412952811#2", [(925.5, 693.1), (927.4, 691.0), (950.1, 657.7), (956.1, 646.6)], b="k4_x_nw_in")
path("k4_fp_w", "k4_x_nw_in", "k4_f_w", [(957.0, 644.9), (961.6, 636.0), (964.0, 627.0), F_W])
move("1427271102", [(962.0, 620.0), F_W], b="k4_f_w")
node("3600010592", (962.0, 620.0))
move("172829788", [F_W, (962.2, 614.5), (959.9, 609.8)], a="k4_f_w")
move("535349103#1", [(959.9, 609.8), (957.0, 603.2)])
move("1192929942", [(937.4, 604.7), (942.7, 605.8), (957.0, 603.2)])
move("535349103#2", [(957.0, 603.2), (956.6, 593.0), (957.6, 581.2)])
path("k4_fp_sw_w", "cluster_13120839219_3600010895", "k4_x_sw_out", [(957.6, 581.2), (955.4, 567.5)])
move("535349103#3", [(954.0, 563.5), (947.6, 543.8)], a="k4_x_sw_out")
# A path that carries a crossing on to the pavement is as wide as the crossing, or as wide as the place allows (ASSUMED):
# on 2 m, people walking both ways locked up in some runs. Paths along the road keep the 2 m of the pavement.
path("k4_fp_sw_e", "k4_x_sw_in", "13120839214", [(971.2, 561.9), (975.4, 567.9)], 6.0)
# The two footways with width 2 have a new line beside the circle, so today's mapped widths (footway-widths.edg.xml) say nothing there.
move("1188094589#2", [(975.4, 567.9), (987.0, 580.0), F_SE], b="k4_f_se", extra=' width="2.00"')
move("1188094589#4", [F_SE, (1003.0, 590.6), (1009.1, 589.7)], a="k4_f_se")
# room on the aerial photo and the city map: today's parking strip, then about 5 m of pavement, next building 10 m away
path("k4_fp_e_s", "k4_x_e_out", "11032359715", [(1012.1, 594.7), (1009.1, 589.7)], 6.0)
path("k4_fp_n", "k4_f_ne", "k4_x_e_in", [F_NE, (997.5, 618.0), (1011.5, 614.0)])
move("1188094597#1", [(1015.5, 613.2), (1028.7, 610.4), (1063.4, 602.6), (1079.2, 596.9), (1094.6, 595.3)], a="k4_x_e_in", extra=' width="2.00"')
node("k4_f_nwe", (973.5, 651.5))
move("1188094597#17", [(937.3, 705.6), (942.4, 698.0), (954.9, 681.8), (963.5, 668.1), (973.5, 651.5)], b="k4_f_nwe")
path("k4_fp_ne", "k4_f_nwe", "k4_f_ne", [(973.5, 651.5), (979.5, 642.0), (984.5, 631.5), F_NE])
# 3 m and 1 m further south: an ash tree (city tree register) stands at 969.4, 652.4, its trunk 0.6 m beside the path
path("k4_fp_nw_e", "k4_x_nw_out", "k4_f_nwe", [(966.8, 650.1), (973.5, 650.1)], 3.0)
move("56759735#1", [F_NE, (988.0, 641.5)], a="k4_f_ne")
move("-56759735#1", [(988.0, 641.5), F_NE], b="k4_f_ne")
for gone in ("354248126#1", "1482249280", "535349100", "535349103#0"):
    edges.append(f'    <delete id="{gone}"/>')
nodes.append('    <delete id="siegesplatz_junction"/>')

# ---- connections and crossings
def con(a, b, fl, tl, extra=""):
    cons.append(f'    <connection from="{a}" to="{b}" fromLane="{fl}" toLane="{tl}"{extra}/>')


con("449054470", "449054471#0", 0, 0)
con("449054470", "449054471#0", 1, 1 if SHORTCUT else 0)
con("961013926", "449054470", 1, 0)
con("961013926", "449054470", 2, 1)
if SHORTCUT:
    con("449054471#0", "k4_bypass", 0, 0)
con("449054471#0", "k4_e_entry", 1 if SHORTCUT else 0, 0)
con("k4_e_exit", "-449054471#0", 0, 0)
con("-449054471#0", "-449054470", 0, 0)
con("-449054471#0", "-449054470", 0, 1)
con("36504292#0", "k4_nw_entry", 0, 0)
con("608086896", "36504292#0", 0, 0)
con("449054469", "1304850217", 0, 0, f' visibility="{ZIP_SEES}"')
con("449054469", "1304850217", 1, 0, f' visibility="{ZIP_SEES}"')
con("1304850217", "1304850218", 0, 0)
con("1304850218", "608086896", 0, 0)
if SHORTCUT:
    con("k4_nw_exit", "k4_nw_out", 0, 0)
    con("k4_bypass", "k4_nw_out", 0, 0)
NW_LAST = "k4_nw_out" if SHORTCUT else "k4_nw_exit"
con(NW_LAST, "-36504292#0", 0, 0)
con("k4_sw_exit", "k4_sw_arm", 0, 1)
con("k4_sw_arm", "85704885", 1, 1)
con("k4_sw_arm", "85704885", 1, 2)
con("-85704885", "k4_sw_entry", 1, 0)
con("-773655062", "-85704885", 1, 1)
names = [n for n, _ in RING]
for k, n in enumerate(names):
    here, before = ring_edges[k], ring_edges[k - 1]
    con(before, here, 0, 0)
    if n.endswith("_in"):
        con(f"k4_{n[:-3]}_entry", here, 0, 0)
    else:
        con(before, f"k4_{n[:-4]}_exit", 0, 0)
cons.append('    <!-- Langobardenstraße: the kerbed right-turn pocket is the last 9 m before the turn. The bay (lane 1)\n'
            '         is for buses; cars reach the pocket only from the one through lane. -->')
con("85704885", "773655062", 1, 1)
con("85704885", "773655062", 2, 2)
con("85704885", "773655062", 2, 1)
cons.append('    <delete from="773655062" to="30154525#0" fromLane="1" toLane="1"/>')
cons.append('    <!-- one lane northbound: everything into -773655062 uses its one lane -->')
for a, l in (("-1424798758", 0), ("-1424798761#0", 1), ("-30154525#0", 1), ("-4895013#1", 1), ("1424798756#0", 0),
             ("1427271101#0", 0), ("1427271132#2", 0)):
    con(a, "-773655062", l, 1)
CROSS = {"e_in": "449054471#0", "e_out": "-449054471#0", "nw_in": "36504292#0", "nw_out": "-36504292#0",
         "sw_out": "k4_sw_arm", "sw_in": "-85704885"}
for n, e in CROSS.items():
    cons.append(f'    <crossing node="k4_x_{n}" edges="{e}" width="6"/>')

head = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- written by make.py; do not edit -->\n'
for kind, tag, rows in (("nod", "nodes", nodes), ("edg", "edges", edges), ("con", "connections", cons)):
    (OUT / "patches" / f"k4a.{kind}.xml").write_text(f"{head}<{tag}>\n" + "\n".join(rows) + f"\n</{tag}>\n")

# ---- signals: six half crossings, 60 s cycle
CYCLE, WALK = 60, 14
# start of the pedestrian green; the second half follows 10 s later on the way to school (green wave for walkers)
START = {"e_in": 0, "e_out": 10, "sw_out": 30, "sw_in": 40, "nw_in": 48, "nw_out": 53}
CLEAR = {"e_in": 8} if SHORTCUT else {}        # 6.4 m / 0.8 m/s; the one-lane halves 3.2-3.5 m: 4-5 s
MOVES = {"e_in": [*(["449054471#0>k4_bypass"] if SHORTCUT else []), "449054471#0>k4_e_entry"], "e_out": ["k4_e_exit>-449054471#0"],
         "nw_in": ["36504292#0>k4_nw_entry"], "nw_out": [f"{NW_LAST}>-36504292#0"],
         "sw_out": ["k4_sw_exit>k4_sw_arm"], "sw_in": ["-85704885>k4_sw_entry"]}


def programme(n):
    clear = CLEAR.get(n, 5)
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
    signals[f"k4_x_{n}"] = {"groups": {"V": MOVES[n], "P": [f":k4_x_{n}_c0"]},
                            "programs": {"0": programme(n), "school_rush": programme(n)}}
zeb = ":cluster_13351099467_1821317132_1976707945_596140421_#4more_c"
spec = json.loads((HERE / "spec.json").read_text())
spec["signals"] = signals
if VERSION != CHOSEN:
    spec["title"] += f" [{VERSION}]"
spec["geometry_sketch"] = {"centre": [CX, CY], "r_out_m": R_OUT, "lane_m": LANE, "r_green_m": R_GREEN,
                           "arms_deg": dict(RING), "_note": "read by game3d/ for the render-only dressing"}
(OUT / "concept.json").write_text(json.dumps(spec, indent=1, ensure_ascii=False) + "\n")
print(f"wrote patches and concept.json of {VERSION} to {OUT.name}")
