#!/usr/bin/env python3
"""Build the scorecard table (German, Markdown) from sim/wide/results/*.json.
    scorecard.py today concept_a concept_b ...   -> prints Markdown
Every number in concepts/README.md comes from this script."""
import json
import sys
from pathlib import Path

RESULTS = Path(__file__).resolve().parents[1] / "results"
MAIN = {":siegesplatz_junction_c0": "Ampel Nord (Aspernstraße)", ":siegesplatz_junction_c1": "Ampel Ost (Siegesplatz, Schulseite)",
        ":siegesplatz_junction_c3": "Ampel Südwest (Asperner Heldenplatz)"}
ZEBRA = ":cluster_13351099467_1821317132_1976707945_596140421_#4more_c5"
CHILD_CROSSINGS = [(":siegesplatz_junction_c1", "Ampel Ost"), (":siegesplatz_junction_c3", "Ampel Südwest"),
                   (":siegesplatz_junction_c0", "Ampel Nord"), (":police_zebra_c0", "Schutzweg Biberhaufenweg")]


def load(concept, scenario):
    path = RESULTS / f"{concept}_{scenario}.json"
    return json.loads(path.read_text())["summary"] if path.exists() else None


def m(x):
    if isinstance(x, dict) and "mean" in x:
        return x["mean"]
    return x


def get(r, *keys):
    for k in keys:
        if r is None:
            return None
        r = r.get(k) if isinstance(r, dict) else None
    return m(r)


def fmt(v, digits=0, pct=False, raw=False):
    if raw:
        return v or "–"
    if v is None:
        return "–"
    if pct:
        return f"{100 * v:.0f} %"
    return f"{v:,.{digits}f}".replace(",", " ")


def onset_causes(r):
    """Share of SW greens starting with a standing vehicle, by cause (a green can have several)."""
    share = get(r, "people", "sw_crossing_at_green_onset", "at_onset", "share_by_cause")
    if not share:
        return None
    follow = sum(m(share.get(k)) or 0 for k in ("follow_in_siegesplatz", "follow_in_north", "follow_in_other"))
    return " / ".join(fmt(v, pct=True) for v in (m(share.get("spillback_south")), follow, m(share.get("slip_lane_or_north"))))


ROWS = [
    ("**Schulweg-Spitze 07:20–08:10, Abendspitze 16:30–17:30, Nacht 22:00–23:00; Mittel aus 5 Läufen**", None, None, None),
    # (label, scenario, extractor, format)
    ("**Verkehr**", None, None, None),
    ("Kfz-Fahrten angekommen (Pkw und Lkw, Schulweg-Spitze, 50 min)", "school_rush", lambda r: get(r, "traffic", "arrived"), {}),
    ("Kfz-Fahrten angekommen (Pkw und Lkw, Abendspitze, 60 min)", "evening_peak", lambda r: get(r, "traffic", "arrived"), {}),
    ("Unfertige Kfz-Fahrten, Schulweg / Abend", None, lambda r: None, {}),
    ("Mittlerer Zeitverlust je Kfz-Fahrt, Schulweg (s)", "school_rush", lambda r: get(r, "traffic", "mean_delay_s"), {}),
    ("Mittlerer Zeitverlust je Kfz-Fahrt, Abend (s)", "evening_peak", lambda r: get(r, "traffic", "mean_delay_s"), {}),
    ("Zeitverlust je Fahrt über die Zufahrt Siegesplatz (Osten), Schulweg (s)", "school_rush",
     lambda r: get(r, "traffic", "approach_delay", "siegesplatz", "mean_delay_s"), {}),
    ("Fahrten über die Hauptkreuzung, Schulweg", "school_rush", lambda r: get(r, "traffic", "trips_through_main_junction"), {}),
    ("Längster Rückstau Biberhaufenweg nordwärts, Schulweg (m)", "school_rush", lambda r: get(r, "traffic", "max_queue_m", "biberhaufenweg_north"), {}),
    ("Längster Rückstau SW-Arm nordwärts, Schulweg (m)", "school_rush", lambda r: get(r, "traffic", "max_queue_m", "sw_arm_north"), {}),
    ("Längster Rückstau Richtung Löwenschule (Langobardenstraße), Schulweg (m)", "school_rush", lambda r: get(r, "traffic", "max_queue_m", "langobarden_west"), {}),
    ("Längster Rückstau Aspernstraße, Abend (m)", "evening_peak", lambda r: get(r, "traffic", "max_queue_m", "aspernstrasse"), {}),
    ("Erzwungene Einfädler SW-Arm je Umlauf, Schulweg", "school_rush", lambda r: get(r, "traffic", "forced_merges_per_cycle"), {"digits": 2}),
    ("Fahrzeit Bus 26A, Abend (s)", "evening_peak", lambda r: get(r, "traffic", "transit_mean_travel_s", "26A"), {}),
    ("Fahrzeit Bus 92A, Abend (s)", "evening_peak", lambda r: get(r, "traffic", "transit_mean_travel_s", "92A"), {}),
    ("Fahrzeit Bus 93A, Abend (s)", "evening_peak", lambda r: get(r, "traffic", "transit_mean_travel_s", "93A"), {}),
    ("Fahrzeit Bus 97A, Abend (s)", "evening_peak", lambda r: get(r, "traffic", "transit_mean_travel_s", "97A"), {}),
    ("Fahrzeit Bus 98A, Abend (s)", "evening_peak", lambda r: get(r, "traffic", "transit_mean_travel_s", "98A"), {}),
    ("Fahrzeit Straßenbahn 25, Schulweg (s)", "school_rush", lambda r: get(r, "traffic", "transit_mean_travel_s", "25"), {}),
    ("Kfz-km in Wohnstraßen, Schulweg", "school_rush", lambda r: get(r, "traffic", "residential_vkt"), {}),
    ("**Modellprüfung (Fehler im Modell, keine Ergebnisse)**", None, None, None),
    ("Fahrzeuge aus dem Stau versetzt (Teleports) je Lauf, Schulweg / Abend", None, lambda r: None, {}),
    ("Busse aus dem Stau versetzt, Summe über 5 Läufe, Schulweg / Abend", None, lambda r: None, {}),
    ("Fahrzeuge, die länger stehen als 120 s bzw. als ein Ampelumlauf vor ihnen, je Lauf, Schulweg / Abend", None,
     lambda r: None, {}),
    ("**Ampel: Warten für Autos an der Hauptkreuzung**", None, None, None),
    ("Längstes Rot für eine Fahrbeziehung laut Plan (s), Schulweg / Abend", None, lambda r: None, {}),
    ("Längstes Rot für eine Fahrbeziehung, im Lauf gemessen mit Busvorrang (s), Schulweg / Abend", None,
     lambda r: None, {}),
    ("Autos, die auf einer Zufahrt insgesamt länger als einen Umlauf stehen, je Lauf, Schulweg / Abend", None,
     lambda r: None, {}),
    ("**Kinder: sicherer Übergang auch in großen Gruppen (Schulweg-Spitze)**", None, None, None),
    ("Anteil der Volksschulkinder vom Wohnort, die über die Hauptkreuzung gehen (Annahme: Wegwahl nach Wartezeit)",
     "school_rush", None, {}),
    ("Konflikte Fahrzeug–Mensch an allen Querungen je 100 querende Kinder", "school_rush",
     lambda r: get(r, "people", "children", "conflicts_per_100_children"), {"digits": 1}),
    ("… Konflikte gesamt / davon mit Abbiegern", "school_rush",
     lambda r: f"{fmt(get(r, 'people', 'children', 'conflicts'))} / {fmt(get(r, 'people', 'children', 'conflicts_turning'))}"
     if r and get(r, "people", "children") else None, {"raw": True}),
    *[(f"Konflikte je 100 Kinder, {name}", "school_rush",
       (lambda c: lambda r: get(r, "people", "children", "per_crossing", c, "conflicts_per_100_children"))(c), {"digits": 1})
      for c, name in CHILD_CROSSINGS],
    *[(f"Wartezeit Kinder am Gehsteigrand, {name}: Median / 95 % (s)", "school_rush",
       (lambda c: lambda r: " / ".join(fmt(get(r, "people", "children", "per_crossing", c, k))
                                       for k in ("child_kerb_wait_median_s", "child_kerb_wait_p95_s"))
        if r and get(r, "people", "children") else None)(c), {"raw": True})
      for c, name in CHILD_CROSSINGS],
    *[(f"Gruppe passt nicht in eine Grünphase, {name}: Anteil Grünphasen mit Zurückbleibenden / größter Rest", "school_rush",
       (lambda c: lambda r: f"{fmt(get(r, 'people', 'children', 'per_crossing', c, 'share_greens_with_left_over'), pct=True)} / "
                            f"{fmt(get(r, 'people', 'children', 'per_crossing', c, 'left_over_per_green_max'))}"
        if r and get(r, "people", "children") else None)(c), {"raw": True})
      for c, name in CHILD_CROSSINGS if "police" not in c],
    *[(f"Grünphasen, die mit einem stehenden Auto auf dem Schutzweg beginnen, {name}", "school_rush",
       (lambda c: lambda r: get(r, "people", "children", "per_crossing", c, "greens_with_car_standing_on_crossing_at_start"))(c), {})
      for c, name in CHILD_CROSSINGS if "police" not in c],
    ("Anteil Kinder, die ohne gleichzeitig freigegebenen Fahrzeugstrom queren (voll geschützt)", "school_rush",
     lambda r: get(r, "people", "children", "share_children_fully_protected"), {"pct": True}),
    ("Anteil voll geschützter Kinder bei fester Aufteilung der Familien (50 % über die Hauptkreuzung)", "school_rush",
     lambda r: None, {"pct": True}),
    ("**Menschen**", None, None, None),
    ("Querung Ost (Schulseite), Länge (m)", "school_rush", lambda r: get(r, "people", "crossing_length_m", ":siegesplatz_junction_c1"), {"digits": 1}),
    ("Querung Südwest, Länge (m)", "school_rush", lambda r: get(r, "people", "crossing_length_m", ":siegesplatz_junction_c3"), {"digits": 1}),
    ("Wartezeit Kinder Ampel Ost, Schulweg (s)", "school_rush", lambda r: get(r, "people", "child_wait_mean_s", ":siegesplatz_junction_c1"), {}),
    ("Wartezeit Kinder Ampel Südwest, Schulweg (s)", "school_rush", lambda r: get(r, "people", "child_wait_mean_s", ":siegesplatz_junction_c3"), {}),
    ("Wartezeit Fußgänger Ampel Nord, Schulweg (s)", "school_rush", lambda r: get(r, "people", "ped_wait_mean_s", ":siegesplatz_junction_c0"), {}),
    ("Abbieger in besetzte Querung, Ampel Ost, Schulweg", "school_rush", lambda r: get(r, "people", "conflict_exposure_entries", ":siegesplatz_junction_c1") or 0, {}),
    ("Abbieger in besetzte Querung, Ampel Nord, Schulweg", "school_rush", lambda r: get(r, "people", "conflict_exposure_entries", ":siegesplatz_junction_c0") or 0, {}),
    ("Fahrzeuge in besetzten Schutzweg Biberhaufenweg-Kreuzung, Schulweg", "school_rush",
     lambda r: sum(m(v) or 0 for k, v in (get(r, "people", "conflict_exposure_entries") or {}).items() if "cluster_1335" in k) if r else None, {}),
    ("Wartezeit zu Fuß Südwest, 95 % warten höchstens (s)", "school_rush", lambda r: get(r, "people", "ped_wait_p95_s", ":siegesplatz_junction_c3"), {}),
    ("Kinder-Sekunden Warten neben dem Verkehr, Südwest (Schutzweg + Bypass)", "school_rush",
     lambda r: (get(r, "people", "child_seconds_waiting", ":siegesplatz_junction_c3") or 0) + (get(r, "people", "child_seconds_waiting", ":siegesplatz_junction_c2") or 0) if r else None, {}),
    ("Längstes Fußgänger-Rot Südwest (s)", "school_rush", lambda r: get(r, "people", "longest_ped_red_s", ":siegesplatz_junction_c3"), {}),
    ("Prüfung „Querung blockiert bei Fußgänger-Grün“: Anteil Grünphasen mit stehenden Autos auf Fahrwegen über den Schutzweg", "school_rush",
     lambda r: get(r, "people", "crossing_blocked_at_ped_green", "share_green_phases_blocked"), {"pct": True}),
    ("… davon Fahrzeuge Richtung Südwestarm (südwärts)", "school_rush",
     lambda r: get(r, "people", "crossing_blocked_at_ped_green", "share_green_phases_blocked_by_direction", "southbound"), {"pct": True}),
    ("… Kinder queren zwischen stehenden Autos", "school_rush", lambda r: get(r, "people", "crossing_blocked_at_ped_green", "children_crossing_while_blocked"), {}),
    ("… Fahrzeug-Sekunden in der Kreuzung durch Rückstau SW-Arm", "school_rush", lambda r: get(r, "people", "crossing_blocked_at_ped_green", "box_vehicle_s_from_sw_spillback"), {}),
    ("Stau südwärts reicht bis zum Schutzweg Südwest: Anfang an Einfädelung und Haltestelle / hinter der Biberhaufenweg-Kreuzung (s)", "school_rush",
     lambda r: " / ".join(fmt(get(r, "people", "sw_crossing_at_green_onset", "southbound_spillback_s", k))
                          for k in ("merge_or_stop", "beyond_biberhaufenweg_junction")) if r and get(r, "people", "sw_crossing_at_green_onset") else None, {"raw": True}),
    ("Grünphasen Südwest, die mit stehenden Fahrzeugen auf dem Schutzweg beginnen", "school_rush",
     lambda r: get(r, "people", "sw_crossing_at_green_onset", "at_onset", "share_greens_with_vehicles_standing"), {"pct": True}),
    ("… Ursache: Rückstau südwärts / Nachfahren in die Kreuzung / Fahrzeuge nordwärts in der Kreuzung", "school_rush",
     lambda r: onset_causes(r), {"raw": True}),
    ("Grünphasen Südwest, die mit Bus oder Lkw auf dem Rechtsabbieger-Bypass beginnen (Signal verdeckt)", "school_rush",
     lambda r: get(r, "people", "sw_crossing_at_green_onset", "sight_blocked", "share_greens_bus_or_truck_on_slip_lane"), {"pct": True}),
    ("… Sekunden, bis die Sicht frei ist (Mittel)", "school_rush",
     lambda r: get(r, "people", "sw_crossing_at_green_onset", "sight_blocked", "seconds_until_clear_mean"), {"digits": 1}),
    ("Verkehr angehalten am Schutzweg Biberhaufenweg (Polizist bzw. Schulampel), je 15 min", "school_rush", lambda r: get(r, "people", "police_officer_stops", "per_15_min") or 0, {"digits": 1}),
    ("Wartezeit Kinder Schutzweg Biberhaufenweg (s)", "school_rush", lambda r: get(r, "people", "child_wait_mean_s", ":police_zebra_c0"), {}),
    ("Abbieger warten an den Zebras Benjowskigasse / Asperner Heldenplatz West (Fahrzeug-Sekunden)", "school_rush",
     lambda r: " / ".join(fmt(m(v)) for k, v in sorted((get(r, "people", "turner_wait_at_zebra_veh_s") or {}).items())) if r else None, {"raw": True}),
    ("Fahrzeuge stehen in der Kreuzung (Fahrzeug-Sekunden), Schulweg", "school_rush", lambda r: get(r, "people", "box_blocking_veh_s"), {}),
    ("… davon während Menschen queren (Fahrzeug-Sekunden)", "school_rush", lambda r: get(r, "people", "box_blocking_with_people_veh_s"), {}),
    ("v85 vor der Schule, Schulweg (km/h)", "school_rush", lambda r: get(r, "people", "frontage_speed", "v85"), {}),
    ("Anteil > 30 km/h vor der Schule, Schulweg", "school_rush", lambda r: get(r, "people", "frontage_speed", "above_30"), {"pct": True}),
    ("v85 vor der Schule, Nacht (km/h)", "night", lambda r: get(r, "people", "frontage_speed", "v85"), {}),
    ("Anteil > 30 / > 40 / > 50 km/h, Nacht", "night", None, {}),
    ("v85 NW-Zufahrt (Auslauflinie), Nacht (km/h)", "night", lambda r: get(r, "people", "frontage_speed", "by_direction", "nw_approach", "v85"), {}),
    ("**Ort**", None, None, None),
    ("Asphalt zu Platz und Grün (m²)", "school_rush", lambda r: get(r, "place", "asphalt_to_people_m2"), {}),
    ("Neue Bäume", "school_rush", lambda r: get(r, "place", "new_trees"), {}),
    ("Lärm-Kennwert Schulfront, Abend (dB(A), relativ)", "evening_peak", lambda r: get(r, "place", "noise_proxy_dBA_frontage"), {"digits": 1}),
]


def model_check(concept, scenario, key, total=False, section="model_check", fn=max):
    path = RESULTS / f"{concept}_{scenario}.json"
    if not path.exists():
        return None
    runs = [r.get(section, {}).get(key) for r in json.loads(path.read_text())["per_seed"].values()]
    if section != "model_check":
        runs = [v for v in runs if v is not None]
        return fn(runs) if runs else None
    runs = [v for v in runs if v is not None]
    if not runs:
        return None
    return sum(runs) if total else sum(runs) / len(runs)


def cell(label, scenario, fn, opts, concept):
    for prefix, key, total in (("Fahrzeuge aus dem Stau", "teleports", False), ("Busse aus dem Stau", "bus_teleports", True),
                               ("Fahrzeuge, die länger stehen", "stands_over_limit", False)):
        if label.startswith(prefix):
            return " / ".join(fmt(model_check(concept, sc, key, total), 0 if total or key != "teleports" else 1)
                              for sc in ("school_rush", "evening_peak"))
    for prefix, key, agg in (("Längstes Rot für eine Fahrbeziehung laut", "longest_car_red_s", max),
                            ("Längstes Rot für eine Fahrbeziehung, im Lauf", "longest_car_red_in_run_s", max),
                            ("Autos, die auf einer Zufahrt", "cars_waiting_over_one_cycle",
                             lambda v: sum(v) / len(v))):
        if label.startswith(prefix):
            return " / ".join(fmt(model_check(concept, sc, key, section="signal_design", fn=agg), 0)
                              for sc in ("school_rush", "evening_peak"))
    if label.startswith("Anteil der Volksschulkinder"):
        path = RESULTS / f"{concept}_{scenario}.json"
        choice = json.loads(path.read_text()).get("volksschule_crossing_choice") if path.exists() else None
        return fmt(choice["main_junction_share"], pct=True) if choice else "–"
    if label.startswith("Anteil voll geschützter Kinder bei fester Aufteilung"):
        path = RESULTS / f"{concept}_school_rush.json"
        choice = json.loads(path.read_text()).get("volksschule_crossing_choice") if path.exists() else None
        fixed = (choice or {}).get("at_first_run_share")
        if fixed is None and choice and "first_run_share" not in choice:  # no route-choice rerun: the run is at the split
            fixed = {"share_children_fully_protected": get(load(concept, "school_rush"), "people", "children",
                                                         "share_children_fully_protected")}
        return fmt(m(fixed["share_children_fully_protected"]), pct=True) if fixed else "–"
    if label.startswith("Unfertige"):
        a, b = load(concept, "school_rush"), load(concept, "evening_peak")
        return f"{fmt(get(a, 'traffic', 'unfinished'))} / {fmt(get(b, 'traffic', 'unfinished'))}"
    if label.startswith("Anteil > 30 / > 40"):
        r = load(concept, "night")
        return " / ".join(fmt(get(r, "people", "frontage_speed", k), pct=True) for k in ("above_30", "above_40", "above_50"))
    r = load(concept, scenario)
    return fmt(fn(r) if r else None, **opts)


def table(concepts, titles=None):
    titles = titles or concepts
    lines = ["| Kriterium | " + " | ".join(titles) + " |", "|---|" + "---|" * len(concepts)]
    for label, scenario, fn, opts in ROWS:
        if fn is None and scenario is None:
            lines.append(f"| {label} |" + " |" * len(concepts))
            continue
        lines.append(f"| {label} | " + " | ".join(cell(label, scenario, fn, opts, c) for c in concepts) + " |")
    return "\n".join(lines)


if __name__ == "__main__":
    print(table(sys.argv[1:] or ["today"]))
