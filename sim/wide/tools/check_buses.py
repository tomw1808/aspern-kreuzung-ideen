"""Audit all built bus schedules and report school-rush 92A lane changes from FCD."""
from collections import Counter
import csv
import gzip
from pathlib import Path
import statistics
import xml.etree.ElementTree as ET

WIDE = Path(__file__).resolve().parents[1]
BUILD = WIDE / "build"


def schedule(path, rows):
    root = ET.parse(path).getroot()
    lengths = {v.get("id"): float(v.get("length")) for v in root.findall("vType") if v.get("vClass") == "bus"}
    expected = {r["movement"]: int(r["count"]) for r in rows if r["scenario"] == path.parent.name
                and r["movement"].split("_")[0].endswith("A")}
    actual = Counter()
    for v in root.findall("vehicle"):
        if v.get("type") not in lengths:
            continue
        movement = v.get("id").split(".")[0]
        actual[movement] += 1
        assert lengths[v.get("type")] == (18 if movement.startswith("92A_") else 12), (path, movement)
        if movement in ("93A_west", "98A_west"):
            assert movement.endswith("_west") and v.find("stop").get("busStop") == "heldenplatz_8590"
            assert "-30154525#0" in v.find("route").get("edges").split()
        if movement in ("92A_south", "97A_from_east"):
            stops = {s.get("busStop"): float(s.get("duration")) for s in v.findall("stop")}
            assert [s.get("busStop") for s in v.findall("stop")] == ["siegesplatz_west", "heldenplatz_5702"]
            if path.parent.name == "school_rush" and path.parents[1].name != "today_bus15":
                assert stops["heldenplatz_5702"] == 30 and stops["siegesplatz_west"] == 30
    assert actual == expected, (path, actual, expected)


def changes(run):
    stops = {s.get("id"): float(s.get("started")) + 30
             for s in ET.parse(run / "sumo.stops.xml").iter("stopinfo") if s.get("id").startswith("92A_south.") and s.get("busStop") == "heldenplatz_5702"}
    kerb, waits = set(), {}
    with gzip.open(run / "fcd.xml.gz", "rb") as f:
        for line in f:
            if b"<timestep " in line:
                t = float(line.split(b'"')[1])
            elif b'<vehicle id="92A_south.' in line:
                vehicle = ET.fromstring(line)
                bus, lane = vehicle.get("id"), vehicle.get("lane")
                if bus not in stops:
                    continue
                if lane == "85704885_1" and t >= stops[bus] - 1 and float(vehicle.get("speed")) < 0.1:
                    kerb.add(bus)
                if bus in kerb and lane in ("85704885_2", "773655062_2") and t >= stops[bus]:
                    waits.setdefault(bus, t - stops[bus])
    print(run.name, "completed stops", len(stops), "first through lane minus scheduled dwell end", waits)
    return list(waits.values())


if __name__ == "__main__":
    with (WIDE.parent / "demand/flows.csv").open() as f:
        rows = list(csv.DictReader(f))
    files = sorted(BUILD.glob("*/*/fixed.rou.xml"))
    for path in files:
        schedule(path, rows)
    print(len(files), "route files checked")
    for concept in ("today", "k1_ordnen"):
        print(concept)
        values = [v for run in sorted((BUILD / concept / "school_rush").glob("seed*")) for v in changes(run)]
        if not values:
            print("not built")
            continue
        print(len(values), "changes, mean, median, range (s)", statistics.mean(values),
              statistics.median(values), min(values), max(values))
