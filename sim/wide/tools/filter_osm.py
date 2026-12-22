#!/usr/bin/env python3
"""Reduce an OSM API extract to what the wide model needs: highway ways, their nodes,
turn-restriction relations. Drops user names/ids. Usage: filter_osm.py in.osm out.osm.gz"""
import gzip, sys, xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
ways = [w for w in root.iter("way")
        if any(t.get("k") == "highway" or (t.get("k"), t.get("v")) == ("railway", "tram") for t in w.iter("tag"))]
keep_ways = {w.get("id") for w in ways}
refs = {nd.get("ref") for w in ways for nd in w.iter("nd")}
out = ET.Element("osm", version="0.6", generator="aspern-wide-filter")
bounds = root.find("bounds")
if bounds is not None:
    out.append(bounds)
for el in root:
    if el.tag in ("node", "way", "relation"):
        for k in ("user", "uid", "changeset", "timestamp"):
            el.attrib.pop(k, None)
    if el.tag == "node" and el.get("id") in refs:
        out.append(el)
    elif el.tag == "way" and el.get("id") in keep_ways:
        out.append(el)
    elif el.tag == "relation":
        tags = {t.get("k"): t.get("v") for t in el.iter("tag")}
        if tags.get("type") == "restriction" and all(
                m.get("type") != "way" or m.get("ref") in keep_ways for m in el.iter("member")):
            out.append(el)
with gzip.open(sys.argv[2], "wb") as f:
    ET.ElementTree(out).write(f, encoding="utf-8", xml_declaration=True)
print(len(refs), "nodes", len(keep_ways), "ways")
