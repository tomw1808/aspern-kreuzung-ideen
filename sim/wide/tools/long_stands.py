"""Flag continuous stops over 120 s anywhere in the FCD sample, including clearance.
A long queue alone cannot establish a mutual deadlock. Report lane and time to investigate.
"""
import csv
import gzip
from pathlib import Path
import re
import sys

STILL = re.compile(rb'<vehicle id="([^"]+)" .*?speed="0\.0\d" .*?lane="([^"]+)"')


def stands(run):
    active = {}
    seen = {}
    with gzip.open(run / "fcd.xml.gz", "rb") as stream:
        for line in stream:
            if b"<timestep " in line:
                t = float(line.split(b'"')[1])
            elif b'speed="0.0' in line and (match := STILL.search(line)):
                vehicle, lane = match.groups()
                seen[vehicle] = active.get(vehicle, (t, lane))
            if b"</timestep>" in line or b"<timestep " in line and b"/>" in line:
                for vehicle in sorted(active.keys() - seen.keys()):
                    start, lane = active[vehicle]
                    if t - start > 120:
                        yield vehicle.decode(), lane.decode(), start, t - start
                active, seen = seen, {}
    for vehicle, (start, lane) in sorted(active.items()):
        if t + 0.5 - start > 120:
            yield vehicle.decode(), lane.decode(), start, t + 0.5 - start


if __name__ == "__main__":
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["vehicle", "start_lane", "start_s", "stationary_s"])
    writer.writerows(stands(Path(sys.argv[1])))
