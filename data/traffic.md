# Traffic, school and legal facts for the junction

Prepared 2026-12-11. Source keys [S..] refer to `data/sources.md`.
**No count exists for the junction itself.** Everything in `data/flows.csv` is an estimate built from the nearest permanent count station on the same road (B3) plus stated assumptions. The site visit (`observation-protocol.md`) is meant to replace the estimates with counts.

## 1. Count data (Stadt Wien open data, MA 46)

- Dataset "Verkehrszählstellen Zählwerte Wien" (monthly DTV values per station, 2016–2025, CSV) and "Verkehrszählstellen Standorte Wien" (WFS/GML) on data.wien.gv.at / data.gv.at, licence **CC BY 4.0** (Datenquelle: Stadt Wien – data.wien.gv.at) [S12, S13]. Downloaded 2026-12-11 (`data/raw/wien-zaehlwerte.csv`, `data/raw/wien-dauerzaehl-standorte.json`).
- DTV = average daily traffic. Columns in the CSV: DTVMS (Mon–Sun), DTVMF (Mon–Fri), DTVMO (Mon–Thu), DTVDD (Tue–Thu), DTVFR (Fri), DTVSA (Sat), DTVSF (Sun/holiday), TVMAX (maximum day) [S12].
- **Nearest stations to the junction** (distance from 48.2177 N, 16.4835 E) [S13]:

| Station | Road | Location | Distance | Device |
|---|---|---|---|---|
| **1215 Erzherzog-Karl-Straße III** | B3 | in Erzherzog-Karl-Straße about 10 m after Salbeigasse (direction Genochplatz) / at the end of the bus stop after Hartlebengasse (direction Siegesplatz) | ≈ 1.6 km NW | MIV loop sensor |
| 1196 Erzherzog-Karl-Straße | B3 | 40 m after Polgarstraße | ≈ 2.9 km | MIV loop sensor |
| 4003 Langobardenstraße | – | at SMZ-Ost | ≈ 1.3 km | bicycle counter |
| 1212 Donaustadtstraße II; 1603 Hirschstettner Straße; 1197 Breitenleer Straße | – | further away | 3–4 km | – |

- **Station 1215, 2025** (all vehicles, both directions; `data/traffic_counts_stations_1215_1196.csv`): the Mon–Fri DTV averages **26,900 Kfz/day** (monthly values 24,700–29,200); direction "Siegesplatz" (towards the junction) about 13,300–15,000, direction "Genochplatz" about 11,400–13,000; DTV Sat about 24,200–26,800, Sun/holiday about 20,200–23,100; the separate "LkwÄ" series (heavy-vehicle equivalents as published) averages about 1,560 per day Mon–Fri in 2025, i.e. roughly 6% of the Kfz figure [S12]. The yearly mean has been very stable: 2016: 27,200; 2019: 28,000; 2020: 26,200; 2023: 27,800; 2025: 26,900.
- Station 1196 (further out): 2025 mean 24,300 Kfz/day, down from 26,700 in 2016 [S12].
- **Not available** in the open data: hourly profiles, speeds, turning movements, counts on the Siegesplatz east arm or the Biberhaufenweg arm. MA 46 itself holds more (annual monitoring and junction counts for studies) — ask them [S15]. The federal automatic count (ASFINAG-type) covers motorways, not this road.

## 2. Estimated flows for the SUMO model (`data/flows.csv`)

Columns: approach, direction (relative to the signal centre), period, vehicles per hour (all motor vehicles incl. buses and some trucks), source/reasoning. Periods: **school_rush** 07:30–08:30 Mon–Fri in school term; **evening_peak** 16:30–17:30 Mon–Fri; **night** 00:00–01:00 (the hour of the crash).

Method:
1. Take the **2025 Mon–Fri DTV of station 1215 (26,900 ≈ 27,000)** as the volume of the NW approach (B3: Erzherzog-Karl-Straße / Aspernstraße). Same road, no big junction in between that I could verify; assumption.
2. **East arm (Siegesplatz / Groß-Enzersdorfer Straße): 15,500/day**, **SW arm (Asperner Heldenplatz / Biberhaufenweg): 10,500/day**, **minor streets: 1,500/day**; chosen so that flows balance (27,000 ≈ 15,500 + 10,500 + ~1,000). **These splits are guesses**: no count east or south-west. They are the biggest uncertainty and should be adjusted when real counts exist.
3. Hourly share of the Mon–Fri DTV: **7.0% (school rush), 8.5% (evening peak), 0.7% (night hour)**. These are common urban rules of thumb, not measured here.
4. Direction split: B3 arms **school rush 43% towards the junction / 57% away** (tide towards Kagran/city), **evening 55% / 45%**, **night 50/50**; SW and minor 50/50. Station 1215's direction data show the "Siegesplatz" direction is the heavier one over the day (about 55%), so a tide in the morning is an assumption. **Correction 2026-12-11:** "towards / away" must follow the tide towards the city on each arm: on the NW arm the city direction is *away* from the junction, on Siegesplatz it is *towards* it. The east-arm rows of `flows.csv` had the split mirrored and are fixed (morning: 620 towards / 470 away; evening: 590 / 720). Thomas confirms much more traffic into the city in the morning, much of it turning from Siegesplatz into the SW arm; SW morning split set to 40/60 (assumption). **Second correction 2026-12-11 (Thomas, images 27/28):** the morning tide is much stronger than 57/43. Traffic comes from the east (Siegesplatz westbound), hardly from the north-west towards Siegesplatz. The school-rush split on both B3 arms is now 70 % city-bound / 30 % (NW: 570 towards / 1,320 away; Siegesplatz: 760 towards / 330 away), with 60/40 and 80/20 as sensitivities. To be counted on site.
5. Resulting totals e.g. B3 NW: about 1,890 vehicles/h in the school rush, 2,290 in the evening peak, 180 at night.

Use `data/flows.csv` as the baseline demand and treat ±25% as the plausible range until counted. Heavy vehicles: about 6% (station 1215, LkwÄ series; definition as published by MA 46, not checked). Buses are included in these totals (see 3).

## 3. Public transport (Wiener Linien)

- Bus stop "Asperner Heldenplatz" with two platforms 60–70 m SW of the signals [S1]. Routes found in OSM at the stops: 92A, 93A, 97A, 98A, N20, N91 [S1]. A search of Wiener Linien's accessible line pages shows 92A listing "Asperner Heldenplatz"; 97A and 98A were not found listing it, so the OSM relations need checking [S29].
- **Headways were not retrieved** (the Wiener Linien timetable pages are available per line at https://www.wienerlinien.at/ and the real-time/static GTFS data at https://www.wienerlinien.at/open-data [S29]). For the model assume, as an **estimate**, about 8–12 bus movements per hour through the junction in the peaks (several lines at 10–20 min intervals), fewer at night (N20 and the on-demand N91 only). Replace with timetable values (to be taken from the Wiener Linien timetable, which is a 15-minute job).
- Buses stop at the SW arm south of the signals, so they cross the junction but do not dwell at it.

## 4. School facts (Volksschule Aspern) [S26]

| Item | Value | Status |
|---|---|---|
| Address | Asperner Heldenplatz 3, 1220 Wien; school code 922011 | sourced |
| Type | Half-day primary school (Halbtagsvolksschule) | sourced |
| Classes | 14 primary classes + 1 preschool class | sourced |
| Pupil numbers | not published; **estimate 300–350** (about 21–23 per class) | estimate |
| School hours | not found on the pages read; Viennese primary schools typically start at 08:00 (**to verify**); lessons end between about 11:00 and 13:00 depending on year | to verify |
| Early supervision | from 07:15 for working parents | sourced |
| After school | children go to nearby Horte | sourced |
| Child ages | 6–10 | – |
| Heritage | school building is listed (Denkmalschutz, BDA 52927); classrooms of the old building face the street | S1, S20 |
| Contact | direktion.922011@schule.wien.gv.at; 01 4000 563650 | sourced |

Important for the diagnosis: arrival is concentrated at 07:30–08:00 and departure in a window between about 11:00 and 13:00 (to be confirmed) — i.e. the **evening peak does not coincide with school traffic**, but the morning peak (07:30–08:30) does. The crash happened when no school traffic was present.

## 5. Legal hooks

- **§ 76d StVO – Schulstraße** (in force since 1 Oct 2022) [S21]: road sections or areas in the immediate vicinity of school buildings can be declared school streets by ordinance, with regard to school days and start/end times; vehicle traffic prohibited except bicycles, emergency transport, school transport, road services, waste collection, police and fire brigade on duty, public transport, tow/breakdown services and residents (Anrainer) for access; walking on the carriageway allowed; permitted vehicles only at walking speed; signs per § 53 Abs. 1 Z 26a and 29; authorised persons may place mechanical barriers. Vienna has so far regulated school streets under § 43 Abs. 1b StVO (individual permits on application); the Volksanwaltschaft found this to be maladministration in March 2025 [S22].
- **35. StVO-Novelle (BGBl. I Nr. 52/2024, published 30 April 2024, in force 1 July 2024)** [S25]: eases the procedure for authorities and adds a basis for speed checks. The accompanying government plan reported in January 2024 was that **Tempo 30 near schools, kindergartens, leisure facilities, playgrounds, hospitals and care homes** would be possible without the previous extensive expert opinions where suitable to improve safety of pedestrians and cyclists [S24]. In the parliamentary debate the "proof of necessity" was said to fall away entirely in such protected areas [S25 search result, S24]. **Check the final article in RIS before quoting a paragraph number** — I did not find the paragraph in the sources read.
- **36. StVO-Novelle (BGBl. I Nr. 17/2026, published 23 April 2026, partly in force 1 May 2026 and 1 Oct 2026)** [S23]: legal basis for "Zonenzufahrtsmanagement" — automated access control in defined areas, with data-protection rules; E-mopeds become motor vehicles. This may become a tool to enforce a school street or access restriction without barriers; its suitability for a Schulstraße is **not verified**.
- The Vienna municipal side: a Verordnung by the traffic authority (MA 46) is needed in all cases (see `ownership.md`).

## 6. What would improve the numbers most

1. 15-minute counts on site (3 arms, both directions, cars/buses/trucks/bikes/pedestrians) in the school rush and a normal late afternoon, plus a few night-time speed observations or a request for MA 46's own speed measurements.
2. School start/end times and pupil numbers from the school head.
3. Wiener Linien headways (timetable).
4. MA 46 junction count / signal programme (cycle time) for this junction.
