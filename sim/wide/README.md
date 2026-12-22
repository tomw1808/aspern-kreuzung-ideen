# Wide model (concept studio)

## Start here (for someone who knows web projects, not SUMO)

SUMO is a traffic simulator that reads XML files: a road **network** (`net.xml`), **routes** (who drives, walks or cycles
where, and when) and **signal programmes**. Think of the network as compiled output: it is never edited by hand, it is built
from sources by `netconvert` (SUMO's compiler for road networks), the way a bundle is built from modules.

**Imported (not ours):** the OpenStreetMap extract `osm/wide.osm.gz` (roads, crossings, turn restrictions, signals as mapped)
and the demand counts in `sim/demand/flows.csv`. `tools/filter_osm.py` reduced the extract (no user names); do not edit it by hand.

**Written by hand (ours; every reason and every mark ASSUMED or measured lives here):**
- `model.json`, `calibration.json`: demand, people and behaviour assumptions of the whole model.
- `sim/patches/`: small base corrections to the import (`*.nod.xml`, `*.edg.xml`, `*.con.xml`: nodes, edges, connections;
  they are applied to the imported network by `netconvert`, in file-name order within one level).
- `concepts/<variant>/concept.json`: one variant = one idea or today. It holds the title, the assumptions, the signal
  programmes as named movement groups (no hand-written link numbers), speeds, behaviour and the model overrides.
- `concepts/today/places/<place>/place.json` and `.../patches/*.xml`: today ordered **by place**: `main_junction`,
  `biberhaufenweg`, `loewenschule`, `siegesplatz`, `aspernstrasse` and `area` (what concerns the whole area). Each place
  holds its network patches, its signals and its notes (the reasons) together.

**Generated (never edit, not in git):** `build/<variant>/` (the network `net.xml`, `speed_rule.json`, and per window the trips,
fixed routes, signal file, stops and the finished runs), and the figures `results/<variant>_<window>.json` (these are in git:
they are what pages and documents quote).

**Pipeline in one line:** OSM extract → `netconvert` (import) → base patches → the variant's patches → speed rule → signal
programmes from `concept.json` → build checks → demand (`cars.py`, `people.py`) → SUMO runs (`running.py`) → figures (`measure.py`).

### How a variant is put together
`concept.json` may say `"extends": "<variant>"` (what it builds on, at most one level above it besides `today`) and
`"uses": ["<part>", ...]` (shared parts, applied in this order after the base and before the variant's own changes). A part is
simply another variant folder, or a named list of parts in `concepts/_parts/<name>/`; only its own changes count, not what it
extends. A variant is therefore **today + shared parts + its own changes**: at most two levels below `today`
(`k2d_busvorrang_wohnfilter_zach` = `today` ← `k1_ordnen` (extends) + `gruener_platz_k2d` (the green-square parts) + its own).
Merging rule: dicts merge key by key (one level deep), lists and numbers replace, `null` removes a key; a patch file with the
same name as an earlier one replaces it (and keeps its place in the order); `drop_patches` removes base patches. The order of
network patches matters to `netconvert`: it is by file name within one level, whatever place folder a file sits in.
The places of a level are merged in the order of its `places` list. `today` lists Aspernstraße before Löwenschule
(not the order of the folders) because the signals of the spec, and so the order of some entries in the result files, keep
their old order that way.
`archive/` holds finished experiments (see `archive/README.md`); a name is looked up in `concepts/`, `concepts/_parts/`, then
`archive/`, so old names still run.

### Add an idea
1. Create `concepts/<new_name>/concept.json` with `"extends": "today"` (or the idea it refines) and, if it needs them, `"uses"`.
   Put only what differs from today into it: `title`, `description`, `signals` (only the junction you change; copy `groups` and
   `programs`), `geometry`, `demand`, `model_overrides`, `posted_kmh`.
2. Network changes: XML patches in `concepts/<new_name>/patches/` (`<name>.nod.xml`, `.edg.xml`, `.con.xml`; `.after.con.xml`
   is applied last; `.import.nod.xml` at the OSM import). Give every patch a comment with the reason and the source.
3. Build and look: `sim/.venv/bin/python sim/wide/wide.py --concept <new_name> --scenario school_rush --seeds 1`
   (builds the network, makes the inputs, runs one seed). The build runs the three checks
   below; fix what they report before reading any number.
4. Run all windows and five seeds when it is final (`wide.py --concept <new_name>`), then `tools/scorecard.py`.
5. Keep each assumption marked ASSUMED where it is made; write the measured ones with date and source.

**Trial runs** that must not overwrite the stored figures: `--results-dir <folder>` (today's figures, which the crossing
choice compares with, are read from there too, so run `today` first).
**More children:** `--children more` lays `children_levels_ASSUMED.more` of `model.json` over the model (four times as many
Volksschule children from tram 25 and stop 5702). Build folder and figures are
called `<variant>_more`.
**Ways of the pupils:** a stop in `pt_bursts_ASSUMED` may offer several `ways`. The first run deals its people out equally,
then `way_choice_ASSUMED` sets the shares by total time (walk plus the waits measured in that run) and the window runs once
more, also for `today`. Shares and times stand in the result under `way_choice`. A way whose crossing a variant removes drops out.
**Pictures and tables:** `tools/render_place.py` draws a place from above beside the city's aerial photo;
`tools/compare_variants.py` writes who crosses where (each person once per arm), time and roads per child, queues, what
blocks the circle and which side streets get the traffic; `--ranges` gives mean and range over the seeds. The cars' routes are
computed once per variant, so side-street figures hardly vary with the seed: their range says nothing about certainty.
**What a close pass is worth:** the stored measure counts a vehicle over a crossing while somebody on the *same* crossing is
within 10 m, also somebody who has left its lane and walks away. It favours crossings in two halves, because people on the
other half are on another crossing. `tools/close_passes.py` counts finished runs again under three further rules (described
at its top) without changing a stored figure. Most close passes at today's main junction are cars passing behind somebody who
has already left their lane; do not present the drop there as that many dangerous situations fewer.
**Fully protected share:** at the Biberhaufenweg crossing cars are held at the stop lines before the junction
(`SHARED_SIGNALS`), so these decide, not the link over the crossing. Corrected on 18 Dec 2026 for `today`, the small
roundabout and their versions of that crossing; older files there still say 0 (`today_cycle122`, `today_cycle147`,
`k4a_exit_yields`, `k4a_no_shortcut`).
Since 18 Dec 2026 the share looks at the whole time on the crossing, not only at the first step: results with `records` have
this meaning, older ones the old one. It matters where people are still walking when cars get green: the officer's crossing,
and a head start.
**The main junction's real shape (18 Dec 2026, note 63):** `concepts/today/places/main_junction/patches/true-crossings.*` puts the
school arm's lanes into their three roadways, the Siegesplatz lanes 2 m further south, and the three crossings on their mapped
lines, kerb to kerb as on the city's surface map (23.6, 18.2 and 13.1 m). `site_facts.py` checks the lengths (1 m).
`tools/crossing_lengths.py NET` compares every crossing over car lanes with the surface map. `lane_groups.py` knows which part of
a crossing each car movement drives over; `tools/clearance.py CONCEPT NET [FCD ...]` shows the clearance per lane group against the
rule (last second of green, 0.9 m/s, both directions) and counts children still on the road. `tools/own_green_plans.py` refuses
plans that break it. Variants that replace the junction drop the three patches by name and name the changed fact.

**All final runs with one command:** `tools/final_runs.py --build-dir NEW --results-dir DIR [--sumo 3]` runs every version on
the page with five seeds and two more route assignments, `today` first, never more than `--sumo` SUMO processes, then the
network checks, the record check and `tools/own_green.py`. It writes the layout of `results/` into DIR, refuses folders that
already hold runs and ends with an error if anything is missing (`--dry-run` shows the jobs).
**Which records belong to a result:** every result names its build folder and a fingerprint of each run's position records
(`records`, checked by `records.py`). The page tools take the folder from there and stop if the records are from another
run or if the routes were chosen with other signals.
`tools/assignment_spread.py` repeats the route assignment with another seed: its spread, not the range over the five seeds, is
the uncertainty of side-street figures. The repeats the page uses are in `results/assignments/`.
**Light on call:** `behaviour.crossings_on_call` skips people's green in cycles in which nobody waits (`k4a_nw_anforderung`).

### Checks
- On every build (`build.py`; each can also be run alone: `sim/.venv/bin/python sim/wide/<name>.py <variant>`):
  `mapped_crossings.py` (every crossing exists on the map or is listed in `crossings_not_mapped`),
  `mapped_turns.py` (every turn ban on the map is in the network or listed in `banned_turns_open`),
  `site_facts.py` (facts confirmed on site, such as the police zebra's place, the turn-only kerb lane and the stops).
- On the routes people took (`final_runs.py` does it for every variant): `people_on_road.py` (nobody walks in a car lane beside a
  mapped footway, or it is listed in `walks_on_road`). Before any full run: `people_on_road.py --walk OUT <variant> ...` lets
  only the people walk, about a minute for all variants.
- After a clean-up, or any change that must not change results: `sim/.venv/bin/python sim/wide/tools/same_result.py --compare
  sim/wide/tools/checksums/before_cleanup.json today k4a_kreisverkehr` (all variants: leave out the names; add `--all` for
  `archive/`). It builds each variant and compares checksums of the network and of every input of the runs; then run
  `wide.py` for seeds 3876-3880 and compare the figures with `results/`.
- `tools/check_buses.py`, `check_signal_plan.py`, `check_cells.py`, `junction_audit.py`: checks of runs (see the tools' headers).
- The 3D page: `npm run build` and `npm test` in `game3d/` (the figures it shows come from `results/`).

### Code map
`wide.py` is only the command line; the work is in `common.py` (windows, constants), `cars.py` (origin-destination, trips,
assignment), `people.py` (pedestrians, cyclists, buses, trams), `signals.py` (programmes of a window), `watchers.py` (conflicts,
children's safety), `measure.py` (one run → figures, seeds → summary), `running.py` (SUMO and TraCI set-up, `run_concept`),
`traci_run.py` (the controllers that act during a run: officer, merge courtesy, bicycles), `officer.py`, `speedrule.py`.
`build.py` is the network build and the merge of a variant's levels (`merged_spec`).

A wider SUMO model around the Aspern school junction so that traffic can choose other routes, a
geometry-dependent speed rule, and a scorecard. Owned by the concept-studio package; it imports helpers
from `sim/run.py` and reuses `sim/patches/` (base patches) and `sim/model.json` (pedestrian, bike and bus anchors) read-only.

## Provisional bus and filter checks

The unconfirmed 15 December comparison is in [results/provisional](results/provisional/README.md).
The published scorecard still uses the earlier JSON files. A fresh run writes to the normal result paths.
Note 20 and image 34 supersede the OSM PSV tags for the westbound Siegesplatz approach.
The wide model drops the narrow model's `siegesplatz.edg.xml` restriction. Today and K1 have three
continuous general lanes. At the stop line the kerb lane turns NW and both inner lanes turn SW.
K2 and K3 keep their own stop-line designs. The 92A and 97A turn from the east into the SW arm.
Northbound Biberhaufenweg feeds both lanes of Asperner Heldenplatz. The southbound kerb lane stays turn-only.
Main junction lane use today (note 22): north-west kerb lane only to the SW arm, left lane only to Siegesplatz;
SW arm left lane only to the north-west, right lane only to Siegesplatz. The illegal lane jump of note 4 is
a documented observation, not a connection. `behaviour.legacy_nw_draw_share` keeps the earlier random draws
so seeds stay paired with runs before the change; those drivers now use the marked lanes.
Southbound cyclists on the diagonal bicycle link wait at the stop line on their green while a person stands on
its landing at the school corner (`bike_entry_ASSUMED`, `traci_run.py` BikeEntry); before they stopped inside
the junction. ASSUMED cap: at most one held green, then SUMO's own yielding (possibly inside the junction),
because children waiting for crossing 3 stand on the landing for most bike greens under today's programme. `tools/junction_audit.py <seed folder>` reports teleports, bicycle stops in the junction,
southbound bicycle waits and NW head-vehicle stops on green (07:50-08:05).
Siegesplatz westbound (note 23, `siegesplatz-buslane.edg.xml`, `three-general.con.xml`): east of Ehrensteingasse
a kerb bus lane (buses, bicycles) and two general lanes. At Ehrensteingasse, 98 m before the stop line, the bus
lane ends merging left and a new inner lane opens; three general lanes from there. K2/K3 inherit the bus lane
upstream and keep their own stop-line layouts.
Siegesplatz westbound stop (`extra_bus_stops` in model.json, all concepts): 92A and 97A stop at "Siegesplatz" (OSM stop
position 3562969346 on both route relations) in the kerb bus lane at the end of 449056620, about 103 m before the
main junction, then cross to the inner left-turn lanes. Dwell 30 s in the school rush, 15 s otherwise (ASSUMED, like 5702).
Late lane choice (`late_lane_choice_edge_ASSUMED` in model.json, all concepts): the late and very-late lane-choice
types are drawn only for OD pairs whose free-flow path uses the SW arm southbound, where Thomas saw it. The draw
itself happens for every trip, so seeds stay paired. Elsewhere, with exact lane connections, two late choosers
could stand side by side at a stop line, each in the other's lane, until teleport.
Löwenschule junction (all concepts, `loewenschule.edg.xml`, `loewenschule.con.xml`): Langobardenstraße westbound
leaves the junction with a sidewalk. Without it, the corner where children wait for the Asperner Friedhofweg
crossing lay on the car lane, and cars yielded to them for minutes. The Oberdorfstraße right turn waits before the
tram track.
Löwenschule crossings (note 60, 18 Dec 2026, `loewenschule-crossings.con.xml`): the zebra over Oberdorfstraße runs straight
across, the one over Asperner Friedhofweg lies directly south of the cycle crossing, and Friedhofweg has no pavement on its
east side. The 30 children of `loewe_sw_to_ne` therefore start on the mapped path on the west side. `site_facts.py` checks it.
Cyclists through the main junction: 5 per window, 1 southbound (note 24, `fixed_counts_ASSUMED` in model.json
overrides `sim/demand/flows.csv`, which the narrow model keeps); counts on 16 Dec replace it.
K2d still prioritizes E_S. The archived lane trial and northern routing option have been retired.

Notes 34 and 35 (16 Dec 2026): the lane from the north-west leads into both southbound lanes of the SW arm, so these
drivers enter the lane their route needs. The cycle path along the SW arm ends at the south-east kerb (no bicycle signal,
stop line or small crossing); the northbound cyclists get off there and push over the east crossing `c1` with the pedestrian
green (`cycle_path_end_ASSUMED`). `build.py` keeps crossing names fixed by the road they cross: `c0` north, `c1` east, `c3` SW
arm; there is no `c2` any more. `tools/render_corner.py` draws the corner from a built net.

[Single-seed comparison](results/provisional/signals/README.md). Select today's timing with
`--signal-plan separate` (default) or `--signal-plan note21` (writes under `today_note21`).
Only `today_bus15`, `today_police60` and `today_tide65` inherit today's main programme.
`today_sw120` calls the separate green every cycle. K1 has its own programme, inherited by the first
K2 design. Later K2 designs and K3 retain their programmes. The output
`people.crossing_blocked_at_ped_green.nw_s_turning_conflicts_c3` counts distinct moving NW→S
vehicles overlapping crossing 3 with pedestrians present throughout the measurement window.
`tools/long_stands.py` takes a seed folder and flags continuous stops over 120 s in the FCD sample.

For any window of today, `tools/crossing_three.py build/today/school_rush/seed3876` (paths relative
to this directory) reports vehicles standing on crossing 3 itself, including the subset that entered
from Siegesplatz. The broader blocking check also counts vehicles waiting just inside the junction.

`tools/teleports.py` reads stats and SUMO warnings for each seed. A bus teleport invalidates that run for
transit comparisons. Missing or unmatched warnings are reported as incomplete. `tools/stop_stalls.py today
k1_ordnen k2d_busvorrang` audits FCD for side-by-side stops and jumps at 5702. Right-turners may pull out
around the 92A. When they cannot pass before the lane ends, they wait in the through lane 3 m behind the
rear of the stopped bus and return to the turn lane when clear (ASSUMED). A driver who returns waits there
until the bus leaves. SUMO still checks safe gaps.

## Extent and why
OSM API extract 16.4730–16.4935 E, 48.2130–48.2232 N, cut to 16.4735–16.4930 E, 48.2135–48.2228 N (about 1.9 km x
1.4 km). West to the Erzherzog-Karl-Straße one-way pair and Langobardenstraße past the Löwenschule junction, east to
Groß-Enzersdorfer Straße past Zachgasse, north to Hausfeldstraße and Pilotengasse, south to Heustadelgasse and
Biberhaufenweg 500 m south of the junction. That contains every street a driver could use instead of the junction:
north of the B3 Pilotengasse / Haberlandtgasse / Ehrensteingasse, south Benjowskigasse / Heustadelgasse / Zachgasse,
west Oberdorfstraße / Langobardenstraße / western Asperner Heldenplatz, and the far ends of Thomas's morning jam chain
(Löwenschule junction, Biberhaufenweg south). Further out the alternatives are longer than any plausible detour.

## Run
```sh
python3 -m venv sim/.venv && sim/.venv/bin/pip install -r sim/requirements.txt   # once
sim/.venv/bin/python sim/wide/tools/filter_osm.py <raw.osm> sim/wide/osm/wide.osm.gz # only to refresh the OSM extract
sim/.venv/bin/python sim/wide/wide.py --concept today          # build, assign, 5 seeds x 3 windows
sim/.venv/bin/python sim/wide/tools/calibrate.py               # only to recalibrate the speed rule (today, night)
sim/.venv/bin/python sim/wide/tools/scorecard.py today ...     # scorecard table (Markdown)
sim/.venv/bin/python sim/wide/tools/show.py today school_rush  # key numbers of one result
sim/.venv/bin/python sim/wide/tools/readme_table.py            # refresh the table in concepts/README.md
for c in k1_ordnen k1_ohne_freihalten k2_gruener_platz k2b_gruener_platz k2c_gruener_platz k2b_verdunstung \
         k2d_busvorrang k2d_busspur k2d_busspur_vorrang k3_busschleuse \
         k1_ordnen_wohnfilter k2d_busvorrang_wohnfilter k2d_busvorrang_wohnfilter_zach; do
  sim/.venv/bin/python sim/wide/wide.py --concept $c; done       # all concepts (about 25-35 min each)
for c in today_tide65 today_sw120 today_police60 today_bus15; do
  sim/.venv/bin/python sim/wide/wide.py --concept $c --scenario school_rush; done   # sensitivities of today
sim/.venv/bin/python sim/wide/tools/check_buses.py             # schedule, lengths and FCD after completing runs
sim/.venv/bin/python sim/wide/wide.py --concept today --scenario school_rush --measure-only  # re-measure existing runs
sim/.venv/bin/python sim/wide/tools/bus_delay.py k2c_gruener_platz evening_peak 92A 97A   # where buses lose time
sim/.venv/bin/python sim/wide/tools/render_moment.py today school_rush 2556 sim/wide/results/today-merge-stall.png 3877
python3 concepts/visuals/make_concepts.py                      # plan sketches and cross-sections
sim/.venv/bin/python sim/wide/traci_run.py --gui sim/wide/build/today/school_rush/seed3876
```
Build output goes to `sim/wide/build/<concept>/` (ignored), results to `sim/wide/results/<concept>_<window>.json`.
In the gui the simulation starts at 0 = 07:10 (school rush), 16:20 (evening), 21:50 (night). The command opens the standard view paused.
Press Play to advance with the same TraCI controllers as the measured seed. GUI logs use the
`gui.*` prefix. Opening the configuration directly bypasses the controllers. sumo-gui needs an X11 display on macOS
(XQuartz); without one, `tools/render_moment.py` draws a moment of a measured run from its FCD output instead.

## Pipeline
1. `build.py`: netconvert OSM import (sidewalks, crossings, OSM turn lanes, signals guessed), base patches
   (`sim/patches/import.nod.xml`, `siegesplatz.edg.xml`, `siegesplatz.con.xml`, `biber-zebra.con.xml`), concept patches
   (`concepts/<name>/patches/*.xml` and `places/*/patches/*.xml`, along `extends` and `uses`), then the speed rule writes each arterial edge's speed,
   then the signal programmes are generated from movement groups in `concept.json` (no hand-written link strings).
2. Demand (`wide.py`): junction OD = inbound arm counts from `data/flows.csv` distributed in proportion to the
   other arms' outbound counts (no U-turns; since note 15 the morning B3 tide runs east -> north-west), mapped to
   boundary zones (`model.json`); local traffic; an extra westbound stream; buses with base stops extended to the
   boundary (dwell per concept, `behaviour.bus_dwell_s`); tram 25 loop; base pedestrians and cyclists, children at
   the police zebra and at the two side zebras, Löwenschule children. Warm-up 10 min before each window, 10 min clearance.
3. Assignment: duaIterate, 8 iterations, cars and trucks only (buses, trams, people fixed), then 5 seeds drawn
   from the final route distribution. Every seed runs under `traci_run.py` with stop departure priority.
   Merge courtesy and signal priority are enabled by the concept where applicable.
   The assignment itself runs without the controllers.
   It gets the signal file of the run (`signals.add.xml`, with the fixed list of police stops); a run stops when the
   two differ, and each result names its basis in `routes_chosen_with`. **Corrected on 18 Dec 2026:** before, drivers
   chose their routes with programme 0 of the net (`today`: an old assumed plan of 240 s, and no police stops). Results
   without `routes_chosen_with` are from before; those of `today`, `k4a_kreisverkehr` and `today_ampel_polizeizebra` have
   other routes since then, `k4a_ohne_polizeizebra` and `k4a_ampel_mittelinsel` the same. `--old-routes-net-signals`
   reproduces the old basis and is needed to measure such old runs again. Left out of the assignment: people, buses,
   bicycles, and an officer who stops on demand (the run warns).
4. Measures (`measure()`): arrivals, unfinished, delay, per-approach delay, queue ends every 5 min along upstream
   chains, forced merges (lane changes on the SW arm into the through lane below 5 m/s), transit times, bypass
   street use and residential vehicle-km, crossing lengths, waits (adults, children), conflict exposure (vehicles
   entering an internal lane that cuts an occupied crossing), box blocking, speeds at the frontage and the NW
   approach, noise proxy (RLS-90 car emission formula). Motor traffic = cars and trucks (Kfz).
   SW crossing (notes 12 and 19, `SwCrossingWatch`): Thomas's acceptance test (vehicles stopped on junction lanes
   that cut the crossing during its pedestrian green, split southbound / northbound); vehicles standing with their
   footprint on the crossing at the green onset (first 2 s) and during the green, by cause (southbound spill-back,
   following into the full SW arm from Siegesplatz or the north, northbound vehicles held in the box); where the
   southbound queue starts while it reaches the crossing (head on the SW arm at the merge and stop 5702, or past
   the Biberhaufenweg junction); courtesy stops in the through lane; a bus or truck on the south -> east slip lane
   over the crossing (+2 m) at the onset (far signal head hidden) and seconds until it is clear.

## Assumptions (all marked in model.json / concept.json)
- OD splits: NW demand 75 % Erzherzog-Karl-Straße, 15 % Hausfeldstraße, 10 % Aspernstraße north; SW-bound demand
  60 % Biberhaufenweg south, 40 % Langobardenstraße west; local streets 25/15/3 veh/h per zone (rush/evening/night).
- Extra Biberhaufenweg → Langobardenstraße stream (80 veh/h school rush, 60 evening, 5 night).
- Thomas's behaviours: 40 % choose lanes late, 30 % very late; drivers follow
  into the box towards the SW arm (keepClear off; sensitivity `k1_ohne_freihalten` keeps this in K1); pedestrian jam
  time 3600 s (nobody walks on red by accident).
- No zipper on the SW arm southbound (note 19, `traci_run.py`, `behaviour.merge_courtesy`): a kerb-lane driver who
  wants to go straight on and stands 20 m or more past the crossing is let in by the nearest through-lane driver
  level with it or up to 25 m behind; 70 % of through-lane drivers stop for it, for up to 6 s (ASSUMED; 90 % / 8 s
  gave the same acceptance-test result). Active wherever the SW arm keeps two southbound lanes (today, K1).
- Stop 5702 at its real place: bus front 92.5 m from the SW crossing (OSM stop position at 93 m, shelter in the
  orthophoto at about 90 m; before: 61 m), i.e. about 79 m of storage behind a stopped bus. A stop that would run
  past a concept's shorter lane is moved back to end 0.6 m before the lane end.
- Trucks 5 % of through car trips, 10 m (ASSUMED from the station 1215 heavy-vehicle series, about 6 % incl. buses);
  92A articulated 18 m (ASSUMED 1.0 m/s² acceleration, 3.5 m/s² deceleration), other buses 12 m.
- Stop departures (note 20, ASSUMED behaviour): during the final 2 s of dwell the bus indicates left.
  The nearest vehicle 3–35 m behind its rear in the target lane yields at normal braking rates.
  Stop 8590 has only one traffic lane. The 93A/98A follower there waits until the bus advances 2 m.
  At 5702 the 92A waits at the kerb for a safe change to lane 2 where present. The 97A turns right.
  See `sumo.log` for interventions and `sumo.stops.xml` for stop times. FCD time resolution is 0.5 s.
  Waiting is measured from stop start plus scheduled dwell to first through-lane sample. It includes
  queueing and signal effects, so it is an upper bound on the time attributable to a missing gap.
- School-rush base window 07:35-08:05: `sim/demand/flows.csv` (buses, people, bicycles) describes these 30 min since
  the narrow model's recalibration; the children at the police zebra come from `police_zebra_ASSUMED` only.
- School-rush pedestrians (Thomas notes 26-29, `pedestrian_demand_ASSUMED` and `pt_bursts_ASSUMED` in model.json,
  ASSUMED until the counts): departures 07:00-08:10 (the model starts at 07:10, so the first 10 min start in its first
  2 min). Volksschule 400 children: 30 % by bus or tram, the rest from home, half through the main junction
  (`class_*` groups, scaled) and half via the southern zebras (side zebras and police zebra in today's 220:200
  ratio). 50 parents walk with the child groups in proportion. Gymnasium (AHS Heustadelgasse) 740 students,
  about half of them from the north (370). 86 of those ride past on the 93A and 98A to the stops at the school; 284 pass on foot:
  210 from the stops, 74 from the homes in the north (ASSUMED; timetable and reasons in `pt_bursts_ASSUMED`), 1.4 m/s. Nobody
  walks from the U2. Those who get off at 5702 (92A, 97A) or at tram 25, and those on foot, take the police zebra where it
  exists (`pt_bursts_ASSUMED.stops.*.ways`); without it they choose by `way_choice_ASSUMED`. School-bound people peak 07:45-08:00. The Gymnasium
  peaks 07:30-07:55. Adults walk uniformly at their 30-minute rate. No e-scooters.
  Public-transport pupils arrive in bursts (note 27, `PtBursts` in `traci_run.py`): each arrival at a stop releases
  one group. Each stop's share is spread over its arrivals, weighted by the profile and the line's relative load.
  Simulated buses release the group at dwell start or on entering the stop edge (lines without a modelled stop).
  Outside the simulated bus window, timetable pulses at the ASSUMED headways
  release the groups. The plan per arrival is in `pt_bursts.json` in the build folder; releases are in `sumo.log`.
  Walks from the stops are routed by SUMO, so each group's crossing follows from its stop.
- What the model cannot show: that many pupils at the police zebra hold up the cars. The officer stops by a fixed list, however
  many people come; no count of the stops exists (18 Dec 2026). The wait of children at Langobardenstraße / Löwenschule depends on
  seconds: whether they reach the second crossing before its 13 s of green end. Do not use that figure.
- Crossing choice (note 28, `crossing_choice` in model.json, ASSUMED): families avoid the light when the police
  zebra is faster. For a concept other than today, the school-rush window runs at the 50/50 split. It then reruns once
  at main share = 0.5 − 0.6 × 0.05 × dW / 10 s (capped at 0.3–0.7). dW is the change from today in the difference
  between the main-route and southern-route child wait. The share is stored as `volksschule_crossing_choice` in
  the result and shown in the scorecard.
- Child-side measures (Thomas's success test, `ChildSafety` in wide.py, `people.children` in the results):
  per crossing, vehicle-person conflicts (a car, truck or bus passes over the crossing while a person on it is within
  10 m of its front, SUMO's default jmCrossingGap; once per vehicle and crossing; turning / straight) in total and
  per 100 crossing children, by movement (from>to edge), by 10 minutes and with a child within the gap. Also per crossing: children's kerb wait (standing within 6 m of the crossing ends before
  stepping on; median and 95th percentile); for signalled crossings, the people standing at green start, those of
  them still waiting after that green, and the largest group. Cars standing on the crossing at pedestrian green
  start, and the share of children crossing while no conflicting vehicle movement has green (fully protected;
  zebras count as not protected). Conflicts count every person on the crossing; "per 100 children" divides by the
  children only.
- Signals today, school rush: measured by hand on 18 Dec 2026 (`data/observations/2026-12-18-thomas/README.md`, a few
  cycles, taps good to about 2 s) and written into concept.json by `tools/signal_plan_2026_12_18.py`. Main junction in three
  phases: south -> north-west alone 31 s; south -> east with east -> south 30 s; north-west and east -> north-west with
  the SW crossing 60 s, people 44 s; cycle 135 s, the middle of the measured 122-147 s (one-seed sensitivities
  `today_cycle122` and `today_cycle147`). North-west -> south drives across the SW crossing on the same green and gives way.
  The Siegesplatz crossing is green in the first phase, when no car uses that arm (confirmed on site, its length of 22 s is
  ASSUMED). ASSUMED as well: the north-west crossing and the bicycle link in the second phase, a button call in every cycle, evening and night plans.
  Löwenschule junction: north 21 s, east 16 s, west 24 s, cycle 73 s, no tram dependence; tram, bicycles and the
  Friedhofweg exit ASSUMED. `tools/check_signal_plan.py` compares a run with the measured table.
- Biberhaufenweg junction: no left turn from Benjowskigasse to the south (note 43, `biberhaufenweg.con.xml`).
- Heustadelgasse just east of Biberhaufenweg: pavements and the mapped zebra (OSM node 1976706810) since 18 Dec 2026; before,
  the pupils of the Gymnasium walked on the car lane and blocked turning cars (`heustadelgasse.edg.xml`).
- Police zebra: lanes and island as on the aerial photo since 18 Dec 2026 (5.5 m, island 2 m, 4 m), so people walk 11.5 m
  over the cars' part; until then 6.4 m. The cycle strip beside it has its own short crossing. Lights there use 13.8 m, kerb
  to kerb, for their clearance time. `police-zebra.nod.xml` gives the junction a shape: without it cars jump over the zebra
  between two time steps (a run now stops with an error when a counted crossing has so short a lane).
- People who lock each other at a narrow corner squeeze past after 200 s (`PEOPLE_JAM_S` in `running.py`, ASSUMED); a run
  still warns about them. Since 18 Dec 2026 the lines they walk on at corners have 10 points instead of 4 (`PEOPLE_LINE_POINTS`),
  which cured the lock at the west corner of the Biberhaufenweg junction.
- Footways around the main junction have their mapped width since 18 Dec 2026 (`footway-widths.edg.xml`, 2.5 to 3.6 m instead of 2 m; held by
  `site_facts.py`): the narrow end of what the city's surface map shows, without the mapped cycle path. On 2 m, two groups of pupils locked at
  the bend of the school path. Strips with two footways of the model side by side stay at 2 m each, as together they fill the real width;
  so does the footway on the park side (`535349103`), which is 1.8 m wide in places. Beside the roundabout the two moved footways keep 2 m.
- West side of the police zebra: the model lets people walk and wait on the 2.4 m strip at the kerb. On the map a one-way cycle path
  (1 m) runs on that strip, and the footway lies behind the green strip, about 3 m further west. Figures for the room at the kerb
  therefore include the cycle path.
- Only `today`, its two cycle sensitivities and `k4a_kreisverkehr` (school rush) have been run on this basis. **All other files in
  `results/` still rest on the old assumed signal plan** and must not be compared with them; the old results of `today` and
  `k4a_kreisverkehr` are in `results/provisional/old-signal-plan/`.
- Police officer at the Biberhaufenweg zebra = signal on its own node, 07:35-08:05 stops
  of 25-30 s, releases 12-20 s, 200 children (sensitivity `today_police60`). Side zebras 110 children each.
  Bus stop 5702 dwell 30 s (sensitivity `today_bus15`).
- Officer after the site count (`officer.py`, not run yet): fill in `officer` in `concepts/today_officer_count/concept.json`
  (stops per five minutes, mean length of a stop, children per stop). `today_officer_count` repeats the counted stops;
  `today_officer_demand` uses the same children, but the officer stops traffic only when somebody waits (reaction 3 s,
  at least 10 s for cars, at most 40 s per stop, all ASSUMED). Both refuse to run while a counted value is missing.
- Mutual blocks (`junction_blocker_ASSUMED` in model.json, SUMO `--ignore-junction-blocker 30`): a vehicle that has stood
  inside a junction for 30 s no longer holds up the others, they go round. Vehicles only. With 10 s, cars drove through
  cars that were only waiting in the box. The results count such stands (`model_check.junction_blockers`).
- Aspernstraße / Erzherzog-Karl-Straße / Hausfeldstraße / Oberdorfstraße junction (`aspernstrasse-cluster.nod.xml`,
  `.con.xml`, `signals.aspernstrasse_cluster` in today's concept.json, ASSUMED until it is timed on site). OSM maps it as
  stop-line nodes with eight separate signals around an unsignalled centre node (28150536). There, four streams gave
  way to each other with no signal, and the box locked in the evening peak. That caused the 26A_north teleports, the
  E→NW queue back over Siegesplatz and most west-side teleports. The geometry stays as imported. The nine nodes share
  one controller with a 90 s plan: Erzherzog-Karl-Straße ↔ Aspernstraße 47 s, Hausfeldstraße 16 s, Oberdorfstraße
  12 s, each followed by 3 s amber and 2 s all-red. Links between the stop lines stay open so the box clears (green with
  the arterial, give way otherwise), and the three pedestrian crossings go with the side streets. netconvert's own
  guess for the joint controller was far worse (153 teleports in one evening seed).
- The same junction, coming from the school (18 Dec 2026, Thomas and pictures): lane sign left | straight on | half right + right,
  buses also straight on from the right lane (`straight-on-two-lanes.con.xml`, site fact). Cars go straight on from that
  lane as well, against the sign: behaviour `against_arrow` in model.json, seen but not counted, can be switched off; no share
  is set, drivers choose by the queue. The build writes `against_arrow.json` beside the network, so that a drawing keeps
  the sign. The 26A stops in the right lane directly before the line (`extra_bus_stops.haberlandtgasse_west`). Known
  difference, not changed because no times are known: on site the left lane has its own arrow signal, seen green while
  straight on was red. The model lets left turns go only with straight on, giving way. About 33 cars turn left there in
  the rush, so little effect is expected.
- Speed rule terms for lane width (+3 km/h per m), extra lanes (+2 km/h each) and trees (−4 km/h both sides): direction
  sourced, size assumed (see `concepts/research-design-speed.md`).

For the provisional cells, use the matching pre-repair builds and archived JSON files together.

```sh
sim/.venv/bin/python sim/wide/tools/check_cells.py --results sim/wide/results/provisional/before-lane-repair k1_ordnen_zelle k1_ordnen_zelle_lobau k2d_busvorrang_zelle
```
