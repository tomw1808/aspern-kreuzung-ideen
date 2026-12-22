"""Building outlines for the 3D view (render only, no effect on the traffic engine).

Reads (never writes) data/osm/junction.osm (OpenStreetMap, about 800 m x 800 m around the main junction) and the
projection of sim/wide/build/today/net.xml, and writes game3d/tools/osm_buildings.json (input of city.py):

    {"source": ..., "buildings": [{"pts": [x0, y0, x1, y1, ...], "h": metres, "k": kind, "n": name?}, ...]}

Coordinates are SUMO network coordinates, like network.json. Height: OSM `height`, else `building:levels` x 3 m
plus 1 m, else a default per building type. Kind: "school", "church", "house", "small" (garage, shed) or "block".

    sim/.venv/bin/python game3d/tools/buildings.py
"""

from __future__ import annotations

import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OSM = ROOT / "data" / "osm" / "junction.osm"
NET = ROOT / "sim" / "wide" / "build" / "today" / "net.xml"
OUT = ROOT / "game3d" / "tools" / "osm_buildings.json"

LEVEL_M = 3.0
DEFAULT_H = {"house": 7.0, "detached": 7.0, "semidetached_house": 7.0, "terrace": 8.0, "garage": 3.0,
             "garages": 3.0, "shed": 2.5, "carport": 2.5, "roof": 4.0, "apartments": 13.0, "residential": 10.0,
             "school": 10.0, "church": 14.0, "commercial": 9.0, "retail": 6.0}
SMALL = {"garage", "garages", "shed", "carport", "roof", "hut", "kiosk"}
HOUSE = {"house", "detached", "semidetached_house", "terrace", "bungalow"}


def number(v: str | None) -> float | None:
    if not v:
        return None
    m = re.match(r"\s*([0-9]+(?:[.,][0-9]+)?)", v)
    return float(m.group(1).replace(",", ".")) if m else None


def projection():
    """lon/lat -> network x/y from net.xml <location> (UTM, WGS84; Krüger series, mm accuracy here)"""
    with open(NET) as f:
        for line in f:
            if "<location" in line:
                loc = line
                break
    off = [float(v) for v in re.search(r'netOffset="([^"]+)"', loc).group(1).split(",")]
    proj = re.search(r'projParameter="([^"]+)"', loc).group(1)
    zone = int(re.search(r"\+zone=(\d+)", proj).group(1))
    assert "+proj=utm" in proj and "+south" not in proj, proj
    a, f_ = 6378137.0, 1 / 298.257223563
    n = f_ / (2 - f_)
    A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64)
    al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240]
    k0, lon0 = 0.9996, math.radians(zone * 6 - 183)
    e2 = 2 * math.sqrt(n) / (1 + n)

    def conv(lon: float, lat: float) -> tuple[float, float]:
        phi, lam = math.radians(lat), math.radians(lon) - lon0
        t = math.sinh(math.atanh(math.sin(phi)) - e2 * math.atanh(e2 * math.sin(phi)))
        xi, eta = math.atan2(t, math.cos(lam)), math.atanh(math.sin(lam) / math.sqrt(1 + t * t))
        E = eta + sum(al[j] * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j in range(3))
        N = xi + sum(al[j] * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j in range(3))
        return 500000 + k0 * A * E + off[0], k0 * A * N + off[1]

    return conv


def main() -> None:
    conv = projection()
    root = ET.parse(OSM).getroot()
    nodes = {n.get("id"): (float(n.get("lon")), float(n.get("lat"))) for n in root.iter("node")}
    ways = {}
    for w in root.iter("way"):
        ways[w.get("id")] = ([nd.get("ref") for nd in w.iter("nd")], {t.get("k"): t.get("v") for t in w.iter("tag")})

    outlines: list[tuple[list[str], dict]] = []
    for refs, tags in ways.values():
        if "building" in tags and len(refs) >= 4:
            outlines.append((refs, tags))
    # multipolygon buildings: outer rings take the relation's tags
    for r in root.iter("relation"):
        tags = {t.get("k"): t.get("v") for t in r.iter("tag")}
        if "building" not in tags or tags.get("type") != "multipolygon":
            continue
        for m in r.iter("member"):
            if m.get("type") == "way" and m.get("role") == "outer" and m.get("ref") in ways:
                refs, wt = ways[m.get("ref")]
                if len(refs) >= 4 and "building" not in wt:
                    outlines.append((refs, tags))

    out = []
    for refs, tags in outlines:
        if any(r not in nodes for r in refs):
            continue
        pts: list[float] = []
        for r in refs[:-1] if refs[0] == refs[-1] else refs:
            x, y = conv(*nodes[r])
            pts += [round(x, 2), round(y, 2)]
        b = tags.get("building", "yes")
        h = number(tags.get("height"))
        if h is None:
            lv = number(tags.get("building:levels"))
            h = lv * LEVEL_M + 1.0 if lv is not None else DEFAULT_H.get(b, 9.0)
        if tags.get("amenity") == "school" or b == "school":
            k = "school"
        elif b in ("church", "chapel") or tags.get("amenity") == "place_of_worship":
            k = "church"
        elif b in SMALL:
            k = "small"
        elif b in HOUSE:
            k = "house"
        else:
            k = "block"
        item = {"pts": pts, "h": round(max(2.0, min(h, 80.0)), 1), "k": k}
        if tags.get("name") and k in ("school", "church"):
            item["n"] = tags["name"]
        out.append(item)

    OUT.write_text(json.dumps({"source": "OpenStreetMap contributors (ODbL), data/osm/junction.osm",
                               "buildings": out}, separators=(",", ":")))
    kinds: dict[str, int] = {}
    for b in out:
        kinds[b["k"]] = kinds.get(b["k"], 0) + 1
    print(f"wrote {OUT.relative_to(ROOT)}: {len(out)} buildings {kinds}")


if __name__ == "__main__":
    main()
