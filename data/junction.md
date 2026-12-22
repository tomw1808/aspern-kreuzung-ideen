# Junction description: Siegesplatz / Asperner Heldenplatz / Aspernstraße (B3), 1220 Wien

Prepared 2026-12-11. Source keys like [S4] refer to `data/sources.md`.
Everything below comes from OpenStreetMap (OSM) and public documents. It has **not** been checked on site. Items marked **(verify on site)** are what the visit must confirm.

## 1. Which junction, which school, which church

- "The primary school" = **Volksschule Aspern (school code 922011), Asperner Heldenplatz 3, 1220 Wien** [S26, S1]. It is a half-day primary school with 14 classes and one preschool class; early supervision from 07:15 [S26]. It is the school directly next to the parish church. Other schools nearby (Volkshochschule Donaustadt, Löwenschule Aspern, Volksschule Oberdorfstraße Expositur, Modulare Mittelstufe) are 300–500 m west and were not considered [S1].
- The church = **Pfarre Aspern (St. Martin, Roman Catholic parish church), Asperner Heldenplatz 9** [S1]. A chapel "Aspern Essling 1809" (museum, Apr–Oct Sun 10–12) is at the same address [S1]. OSM and the 2023 district motion note kindergarten groups in the church premises [S1, S20].
- The junction = the signalised B3 junction directly between them: **Siegesplatz (B3, east) / Asperner Heldenplatz and Aspernstraße (B3, north-west) / Asperner Heldenplatz (secondary road towards Biberhaufenweg, south-west)**.
- **Centre point of the signal group: 48.21773 N, 16.48370 E** (OSM signal nodes; WGS84) [S1]. School building centroid 48.21739 N, 16.48399 E (about 45 m south, 21 m east of the signal group). Church centroid 48.21804 N, 16.48301 E (about 27 m north, 51 m west). Metres are local approximations.
- Street name note: the whole space is called "Asperner Heldenplatz"; the B3 itself carries the names Erzherzog-Karl-Straße → Aspernstraße / Asperner Heldenplatz → Siegesplatz → Groß-Enzersdorfer Straße [S1].

## 2. The 5 December 2026 crash (context)

At about 00:45 on Saturday 5 Dec 2026, a 19-year-old driver coming **from Erzherzog-Karl-Straße onto Asperner Heldenplatz towards Siegesplatz** lost control, hit a pedestrian-signal mast, drove over flower beds, hit a tree and then broke through the school's outer wall; 18-year-old front passenger seriously injured; police report (via media) says the car was "deutlich zu schnell" [S6, S7, S9]. Details are in `accidents.md`. The path of the car is the straight B3 line along the north side of the school.

## 3. Layout (from OSM, extract of 2026-12-11)

Not to scale; north is up. Distances approximate.

```
                    Aspernstraße (B3, 4-5 lanes, 50)  ── from Kagran / Erzherzog-Karl-Straße (B3, one-way pair, 2-3 lanes, 50)
                         \
        [Church, Hh. 9]   \  pedestrian square N of signals
   church-side service     \
   road (4.5 m, no speed    (signals: 4-5 pedestrian crossings, bike crossings)  ──── Siegesplatz (B3, 4-5 lanes, 50) ──► Groß-Enzersdorf
   limit tagged)            /                                                          
                           /   [School, Hh. 3: building directly S of the B3 lanes]
        Asperner Heldenplatz (secondary, 40 km/h, 4 lanes then 2) ── Biberhaufenweg (secondary, 40)  ── SW
```

Streets meeting at / within 150 m of the signals [S1]:

| Street | OSM class | Posted limit (OSM `maxspeed`) | Lanes (OSM) | Notes |
|---|---|---|---|---|
| Aspernstraße / Asperner Heldenplatz NW arm (B3) | primary, ref B3 | 50 | 3–5 (2 + 3, left turn lanes) | Continues as one-way Erzherzog-Karl-Straße (B3, 2–3 lanes, 50) towards Kagran |
| Siegesplatz (B3) east arm | primary, ref B3 | 50 | 4–5 (e.g. left\|left\|right forward, through\|slight-right backward); one `lanes:psv:forward` (bus lane) tagged on one segment | The arm in front of the school's north façade; turns into Groß-Enzersdorfer Straße |
| Asperner Heldenplatz SW arm / Biberhaufenweg | secondary | 40 | 4 (2+2) near the junction, island pair with 1+2 lanes one-way | Biberhaufenweg is a district main road (Hauptstraße-type, secondary); rebuilt 2024 at the Benjowskigasse junction [S28] |
| Benjowskigasse | residential | 30 (AT:zone:30) | – | Part of local cycle network (lcn); parking right side, parallel |
| Eisenhutgasse | residential, one-way | 30 (zone 30) | – | Bicycles may go both ways (`oneway:bicycle=no`); part of regional cycle network (rcn) |
| Asperner Heldenplatz (church-side service road) | residential, width 4.5 m | not tagged | – | Between church and school area; and a short 30 km/h tertiary one-way section to the west |

Limits are OSM tags; **verify the actual signs on site**. Note the mix: 50 km/h on the B3 arms right at the school, 40 km/h on the secondary arm, 30 km/h zones behind.

## 4. Signals and crossings

- The junction is **signalised** (OSM: `highway=traffic_signals` nodes at 48.21773/16.48370, 48.21805/16.48361, 48.21785/16.48392, 48.21772/16.48372) [S1].
- **Signalised pedestrian crossings** (OSM `crossing=traffic_signals`) at: 48.21800/16.48365 and 48.21795/16.48368 (button, sound and vibration signals), 48.21786/16.48389 (vibration), 48.21787/16.48380 (bicycle crossing), 48.21777/16.48372 and 48.21784/16.48357. In total about 6 crossing nodes (some are cycle crossings). They cross the B3 north of the school and the Biberhaufenweg arm. **Which crossing children use from the church/Eisenhutgasse side to the school door is for the site visit to establish.**
- Tactile paving is tagged "no" on the signal crossings (OSM) **(verify on site)**.
- **Zebra crossings** (uncontrolled, marked) on the southern Asperner Heldenplatz arm at 48.21686/16.48304, 48.21679/16.48315 and 48.21679/16.48331, one with a refuge island; two cycle crossings on a raised table (`traffic_calming=table`), 48.2169 N area [S1]. These are 100–130 m south of the signals at the bus stops.
- **Unmarked crossings** at 48.21743/16.48205 (church-side path) and 48.21882/16.48304 (north) [S1].
- Local residents and the district have asked several times about the signal phases: green phase for pedestrians too short (NEOS motion 6 Dec 2023), school-route danger at Eisenhutgasse/Aspernstraße (NEOS motion 9 Jun 2021), traffic noise for classrooms facing the street (Grüne 4 Jun 2020), review of the junction in front of the school (FPÖ resolution 16 Sep 2020) [S20]. No documented outcome was found.
- **Signal cycle times, pedestrian green durations, detector (push-button) use and whether signals run at night are not published.** To be timed on site (see `observation-protocol.md`).

## 5. School and church entrances

- OSM maps the school as one building polygon (heritage-listed, BDA ref 52927) at Asperner Heldenplatz 3 [S1]. **No entrance nodes are mapped for the school** — entrances, gates and the pick-up/drop-off spot must be recorded on site.
- Church: entrance node `entrance=main` at 48.21824/16.48286 with a gate at 48.21822/16.48290; bicycle stands (6) of the parish at 48.21785/16.48303 [S1].
- School-yard side: the school's north façade is the one hit on 5 Dec 2026; classrooms of the old building face the street [S20].

## 6. Public transport (Wiener Linien) [S1, S26]

- Bus stop **"Asperner Heldenplatz"**, two platforms about 60–70 m south-west of the signals: platform ref 5702 at 48.21717/16.48320 (wheelchair accessible, shelter) and ref 8590 at 48.21660/16.48317 (shelter). OSM stop-position nodes at 48.21700/16.48324 and 48.21662/16.48309.
- Bus routes found in OSM relations at/near these stops: **92A** (Kaisermühlen-VIC ⇄ Aspern, Zachgasse), **93A** (Kagran ⇄ Aspernstraße; Naufahrtbrücke ⇄ Aspernstraße), **97A** (Breitenlee Schule ⇄ Aspernstraße), **98A** (Eßling ⇄ Aspernstraße), night bus **N20** (Eßling ⇄ Kagran/Strebersdorf), on-demand night bus **N91** (Donaustadtbrücke ⇄ Siegesplatz, Wiener Lokalbahnen). **The exact set of lines serving this stop and their headways need checking with the Wiener Linien timetable** — a web search found 92A listing "Asperner Heldenplatz" but not 97A/98A [S29]. See `traffic.md`.
- U2 Aspernstraße station lies about 815–870 m north-west of the main junction in a straight line (its mapped entrances, e.g. OSM nodes 4076406208 and 4076416390, in `sim/wide/osm/wide.osm.gz`; corrected 18 Dec 2026, earlier 300–400 m). Nobody walks from there to the schools (Thomas, 18 Dec 2026); pupils change to tram 25, which calls at U2 Donauspital and Hardeggasse, or to the 26A, 93A or 98A (Wiener Linien GTFS of 14 Dec 2026). A proposed tram extension (line 25) is mapped as `railway=proposed` in OSM, no date [S1].

## 7. Parking, cycling, other

- Parking: Benjowskigasse has parallel parking on the right side (OSM); no parking data for the B3 arms. **Count kerbside parking and drop-off stopping on site.**
- Cycling: OSM shows cycle tracks on Asperner Heldenplatz (`cycleway:left/right=track`) on the secondary arms, a signalised cycle crossing, raised-table cycle crossings in the south, Eisenhutgasse and Benjowskigasse as local/regional cycle routes; the "Hauptradverkehrsnetz Wien – Basisrouten (Priorität 1)" relation (rcn) is in the extract [S1].
- A bollard (foot/bicycle allowed) at 48.21761/16.48317 and gates on the church-side path are mapped [S1].

## 8. Data files

- `data/osm/junction.osm` — OSM API map call (https://api.openstreetmap.org/api/0.6/map), **bbox 16.4780,48.2142,16.4890,48.2214** (min lon, min lat, max lon, max lat), approx. 820 m east–west × 800 m north–south, i.e. ±400 m around the junction; downloaded **2026-12-11**; contains 12,839 nodes, 2,071 ways, 105 relations. Licence ODbL 1.0, © OpenStreetMap contributors [S1]. (Overpass at overpass-api.de refused this client with a permanent ban message; the API call was used instead.)
- `data/aerial/` — nine 256-px tiles (zoom 19, 3 × 3 around 48.2177, 16.4835) of the Stadt Wien orthophoto WMTS layer "lb/farbe", **licence CC BY 4.0, attribution "Datenquelle: Stadt Wien – data.wien.gv.at"** [S4]. Tile naming `wien_lb_farbe_z19_<x>_<y>.jpeg`. They were not stitched (no image library installed); they can be assembled by column x (286148–286150) and row y (181774–181776). The imagery date of this layer is not stated in the tile service.
- Other aerial imagery for viewing (not saved): Stadt Wien Datenviewer / "Orthofoto 2024 Wien" (https://www.wien.gv.at/ma41datenviewer/public/start.aspx), WMTS Capabilities https://mapsneu.wien.gv.at/wmtsneu/1.0.0/WMTSCapabilities.xml, and basemap.at orthophoto (https://basemap.at, licence CC BY 4.0 per the basemap.at terms; not checked in detail by this worker) [S4, S5].
- `data/raw/` — downloaded originals (HTML, PDF, JSON, CSV) behind the claims in these documents.

## 9. What only the site visit can answer

1. Which crossings the children actually use, and where parents stop to drop off.
2. Actual speed signs, lane markings, kerb heights, guard rails (Geländer) and whether the pedestrian-signal mast that was hit has been replaced.
3. Signal cycle time and pedestrian green per phase; whether a night-time flashing or reduced programme exists.
4. School entrances and times; the number of children arriving on foot / by car / by bus.
5. Bus lines actually stopping, and how often buses block the sight lines.
