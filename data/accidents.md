# Accident data for the junction and its surroundings

Prepared 2026-12-11. Source keys [S..] refer to `data/sources.md`.

**Bottom line:** the crash of 5 Dec 2026 is a well-documented single event; at junction level, the official data show a steady background of roughly **1–2 injury accidents per year within 100 m** of the signals (23 in 13 years, 2013–2025), mostly cars, and not one involving a school child that can be identified. The official open data carry **no severity, no cause, no speed, no hour** for the points, and do not yet include 2026. Property-damage-only crashes (like the one at the school wall if nobody had been injured) are not in the statistics at all.

## 1. The crash on 5 Dec 2026 (news and police)

| Fact | Detail | Source |
|---|---|---|
| When | Saturday 5 Dec 2026, about 00:45 | S6, S7, S9 |
| Where | Asperner Heldenplatz, 1220 Wien (Donaustadt) | S6 |
| Direction | Driver came from Erzherzog-Karl-Straße onto Asperner Heldenplatz towards Siegesplatz | S6, S9 |
| Sequence | Lost control → hit a pedestrian-signal mast → drove over several flower beds → hit a tree → hit the outer wall of the Volksschule (Aspern) | S6, S9 |
| Damage | Wall broken through, two windows and the inner area behind it substantially damaged | S6, S9 |
| People | Driver (19) unhurt; passenger (18) seriously injured, first aid by Berufsrettung Wien, taken to hospital | S6, S9 |
| Cause | "Ursache ungeklärt" per police; "dem Vernehmen nach deutlich zu schnell" (reported hearsay, not an official finding) | S6, S7 |
| Time of day | Night, no school children present — a very different situation from a school-time crash | S6 |

Sources differ in details (vehicle make "Audi" in one report; "Volksschule" vs. "Schule") [S8, S7]. Raw copies: `data/raw/orf_3382501.*`, `polizeinews.*`, `bezirksblatt.*`, `5min.*`. Press-release original: Landespolizeidirektion Wien (not retrieved). Alcohol or drug test results, speed measurement or an expert opinion were **not** published in the reports found.

Why it matters for the proposal: the car's path is the straight B3 line (50 km/h) along the school's north façade; there was no barrier between carriageway and wall other than a signal mast, flower beds and a tree. At 00:45 on a night with little traffic, a long straight approach invites speed (see `traffic.md`: about 90 vehicles/h per direction on the main road at that hour is estimated).

## 2. Official statistics: Statistik Austria

Statistik Austria publishes all road accidents **with personal injury** (Straßenverkehrsunfälle mit Personenschaden, police reports). Property-damage-only accidents are not included [S10].

### 2.1 District level (Donaustadt, 2025) [S10, table section p. 119]

| Area | Accidents with injury | Casualties | Killed | Seriously injured | Slightly injured |
|---|---|---|---|---|---|
| Donaustadt (922), 2025 | 601 | 738 | 1 | 67 | 670 |
| Wien total, 2025 | 5,576 | 6,881 | 15 | 632 | 6,234 |

Nationwide in 2025, more than 3,500 children were injured and 8 died in road accidents, the highest number of casualty children in 18 years; many as car passengers (31%), cyclists (22%) or e-scooter riders (18%) [S10]. Vienna had the lowest fatality rate per million inhabitants (7) [S10].

### 2.2 Junction level: point data (WMS "Straßenverkehrsunfälle mit Personenschaden ab 2013")

Statistik Austria's open dataset is available only as a WMS (Web Map Service) with per-year point layers `unfall_koord_2013 … unfall_koord_2025`; the WFS service (which would allow a bulk download) is disabled (response "Service WFS is disabled") [S11]. A feature-info query returns at most 10 features per request, so the points were collected with a grid of small queries within 300 m of 48.2177 N, 16.4835 E (script logic: overlapping discs of 60 m radius, subdivided when 10 features were returned; results de-duplicated by attributes and coordinates).

Files:
- `data/accidents_300m.csv` — 161 unique accidents (2013–2025) within 300 m, columns: year, month, periode, weekday (0 = Sunday … 6 = Saturday), lon, lat (WGS84, rounded to 4 decimals ≈ 7–11 m), distance from the junction, and flags for participants (pkw, bicycle, pedestrian, motorcycle, other).
- `data/raw/statistik-unfaelle-300m-2013-2025.json` — all returned records before de-duplication (contains repeats; keep only as raw evidence).
- `data/raw/stat-wms-capabilities.xml` — WMS capabilities (field list).

Summary (counts are **minimum values**: the 10-feature cap and the de-duplication may merge rare identical records or miss some):

| Radius from signal centre | Accidents with injury 2013–2025 |
|---|---|
| ≤ 50 m | 11 |
| ≤ 100 m | 23 (≈ 1.8 per year; per year: 2014: 2, 2015: 2, 2016: 3, 2017: 2, 2018: 2, 2019: 2, 2020: 2, 2021: 1, 2022: 1, 2023: 2, 2025: 4; none in 2013 and 2024) |
| ≤ 150 m | 56 |
| ≤ 200 m | 67 |
| ≤ 300 m | 161 (about 12 per year) |

Within 100 m: a car was involved in 20 of 23 accidents, a motorcycle in 4, a bicycle in 2, a pedestrian in 1 (participant flags overlap). Within 300 m, 28 accidents involved a pedestrian, 18 a bicycle and 23 a motorcycle. Pedestrian/bicycle accidents within 150 m: 2014 (bike), 2015 (3 bike), 2017 (ped), 2018 (ped, bike), 2019 (ped), 2024 (2 ped, 1 bike).

Interpretation limits — be honest about these in the proposal:
1. **No severity per point** in this layer (the layer holds year, month, weekday, a time-band code `periode`, participant types). I did not interpret the `periode` code because its meaning is not documented in the capabilities text (the description mentions an `stunde` field that the query did not return).
2. **Location accuracy** about 10 m, so "in front of the school" and "at the signals" cannot be told apart; points ≤ 50 m belong to the junction or its immediate approaches.
3. **Underreporting**: only police-recorded accidents with injury. A crash like 5 Dec (property damage plus one seriously injured passenger) is included once the 2026 year is released; the layer ends at 2025.
4. The number of accidents says little about risk to children: no school-time or school-route-specific fields exist.
5. **Unfallhäufungsstellen:** Vienna's accident-black-spot lists exist (e.g. DORIS interMAP "Unfallhäufungen", https://www.doris.at/themen/verkehr/unfall.aspx, from the search results) but were not retrievable in a machine-readable form here; whether this junction is a designated Unfallhäufungsstelle is **unknown**. Ask MA 46 / Landespolizeidirektion.

## 3. Other sources checked

- **KFV (Kuratorium für Verkehrssicherheit)**: publishes national and Land-level figures and school-route material; no junction-level data found. Not retrieved in detail.
- **Austrian Unfallatlas / interactive accident map** (Statistik Austria STATatlas): visual map of the same data (since 2013, street-level) [S11]; same limitations.
- **Schulwegplan** for VS Aspern: the City of Vienna and AUVA publish plans per school [S27]; a 2021 district motion refers to the official Schulwegplan route through Eisenhutgasse / Asperner Heldenplatz / Aspernstraße [S20]. A 2025 party document lists Donaustadt schools lacking a plan [S29] (not checked whether VS Aspern is among them).
- **Noise/complaint history** (not accidents, but evidence of long-known risk): district motions 2020–2023 [S20] listed in `ownership.md`.

## 4. Open gaps (site visit or enquiry)

1. Police accident protocol of 5 Dec 2026 (speed, alcohol, vehicle) — only via an information request or later media.
2. Severity and participants of the 23 injury accidents near the signals — request an extract from Statistik Austria (individual-record extract) or MA 46/LPD for the junction.
3. Near-misses and everyday behaviour (red-light running, speeding, drop-off stopping) — only observation (`observation-protocol.md`).
4. Whether the pedestrian-signal mast hit on 5 Dec has been replaced and whether the wall has barriers.
