"""School rush. Max southbound queue per 120 s cycle up to the Biberhaufenweg stop line."""
import csv
import gzip
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import wide  # noqa: E402


def peaks(run):
    net = ET.parse(run.parents[1] / "net.xml")
    offsets = {}
    distance = 0
    for edge in ("773655062", ":3562969299_0", "85704885"):
        lanes = net.findall(f"edge[@id='{edge}']/lane")
        distance += float(lanes[-1].get("length"))
        for lane in lanes:
            offsets[lane.get("id")] = distance
    maxima = {start: 0.0 for start in range(600, 3600, 120)}
    start = None
    with gzip.open(run / "fcd.xml.gz", "rb") as stream:
        for line in stream:
            if b"<timestep " in line:
                t = float(line.split(b'"')[1])
                start = int(t // 120) * 120
                positions = []
            elif start in maxima:
                if b"<vehicle " in line and any(k in line for k in (b'85704885_', b'773655062_', b':3562969299_0')):
                    v = ET.fromstring(line)
                    if v.get("lane") in offsets and float(v.get("speed")) < 2:
                        positions.append(offsets[v.get("lane")] - float(v.get("pos")))
                elif b"</timestep>" in line:
                    maxima[start] = max(maxima[start], wide.queue_end(positions))
    return [(s, round(q, 1)) for s, q in maxima.items()]


if __name__ == "__main__":
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["cycle_start_s", "max_queue_m"])
    writer.writerows(peaks(Path(sys.argv[1])))
