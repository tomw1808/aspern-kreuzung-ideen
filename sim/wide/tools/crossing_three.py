"""Audit crossing 3 alone in today's runs, excluding the separate slip crossing."""
import csv
import gzip
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import wide  # noqa: E402


def windows(run):
    net = wide.sumolib.net.readNet(str(run.parents[1] / "net.xml"), withInternal=True)
    polygon = wide.crossing_polygon(net, ":siegesplatz_junction_c3")
    group7 = set()
    for vehicle in ET.parse(run / "vehroutes.xml").iter("vehicle"):
        route = vehicle.find("route")
        if route is None:
            route = vehicle.find("routeDistribution/route[last()]")
        if route is not None and " 449054471#0 85704885 " in f" {route.get('edges')} ":
            group7.add(vehicle.get("id"))
    scenario = wide.SCENARIOS[run.parent.name]
    begin = wide.sec(scenario["begin"])
    m0, m1 = (wide.sec(x) - begin for x in scenario["measure"])
    # Use the programme actually loaded in this run, including archived baselines.
    logic = ET.parse(run.parent / "signals.add.xml").find("tlLogic[@id='siegesplatz_junction']")
    tree = ET.parse(run.parents[1] / "net.xml")
    if logic is None:
        logic = tree.find("tlLogic[@id='siegesplatz_junction']")
    idx = int(tree.find("connection[@to=':siegesplatz_junction_c3']").get("linkIndex"))
    cycle, greens = 0, []
    for phase in logic.iter("phase"):
        if phase.get("state")[idx] == "G":
            greens.append((cycle, cycle + int(float(phase.get("duration")))))
        cycle += int(float(phase.get("duration")))
    slots = {}
    start = None
    with gzip.open(run / "fcd.xml.gz", "rb") as stream:
        for line in stream:
            if b"<timestep " in line:
                t = float(line.split(b'"')[1])
                start = next((t - t % cycle + a for a, b in greens
                              if m0 <= t < m1 and a <= t % cycle < b), None)
                if start is not None:
                    slots.setdefault(start, (set(), set(), set()))
            elif start is not None and b"<vehicle " in line and (
                    b"siegesplatz_junction" in line or b"85704885_" in line):
                v = ET.fromstring(line)
                kind = v.get("type")
                if kind in ("bicycle", "tram") or float(v.get("speed")) >= 0.5:
                    continue
                points = wide.footprint(float(v.get("x")), float(v.get("y")), float(v.get("angle")),
                                        wide.VEH_LENGTH.get(kind, 4.5))
                if any(wide.point_in_polygon(p, polygon) for p in points):
                    onset, during, cars = slots[start]
                    if kind.startswith("car"):
                        cars.add(v.get("id"))
                    during.add(v.get("id"))
                    if t - start < 2:
                        onset.add(v.get("id"))
    for start, (onset, during, cars) in slots.items():
        yield [start, *(" ".join(sorted(ids)) for ids in (onset, during, onset & group7, during & group7, cars))]


if __name__ == "__main__":
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["green_start_s", "standing_first_2s", "standing_during_green", "group7_first_2s", "group7_during_green", "cars_during_green"])
    writer.writerows(windows(Path(sys.argv[1])))
