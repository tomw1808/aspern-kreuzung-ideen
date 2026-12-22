# game3d – traffic at the Aspern crossing in the browser

A showcase page: the crossing in front of the Aspern primary school in 3D, today and with ideas for a safer layout,
with SUMO's figures, the data that are still missing and an invitation to send ideas. German, static, no server, no
calls to other sites. Lanes, kerbs, crossings and signals come from the SUMO networks of `sim/wide/`; a traffic engine
in the browser moves the vehicles and people. **Every figure on the page is SUMO's** (five seeds, mean and range);
the engine only draws the picture and is checked in [CHECK.md](CHECK.md) and
[CHECK_k4a_kreisverkehr_school_rush.md](CHECK_k4a_kreisverkehr_school_rush.md).

```
game3d/
  public/data/scenarios.json   the buttons on the page: one entry per scenario, no page code per scenario
  public/data/city.json        trees, houses, walls, street furniture (tools/city.py)
  public/data/<variant>/       network, demand, measure, reference (export.py), ground (city.py), figures (figures.py)
  dressing/<variant>.json      planting, paving, benches of a design; render only
  tools/export.py      SUMO build folder -> public/data/<concept>_<scenario>/
  tools/city.py        open data of the City of Vienna and OpenStreetMap -> city.json and ground.json
  tools/buildings.py   OSM house outlines -> tools/osm_buildings.json (input of city.py)
  tools/figures.py     sim/wide/results (with results/assignments for the side streets) and position records -> figures.json
  tools/check.ts       headless engine run vs the SUMO reference -> CHECK.md, CHECK_<variant>.md
  tools/clickpath.ts   Playwright click path, laptop and 390 px -> screenshots/
  tools/shot.ts, pages.ts, busy.ts, jam.ts   aids: pictures, text sections, busy minutes, what blocks a place
  src/engine/          deterministic traffic engine (TypeScript; Node and Web Worker)
  src/world/           light, sky, ground, trees, houses, landmarks, people, furniture, planting
  src/ui/              one scenario on the stage, vehicles, signal panel
  src/main.ts, runtime.ts, figures.ts, content.ts   the page
  src/world/zip.ts     two lanes into one like a zip; place and widths come from `zip` in a dressing file
  src/world/school.ts, clutter.ts   the school; poles, wires, signs, green cycle path, fence. Each thing names its source
  tests/               vitest unit tests
```

## Order of the page

3D view, "Probleme heute" (measured, seen on site, reported by police and press, or from the city's map, never from the simulation), "Unsere Ideen" (what each
helps with, its price, how far it is), "Ihre Idee", missing data, figures last. The texts are in `src/content.ts`.
`SHOW_FIGURES` there is `false` while the figures are computed again: the page then names no result. Set it to `true` together
with new `figures.json` files.

## What the figures section shows, and what it leaves out

- No close passes, since 18 Dec 2026: the count mostly caught cars behind people who had already left their lane and favoured
  crossings with an island (`sim/wide/README.md`). In its place: how many children cross in front of the school while
  turning cars have green too. The police zebra is described in words only.
- An add-on (second row) gets a box "Was besser wird" / "Was es kostet und was offen ist" against its main idea. Both sides
  are sorted by the rule of the cards (`changes` in `src/figures.ts`), nothing is picked by hand; `limit` in
  `scenarios.json` adds what the simulation cannot show.
- Side streets: mean and range over three route assignments (`sim/wide/results/assignments/`), everything else over five
  seeds. A new simulated variant needs both: `sim/wide/tools/assignment_spread.py` with assignment seeds 1 and 2.

## Adding an idea

1. Only an idea: add an entry with `status: "idea"`, `sentence` and `test` to `public/data/scenarios.json`.
2. Simulated: run five seeds in `sim/wide`, then `tools/export.py --concept <c>`, optionally write
   `dressing/<c>_school_rush.json`, then `tools/city.py --raw DIR`, `tools/figures.py --concept <c>`, and set
   `status: "simulated"`, `data` and `cameras` in the list.
3. Add-on to a simulated idea (second row, "Dazu: Schutzweg Biberhaufenweg"): a variant of its own, simulated as a whole,
   never added up from two results. Same steps as 2, plus `addons`, `base`, `choice`, `zebra` and `limit` in the list.
   `dressing/<c>_school_rush.json` with `_same_as` takes over the planting of the main idea.

The contact for ideas and data is `contact` in `scenarios.json` (an e-mail or web address), with the name in
`contactName`. Both stand under the button as well. While `contact` is empty there is no button and no line.

## Commands (run in `game3d/`)

| Command | What it does |
|---|---|
| `npm ci` | install (Node 22 or newer) |
| `npm run export` | re-export today's school rush, seed 3876, from the build folder that today's stored result names |
| `npm run dev` | dev server on http://localhost:5173 |
| `npm run build` | type-check and build the static site into `dist/` (deploy that folder) |
| `npm test` | unit tests: right-of-way decoding, signal state per link index and phase edits, car following |
| `npm run check` | engine vs SUMO for today, writes `CHECK.md` (always exits 0 once written; read the verdicts); `npm run check -- --variant <folder>` writes `CHECK_<folder>.md` |
| `npm run clickpath` | needs `npm run dev` running; headless Chromium click path, screenshots in `screenshots/` |

`npm run clickpath` uses Playwright's Chromium if installed (`npx playwright install chromium`), otherwise an
older Playwright headless shell from `~/Library/Caches/ms-playwright`, or `CHROMIUM_PATH`.

## Using the page

- Opens on today at 07:40 with a slow camera move; traffic runs. The bar switches the scenario without a reload and
  keeps camera and clock; `?variante=<id>` opens one directly. **Vergleichen** shows today and the idea side by side
  with a movable divider. **Auf Kinderhöhe** is the view from 1.25 m at the Siegesplatz crossing.
- **The animation runs 07:40 to 08:00 and starts again.** With the roundabout one bus gets stuck in the engine
  after 08:00; in SUMO none does (see CHECK_k4a_kreisverkehr_school_rush.md). Both states use the same span; the page says so.
- The wheel and one finger scroll the page; ⌘/Ctrl + wheel or two fingers zoom, dragging moves the map.
- **Werkstatt**: tempo, names, live counters and the signal programme of today's main junction.
- `?kamera=x,y,h,x,y,h` fixes the camera (network coordinates), `?pause` opens paused, `?qualitaet=einfach|hoch`
  forces the picture quality (phones get fewer leaves and a smaller shadow map).
- Motion is reduced when the visitor's system asks for it.

## The picture

- **Trees**: the city's tree register (position, height and crown class, genus) and OpenStreetMap trees. Shown in June.
  Trees between the viewer and a crossing, the middle of the junction, the school or the lion are left out, their
  shadows stay; the one large tree of a design is never left out.
- **Ground**: the city's multi-purpose map. Where it disagrees with the network, **the network wins**; `city.py` prints
  the places. Largest (m²): (1395, 557) 346, (437, 168) 251, (1044, 605) 160, (833, 799) 141. 20 register trees and 3
  garden walls stand in today's network roadway and are left out (5 walls with the roundabout).
- **Houses**: outlines and heights from the city, roofs from OpenStreetMap or simplified, windows drawn. Church, school
  and lion are put together in code (`src/world/landmarks.ts`).
- **Sun**: where it stands in mid-June at the time on the clock.
- People waiting in a group are drawn up to 0.4 m beside the engine's position, so they do not stand in one another.
- Sources: Stadt Wien – data.wien.gv.at (CC BY 4.0), OpenStreetMap contributors (ODbL). All textures are drawn in code.
  No aerial or street-level imagery and none of the internal photos.

`city.py` needs `shapely` and `numpy` in `sim/.venv` (`sim/.venv/bin/pip install shapely numpy`), network access once
(`--download`) and about two minutes.

## Export and re-export after base network changes

The exporter reads a finished SUMO build and never edits it. Network faults are reported upstream, not patched here.

```bash
# 1. (re)build the SUMO scenario in sim/wide (see sim/wide/README.md), e.g.
sim/.venv/bin/python sim/wide/wide.py --concept today --scenario school_rush --seeds 1
# 2. export it (from game3d/)
npm run export
#    or with options:
../sim/.venv/bin/python tools/export.py --concept today --scenario school_rush --seed 3876 [--no-reference]
#    the build folder comes from the stored result ("records"); an old route choice or records of another run stop the export
# 3. check and look
npm run check && npm run dev
```

The export writes `public/data/<concept>_<scenario>/`:

| File | Content |
|---|---|
| `network.json` | lanes (centre polylines, width, speed, allowed classes), junction shapes, links (connection with internal lanes, junction link index, signal and index, direction, state), `<request>` response/foes per junction incl. crossings, crossings, signal programmes (the active one = SUMO's last loaded) with German labels, bus stops |
| `demand.json` | vTypes resolved by traci (length, minGap, accel, decel, emergencyDecel, tau, sigma, maxSpeed, lc*), every vehicle with scheduled depart, route as SUMO chose it for this seed (`vehroutes.xml`), speed factor, depart lane/speed, bus stops with dwell |
| `measure.json` | windows and definitions of `wide.py measure()`, queue chains, controller settings of `traci_run.py`, pedestrian arrival profile per crossing from SUMO's FCD |
| `reference.json` | SUMO's measured results for this seed (`measure()`, tripinfo totals, teleports) |

A concept's own `model_overrides` (see `sim/wide/wide.py`) are exported with it.

## Engine model

Deterministic for a given seed; fixed step 0.5 s (SUMO's step in the wide model). About 1 s for the full 70-minute
school rush in Node. Same code in Node (`check`) and in the browser's Web Worker.

- **Car following:** Krauss as in SUMO's `MSCFModel_Krauss` with each vType's accel, decel, emergencyDecel, tau,
  sigma (dawdling) and minGap; desired speed = lane speed × the vehicle's SUMO speed factor, capped by maxSpeed.
- **Lane changes:** LC2013-like. Strategic (best lanes for the next edges, look-ahead scaled by `lcStrategic` and
  `lcLookaheadLeft`, occupancy of the best lane's continuation), speed gain, keep right, cooperation (followers
  slow to open a gap), swap of two vehicles blocking each other. Gap acceptance uses the secure gap of the
  Krauss model; an urgent change at walking pace needs the full minGap to leader and follower. As in LC2013, a
  blocked changer asks the follower in the target lane, and the first vehicle behind its own back, to brake and
  open a gap with their full minGap plus `COOP_MARGIN` 0.1 m.
- **Right of way:** from each junction's `<request>` table. A link opens when no foe vehicle inside the junction
  still covers the point where the two paths cross (until its back is `CONFLICT_CLEAR` 2 m past it; merging foes
  block while on the link), no vehicle with priority arrives within a 1 s time gap (`JM_GAP`), the target has room
  (keep-clear; free space adds up over the following short lanes of the route, as in SUMO) and, for links that cross a pedestrian crossing, the crossing is free.
- **Signals:** SUMO's tlLogic, the programme SUMO activates (here `school_rush`, crossing 3 in its own phase).
  Red and yellow close a link; a vehicle that cannot stop any more at yellow drives on. Edited durations apply at
  the start of the next cycle.
- **Buses:** stop at their bus stops for the dwell from the route file. The controllers of `traci_run.py` are
  ported: merge courtesy on the SW arm southbound (a driver stops at most once for the same merging vehicle), right-turn queue behind 92A at stop 5702, and stop departure
  lane choice at 8590 and 5702.
- **Pedestrians:** every person of the SUMO run walks the path it walked there (exported from SUMO's FCD), at its
  85th-percentile speed in SUMO and from its SUMO start time; pupils leaving a bus or tram start when the
  engine's vehicle arrives (traci_run.py's pulses). A person waits for pedestrian green at signals and, at a zebra,
  only while a vehicle is in the crossing. Vehicles wait before a crossing while a person on it has not yet passed
  their path; where the crossing has priority also for persons about to step on within `JM_CROSSING_GAP` 10 m
  (SUMO's jmCrossingGap) of the conflict point. No pedestrian-pedestrian interaction.
- **Minor links:** on a link without priority a vehicle approaches as if it had to stop until `FOE_VISIBILITY`
  4.5 m before the junction (SUMO's default visibility), then decides on the gap.
- **Bicycles:** SUMO's bicycle trips run like other vehicles on their own lanes and links (drawn in green). Where a
  bicycle path runs over a walkingarea, the bicycle stops `WA_STOP_GAP` 1 m before it while pedestrians stand at,
  or step off, a crossing end within `WA_NEAR_M` 3 m of its path (computed by the exporter). Bicycles are not part
  of the motor-traffic measures.
- **Blocked junctions:** a vehicle that has stood inside a junction for 30 s no longer holds up the vehicles whose
  path it blocks; they go round (the model's assumption `junction_blocker_ASSUMED`, SUMO's
  `ignore-junction-blocker`). Vehicles following it in its own lane still wait behind it.
- **Circle:** on the lanes marked `ring` (SUMO's roundabouts) cars follow one another without the keep-clear rule, and a
  car enters only if a gap of its own size stays free (`ringHasGap`). This is a rule of this engine, not of SUMO;
  without it a full circle locks.
- **Stuck:** a vehicle standing 300 s is logged and removed, as SUMO's teleport (`time-to-teleport` 300).

Constants without a SUMO parameter: `JM_GAP` 1 s, `LC_SPEED_GAIN_THRESHOLD` 0.6, `LOOK_MIN` 60 m, `POS_EPS` 0.1 m,
`COOP_MARGIN` 0.1 m, `CONFLICT_CLEAR` 2 m, `WA_STOP_GAP` 1 m, `PED_SAFETY` 0.5 m (all in `src/engine/sim.ts`),
`APPROACH_LOOK` 15 m (`src/engine/pedestrians.ts`), `WA_NEAR_M` 3 m (`tools/export.py`). SUMO defaults used as
constants: `JM_CROSSING_GAP` 10 m, `FOE_VISIBILITY` 4.5 m. CHECK.md shows how sensitive the result is to
`CONFLICT_CLEAR`, `COOP_MARGIN` and `JM_CROSSING_GAP`.

## Known limits (iteration 3)

- The SW-arm delay is too low (see CHECK.md): from 07:49 SUMO jams southbound between the main junction and Asperner
  Heldenplatz and on Biberhaufenweg; in the engine that queue stays short.
- Pedestrians do not interact with each other (no striping, no groups shoulder to shoulder).
- With the roundabout one bus gets stuck in the engine after 08:00; in SUMO none does. The page stops at 08:00.
- Houses and greenery are simplified; no terrain.
