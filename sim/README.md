# Aspern school crossing · SUMO model

The model covers Asperner Heldenplatz and Siegesplatz at Volksschule Aspern, including the Biberhaufenweg crossing at the south end of the square. It runs three local-time windows. The reference comparison uses seeds 3876–3880 in every window and option.

| Scenario | Vienna time | Demand and driving behavior |
| --- | --- | --- |
| `school_rush` | 07:35–08:05 | School-day demand, including officer control and queues seen on the site |
| `evening_peak` | 16:30–17:30 | Weekday school-day buses and evening traffic |
| `night` | 22:00–23:00 | Lower volumes and a wider, faster distribution of desired speeds for cars |

## Install and run

The reference build uses Eclipse SUMO **1.27.1** on macOS arm64. The requirements pin the binary and data wheels to the same version because the macOS binary loads versioned libraries from the data wheel. No administrator access is needed for the wheel install.

```sh
python3 -m venv sim/.venv
sim/.venv/bin/pip install -r sim/requirements.txt
sim/.venv/bin/sumo --version
sim/.venv/bin/python sim/run.py --all --seeds 3876-3880
```

If wheels are unavailable on your platform, install Eclipse SUMO using Homebrew with `brew install sumo` and install the matching `sumolib` and `traci` in the same venv. The runner looks beside its Python executable and then on `PATH` for `netconvert` and `sumo`. Use 1.27.1 to reproduce the reference results and validate the patch link indexes if using a different version.

Run one window with `--scenario school_rush`, `--scenario evening_peak` or `--scenario night`. Use `--seed N` for one run (default 3876) or `--seeds FIRST-LAST` for an inclusive range. The seed varies SUMO and random road and pedestrian demand. Timetable departures and the offsets for interval-based transit stay fixed across seeds. TraCI uses a local loopback socket.

Each invocation rebuilds the geometry under `sim/build/<option>/` and applies the signal programme under the scenario directory. Each seed has its own configuration, demand and traces.

```sh
sim/.venv/bin/sumo-gui -c sim/build/today/school_rush/3876/scenario.sumocfg
```

The venv and generated networks, routes and traces are ignored by Git. Result JSON and the [comparison](results/comparison.md) are tracked. Runs require no internet access after installation.

## Geometry and signal control

The frozen OSM API source uses the bounding box 16.48060°E to 16.48630°E and 48.21565°N to 48.21935°N, about 420 m by 410 m. Roads that intersect the box can extend beyond its boundary. All included OSM elements match their versions in the larger research extract. The compact copy retains OSM tags and geometry and omits editor usernames and user IDs. © OpenStreetMap contributors, ODbL 1.0. [Source extract](https://api.openstreetmap.org/api/0.6/map?bbox=16.4806,48.21565,16.4863,48.21935) · [Research extract](../data/osm/junction.osm) · [OSM attribution and license](https://www.openstreetmap.org/copyright)

The build imports OSM sidewalks and tagged crossings, fills suitable pedestrian connections with SUMO's crossing guesser, and joins nearby nodes. The plain-XML patches then apply lane permissions, turn connections, and the signal program. The network listing was checked at these locations.

| Location | Modeled geometry |
| --- | --- |
| B3 approach from Aspernstraße | Two inbound motor lanes and one outbound motor lane. The right inbound lane turns south and the left lane turns toward Siegesplatz. |
| Siegesplatz approach | Three inbound motor lanes at the signal. One turns north and two turn southwest. The mapped westbound public-service lane farther east stays reserved for public-service vehicles. |
| Asperner Heldenplatz south arm | Two inbound motor lanes and two outbound motor lanes with sidewalks. |
| Signalized junction | Crossing edges on the three motor arms and the adjoining cycle track. OSM's internal slip-road and stop-line nodes form one junction, with the corresponding turns on SUMO internal connections. |
| Biberhaufenweg | Pedestrian priority across the mapped road zebra. The refuge and its two stages are simplified to one crossing. |

The **120 s fixed signal cycle is assumed**. The compatible B3 through movements have a shared phase. Selected turning movements yield during concurrent pedestrian green, as described in the Vienna school-route plan. The exact cycle, pedestrian calls, offsets, slip-road geometry, and lane-by-lane operation need field verification. Option geometry and programmes follow the [simulation spec](../analysis/sim-spec.md). [Vienna school-route plan](https://www.wien.gv.at/verkehr/schulwegplan-asperner-heldenplatz-1220)

### Southwest crossing clearance

A, A signs-only, A with school timing all day and B use a 15 s gap from the end of southwest pedestrian green to the start of Siegesplatz-to-southwest green. The built crossing is 12.95 m long. At 1.0 m/s it takes 12.95 s to cross. Rounding up to 13 s and adding 2 s gives 15 s. The exact spec provided 11 s. The first 4 s of the following north pedestrian green now hold the two east-to-south lanes at red. That turn loses 4 s of green. The B3 through times, pedestrian green times and 120 s cycle stay fixed.

`a_quick_spec_timing` runs the exact P-school programme in all windows, with A’s display-and-camera speed assumption. Its rush is the original A rush case. Its evening and night give a paired comparison against A with the revised school timing all day. C uses the specified P-school-C. Its rebuilt southwest crossing is 9.69 m long and no entries coincided with occupied signal crossings in the five rush seeds.

To recalibrate A or B, read the southwest crossing lane’s length from the rebuilt network, divide by the measured slow walking speed, round up to whole seconds and add the all-red margin. Recheck the time to the next conflicting green and rerun the exposure count across all seeds.

### Observed school-rush operation

Thomas’s observations inform the narrow model. The marked southbound kerb lane at Biberhaufenweg turns west. The second southbound lane carries through traffic. During the rush, a second northbound lane also turns right toward Siegesplatz. Where there are two eastbound exit lanes that traffic merges downstream into one. Keep-clear is disabled on the observed rush turn connections. The 120 s phases are retained and the added turns use permissive green or red where they would feed the same receiving lane.

The baseline school rush gives the southwest pedestrian crossing green every second or third cycle in an alternating sequence. Its longest modelled red is 348 s. It is still represented by two connected SUMO crossing segments, with the short cycle-track segment available for clearance. The options serve the southwest crossing every cycle using their stated programmes.

The model puts the officer crossing on a split Biberhaufenweg edge about 22 m beyond the junction in the input geometry. A person reaching either curb calls the next stop. The model gives road users at least 15 s release, 3 s amber and 25 s red, including 5 s clearance after pedestrian green. The approach queues use the last contiguous stopped vehicles from the crossing, with an 18 m gap tolerance across connections. A short green at the western model boundary stands in for reduced outflow toward the Löwenschule. The actual junction and tram priority there are outside the narrow network.

The rush uses 200 children at the officer crossing and 100 each at the two side zebras as assumptions for 07:35–08:05. The 5702 stop has a 32 s dwell in its in-lane location during the rush. The release rate at the western boundary, 18% westbound branch share of southbound-entry cars, 1.6 s following headway on the southbound movements, and late kerb-lane choice for roughly half the east-to-south drivers stand in for observed queues and merges. [Field observation notes](../data/observations/2026-12-11-thomas/README.md)

## Demand and provenance

The runner reads `demand/flows.csv`. Every row gives one scenario and movement, the number of vehicles or individual people in that window, an optional child group size, optional space-separated transit times as `HH:MM`, and its source. `model.json` maps movement names to vehicle route anchors or pedestrian endpoints. Child groups start within a few seconds of one another and walk at up to 1.15 m/s. The mapped child groups use the east and southwest signal crossings and the Biberhaufenweg zebra. Fixed walking edges keep those groups on the same signal crossings when the programme changes. The groups approaching along the southwest arm use the footpath up to the crossing. [MA 46 route map](https://www.wien.gv.at/pdf/ma46/schulwegplaene/22-aspern.pdf)

Wiener Linien services 26A, 92A, 93A, 97A and 98A use weekday school-day stop timetables. Published minutes at nearby stops supply approximate network entry times. Where a timetable gives intervals, the model spaces buses regularly at a rate within that interval. The model assumes 32 s at platform 5702 in the rush and 15 s at other modeled stops and times. The rush uses the school-day frequencies near 07:35–08:05, including continuation of the published intervals where the window crosses 08:00. The local 97A branch from Aspernstraße to Breitenlee via Heldenplatz on page 3 serves midday only. Full transit itineraries and passenger transfers are outside the model. [Wiener Linien timetables](https://museum.wienerlinien.at/de/web/guest/fahrplaene)

Line 25 uses the mapped Oberdorfstraße turnback loop. One modelled loop traversal stands for each service. The terminus timetable supplies 6–7 minute intervals for the two daytime windows and departure minutes as a proxy for night loop entries. The platforms, layover and the approach west of the loop are outside this model. [Wiener Linien line 25, school-day timetable, p. 1](https://tramwm.wienerlinien.at/documents/11594409/45309480/fahrplan-tram-25--umleitung-ab-josef-baumann-gasse-nach-aspern-nord-wegen-gleisbauarbeiten-in-der-donaufelder-stra-e-aspern-oberdorfstra-e-aspern-nord.pdf/26fd2c77-56b6-9b6d-cac1-627b2aa4474c?t=1796039229108&version=1.1)

Car volumes use the research estimates derived from Vienna's MA 46 count station 1215, about 1.6 km away. The copied source notes in `demand/flows.csv` identify the original approach, direction and hourly rate. The model prorates the revised school rate to 30 minutes and uses the research midnight rate as a proxy for 22:00–23:00. The corrected B3 morning inbound/outbound rates are 570/1,320 on Aspernstraße and 760/330 on Siegesplatz, with 300/440 on the southwest arm. The evening Siegesplatz rates are 590/720. Morning turning proportions are assumptions motivated by the predominance of inbound east-to-city traffic. It subtracts scheduled buses on each modeled entry from the all-motor intake. The three major inbound totals drive the demand. For each, the two available turns are weighted by their destination rates because the separate inbound and outbound estimates differ in total. The aggregate minor-road rates supply local traffic between Langobardenstraße and Biberhaufenweg. For the lane jump from the southbound lane of Aspernstraße, the model assigns 30% of its eastbound cars to the extra connection at departure. All options retain it. C’s proposed physical approach deflection remains outside the simulation. [Research flows](../data/flows.csv) · [Count provenance and assumptions](../data/traffic.md)

Pedestrian and cyclist volumes are marked `PLACEHOLDER`. Turning splits, child group sizes and the allocation of placeholder volumes to the mapped routes are assumptions. Light vehicles represent motor traffic other than the modeled buses. Desired speed is a multiplier on the lane limit. For cars, the model uses a truncated normal with mean factor 1.00 and standard deviation 0.09 by day, and mean 1.13 and standard deviation 0.22 at night. These values are assumptions for a speed sensitivity case.

## Results and limitations

Every `sim/results/<option>_<scenario>.json` records each seed under `seed_runs` and the mean, min and max of numeric metrics under `across_seeds`. `seed_count` indicates how many seeds had data for that metric. A single-seed run also exposes the original top-level fields.

- **Vehicle throughput** gives scheduled actors, insertions, arrivals within the demand window and arrivals after up to 600 s of clearance. It separates cars, buses, cyclists and trams by mode. The per-approach travel times run from insertion to arrival. Insertion delay captures waiting to enter the finite network. The comparison uses all inserted vehicles for that delay. Waiting time in traffic uses completed trips. Review both alongside unfinished demand.
- **Approach waiting and queues** use SUMO's trip waiting time and the maximum simultaneous count traveling below 0.1 m/s on the instrumented inbound lanes during the demand window. A queue can extend beyond those lanes or the modeled boundary.
- **Pedestrian crossing waiting** counts stationary time below 0.1 m/s within 6 m of a crossing curb on the SUMO walking area before a recorded crossing entry. It uses 0.5 s trajectories and includes zero-wait entries. A crossing with no observed entries reports a null mean and maximum. People can enter more than one crossing. The rush results also include child-only waits.
- **School frontage speeds** cover both B3 directions along the north façade, plus a southbound point 20 m along edge `85704885` by the west façade. The pooled figure covers the two B3 directions. The eastbound detector includes vehicles from Aspernstraße heading toward Siegesplatz. The sample uses the first passage of each car or bus in each direction, with linear interpolation between trajectory steps. The JSON gives a histogram, fractions strictly above 30, 40 and 50 km/h, and the 85th percentile.
- **Crossing blockage** uses the position, orientation and footprint of stopped vehicles against the crossing centreline. The results report occupied seconds by crossing, occupied seconds and vehicle-seconds on pedestrian green, the fraction of pedestrian green phases with blockage, and the longest programmed pedestrian red. The results also report pedestrian wait p95, lane-jump vehicle SSM pair events and occupied-crossing entries, and rush kerb-to-through merges and officer stops by interval.
- **Bus times** record insertion-to-arrival duration and SUMO time below 0.1 m/s outside scheduled dwells for individual buses, with mean and maximum per line and direction for completed buses. Unfinished runs retain their status via null arrival times.
- **Permissive conflict exposure** uses TraCI over the demand window. It counts a vehicle entering a foe connection’s first internal lane during a 0.5 s step with a person on the conflicting crossing. The foe connections come from the rebuilt junction’s request matrix. The count can include movement left over from a previous phase. It gives simultaneous exposure at a crossing and has no TTC threshold.
- **SSM** runs with TTC threshold 1.5 s and writes raw `ssm.xml` in each seed's build directory. This SUMO release records vehicle foes. The vehicle–pedestrian conflict count is null because the device does not measure those encounters. [SUMO SSM 1.27.1 source](https://github.com/eclipse-sumo/sumo/blob/v1_27_1/src/microsim/devices/MSDevice_SSM.cpp)

The simulations use uncalibrated behavior. They simplify curbside activity, route choice, sidewalks and the refuge island. Background side-street demand is limited. Validate flows, compliance, pedestrian volumes and timings on site before interpreting results as local conditions.

## Baseline sensitivities

Run `--all --seeds 3876-3880 --sensitivity jump10` or `jump50` for alternative lane-jump shares. Run `--scenario school_rush --seeds 3876-3880 --sensitivity dwell15`, `tide60` or `tide80` for 15 s stop dwell or alternative B3 morning directional splits. They write distinct `today_<sensitivity>_<scenario>.json` files.

## Add a design option

Create `sim/options/<name>/`, using lowercase letters, digits, underscores or hyphens, and run:

```sh
sim/.venv/bin/python sim/run.py --all --seeds 3876-3880 --option <name>
```

- Put plain-XML node, edge and connection patches in `patches/` with `.nod.xml`, `.edg.xml` and `.con.xml` suffixes. A file with the same name replaces the baseline patch. Other files extend the patch set. `import.nod.xml` applies during OSM import. Other node, edge and connection patches apply to the imported network before the separate signal pass.
- Put signal patches in `patches/*.tll.xml`. For changes to the main junction's controlled links, replace `patches/siegesplatz.tll.xml` and validate its link indexes against the rebuilt network. An option’s `patches/siegesplatz.<scenario>.tll.xml` replaces its default Siegesplatz programme for that window.
- Put demand overrides in `demand/flows.csv` using the baseline header. A row replaces the baseline row for its scenario and movement. A zero count suppresses that movement in that window.
- Add an optional `model.json` with revised entries under `approaches`, `crossings`, `frontage`, `bus_stops` or `movements`. An entry replaces its baseline value. Frontage detectors have an edge and a position in metres. Supply revised crossing IDs, detectors, or route anchors if a patch changes them.

Every option gets its own generated network under `sim/build/<name>/` and its own `sim/results/<name>_<scenario>.json` files.
