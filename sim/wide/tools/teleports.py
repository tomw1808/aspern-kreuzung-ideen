"""Write per-run teleport counts and bus incidents. Missing logs never imply zero."""
import csv
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

WIDE = Path(__file__).resolve().parents[1]
EVENT = re.compile(r"Teleporting vehicle '([^']+)'; (.*?), lane='([^']+)', time=([0-9.]+)\.$")


def rows(directory):
    for stats in sorted(directory.glob("*/*/seed*/stats.xml")):
        run = stats.parent
        warnings = run / "sumo.warnings.log"
        total = int(ET.parse(stats).find("teleports").get("total"))
        events = [m.groups() for line in warnings.read_text().splitlines()
                  if (m := EVENT.search(line))] if warnings.exists() else []
        buses = {v.get("id") for v in ET.parse(run.parent / "fixed.rou.xml").iter("vehicle")
                 if v.get("type") in ("bus", "bus18")}
        hits = [e for e in events if e[0] in buses]
        complete = len(events) == total
        yield [*run.relative_to(directory).parts, total, len(hits) if complete else "",
               "failed" if hits else "ok" if complete else "incomplete",
               " | ".join(" ".join(e) for e in hits)]


if __name__ == "__main__":
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["concept", "window", "seed", "all_teleports", "bus_teleports", "bus_check", "events"])
    writer.writerows(rows(Path(sys.argv[1]) if len(sys.argv) > 1 else WIDE / "build"))
