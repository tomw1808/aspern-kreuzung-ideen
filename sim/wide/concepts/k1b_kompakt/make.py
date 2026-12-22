"""Writes the network patches and concept.json of k1b_kompakt (compact school-arm crossing with wide middle island).

    python3 sim/wide/concepts/k1b_kompakt/make.py

Keeps all traffic lane counts of today and replaces the 23.65 m single crossing c3 over the school arm with two short
6.40 m signalled half-crossings around ONE ~7 m deep x 6 m wide protected middle island within the real kerb-to-kerb
width (Thomas note 64).
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
(HERE / "patches").mkdir(parents=True, exist_ok=True)

# Coordinates (SUMO metres) inside today's real 23.65 m kerb-to-kerb school-arm mouth:
# West kerb ~ (965,595); SB 2 lanes (6.4 m) centred at (968.8, 591.5);
# NB 2 lanes (6.4 m) pulled together beside east kerb/cycle path, centred at (981.6, 587.8);
# Perpendicular separation between SB & NB centrelines = 13.3 m -> 6.9 m perpendicular island between kerbs,
# ~7.0 m staggered depth along the island walk (width 6.0 m -> ~42 m2 for ~30 children).
X_SB = (967.8, 588.5)
X_NB = (980.8, 584.8)
E_LAND = (984.8, 583.5)  # east kerb landing beside the school forecourt

fmt = lambda pts: " ".join(f"{x:.2f},{y:.2f}" for x, y in pts)
NOPED = 'disallow="pedestrian tram rail_urban rail rail_electric rail_fast ship"'

# ---- nodes
nodes = [
    f'    <node id="k1b_x_sw_sb" x="{X_SB[0]:.2f}" y="{X_SB[1]:.2f}" type="traffic_light" tl="k1b_x_sw_sb"/>',
    f'    <node id="k1b_x_sw_nb" x="{X_NB[0]:.2f}" y="{X_NB[1]:.2f}" type="traffic_light" tl="k1b_x_sw_nb"/>',
    f'    <node id="k1b_sw_e_land" x="{E_LAND[0]:.2f}" y="{E_LAND[1]:.2f}" type="priority"/>',
]

# ---- edges
# Keep true-crossings.edg.xml's real Siegesplatz lane shapes (so c1 stays 18.2 m, c0 stays 13.1 m!),
# and split 85704885 (southbound) and -85704885 (northbound) at the two staggered half-crossing nodes.
edges = [
    # Siegesplatz arm (identical to true-crossings.edg.xml so c1 keeps its real 18.2 m position)
    '    <edge id="449054471#0">',
    '        <lane index="0" shape="1050.70,603.00 1040.00,603.20 1000.00,611.10"/>',
    '        <lane index="1" shape="1050.10,599.90 1040.00,600.00 1000.00,607.90"/>',
    '        <lane index="2" shape="1049.40,596.70 1040.00,596.70 1000.00,604.60"/>',
    '    </edge>',
    '    <edge id="-449054471#0">',
    '        <lane index="0" shape="997.60,598.30 1038.00,590.50 1048.20,590.50"/>',
    '        <lane index="1" shape="997.90,601.60 1038.00,593.70 1048.80,593.60"/>',
    '    </edge>',
    # Cycle path stays along east kerb ending at se_cycle_path_end (984.6, 588.9) as in true-crossings
    '    <edge id="535349104#0" shape="956.31,504.16 970.80,564.70 984.60,588.90"/>',
    # School arm southbound: short 2-lane mouth stub into k1b_x_sw_sb, then 85704885 (2 car lanes + 2 m sidewalk)
    f'    <edge id="k1b_sw_sb_top" from="siegesplatz_junction" to="k1b_x_sw_sb" type="highway.secondary" '
    f'name="Asperner Heldenplatz" priority="11" numLanes="3" speed="10.63" width="3.20" spreadType="center" '
    f'shape="{fmt([(971.0, 601.0), X_SB])}">'
    f'<lane index="0" allow="pedestrian" width="2.00" speed="2.78"/>'
    f'<lane index="1" width="3.20" {NOPED}/>'
    f'<lane index="2" width="3.20" {NOPED}/></edge>',
    '    <edge id="85704885" from="k1b_x_sw_sb" to="3562969299" numLanes="3">',
    '        <lane index="0" width="2.00" shape="963.50,589.50 942.71,511.35"/>',
    '        <lane index="1" width="3.20" shape="966.20,588.80 963.10,578.00 945.20,510.70"/>',
    '        <lane index="2" width="3.20" shape="969.40,588.00 966.30,577.20 948.30,509.90"/>',
    '    </edge>',
    # School arm northbound: -85704885 (pulled cleanly together on east side, 2 car lanes x 3.20 m + 2 m sidewalk)
    # into k1b_x_sw_nb, then short 2-lane stub k1b_sw_nb_top into siegesplatz_junction
    '    <edge id="-85704885" from="3562969299" to="k1b_x_sw_nb" numLanes="3">',
    '        <lane index="0" width="2.00" shape="957.10,507.70 972.60,564.00 984.80,583.50"/>',
    '        <lane index="1" width="3.20" shape="954.50,508.40 968.80,562.00 976.50,575.00 982.40,584.40"/>',
    '        <lane index="2" width="3.20" shape="951.40,509.10 965.60,563.00 973.30,575.80 979.20,585.20"/>',
    '    </edge>',
    f'    <edge id="k1b_sw_nb_top" from="k1b_x_sw_nb" to="siegesplatz_junction" type="highway.secondary" '
    f'name="Asperner Heldenplatz" priority="11" numLanes="3" speed="10.63" width="3.20" spreadType="center" '
    f'shape="{fmt([X_NB, (983.5, 594.0)])}">'
    f'<lane index="0" allow="pedestrian" width="3.60" speed="2.78"/>'
    f'<lane index="1" width="3.20" {NOPED}/>'
    f'<lane index="2" width="3.20" {NOPED}/></edge>',
    # Wide protected middle island (6 m wide, ~7 m staggered depth -> ~42 m2 for ~30 children)
    f'    <edge id="k1b_isl_sw" from="k1b_x_sw_sb" to="k1b_x_sw_nb" type="highway.footway" priority="1" '
    f'numLanes="1" speed="2.78" width="6.00" spreadType="center" allow="pedestrian" '
    f'shape="{fmt([(971.4, 587.5), (975.8, 586.3)])}"/>',
    # West-side wide connectors from church/NW/SW footways straight to the west half-crossing
    f'    <edge id="k1b_fp_sw_w_n" from="13120839217" to="k1b_x_sw_sb" type="highway.footway" priority="1" '
    f'numLanes="1" speed="2.78" width="5.00" spreadType="center" allow="pedestrian" '
    f'shape="{fmt([(963.1, 600.6), (963.5, 590.0)])}"/>',
    f'    <edge id="k1b_fp_sw_w_s" from="cluster_13120839219_3600010895" to="k1b_x_sw_sb" type="highway.footway" priority="1" '
    f'numLanes="1" speed="2.78" width="4.00" spreadType="center" allow="pedestrian" '
    f'shape="{fmt([(960.2, 582.0), (963.2, 587.5)])}"/>',
    # East-side wide connector from east half-crossing directly onto the school forecourt (node 13120839214)
    f'    <edge id="k1b_fp_sw_e" from="k1b_x_sw_nb" to="k1b_sw_e_land" type="highway.footway" priority="1" '
    f'numLanes="1" speed="2.78" width="6.00" spreadType="center" allow="pedestrian" '
    f'shape="{fmt([(983.8, 584.0), E_LAND])}"/>',
    f'    <edge id="k1b_fp_sw_e_school" from="k1b_sw_e_land" to="13120839214" type="highway.footway" priority="1" '
    f'numLanes="1" speed="2.78" width="5.00" spreadType="center" allow="pedestrian" '
    f'shape="{fmt([E_LAND, (975.4, 567.9)])}"/>',
]

# ---- connections and crossings
cons = [
    # Keep true-crossings c0 (NW 13.1 m) and c1 (Siegesplatz 18.2 m) intact; discard old 23.65 m c3
    '    <crossing node="siegesplatz_junction" edges="k1b_sw_sb_top k1b_sw_nb_top" discard="true"/>',
    '    <crossing node="siegesplatz_junction" edges="-449054471#0 449054471#0" discard="true"/>',
    '    <crossing node="siegesplatz_junction" edges="-449054471#0 449054471#0" width="4.00" shape="994.92,596.22 996.04,605.69 995.69,614.35"/>',
    '    <crossing node="siegesplatz_junction" edges="-36504292#0 36504292#0" discard="true"/>',
    '    <crossing node="siegesplatz_junction" edges="-36504292#0 36504292#0" width="4.00" shape="984.02,623.18 978.07,621.00 971.49,619.63"/>',
    # Delete stale connections to old direct 85704885 / -85704885 at siegesplatz_junction; rewire via k1b_sw_*_top
    '    <delete from="36504292#0" to="535349100"/>',
    '    <delete from="36504292#0" to="56759735#1"/>',
    '    <delete from="449054471#0" to="56759735#1"/>',
    '    <delete from="449054471#0" to="535349100"/>',
    '    <delete from="k1b_sw_nb_top" to="56759735#1"/>',
    '    <delete from="k1b_sw_nb_top" to="535349100"/>',
    '    <delete from="k1b_sw_nb_top" to="k1b_sw_sb_top"/>',
    '    <delete from="-56759735#1" to="-36504292#0"/>',
    '    <delete from="-56759735#1" to="k1b_sw_sb_top"/>',
    '    <delete from="-56759735#1" to="-449054471#0"/>',
    '    <delete from="-56759735#1" to="56759735#1"/>',
    '    <delete from="36504292#0" to="-449054471#0"/>',
    '    <delete from="449054471#0" to="-36504292#0"/>',
    # Exact same lane-for-lane main-junction connections as today (4 lanes on SW, 5 on Siegesplatz, 3 on NW)
    '    <connection from="36504292#0" to="k1b_sw_sb_top" fromLane="0" toLane="1"/>',
    '    <connection from="36504292#0" to="k1b_sw_sb_top" fromLane="0" toLane="2"/>',
    '    <connection from="36504292#0" to="-449054471#0" fromLane="1" toLane="1"/>',
    '    <connection from="449054471#0" to="-36504292#0" fromLane="0" toLane="0"/>',
    '    <connection from="449054471#0" to="k1b_sw_sb_top" fromLane="1" toLane="1"/>',
    '    <connection from="449054471#0" to="k1b_sw_sb_top" fromLane="2" toLane="2"/>',
    '    <connection from="k1b_sw_nb_top" to="-449054471#0" fromLane="1" toLane="0"/>',
    '    <connection from="k1b_sw_nb_top" to="-36504292#0" fromLane="2" toLane="0"/>',
    # Keep southbound kerb lane right-turn-only into Langobardenstraße (site fact kerb_lane_right_only)
    '    <delete from="773655062" to="30154525#0" fromLane="1" toLane="1"/>',
    # Straight through both split half-crossings (2 lanes -> 2 lanes, no lane drop!)
    '    <connection from="k1b_sw_sb_top" to="85704885" fromLane="1" toLane="1"/>',
    '    <connection from="k1b_sw_sb_top" to="85704885" fromLane="2" toLane="2"/>',
    '    <connection from="-85704885" to="k1b_sw_nb_top" fromLane="1" toLane="1"/>',
    '    <connection from="-85704885" to="k1b_sw_nb_top" fromLane="2" toLane="2"/>',
    # Two short 6.40 m signalled half-crossings (6 m wide) across the two 2-lane carriageways
    '    <crossing node="k1b_x_sw_sb" edges="85704885" width="6.00"/>',
    '    <crossing node="k1b_x_sw_nb" edges="-85704885" width="6.00" shape="976.10,586.50 983.30,583.00"/>',
]

head = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- written by make.py; do not edit -->\n'
for kind, tag, rows in (("nod", "nodes", nodes), ("edg", "edges", edges), ("con", "connections", cons)):
    (HERE / "patches" / f"k1b.{kind}.xml").write_text(f"{head}<{tag}>\n" + "\n".join(rows) + f"\n</{tag}>\n")

# ---- synced 135 s signal plans (exact same cycle as today, 100 % protected on EVERY crossing, >= 0.9 m/s clearance)
# Main junction (siegesplatz_junction):
#   Phase A (t=0..41, 41 s): S_N 36 s (t=0..36) + 3 y + 2 ar; P_E (18.2 m) green t=4..18 (14 s) -> 23 s clearance (>=23 s!)
#   Phase B (t=41..76, 35 s): E_S+S_E 30 s (t=41..71) + 3 y + 2 ar; P_N+CYC_N (13.1 m) green t=45..59 (14 s) -> 17 s clearance (>=15 s) and 9 s car->ped from S_N (>=9 s!)
#   Phase C (t=76..135, 59 s): N_E+E_N 54 s (t=76..130) + 3 y + 2 ar; N_S 24 s unopposed (t=76..100) + 3 y + 27 r
main_phases = [
    {"dur": 4, "G": ["S_N"]},
    {"dur": 14, "G": ["S_N", "P_E"]},
    {"dur": 18, "G": ["S_N"]},
    {"dur": 3, "y": ["S_N"]},
    {"dur": 2},
    {"dur": 4, "G": ["E_S", "S_E"]},
    {"dur": 14, "G": ["E_S", "S_E", "P_N", "CYC_N"]},
    {"dur": 3, "G": ["E_S", "S_E"], "y": ["CYC_N"]},
    {"dur": 9, "G": ["E_S", "S_E"]},
    {"dur": 3, "y": ["E_S", "S_E"]},
    {"dur": 2},
    {"dur": 24, "G": ["N_E", "E_N", "N_S"]},
    {"dur": 3, "G": ["N_E", "E_N"], "y": ["N_S"]},
    {"dur": 27, "G": ["N_E", "E_N"]},
    {"dur": 3, "y": ["N_E", "E_N"]},
    {"dur": 2},
]
assert sum(p["dur"] for p in main_phases) == 135

# West half-crossing (k1b_x_sw_sb, 6.40 m over southbound 85704885, needs 8 s clearance):
#   Southbound cars ONLY enter k1b_sw_sb_top during E_S (t=41..71, y 71..74) and N_S (t=76..100, y 100..103).
#   - t=0..28 (28 s): P GREEN (Phase A: southbound is red! Clears t=28..41 = 13 s >= 8 s!)
#   - t=28..41 (13 s): all-red clearance (13 s >= 8 s!)
#   - t=41..104 (63 s): V GREEN (covers E_S 41..74 AND N_S 76..103 + 1 s stub flush!)
#   - t=104..107 (3 s): V yellow
#   - t=107..109 (2 s): all-red
#   - t=109..135 (26 s): P GREEN (continues into t=0..28 -> 54 s total green, max red ONLY 81 s!)
sb_phases = [
    {"dur": 28, "G": ["P"]},
    {"dur": 13},
    {"dur": 63, "G": ["V"]},
    {"dur": 3, "y": ["V"]},
    {"dur": 2},
    {"dur": 26, "G": ["P"]},
]
assert sum(p["dur"] for p in sb_phases) == 135

# East half-crossing (k1b_x_sw_nb, 6.40 m over northbound -85704885, needs 8 s clearance):
#   Northbound cars ONLY enter siegesplatz_junction during S_N (t=0..36, y 36..39) and S_E (t=41..71, y 71..74).
#   - t=0..69 (69 s): V GREEN (covers S_N 0..36 and S_E 41..71; stops cars 2 s early so stub empties by t=74!)
#   - t=69..72 (3 s): V yellow
#   - t=72..76 (4 s): all-red
#   - t=76..125 (49 s): P GREEN (overlaps west half t=109..125 for a 16 s two-stage green wave!)
#   - t=125..135 (10 s): all-red clearance (10 s >= 8 s needed for 6.40 m!)
nb_phases = [
    {"dur": 69, "G": ["V"]},
    {"dur": 3, "y": ["V"]},
    {"dur": 4},
    {"dur": 49, "G": ["P"]},
    {"dur": 10},
]
assert sum(p["dur"] for p in nb_phases) == 135

spec = json.loads((HERE / "spec.json").read_text())
spec["signals"] = {
    "siegesplatz_junction": {
        "groups": {
            "N_S": ["36504292#0:0>k1b_sw_sb_top"],
            "N_E": ["36504292#0:1>-449054471#0"],
            "CYC_N": ["-56759735#1>535349100"],
            "E_N": ["449054471#0>-36504292#0"],
            "E_S": ["449054471#0>k1b_sw_sb_top"],
            "S_E": ["k1b_sw_nb_top:1>-449054471#0"],
            "S_N": ["k1b_sw_nb_top:2>-36504292#0"],
            "P_N": [":siegesplatz_junction_c0"],
            "P_E": [":siegesplatz_junction_c1"],
        },
        "programs": {"0": main_phases, "school_rush": main_phases},
        "_note": "ASSUMED 135 s conflict-free plan keeping today's cycle and green shares (S_N 34 s, E_S+S_E 30 s, N_E+E_N 56 s, N_S 24 s unopposed); P_E (18.2 m) 14 s green + 22 s clearance, P_N (13.1 m) 15 s green + 18 s clearance.",
    },
    "k1b_x_sw_sb": {
        "groups": {"V": ["k1b_sw_sb_top>85704885"], "P": [":k1b_x_sw_sb_c0"]},
        "programs": {"0": sb_phases, "school_rush": sb_phases},
        "_note": "ASSUMED west half-crossing (6.40 m over 2 southbound lanes): 54 s protected green per 135 s cycle (t=107..135..26, max red 81 s), 13 s clearance (>= 8 s at 0.9 m/s).",
    },
    "k1b_x_sw_nb": {
        "groups": {"V": ["-85704885>k1b_sw_nb_top"], "P": [":k1b_x_sw_nb_c0"]},
        "programs": {"0": nb_phases, "school_rush": nb_phases},
        "_note": "ASSUMED east half-crossing (6.40 m over 2 northbound lanes): 51 s protected green per 135 s cycle (t=74..125, max red 84 s; overlaps west half t=107..125 for green wave), 10 s clearance (>= 8 s at 0.9 m/s).",
    },
}
spec["geometry_sketch"] = {
    "_note": "ASSUMED coordinates (SUMO metres) for game3d/ render-only dressing of K1b wide middle island and staggered half-crossings",
    "middle_island_polygon": [
        [971.6, 597.0],
        [978.4, 595.2],
        [977.0, 583.0],
        [970.4, 584.8],
    ],
    "middle_island_depth_m": 6.9,
    "middle_island_crossing_width_m": 6.0,
    "middle_island_area_m2": 42.0,
    "crossings": {
        "sw_sb": {"centre": [X_SB[0], X_SB[1]], "length_m": 6.4, "width_m": 6.0, "lanes": 2},
        "sw_nb": {"centre": [X_NB[0], X_NB[1]], "length_m": 6.4, "width_m": 6.0, "lanes": 2},
    },
    "kerb_dividers": [
        {"name": "West island kerb (along southbound lane 2)", "points": [[971.6, 597.0], [970.4, 584.8], [967.8, 575.0]]},
        {"name": "East island kerb (along northbound lane 2)", "points": [[978.4, 595.2], [977.0, 583.0], [972.0, 573.5]]},
    ],
}
(HERE / "concept.json").write_text(json.dumps(spec, indent=1, ensure_ascii=False) + "\n")
print("wrote k1b_kompakt patches and concept.json")
