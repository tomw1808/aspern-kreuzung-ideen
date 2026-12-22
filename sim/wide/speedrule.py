"""Geometry-dependent desired-speed rule for the wide model.

Every vehicle edge gets a mean free (desired) speed that follows from its posted limit and
its geometry, so that today's speeding on the long straight comes from the geometry, and a
narrower, tree-lined or shorter-sighted concept lowers speeds by the same rule.

Core: HCM 6th ed. ch. 18 urban-street free-flow speed (via NCHRP 08-135 guidebook), in mi/h:
    S_f0 = S_0 + f_CS + f_A + f_pk,   S_0 = 25.6 + 0.47 * S_pl
    f_CS = 1.5 p_rm - 0.47 p_curb - 3.7 p_curb p_rm      (restrictive median, curb)
    f_A  = -0.078 * D_a / N_th                           (access points per mile, through lanes)
    f_pk = -3.0 * p_pk                                   (share of length with parking)
    f_L  = min(1, 1.02 - 4.7 (S_f0 - 19.5) / max(L_s, 400))   (L_s in ft: the straight run)
Additions whose DIRECTION is sourced but whose SIZE is an assumption (see
concepts/research-design-speed.md; Fitzpatrick 2001, NCHRP 504, Naderi 2008, TRL 564):
    lane width     +LW_KMH_PER_M per metre above 3.25 m (and minus below)
    extra lanes    +LANE_KMH per through lane beyond one in the direction ("wide road" effect)
    edge friction  -TREES_KMH for a continuous avenue of trees on both sides (half for one side)
The result is multiplied by one calibration constant (CALIBRATION, set so that today's night
v85 at the school frontage reproduces the base model's 59 km/h); see sim/wide/README.md.
"""

import math

MPH = 1.609344
LW_KMH_PER_M = 3.0      # ASSUMED size (lane width effect weak in the literature)
LANE_KMH = 2.0          # ASSUMED size
TREES_KMH = 4.0         # ASSUMED size (direction: Naderi 2008, TRL 564)
CALIBRATION = 1.0       # replaced from calibration.json when present
MIN_RUN_M = 122         # HCM floor of 400 ft
MAX_RUN_M = 1000
BEND_DEG = 20


def heading(shape, at_end):
    (x0, y0), (x1, y1) = (shape[-2], shape[-1]) if at_end else (shape[0], shape[1])
    return math.degrees(math.atan2(y1 - y0, x1 - x0))


def angle(a, b):
    d = abs(a - b) % 360
    return min(d, 360 - d)


def vehicle_lanes(edge):
    return [lane for lane in edge.getLanes() if lane.allows("passenger") or lane.allows("bus")]


def straight_run(edge):
    """Length of the visually unbroken straight ending at this edge's end: walk upstream while
    the predecessor continues within BEND_DEG and is not a give-way/stop arm."""
    run = edge.getLength()
    current = edge
    seen = {edge.getID()}
    while run < MAX_RUN_M:
        start_heading = heading(current.getShape(), at_end=False)
        best = None
        for pred in current.getIncoming():
            if pred.getID() in seen or not vehicle_lanes(pred) or pred.getFunction():
                continue
            if pred.getFromNode() == current.getToNode():
                continue  # reverse direction
            turn = angle(heading(pred.getShape(), at_end=True), start_heading)
            if turn < BEND_DEG and (best is None or turn < best[0]):
                best = (turn, pred)
        if best is None:
            break
        current = best[1]
        seen.add(current.getID())
        run += current.getLength()
    return max(MIN_RUN_M, min(run, MAX_RUN_M))


def access_density(edge, run_m):
    """Access points per mile on the run: junctions along the edge chain with side streets."""
    nodes = 0
    current = edge
    walked = 0
    while walked < run_m and current is not None:
        node = current.getFromNode()
        if len([e for e in node.getIncoming() if vehicle_lanes(e)]) >= 3:
            nodes += 1
        walked += current.getLength()
        preds = [p for p in current.getIncoming() if vehicle_lanes(p) and not p.getFunction()
                 and p.getFromNode() != current.getToNode()]
        current = preds[0] if len(preds) == 1 else None
    return nodes / max(walked, 1) * 1609.344


def rule_speed_kmh(edge, attrs, posted_kmh):
    """Mean free speed (km/h) before calibration, and the terms behind it."""
    lanes = vehicle_lanes(edge)
    n_th = max(1, int(attrs.get("through_lanes", len(lanes))))
    width = attrs.get("lane_width_m", sum(l.getWidth() for l in lanes) / max(1, len(lanes)))
    run = attrs.get("straight_run_m", straight_run(edge))
    d_a = attrs.get("access_per_mile", access_density(edge, run))
    p_rm = attrs.get("median", 0.0)
    p_pk = attrs.get("parking", 0.0)
    trees = attrs.get("trees", 0.0)  # 0 none, 0.5 one side, 1 both sides
    s_pl = posted_kmh / MPH
    s_0 = 25.6 + 0.47 * s_pl
    f_cs = 1.5 * p_rm - 0.47 - 3.7 * p_rm
    f_a = -0.078 * d_a / n_th
    f_pk = -3.0 * p_pk
    s_f0 = s_0 + f_cs + f_a + f_pk
    f_l = min(1.0, 1.02 - 4.7 * (s_f0 - 19.5) / max(run / 0.3048, 400))
    hcm = s_f0 * f_l * MPH
    extra = (LW_KMH_PER_M * (width - 3.25) + LANE_KMH * (n_th - 1) - TREES_KMH * trees
             - attrs.get("enforcement_kmh", 0.0))
    speed = max(posted_kmh * 0.5, hcm + extra)
    return speed, {"posted": posted_kmh, "lanes": n_th, "lane_width_m": round(width, 2),
                   "straight_run_m": round(run), "access_per_mile": round(d_a, 1),
                   "median": p_rm, "parking": p_pk, "trees": trees, "enforcement_kmh": attrs.get("enforcement_kmh", 0.0),
                   "hcm_kmh": round(hcm, 1), "extra_kmh": round(extra, 1),
                   "rule_kmh": round(speed, 1)}
