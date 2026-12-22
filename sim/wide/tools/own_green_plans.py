#!/usr/bin/env python3
"""Signal plans for the idea "own green for the children" at today's junction: cars from the north-west to the south have
red while people cross the school arm. Signals only, school rush only; everything else is today.

    sim/.venv/bin/python sim/wide/tools/own_green_plans.py            check all plans, write nothing
    sim/.venv/bin/python sim/wide/tools/own_green_plans.py NAME ...   write them to archive/today_eg_<NAME>/concept.json,
                                                                      the chosen one to concepts/_parts/eigenes_gruen
    NAME+SHIFT: together with the light of today_ampel_polizeizebra, whose plan starts SHIFT seconds later

Today's plan (135 s) has three car phases: A south -> north-west, B south -> east and east -> south, C both other
movements. People cross the school arm in C together with the cars N_S (north-west -> south). By the junction's conflict
table N_S only conflicts with that crossing, with E_S and with the north-west crossing and its bicycle link, so it can
also run in phase A. A plan is a table of greens in seconds of the cycle; a green may run over the end of the cycle.
Conflicts and distances come from the network of "today" in sim/wide/build/plans (built when missing)."""
import json
import sys
from pathlib import Path

WIDE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIDE))
import sumolib  # noqa: E402
import build as builder  # noqa: E402
import lane_groups  # noqa: E402
from tools import intergreens  # noqa: E402

BOX = "siegesplatz_junction"
NET = WIDE / "build" / "plans"
AMBER = 3
# Clearance after the people's green by the rule in lane_groups.py (0.9 m/s, both directions, every lane group with its own
# distance), on the corrected junction; main() stops when the network asks for more.
PEOPLE_TO_NS = 27  # school arm, 23.6 m
PEOPLE_TO_B = 21  # Siegesplatz arm, 18.2 m, before the cars of phase B
PEOPLE_TO_C = 15  # north-west arm, 13.1 m, before the cars of phase C
PEOPLE_START = 4  # seconds after the cars of phase C: east -> south has then had 9 s to clear the crossing


def phases(cycle, greens, weak=None):
    """greens {group: [(from, to)]}; weak: the same for greens that give way. Cars and bicycles get amber behind a green."""
    def state(second):
        out = {}
        for letter, table in (("G", greens), ("g", weak or {})):
            for group, spans in table.items():
                if any((second - a) % cycle < b - a for a, b in spans):
                    out.setdefault(letter, []).append(group)
        lit = out.get("G", []) + out.get("g", [])
        for group in {**greens, **(weak or {})}:
            ends = [b for table in (greens, weak or {}) for _, b in table.get(group, [])]
            if not group.startswith("P_") and group not in lit and any((second - b) % cycle < AMBER for b in ends):
                out.setdefault("y", []).append(group)
        return {k: sorted(v) for k, v in out.items()}
    result = []
    for second in range(cycle):
        now = state(second)
        if result and {k: v for k, v in result[-1].items() if k != "dur"} == now:
            result[-1]["dur"] += 1
        else:
            result.append({"dur": 1, **now})
    return result


def abc(a=31, b=30, c=60, people=None, ns_first=0, measured=False):
    """Today's order. people: length of their green (default: until 20 s before the cycle ends, as today);
    ns_first: seconds N_S also runs at the start of phase C, before the people; measured: the clearances measured
    today (14 s on the Siegesplatz arm, 10 s on the north-west arm) instead of the rule."""
    b0, c0 = a + 5, a + 5 + b + 5
    cycle = c0 + c + 4
    p0 = c0 + (ns_first + 6 if ns_first else PEOPLE_START)
    p1 = p0 + people if people else cycle - 20
    greens = {"S_N": [(0, a)], "P_E": [(0, b0 - (14 if measured else PEOPLE_TO_B))], "S_E": [(b0, b0 + b)], "E_S": [(b0, b0 + b)],
              "P_N": [(b0, c0 - (10 if measured else PEOPLE_TO_C))], "CYC_N": [(b0, b0 + b - 5)], "N_E": [(c0, c0 + c)], "E_N": [(c0, c0 + c)],
              "P_SW": [(p0, p1)], "N_S": [(p1 + PEOPLE_TO_NS, cycle + a)] + ([(c0, c0 + ns_first)] if ns_first else [])}
    return cycle, greens, None


def today(head_start=0):
    """Today's measured plan; head_start: people start that many seconds before N_S."""
    cycle, greens, _ = abc(measured=True)
    greens["P_SW"] = [(71, 115)]
    greens["N_S"] = [(115, 131)]
    return cycle, greens, {"N_S": [(71 + head_start, 115)]}


CHOSEN = "kinder"  # set after the 5-seed plan choice (seeds 3876-3880): kinder beats phase_a and mitte on both delay (-1.07% vs today) and wait in all 5/5 seeds.
# How it is chosen, fixed before the runs: of the candidates with at most 5 % more delay per car than today, the one with the
# shortest mean wait of the children; when none keeps the 5 %, the one with the least delay.
# Added on 18 Dec 2026, 19:05, AFTER the one-seed result and before the five-seed runs of kinder, mitte and phase_a (autos is
# out, its wait is clearly longer): the same rule on the means of five seeds; if the paired difference in wait between two
# plans changes its sign between the seeds, they count as equal and the one with less delay wins. Reason: in one seed the plans
# lay 1.4 s apart, which chance can make (orchestrator).
# In those runs phase_a is today_eigenes_gruen itself, with the same plan, so that its runs count for the final ones as well.
# Limit: the rule clears the lanes for 0.9 m/s; children slower than that, who start in the last second, are not covered.
# 18 Dec 2026, after the crossings got their real length: at most four candidates, all with today's 135 s (the light at
# Biberhaufenweg runs in step with it) and phase B 6 s shorter. The longer clearance comes out of the children's green, out
# of N_S, or out of both. The plans tried on the too short crossings are in archive/README.md.
PLANS = {
    "kinder": (abc(a=37, b=24, people=40), "the children keep their 40 s, N_S pays the longer clearance"),
    "mitte": (abc(a=37, b=24, people=34), "children and N_S share the longer clearance"),
    "autos": (abc(a=37, b=24, people=28), "N_S keeps 42 s, the children pay the longer clearance"),
    "phase_a": (abc(a=42, b=24, c=55, people=32), "phase A 5 s longer, C 5 s shorter, children 32 s"),
}


def later(rows, shift):
    """The same plan, starting `shift` seconds later in the cycle."""
    seconds = [{k: v for k, v in p.items() if k != "dur"} for p in rows for _ in range(p["dur"])]
    seconds = seconds[-shift:] + seconds[:-shift] if shift else seconds
    out = []
    for now in seconds:
        if out and {k: v for k, v in out[-1].items() if k != "dur"} == now:
            out[-1]["dur"] += 1
        else:
            out.append({"dur": 1, **now})
    return out


def reds_met(timing, light, travel=11):
    """Share of the seconds in which cars may enter the school arm southbound that reach the light at red."""
    cycle, greens, weak = timing
    sent = {(t + travel) % cycle for g in ("N_S", "E_S") for table in (greens, weak or {}) for a, b in table.get(g, [])
            for t in range(a, b)}
    red = {t for t, p in enumerate(p for p in light for _ in range(p["dur"])) if "V" not in p.get("G", [])}
    return round(100 * len(sent & red) / len(sent))


def shortfalls(plan):
    return {(("car", r["car"], r["crossing"]) if side == "car_to_ped" else ("ped", r["crossing"], r["car"])):
            (r[f"{side}_have"], r[f"{side}_need"])
            for r in intergreens.check("today", phases=plan, folder=NET)[0] for side in ("car_to_ped",)
            if r[f"{side}_have"] is not None and r[f"{side}_have"] < r[f"{side}_need"]}


def too_short(rows, needed):
    """{(people, cars): (seconds given, needed)} where the rule is broken; cars on the people's own green always are."""
    out = {}
    for (people, cars), need in needed.items():
        have = lane_groups.given(rows, people, cars)
        if have is None or have < need:
            out[people, cars] = (have, need)
    return out


def main():
    spec, _ = builder.merged_spec("today")
    plan = spec["signals"][BOX]
    if not (NET / "net.xml").exists():
        builder.build("today", NET)
    net = sumolib.net.readNet(str(NET / "net.xml"), withInternal=True, withPedestrianConnections=True)
    needed = lane_groups.table(net, NET / "net.xml", plan["groups"])

    def seconds(rows):
        return [{k: sorted(v) for k, v in p.items() if k != "dur" and v} for p in rows for _ in range(p["dur"])]
    assert seconds(phases(*today())) == seconds(plan["programs"]["school_rush"]), "today's plan is not reproduced"
    measured = shortfalls(plan["programs"]["school_rush"])
    print("today: car clearance shorter than the formula asks (have, need):", measured)
    print("today: people's clearance shorter than the rule asks (have, need; None: same green):",
          too_short(plan["programs"]["school_rush"], needed))
    for name, (timing, text) in PLANS.items():
        rows = phases(*timing)
        broken = too_short(rows, needed)
        if broken:
            raise SystemExit(f"{name} breaks the clearance rule: {broken}")
        new = {k: v for k, v in shortfalls(rows).items() if k not in measured or v[0] < measured[k][0]}
        print(f"{name}: cycle {timing[0]} s, people {timing[1]['P_SW']}, N_S {timing[1]['N_S']}"
              f"{' gives way ' + str(timing[2]['N_S']) if timing[2] else ''}; shorter than needed and than today: {new or 'none'}")
        light = builder.merged_spec("today_ampel_polizeizebra")[0]["signals"]["police_zebra"]
        if timing[0] == sum(p["dur"] for p in light["programs"]["0"]):
            print("    cars sent to the light at Biberhaufenweg that meet red, by shift of its plan:",
                  {k: reds_met(timing, later(light["programs"]["0"], k)) for k in range(0, timing[0] // 2 + 1, 4)})
        for wanted in sys.argv[1:]:
            base, _, shift = wanted.partition("+")
            if base != name:
                continue
            signals = {BOX: {**plan, "_note": f"ASSUMED plan: {text}. Written by tools/own_green_plans.py; based on today's "
                                             "plan measured on 18 Dec 2026.",
                             "programs": {**plan["programs"], "school_rush": rows}}}
            if shift:
                signals["police_zebra"] = {**light, "programs": {"0": later(light["programs"]["0"], int(shift))}}
            if name == CHOSEN and not shift:
                (WIDE / "concepts" / "_parts" / "eigenes_gruen" / "concept.json").write_text(json.dumps(
                    {"title": "Eigene Grünphase für Kinder am Schularm: Ampelplan (Annahme)", "description": text, "signals": signals},
                    indent=1, ensure_ascii=False) + "\n")
                continue
            folder = WIDE / "archive" / f"today_eg_{name}{'_ampel' + shift if shift else ''}"
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "concept.json").write_text(json.dumps({
                "extends": "today_ampel_polizeizebra" if shift else "today",
                "title": f"Heute, eigene Grünphase für Kinder, Versuch {wanted} (angenähert)", "description": text, "signals": signals},
                indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
