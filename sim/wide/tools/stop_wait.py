"""Measure continuous car stops behind a dwelling or re-entering bus at 5702.
Include only the nearest car on each affected lane. These are observed overlaps
in the simulation. A downstream queue can also contribute to the wait.
"""
import csv
import gzip
from pathlib import Path
import statistics
import sys
import xml.etree.ElementTree as ET


def waits(run):
    stops = {s.get("id"): (float(s.get("started")), float(s.get("ended")))
             for s in ET.parse(run / "sumo.stops.xml").iter("stopinfo")
             if s.get("busStop") == "heldenplatz_5702"}
    active = {}
    with gzip.open(run / "fcd.xml.gz", "rb") as stream:
        for line in stream:
            if b"<timestep " in line:
                t = float(line.split(b'"')[1])
                lanes = {}
            elif b"<vehicle " in line and (b' lane="85704885_1"' in line or b' lane="85704885_2"' in line):
                v = ET.fromstring(line)
                lanes[v.get("id")] = (v.get("lane"), float(v.get("pos")), float(v.get("speed")), v.get("type"))
            elif b"</timestep>" in line:
                for key, start in list(active.items()):
                    bus, car, lane = key
                    if car not in lanes or lanes[car][0] != lane or lanes[car][2] >= 0.1:
                        yield bus, car, lane, start, t - start, max(0, t - max(start, stops[bus][1]))
                        del active[key]
                for bus, (start, end) in stops.items():
                    if not start <= t <= end or bus not in lanes:
                        continue
                    _, front, _, _ = lanes[bus]
                    targets = ["85704885_1"]
                    if bus.startswith("92A_") and t >= end - 2:
                        targets.append("85704885_2")
                    for lane in targets:
                        behind = [(pos, vid) for vid, (ln, pos, _, _) in lanes.items()
                                  if ln == lane and pos < front and front - pos <= 30]
                        if behind:
                            _, vid = max(behind)
                            _, _, speed, kind = lanes[vid]
                            if kind.startswith("car") and speed < 0.1:
                                active.setdefault((bus, vid, lane), t)


if __name__ == "__main__":
    # Combine repeated stops of the same car behind the same bus to avoid
    # weighting a creeping car several times in the median.
    pairs = {}
    for bus, car, lane, start, wait, after in waits(Path(sys.argv[1])):
        row = pairs.setdefault((bus, car), [bus, car, lane, start, 0.0, 0.0])
        row[4] += wait
        row[5] += after
    rows = list(pairs.values())
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(["bus", "car", "lane", "start_s", "wait_s", "after_departure_s"])
    out.writerows(rows)
    for i, label in ((4, "wait"), (5, "after departure")):
        values = [r[i] for r in rows]
        if values:
            print(label, "n, median, max (s)", len(rows), statistics.median(values), max(values), file=sys.stderr)
