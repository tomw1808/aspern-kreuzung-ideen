"""Main-junction audit of one seed folder (today and its variants).

Reports, from the FCD sample, the trip info and the SUMO warnings:
- teleports with time, place, reason and vehicle type;
- bicycle stops inside the main junction (episodes of speed < 0.1 m/s on its internal lanes);
- southbound bicycles from -56759735#1 to 535349100: waits on the approach, trip waiting time, unfinished;
- NW approach head-vehicle stops on green between 07:50 and 08:05: the vehicle nearest the stop line
  of 36504292#0 stands (speed < 0.1 m/s) while its own link shows G or g. Counted per lane as
  episodes (one per vehicle and green) and seconds.
Usage: junction_audit.py <seed folder> [more seed folders]
"""
import gzip
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import wide  # noqa: E402

JUNCTION = "siegesplatz_junction"
NW_EDGE = "36504292#0"
BIKE_FROM, BIKE_TO = "-56759735#1", "535349100"
TELEPORT = re.compile(r"Teleporting vehicle '([^']+)'; (.*?), lane='([^']+)', time=([0-9.]+)\.$")
STOP = 0.1


def median(values):
    values = sorted(values)
    n = len(values)
    return (values[n // 2] + values[(n - 1) // 2]) / 2 if n else 0.0


def clock(begin, t):
    s = wide.sec(begin) + t
    return f"{int(s // 3600):02d}:{int(s % 3600 // 60):02d}:{int(s % 60):02d}"


def vehicle_types(run):
    """Vehicle types from the route files this run loaded (unfinished vehicles are not in vehroutes)."""
    types = {}
    config = run.parent / "gui.sumocfg"
    files = [Path(f) for f in ET.parse(config).find("input/route-files").get("value").split(",")] \
        if config.exists() else []
    for path in [run / "vehroutes.xml", run.parent / "fixed.rou.xml", *files]:
        if path.exists():
            with (gzip.open(path) if path.suffix == ".gz" else open(path, "rb")) as stream:
                for _, v in ET.iterparse(stream):
                    if v.tag == "vehicle":
                        types.setdefault(v.get("id"), v.get("type"))
    return types


def programme(run):
    logic = ET.parse(run.parent / "signals.add.xml").find(f"tlLogic[@id='{JUNCTION}']")
    phases, t = [], 0.0
    for phase in logic.iter("phase"):
        d = float(phase.get("duration"))
        phases.append((t, t + d, phase.get("state")))
        t += d
    return phases, t


def state_at(phases, cycle, t):
    r = t % cycle
    return next(s for a, b, s in phases if a <= r < b)


def audit(run):
    run = Path(run)
    scenario = wide.SCENARIOS[run.parent.name]
    begin = scenario["begin"]
    net = ET.parse(run.parents[1] / "net.xml")
    links = {}
    for c in net.iter("connection"):
        if c.get("tl") == JUNCTION and c.get("from") == NW_EDGE:
            links[f"{NW_EDGE}_{c.get('fromLane')}"] = int(c.get("linkIndex"))
    bike = net.find(f"connection[@from='{BIKE_FROM}'][@to='{BIKE_TO}']")
    bike_via = bike.get("via") if bike is not None else None
    phases, cycle = programme(run)
    greens = {}  # link index -> contiguous G/g runs within the cycle
    for idx in links.values():
        runs = []
        for a, b, s in phases:
            if s[idx] in "Gg":
                if runs and runs[-1][1] == a:
                    runs[-1][1] = b
                else:
                    runs.append([a, b])
        greens[idx] = runs
    types = vehicle_types(run)

    out = [f"== {run}"]
    # Teleports
    warnings = run / "sumo.warnings.log"
    events = [m.groups() for line in warnings.read_text().splitlines()
              if (m := TELEPORT.search(line))] if warnings.exists() else []
    total = int(ET.parse(run / "stats.xml").find("teleports").get("total"))
    out.append(f"teleports {total} (warnings matched {len(events)})")
    for vid, reason, lane, t in events:
        out.append(f"  {clock(begin, float(t))} {vid} type={types.get(vid, '?')} {reason} lane={lane}")

    # FCD pass
    n0, n1 = wide.sec("07:50") - wide.sec(begin), wide.sec("08:05") - wide.sec(begin)
    bike_stop = {}      # id -> [start, last, lane]
    bike_episodes = []
    head_eps = {lane: {} for lane in links}  # lane -> {(veh, green_start): seconds}
    head_bike = {lane: {} for lane in links}  # the same, while a bicycle stands inside the junction
    approach_wait = {}
    t = None
    lanes_now = {}
    bikes_in = set()

    def flush(now):
        for vid, (s, last, lane) in list(bike_stop.items()):
            if last < now:
                bike_episodes.append((vid, s, last - s + wide.STEP, lane))
                del bike_stop[vid]

    def close_step(time):
        if time is None or not (n0 <= time < n1):
            return
        st = state_at(phases, cycle, time)
        for lane, idx in links.items():
            vs = lanes_now.get(lane)
            if not vs or st[idx] not in "Gg":
                continue
            pos, vid, speed = max(vs)
            if speed < STOP:
                r = time % cycle
                g0 = time - r + next(a for a, b in greens[idx] if a <= r < b)
                key = (vid, round(g0, 1))
                head_eps[lane][key] = head_eps[lane].get(key, 0.0) + wide.STEP
                if bikes_in:
                    head_bike[lane][key] = head_bike[lane].get(key, 0.0) + wide.STEP

    with gzip.open(run / "fcd.xml.gz", "rb") as stream:
        for line in stream:
            if b"<timestep " in line:
                close_step(t)
                t = float(line.split(b'"')[1])
                lanes_now = {}
                bikes_in = set()
                flush(t - wide.STEP)
                continue
            if b"<vehicle " not in line:
                continue
            v = ET.fromstring(line)
            lane, speed, vid = v.get("lane"), float(v.get("speed")), v.get("id")
            if lane in links:
                lanes_now.setdefault(lane, []).append((float(v.get("pos")), vid, speed))
            if v.get("type") != "bicycle":
                continue
            if lane.startswith(f":{JUNCTION}_") and speed < STOP:
                bikes_in.add(vid)
                if vid in bike_stop:
                    bike_stop[vid][1] = t
                else:
                    bike_stop[vid] = [t, t, lane]
            if lane == f"{BIKE_FROM}_0" and speed < STOP:
                approach_wait[vid] = approach_wait.get(vid, 0.0) + wide.STEP
        close_step(t)
        flush(float("inf"))

    inside = [e for e in bike_episodes]
    on_link = [e for e in inside if bike_via and e[3] == bike_via]
    out.append(f"bike stops inside the junction: {len(inside)} episodes, "
               f"total {sum(e[2] for e in inside):.1f} s, max {max((e[2] for e in inside), default=0):.1f} s; "
               f"on the southbound link {bike_via}: {len(on_link)}")
    for vid, s, d, lane in sorted(inside, key=lambda e: e[1]):
        out.append(f"  {clock(begin, s)} {vid} {d:.1f} s on {lane}")

    south = []
    unfinished = []
    trip = {x.get("id"): x for x in ET.parse(run / "tripinfo.xml").iter("tripinfo")}
    routes = ET.parse(run.parent / "fixed.rou.xml")
    for v in routes.iter("vehicle"):
        if v.get("type") != "bicycle":
            continue
        r = v.find("route")
        edges = (r.get("edges") if r is not None else v.get("route", "")) or ""
        if f"{BIKE_FROM} {BIKE_TO}" not in edges:
            continue
        x = trip.get(v.get("id"))
        if x is None:
            unfinished.append(v.get("id"))
        else:
            south.append((float(x.get("waitingTime")), float(x.get("duration")), v.get("id")))
    if south:
        waits = sorted(w for w, _, _ in south)
        inside_s = {}
        for vid, _, d, _ in inside:
            inside_s[vid] = inside_s.get(vid, 0.0) + d
        junction = sorted(approach_wait.get(i, 0.0) + inside_s.get(i, 0.0) for _, _, i in south)
        out.append(f"southbound bikes {len(south)} finished, {len(unfinished)} unfinished; "
                   f"wait at the junction (approach + inside) median {median(junction):.1f} s, "
                   f"max {junction[-1]:.1f} s, >60 s: {sum(1 for w in junction if w > 60)}; "
                   f"trip waiting time median {median(waits):.1f} s, max {waits[-1]:.1f} s")
    else:
        out.append(f"southbound bikes: none finished, {len(unfinished)} unfinished")

    for lane, eps in head_eps.items():
        long = {k: s for k, s in eps.items() if s >= 1.0}
        by_bike = {k: s for k, s in head_bike[lane].items() if k in long}
        out.append(f"NW head stops on green 07:50-08:05 {lane} (link {links[lane]}): "
                   f"{len(long)} episodes >= 1 s, {sum(long.values()):.1f} s; "
                   f"with a bicycle standing inside the junction: {len(by_bike)}, {sum(by_bike.values()):.1f} s")
        for (vid, g0), s in sorted(long.items(), key=lambda kv: kv[0][1]):
            out.append(f"  green {clock(begin, g0)} {vid} {s:.1f} s")
    return "\n".join(out)


if __name__ == "__main__":
    for folder in sys.argv[1:]:
        print(audit(folder))
