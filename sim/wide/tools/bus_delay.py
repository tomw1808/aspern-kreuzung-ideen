#!/usr/bin/env python3
"""Where do the buses of a line lose time? Mean seconds per edge above free-flow time, over all seeds.

    sim/.venv/bin/python sim/wide/tools/bus_delay.py k2c_gruener_platz evening_peak 92A 97A

Reads build/<concept>/<scenario>/seed*/vehroutes.xml (exit times per edge)."""
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

import sumolib

WIDE = Path(__file__).resolve().parents[1]


def main(concept, scenario, lines):
    folder = WIDE / "build" / concept / scenario
    net = sumolib.net.readNet(str(WIDE / "build" / concept / "net.xml"))
    for line in lines:
        lost, trips = defaultdict(float), 0
        for run in sorted(folder.glob("seed*")):
            for v in ET.parse(run / "vehroutes.xml").getroot().iter("vehicle"):
                if not v.get("id").startswith(line):
                    continue
                route = v.find("route")
                if route is None or not route.get("exitTimes"):
                    continue
                trips += 1
                edges, exits = route.get("edges").split(), [float(x) for x in route.get("exitTimes").split()]
                previous = float(v.get("depart"))
                for edge, exit_time in zip(edges, exits):
                    e = net.getEdge(edge)
                    lost[edge] += exit_time - previous - e.getLength() / e.getSpeed()
                    previous = exit_time
        print(f"{line}: {trips} trips; mean seconds lost per edge (incl. stop dwell), top 8")
        for edge, seconds in sorted(lost.items(), key=lambda kv: -kv[1])[:8]:
            print(f"  {edge:24s} {net.getEdge(edge).getName():28s} {seconds / max(trips, 1):7.1f}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
