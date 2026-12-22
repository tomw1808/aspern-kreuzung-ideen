"""The police officer at the Biberhaufenweg zebra, built from counted values (site count, 17 Dec 2026).

A concept's "officer" block holds the count and how the officer works:

  stops_per_5_min    {"07:35": 4, "07:40": 5, ...}  stops that start in these five minutes
  stop_s             mean length of a stop, hand up to hand down, seconds
  children_per_stop  mean number of children who cross per stop
  mode               "clock": the counted stops, evenly spread within each five minutes
                     "on_demand": the officer stops traffic only when somebody waits (OfficerOnDemand in
                     traci_run.py); stop_s is then not an input but a check on the result

While a counted value is missing (null), the concept does not run. Children outside the counted time keep the
model's own assumption (pedestrian_demand_ASSUMED)."""

TLS = "police_zebra"
AMBER_S = 3
MIN_RELEASE_S = 5


def sec(clock):
    h, m = clock.split(":")
    return int(h) * 3600 + int(m) * 60


def bins(officer):
    """[(start, end, stops)] of the counted five-minute intervals, seconds of the day, without gaps."""
    out = [(sec(c), sec(c) + 300, n) for c, n in sorted(officer["stops_per_5_min"].items())]
    if any(a[1] != b[0] for a, b in zip(out, out[1:])):
        raise SystemExit("officer.stops_per_5_min: the five-minute intervals must follow each other without gaps")
    return out


def missing(officer):
    values = {f"stops_per_5_min {c}": n for c, n in officer.get("stops_per_5_min", {}).items()}
    values.update({k: officer.get(k) for k in ("stop_s", "children_per_stop")})
    return [k for k, v in values.items() if v is None]


def stop_starts(officer):
    """Start of every stop, whole seconds of the day."""
    starts = []
    for a, b, n in bins(officer):
        starts += [a + round((k + 0.5) * (b - a) / n) for k in range(n)]
    return starts


def programme(officer, begin, after_s=7200):
    """Phases from the scenario start (`begin`, seconds of the day). V = cars, P = people; before and after the
    officer's time it is a plain zebra (cars give way)."""
    first, last = bins(officer)[0][0], bins(officer)[-1][1]
    zebra = {"g": ["V"], "G": ["P"]}
    if officer["mode"] == "on_demand":  # phases 1-4 are switched by OfficerOnDemand, durations are placeholders
        return [{"dur": first - begin, **zebra}, {"dur": last - first, "G": ["V"]},
                {"dur": AMBER_S, "y": ["V"]}, {"dur": 10, "G": ["P"]}, {"dur": 5},
                {"dur": after_s, **zebra}]
    stop_s, starts = round(officer["stop_s"]), stop_starts(officer)
    phases, t = [{"dur": first - begin, **zebra}], first
    for s in starts:
        release = s - AMBER_S - t
        if release < MIN_RELEASE_S:
            raise SystemExit(f"officer: only {release} s for cars before the stop at {s // 3600:02d}:{s % 3600 // 60:02d}:"
                             f"{s % 60:02d}; check stops_per_5_min and stop_s")
        phases += [{"dur": release, "G": ["V"]}, {"dur": AMBER_S, "y": ["V"]}, {"dur": stop_s, "G": ["P"]}]
        t = s + stop_s
    if t < last:
        phases.append({"dur": last - t, "G": ["V"]})
    return phases + [{"dur": after_s, **zebra}]


def controller(officer, begin):
    """Settings of OfficerOnDemand (traci_run.py), or None."""
    if not officer or officer["mode"] != "on_demand":
        return None
    return {"tls": TLS, "crossing": f":{TLS}_c0", "walking_areas": [f":{TLS}_w0", f":{TLS}_w1"],
            "end": bins(officer)[-1][1] - begin, "amber_s": AMBER_S,
            **{k: officer[f"{k}_ASSUMED"] for k in ("react_s", "release_min_s", "stop_max_s")}}


def prepare(spec, begin, scenario="school_rush"):
    """The concept with the officer's programme and the counted children; unchanged without an officer block."""
    officer = spec.get("officer")
    if not officer:
        return spec
    gaps = missing(officer)
    if gaps:
        raise SystemExit("officer: not counted yet: " + ", ".join(gaps))
    if officer["mode"] not in ("clock", "on_demand"):
        raise SystemExit(f"officer.mode: {officer['mode']}")
    if any(n != int(n) or n < 0 for *_, n in bins(officer)) or not any(n for *_, n in bins(officer)):
        raise SystemExit("officer.stops_per_5_min: whole numbers, at least one stop")
    plan = spec["signals"][TLS]
    programs = {**plan["programs"], scenario: programme(officer, begin)}
    return {**spec, "signals": {**spec["signals"], TLS: {**plan, "programs": programs}},
            "_police_children": [(a, b, round(n * officer["children_per_stop"])) for a, b, n in bins(officer)]}
