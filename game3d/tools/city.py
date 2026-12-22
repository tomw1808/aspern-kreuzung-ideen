"""Real surroundings for the 3D page (render only, no effect on the traffic engine).

    sim/.venv/bin/pip install shapely numpy                       # once
    sim/.venv/bin/python game3d/tools/city.py --download          # fetch the city layers once, then convert
    sim/.venv/bin/python game3d/tools/city.py                     # convert again from the files already fetched

Input (City of Vienna open data, CC BY 4.0, "Datenquelle: Stadt Wien - data.wien.gv.at"), fetched from the WFS into
--raw (default: a folder in the system's temp directory, not in the repository):
  BAUMKATOGD (trees), FMZKVERKEHR1/2, FMZKGRUEN1/2 (surfaces of the multi-purpose map), FMZKMAU (walls),
  FMZKBKM (building blocks with heights).
Plus data/osm/junction.osm (OpenStreetMap, ODbL) for further trees, lamps, benches, bicycle racks and bins, the exported
network.json of every variant, and dressing/<variant>.json if there is one.

Output:
  public/data/city.json              trees, buildings with simplified roofs, walls, street furniture
  public/data/<variant>/ground.json  the ground of one variant as a partition into surfaces

The SUMO network always wins: lanes, junctions, crossings and footpaths are laid first, the city map only fills what
is left. Every place where the two disagree noticeably is printed.
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

from shapely import set_precision
from shapely.geometry import Polygon
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent))
from buildings import ROOT, projection  # noqa: E402
from city_features import buildings, download, flat, furniture, load, osm_cycleways, osm_trees, trees  # noqa: E402
from city_ground import DATA, SURFACE, ground  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", type=Path, default=Path(tempfile.gettempdir()) / "aspern-city-layers")
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--variant", action="append", help="only these variants' ground (default: all in index.json)")
    a = ap.parse_args()
    if a.download:
        download(a.raw)
    conv = projection()
    osm_list = json.loads((Path(__file__).with_name("osm_buildings.json")).read_text())["buildings"]
    tree_list = trees(a.raw, conv)
    tree_list += osm_trees(conv, tree_list)
    blocks, roofs = buildings(a.raw, conv, osm_list)
    walls = [[flat(p.simplify(0.05).exterior.coords), 1 if q["LAYER"] == "Mauer" else 0] for p, q in load(a.raw, "FMZKMAUOGD", conv) if p.area > 0.3]
    res = {"source": "Trees, buildings, walls: Stadt Wien - data.wien.gv.at (CC BY 4.0). More trees and furniture: OpenStreetMap contributors (ODbL). "
                     "Roof shapes are a simplification, the city map has block heights only.",
           "trees": tree_list, "buildings": blocks, "roofs": roofs, "walls": walls, "furniture": furniture(conv)}
    f = DATA / "city.json"
    f.write_text(json.dumps(res, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {f.relative_to(ROOT)} {f.stat().st_size / 1e3:.0f} kB: {len(tree_list)} trees, {len(blocks)} blocks, {len(roofs)} roofs, "
          f"{len(walls)} walls, " + ", ".join(f"{len(v)} {k}" for k, v in res["furniture"].items()))
    city_map = []
    island_polys = []
    for layer in ("FMZKVERKEHR1OGD", "FMZKVERKEHR2OGD", "FMZKGRUEN1OGD", "FMZKGRUEN2OGD"):
        for p, q in load(a.raw, layer, conv):
            if q["LAYER"] in SURFACE:
                g = set_precision(p, 0.01)
                city_map.append((g, SURFACE[q["LAYER"]]))
                if q["LAYER"] == "Verkehrsinsel":
                    island_polys.append(g)
    houses = unary_union([Polygon(list(zip(b["r"][0][::2], b["r"][0][1::2]))).buffer(0) for b in blocks if b["k"] not in ("canopy",)])
    osm_bike = osm_cycleways(conv)
    islands = unary_union(island_polys)
    index = json.loads((DATA / "index.json").read_text())
    for v in a.variant or index["variants"]:
        ground(v, city_map, houses, tree_list, walls, osm_bike, islands)


if __name__ == "__main__":
    main()
