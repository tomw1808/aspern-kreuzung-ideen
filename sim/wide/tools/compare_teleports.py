"""List both runs' teleport events. Matching by vehicle and occurrence is descriptive only."""
from collections import Counter
import csv
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

from teleports import EVENT


def events(run):
    types = {v.get("id"): v.get("vType") for v in ET.parse(run / "tripinfo.xml").iter("tripinfo")}
    occurrences = Counter()
    result = {}
    for line in (run / "sumo.warnings.log").read_text().splitlines():
        match = EVENT.search(line)
        if match:
            vid, cause, lane, t = match.groups()
            occurrences[vid] += 1
            result[vid, occurrences[vid]] = (vid, types[vid], lane.rsplit("_", 1)[0], lane, t, cause)
    assert len(result) == int(ET.parse(run / "stats.xml").find("teleports").get("total"))
    return result


if __name__ == "__main__":
    before, after = [events(Path(arg)) for arg in sys.argv[1:]]
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["run", "also_in_other_run", "vehicle", "vType", "edge", "lane", "time_s", "reason"])
    for label, rows, other in [("before", before, after), ("after", after, before)]:
        for key, row in rows.items():
            writer.writerow([label, key in other, *row])
