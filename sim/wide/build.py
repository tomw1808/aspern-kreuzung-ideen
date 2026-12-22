"""Network build for the wide model: OSM import, base patches, Thomas's corrections,
concept patches, the geometry speed rule and the signal programmes."""

import json
import re
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

import sumolib

WIDE = Path(__file__).resolve().parent
SIM = WIDE.parent
sys.path.insert(0, str(SIM))
import run as base  # noqa: E402  (helpers from the base runner: executable, run_command, write_xml)
import speedrule  # noqa: E402
import mapped_crossings  # noqa: E402
import mapped_turns  # noqa: E402
import site_facts  # noqa: E402

BOUNDARY = "16.4735,48.2135,16.4930,48.2228"
BASE_PATCHES = ["siegesplatz.edg.xml", "siegesplatz.con.xml", "biber-zebra.con.xml"]
RULE_TYPES = ("highway.primary", "highway.secondary", "highway.primary_link")


def concept_folder(name):
    """The folder of a variant or part: concepts/<name>, concepts/_parts/<name> (named lists of parts that no run
    uses on its own), else archive/<name> (old experiments, same format). A path to a folder with a concept.json
    also works."""
    for folder in (WIDE / "concepts" / name, WIDE / "concepts" / "_parts" / name, WIDE / "archive" / name, Path(name)):
        if (folder / "concept.json").is_file():
            return folder
    raise ValueError(f"no variant {name} in sim/wide/concepts or sim/wide/archive")


def merge_into(spec, own):
    """Merge one level into the spec: dicts key by key (one level deep), lists and scalars replace,
    null removes a key."""
    for key, value in own.items():
        if isinstance(value, dict) and isinstance(spec.get(key), dict):
            spec[key] = {k: v for k, v in {**spec[key], **value}.items() if v is not None}
        else:
            spec[key] = value


def load_level(name, folder, own):
    """One level of a variant: its concept.json, then its places (places/<place>/place.json, listed in the
    concept.json under "places", in that order). Returns (own spec, {patch file name: path}); the patches of
    all places of a level are used sorted by file name, as they were when they sat in one folder."""
    spec = {k: v for k, v in own.items() if k != "places"}
    patch_files = list((folder / "patches").glob("*.xml")) if (folder / "patches").is_dir() else []
    for place in own.get("places", []):
        place_folder = folder / "places" / place
        if (place_folder / "place.json").is_file():
            merge_into(spec, json.loads((place_folder / "place.json").read_text()))
        patch_files += (place_folder / "patches").glob("*.xml") if (place_folder / "patches").is_dir() else []
    patches = {}
    for patch in sorted(patch_files, key=lambda p: p.name):
        if patch.name in patches:
            raise ValueError(f"{name}: two patch files called {patch.name}")
        patches[patch.name] = patch
    return spec, patches


def part_levels(part):
    """The levels of a shared part: the parts it lists under "uses" (a part may only be a list of parts), then its
    own changes. What a part "extends" is ignored: the variant that uses it says what it builds on."""
    folder = concept_folder(part)
    own = json.loads((folder / "concept.json").read_text())
    levels = [level for sub in own.get("uses", []) for level in part_levels(sub)]
    own = {k: v for k, v in own.items() if k not in ("extends", "uses")}
    if own or (folder / "patches").is_dir() or (folder / "places").is_dir():
        levels.append((part, folder, *load_level(part, folder, own)))
    return levels


def concept_chain(name):
    """The levels a variant is made of, first to last: the variant it extends (if any, with its own levels),
    then the shared parts it lists under "uses", then its own. [(name, folder, own spec, patches)]"""
    folder = concept_folder(name)
    own = json.loads((folder / "concept.json").read_text())
    chain = concept_chain(own["extends"]) if own.get("extends") else []
    for part in own.get("uses", []):
        chain += part_levels(part)
    chain.append((name, folder, *load_level(name, folder, own)))
    return chain


def merged_spec(name):
    """Merge the levels of a variant. A later level's patch file replaces an earlier one of the same name
    (and keeps its place in the order)."""
    spec, patches = {}, {}
    for _, _, own, level_patches in concept_chain(name):
        merge_into(spec, own)
        patches.update(level_patches)
    for removed in spec.get("drop_patches", []):
        patches.pop(removed, None)
    return spec, patches


def netconvert(arguments, log):
    base.run_command("netconvert", arguments, log)


def against_arrow(spec, out):
    """model.json against_arrow: connections that cars use against the lane sign. Writes them as a patch and as
    against_arrow.json (for drawings: the sign on site says otherwise). Returns the patches to apply."""
    rule = json.loads((WIDE / "model.json").read_text())["against_arrow"]
    spec["_against_arrow"] = places = rule["places"] if spec.get("behaviour", {}).get("against_arrow", rule["on"]) else []
    (out / "against_arrow.json").write_text(json.dumps(places, indent=1, ensure_ascii=False) + "\n")
    root = ET.Element("connections")
    for p in places:
        ET.SubElement(root, "connection", {"from": p["from"], "to": p["to"], "fromLane": str(p["from_lane"]),
                                           "toLane": str(p["to_lane"]), "allow": " ".join(p["legal_for"] + ["passenger", "truck"])})
    base.write_xml(root, out / "against_arrow.con.xml")
    return [str(out / "against_arrow.con.xml")] if places else []


def build(name, out):
    out.mkdir(parents=True, exist_ok=True)
    spec, patches = merged_spec(name)
    imported, patched, speeds, final = (out / f for f in (
        "imported.net.xml", "patched.net.xml", "speeds.edg.xml", "net.xml"))
    import_nodes = [str(SIM / "patches/import.nod.xml")] + [
        str(p) for n, p in patches.items() if n.endswith(".import.nod.xml")]
    netconvert([
        "--osm-files", WIDE / "osm/wide.osm.gz",
        "--osm.sidewalks", "--osm.crossings", "--crossings.guess", "--walkingareas",
        "--osm.turn-lanes", "--tls.guess-signals", "--junctions.join", "--no-turnarounds",
        "--output.street-names", "--keep-edges.in-geo-boundary", BOUNDARY,
        "--keep-edges.by-vclass", "passenger,pedestrian,bicycle,bus,tram",
        "--remove-edges.by-type", "highway.service,highway.track,highway.steps,highway.bridleway",
        "--tls.cycle.time", "90", "--tls.default-type", "static",
        "--node-files", ",".join(import_nodes), "--output-file", imported,
    ], out / "osm-import.log")
    dropped = set(spec.get("drop_patches", []))
    files = {"nod": [], "edg": [str(SIM / "patches" / p) for p in BASE_PATCHES[:1] if p not in dropped],
             "con": [str(SIM / "patches" / p) for p in BASE_PATCHES[1:] if p not in dropped]}
    for patch_name, path in patches.items():
        kind = patch_name.rsplit(".", 2)[-2]
        if kind in files and not patch_name.endswith((".import.nod.xml", ".after.con.xml")):
            files[kind].append(str(path))
    files["con"] += against_arrow(spec, out)
    arguments = ["--sumo-net-file", imported, "--walkingareas", "--output.street-names",
                 "--output-file", patched]
    for kind, option in (("nod", "--node-files"), ("edg", "--edge-files"), ("con", "--connection-files")):
        if files[kind]:
            arguments += [option, ",".join(files[kind])]
    netconvert(arguments, out / "patch.log")
    net = sumolib.net.readNet(str(patched), withInternal=True)
    rule = write_speeds(net, spec, speeds)
    after = [str(p) for n, p in patches.items() if n.endswith(".after.con.xml")]  # on top of the patched network
    netconvert(["--sumo-net-file", patched, "--walkingareas", "--output.street-names",
                "--edge-files", speeds, *(["--connection-files", ",".join(after)] if after else []),
                "--output-file", out / "speeds.net.xml"], out / "speeds.log")
    net = sumolib.net.readNet(str(out / "speeds.net.xml"), withInternal=True)
    tll = out / "signals.tll.xml"
    write_signals(net, spec, tll, crossing_renames(out / "speeds.net.xml"))
    netconvert(["--sumo-net-file", out / "speeds.net.xml", "--walkingareas", "--output.street-names",
                "--tllogic-files", tll, "--output-file", final], out / "signals.log")
    apply_renames(final, crossing_renames(final))
    built = sumolib.net.readNet(str(final), withInternal=True)
    mapped_crossings.check(built, final, spec.get("crossings_not_mapped", {}))
    mapped_turns.check(built, final, spec.get("banned_turns_open", {}))
    site_facts.check(built, final, spec)
    (out / "speed_rule.json").write_text(json.dumps(rule, indent=1, sort_keys=True))
    return final, spec


def calibration():
    path = WIDE / "calibration.json"
    return json.loads(path.read_text())["factor"] if path.exists() else speedrule.CALIBRATION


def write_speeds(net, spec, path):
    geometry = spec.get("geometry", {})
    posted = spec.get("posted_kmh", {})
    factor = calibration()
    root = ET.Element("edges")
    report = {}
    for edge in net.getEdges():
        if edge.getFunction() or not speedrule.vehicle_lanes(edge):
            continue
        eid = edge.getID()
        limit = posted.get(eid, posted.get(edge.getName() + "@" + edge.getType(), None))
        if limit is None:
            limit = round(edge.getSpeed() * 3.6)
        if edge.getType() in RULE_TYPES or eid in geometry:
            kmh, terms = speedrule.rule_speed_kmh(edge, geometry.get(eid, {}), limit)
            kmh *= factor
            report[eid] = {**terms, "edge_speed_kmh": round(kmh, 1), "name": edge.getName()}
        else:
            kmh = limit
        node = ET.SubElement(root, "edge", id=eid, speed=f"{kmh / 3.6:.3f}")
    base.write_xml(root, path)
    return report


# netconvert numbers a junction's crossings and walking areas around it, so removing one shifts the others. The
# main junction's keep the names used in every concept, tool, walking route and result: a crossing is named by the
# road edge it crosses; w4 is the corner west of the SW arm, where c3 starts.
# The Biberhaufenweg junction's keep the numbers they had before its invented c1 was removed (18 Dec 2026).
CROSSING_NAMES = {"siegesplatz_junction": {"36504292#0": "c0", "449054471#0": "c1", "85704885": "c3"},
                  "cluster_13351099467_1821317132_1976707945_596140421_#4more": {
                      "1427271101#0": "c0", "1424798757#1": "c2", "1424798761#0": "c3", "1427271132#2": "c4",
                      "1427271130#0": "c5", "4895013#1": "c6"},
                  # Löwenschule: cycle path north, tracks; then the pedestrian lights 2, 3 and 8
                  "cluster_1033203135_1033203149_13338310166_13338310167_#22more": {
                      "-192573509#3": "c0", "769122260#17": "c1", "89038706#4": "c5",
                      "29281228#3": "c6", "172838924#2": "c7"}}


# A second junction under the same signal: its links keep their right of way all the time; only those into the edge
# `into` stop and go with the group `with`. So cars wait before the junction at the officer's stop, not inside it
# (closed already while `with` has amber: those seconds clear the junction). There is no second stop line at the
# zebra for them: whoever is past the junction's line drives on and gives way to people on the zebra.
SHARED_SIGNALS = {"police_zebra": {"junction": "cluster_13351099467_1821317132_1976707945_596140421_#4more",
                                   "into": "30154525#0", "with": "V"},
                  "biber_north": {"junction": "cluster_13351099467_1821317132_1976707945_596140421_#4more",
                                  "into": "-773655062", "with": "V"}}


def crossing_renames(net_path):
    """{netconvert's crossing or walking area id: stable id} for the junctions in CROSSING_NAMES."""
    renames = {}
    for edge in ET.parse(net_path).getroot().iter("edge"):
        if edge.get("function") != "crossing":
            continue
        node = edge.get("id")[1:].rsplit("_c", 1)[0]
        if node not in CROSSING_NAMES:
            continue
        names = {CROSSING_NAMES[node][e] for e in edge.get("crossingEdges").split() if e in CROSSING_NAMES[node]}
        if len(names) != 1:
            raise ValueError(f"{edge.get('id')} over {edge.get('crossingEdges')} has no stable name")
        renames[edge.get("id")] = f":{node}_{names.pop()}"
    for link in ET.parse(net_path).getroot().iter("connection"):
        if renames.get(link.get("to")) == ":siegesplatz_junction_c3" and link.get("from").rsplit("_", 1)[-1].startswith("w"):
            renames[link.get("from")] = link.get("from").rsplit("_", 1)[0] + "_w4"
    if len(set(renames.values())) != len(renames):
        raise ValueError(f"two crossings or walking areas share a name: {renames}")
    return renames


def apply_renames(net_path, renames):
    """Rename edges and their lanes throughout a net file (one pass, so swaps are safe)."""
    changed = {a: b for a, b in renames.items() if a != b}
    if not changed:
        return
    pattern = re.compile("(" + "|".join(re.escape(a) for a in changed) + r")(?=[_\s\"])")
    net_path.write_text(pattern.sub(lambda m: changed[m.group(1)], net_path.read_text()))


def link_groups(net, tls_id, groups, renames=None):
    """Map each controlled link index to a named movement group.
    Group entries: 'FROM>TO' (all lanes), 'FROM:LANE>TO', or a crossing edge id."""
    tls = net.getTLS(tls_id)
    names = {}
    shared = SHARED_SIGNALS.get(tls_id, {})
    for in_lane, out_lane, index in tls.getConnections():
        from_edge, to_edge = in_lane.getEdge().getID(), out_lane.getEdge().getID()
        node = in_lane.getEdge().getToNode() if not in_lane.getEdge().getFunction() else None
        if shared and (node.getID() if node else from_edge[1:].rsplit("_w", 1)[0]) == shared["junction"]:
            own = {c.getState() for c in in_lane.getOutgoing() if c.getToLane() == out_lane}
            names[index] = (shared["with"] if to_edge == shared["into"] else None, "G" if own & set("MO") else "g")
            continue
        if shared and from_edge == shared["into"]:
            names[index] = (None, "g")
            continue
        to_edge = (renames or {}).get(to_edge, to_edge)
        keys = [to_edge, f"{from_edge}>{to_edge}", f"{from_edge}:{in_lane.getIndex()}>{to_edge}"]
        match = [g for g, entries in groups.items() if any(k in entries for k in keys)]
        specific = [g for g in match if f"{from_edge}:{in_lane.getIndex()}>{to_edge}" in groups[g]]
        match = specific or match
        if len(match) != 1:
            raise ValueError(f"{tls_id} link {index} {keys[1]}:{in_lane.getIndex()} matches {match}")
        names[index] = match[0]
    # Joined junctions can leave unused link indices; those stay red.
    return [names.get(i) for i in range(max(names) + 1)]


def state(groups_by_index, phase):
    letters = []
    for group in groups_by_index:
        letter = "r"
        if isinstance(group, tuple):  # SHARED_SIGNALS: right of way, held back with another group or never
            held_with, own = group
            letters.append(own if held_with is None or held_with in phase.get("G", []) + phase.get("g", []) else "r")
            continue
        for key in ("G", "g", "y", "O"):  # O: the signal is dark
            if group in phase.get(key, []):
                letter = key
        letters.append(letter)
    return "".join(letters)


def write_signals(net, spec, path, renames=None):
    root = ET.Element("tlLogics")
    for tls_id, plan in spec.get("signals", {}).items():
        groups = plan["groups"]
        order = link_groups(net, tls_id, groups, renames)
        for program, phases in [("0", plan["programs"]["0"])]:
            logic = ET.SubElement(root, "tlLogic", id=tls_id, type="static", programID=program,
                                  offset=str(plan.get("offset", 0)))
            for phase in phases:
                ET.SubElement(logic, "phase", duration=str(phase["dur"]), state=state(order, phase))
    base.write_xml(root, path)
