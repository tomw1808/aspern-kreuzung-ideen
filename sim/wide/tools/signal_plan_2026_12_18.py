"""Writes the signal times measured on 18 Dec 2026 (data/observations/2026-12-18-thomas/README.md) into
today's concept.json, and the two ends of the measured range into the sensitivities today_cycle122 and
today_cycle147. Run from anywhere: sim/.venv/bin/python sim/wide/tools/signal_plan_2026_12_18.py

HISTORIC: applied on 18 Dec 2026. Since the clean-up of the same day today is ordered by place (concepts/today/places/*),
and the two sensitivities are in archive/. The script would write the old single file again: do not run it; the values and
the reasons it wrote are in places/main_junction/place.json and places/loewenschule/place.json."""
import json
from pathlib import Path

CONCEPTS = Path(__file__).resolve().parents[1] / "concepts"
TODAY = CONCEPTS / "today" / "concept.json"
LOEWEN = "cluster_1033203135_1033203149_13338310166_13338310167_#22more"


def phase(dur, G=(), g=(), y=(), O=()):
    return {"dur": dur, **{k: list(v) for k, v in (("G", G), ("g", g), ("y", y), ("O", O)) if v}}


def main_junction(a, c, walk):
    """Three phases; a, c: car green of phases A and C, walk: pedestrian green over the SW arm."""
    cars = ["N_S", "N_E", "E_N"]
    return [phase(a - 9, ["S_N", "P_E"]), phase(9, ["S_N"]), phase(3, y=["S_N"]), phase(2),
            phase(25, ["S_E", "E_S", "P_N", "CYC_N"]), phase(3, ["S_E", "E_S"], y=["CYC_N"]),
            phase(2, ["S_E", "E_S"]), phase(3, y=["S_E", "E_S"]), phase(2),
            phase(walk, ["N_E", "E_N", "P_SW"], ["N_S"]), phase(c - walk, cars), phase(3, y=cars), phase(1)]


MAIN_NOTE = (
    "School rush: three phases measured by hand on 18 Dec 2026, 07:49-07:56, three cycles. A: S -> NW alone, 29-36 s. "
    "B: S -> E and E -> S, 27-32 s. C: NW -> S, NW -> E, E -> NW and the SW-arm crossing together, cars 49-70 s, "
    "people 34-54 s, ending 16-18 s before the cars. Cycle 122 and 147 s. The plan here is the middle of that range: "
    "A 31, B 30, C 60 (people 44), cycle 135 s; the ends are today_cycle122 and today_cycle147 (one seed). NW -> S "
    "drives across the SW-arm crossing while people have green and gives way (g). "
    "Observed and confirmed by Thomas on 18 Dec 2026: the crossing over the Siegesplatz arm (P_E) is green in phase A, "
    "when no car uses that arm; the SW-arm crossing is green together with the cars from the north-west. "
    "ASSUMED: the length of P_E (22 s, long enough to clear before the next phase; not timed); the north-west crossing "
    "(P_N) and the bicycle link (CYC_N) in phase B; a button call in every cycle. "
    "Programme 0 (evening, night) is still the old assumption.")

e, w, n, s = "89038708#5", "1042430081#0", "-89038706#4", "-29281228#3"
be, bw, bn = "-192573506#1", "1455744418#3", "192573509#3"
OUT = {"W": "89038709#0", "E": "172838924#2", "N": "89038706#4", "S": "29281228#3",
       "bW": "-1455744418#3", "bE": "192573506#1", "bN": "-192573509#3"}


def links(source, *targets):
    return [f"{source}>{OUT[t]}" for t in targets]


loewen = {
    "_note": "Löwenschule junction, measured by hand on 18 Dec 2026 (last round, from 08:02:53; one cycle): north 21 s, "
             "east 16 s, west 24 s, left turn from the west about 3 s later; cycle about 73 s; no dependence on the "
             "tram. Clearance 4 s after each phase (what is left of the 73 s). ASSUMED: tram, bicycles and the "
             "Friedhofweg exit (with the north phase), which were not timed. P_NORTH is crossing 2 (Oberdorfstraße) with the cycle path beside it, "
             "P_SOUTH crossing 3 (Asperner Friedhofweg). P_LANGO (cycle path and car lanes) and P_TRAM (tracks) "
             "are crossing 8 over Langobardenstraße: ASSUMED green with the north phase (Thomas's impression on site, not "
             "timed, note 45): the car lanes for 13 s, so that people are over before the east phase, the tracks for the "
             "whole phase, because trams go only in the west phase. Cars that turn across a green crossing give way. Used for all time windows, measured in the morning only.",
    "groups": {
        "N_CAR": links(n, "W"), "N_LEFT": links(n, "S", "E"),
        "N_BIKE": links(n, "bW", "bE", "bN") + links(bn, "N", "W", "bW", "S", "bE", "E"),
        "FRIEDHOF": links(s, "bE", "E", "bN", "N", "W", "bW"),
        "E_CAR": links(e, "W", "bW", "S", "bE"), "E_RIGHT": links(e, "N"),
        "E_BIKE": links(e, "bN") + links(be, "E", "bN", "N", "W", "bW", "S"),
        "W_MAIN": links(w, "S", "E"), "W_LEFT": links(w, "N"),
        "W_BIKE": links(bw, "S", "bE", "E", "bN", "N", "W"),
        "TRAM": ["59984993#1>59984993#3", "769122260#15>769122260#17"],
        "P_SOUTH": [f":{LOEWEN}_c6"], "P_NORTH": [f":{LOEWEN}_c0", f":{LOEWEN}_c5"],
        "P_LANGO": [f":{LOEWEN}_c7"], "P_TRAM": [f":{LOEWEN}_c1"]},
}
north, east = ["N_LEFT", "N_BIKE", "FRIEDHOF"], ["E_BIKE", "E_RIGHT"]
west = ["W_MAIN", "W_LEFT", "W_BIKE"]
loewen["programs"] = {"0": [
    phase(13, ["N_CAR", "P_SOUTH", "P_LANGO", "P_TRAM"], north), phase(8, ["N_CAR", "P_SOUTH", "P_TRAM"], north),
    phase(3, y=["N_CAR", *north]), phase(1),
    phase(13, ["E_CAR", "P_NORTH"], east), phase(3, ["E_CAR"], east), phase(3, y=["E_CAR", *east]), phase(1),
    phase(3, ["TRAM"], ["W_MAIN", "W_BIKE"]), phase(21, ["TRAM", "P_SOUTH"], west), phase(3, y=["TRAM", *west]),
    phase(1)]}


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


today = json.loads(TODAY.read_text())
main = today["signals"]["siegesplatz_junction"]
main["programs"]["school_rush"] = main_junction(31, 60, 44)
main["_note"] = MAIN_NOTE
today["signals"][LOEWEN] = loewen
today.pop("ped_scramble", None)
today["_assumptions"] = [a for a in today["_assumptions"]
                         if not a.startswith(("Löwenschule junction", "Separate green for crossing 3", "Signal times"))]
today["_assumptions"].insert(0, "Signal times of the main junction and the Löwenschule junction: measured on 18 Dec 2026, "
                                "a few cycles; what is assumed on top is in signals.*._note.")
# The car signals at the tram 25 loop are dark unless a tram comes (note 56; OpenStreetMap: tram_priority). The import gave
# them a fixed cycle with 5 s red in 90 s; cars stop at the track itself when a tram crosses (rail_crossing nodes).
for tls, (a, b) in {"1834967857": ("172838924#3", "172838924#4"), "6832551638": ("89038708#2", "89038708#3"),
                    "6832551639": ("89038711#0", "89038711#1"), "6832551640": ("89038710#1", "89038710#2")}.items():
    today["signals"][tls] = {"_note": "Dark unless a tram comes (18 Dec 2026, note 56).",
                             "groups": {"V": [f"{a}>{b}"]}, "programs": {"0": [phase(90, O=["V"])]}}
today["model_overrides"] = {**today.get("model_overrides", {}), "own_line_crossing_nodes": {"loewenschule": [LOEWEN]}, "counted_crossing_nodes": [
    "13120839215", "1033203180", "cluster_1821317081_1976706810_31900571_7159337129_#1more",
    "cluster_13522633411_13522633412_4964998329", "13368083480", "11032330375"]}
write(TODAY, today)
for cycle, (a, c, walk) in {122: (29, 49, 33), 147: (34, 69, 53)}.items():
    plan = main_junction(a, c, walk)
    assert sum(p["dur"] for p in plan) == cycle
    write(CONCEPTS / f"today_cycle{cycle}" / "concept.json", {
        "extends": "today", "title": f"Heute, Empfindlichkeit: Umlauf {cycle} s",
        "description": f"Sensitivity: the {'short' if cycle == 122 else 'long'} end of the signal times measured on "
                       f"18 Dec 2026 (A {a}, B 30, C {c} s, people {walk} s).",
        "signals": {"siegesplatz_junction": {"groups": main["groups"],
                                             "programs": {"0": main["programs"]["0"], "school_rush": plan}}}})
print("cycle", sum(p["dur"] for p in main["programs"]["school_rush"]), sum(p["dur"] for p in loewen["programs"]["0"]))
