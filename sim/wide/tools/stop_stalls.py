"""Audit stop 5702. Report longest stationary overlap per 92A/vehicle pair (s)
after dwell, and vehicles disappearing while stopped in the final 20 m.
A departure from rest cannot skip the 4 m internal link in one 0.5 s step.
Check suspected teleports against SUMO warnings where available.
"""
from collections import Counter
import gzip
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

WIDE = Path(__file__).resolve().parents[1]
# Extract only the two traffic lanes, plus outgoing links to distinguish normal exits.
TRACE = re.compile(rb'<timestep time="([\d.]+)"|<vehicle id="([^"]+)" [^\n]*?speed="([\d.]+)" pos="([\d.]+)" lane="(85704885_[12]|:3562969299_0_[01])"')


def audit(run):
    started = {e.get("id").encode(): float(e.get("started")) for e in ET.parse(run / "sumo.stops.xml").iter("stopinfo")
               if e.get("id").startswith("92A_south.")}
    dwell = float(ET.parse(run.parent / "fixed.rou.xml").find(".//stop[@busStop='heldenplatz_5702']").get("duration"))
    prior, longest, missing = set(), Counter(), []
    ongoing = {}
    standing, seen = {}, set()
    with gzip.open(run / "fcd.xml.gz", "rb") as stream:
        for line in stream:
            if b"<timestep " not in line and b'85704885_' not in line and b':3562969299_0_' not in line:
                continue
            for time, i, speed, pos, lane in TRACE.findall(line):
                if time:
                    t = float(time)
                    failed = prior - seen
                    missing.extend((t - 1, k.decode()) for k in sorted(failed))
                    prior = set(standing)
                    pairs = {}
                    for bus in standing.keys() & started.keys():
                        if t - 0.5 < started[bus] + dwell or standing[bus][0] != b"85704885_1":
                            continue
                        for car, (other, x) in standing.items():
                            if other == b"85704885_2" and standing[bus][1] - 18 <= x <= standing[bus][1] + 4.5:
                                pair = (bus.decode(), car.decode())
                                pairs[pair] = ongoing.get(pair, 0) + 0.5
                                longest[pair] = max(longest[pair], pairs[pair])
                    ongoing, standing, seen = pairs, {}, set()
                else:
                    seen.add(i)
                    if lane.startswith(b"85704885_") and float(speed) < 0.1 and float(pos) > 73:
                        standing[i] = (lane, float(pos))
    return dict(longest), missing


if __name__ == "__main__":
    for concept in sys.argv[1:]:
        for folder in sorted((WIDE / "build" / concept).glob("*")):
            runs = sorted(folder.glob("seed*"))
            if not runs:
                continue
            for run in runs:
                print(concept, folder.name, run.name, *audit(run), flush=True)
