# Reference: laws, findings, problems, assumptions

One place to look things up, state 18 December 2026. The details stay where they are; this file says what we know, how sure it is, and where it comes from. Internal working file, not a text for the outside.

**How sure is it?**

| Mark | Meaning |
|---|---|
| READ | the original text was read |
| SUMMARY | only a search summary or an abstract was read; open the source before quoting it |
| MEASURED | measured on site or in the city's map |
| SEEN | seen on site by Thomas, not counted |
| ASSUMED | our assumption, with the reason next to it |
| MODEL | result of the simulation |

## 1. Laws (StVO 1960)

Official text: [RIS](https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10011336). The sections marked READ were opened there on 18 December 2026, except where a key such as [A1] names another source.

| Section | What it says | Why it matters here | |
|---|---|---|---|
| § 9 (2) | Drivers must let people on a Schutzweg, or clearly about to use it, cross unhindered and safely, and approach so that they can stop. | Every crossing without a signal, above all Biberhaufenweg | READ |
| § 38 (4) | On green, drivers may go or turn. When turning they must neither endanger nor hinder people who cross by their own rules. | The same green phase for children and turning cars is legal. The law leaves the safety to each driver. | READ |
| § 11 (5) | Where a lane ends or cannot be used any further, cars move over one by one, in turns (Reißverschluss). | Zip lane before the roundabout | READ |
| § 11 (5), court decisions | The rule also applies where a road narrows evenly ([decision](https://www.jusline.at/entscheidung/282020.pdf)). | Both lanes moving to the middle equally | SUMMARY |
| § 56 (1), (2) | In built-up areas, places with permanent signals get crossings. Elsewhere crossings are to be made where safety and the number of people call for it. | Argument for a new or better crossing | READ |
| § 76 (5) | People must use a Schutzweg that is no more than 25 m away, unless traffic clearly allows otherwise and nobody is hindered. | A crossing set far back from the direct way | READ |
| § 43 (4a) | Near schools the authority may lower the speed limit if that is suitable for safety; in force since 1 July 2024. It may, it need not. | Tempo 30 on the B3 | READ [A1] |
| § 76d | School street: no through traffic at school times, with exceptions. | Does not fit the B3, at most the small road at the church | READ [S21] |
| § 98a | Section control: only where urgently needed, with an ordinance of its own. | Set aside, the section is too short | READ [A2] |
| § 26a | Buses leaving a stop have priority. | Buses at Biberhaufenweg | named in the notes, text not checked |
| BoMaVO §§ 18, 19, 21 | Direction arrows and hatched areas. A search of the text found nothing about an arrow for lanes that merge ([text](https://www.jusline.at/gesetz/bomavo/gesamt)). | Our zip lane's markings are a proposal, the city has to check them | searched, not read in full |

## 2. Guidelines (paid documents, contents not read)

| Document | About | What we miss |
|---|---|---|
| RVS 03.02.12 | Walking | depth of an island, width of a crossing |
| RVS 05.04.32 | Signals | clearance speed and clearance time for children |
| RVS 05.03.11 | Road markings | lanes that merge |
| RVS 05.02.31 | Vehicle restraint systems | barriers in front of the school |

For comparison, both SUMMARY: Swiss advice says an island should be 2 m deep, at least 1.5 m ([bfu](https://www.bfu.ch/media/ua2bcy4p/mittelinsel.pdf)). Germany calculates with 1.2 m/s for clearing a crossing. **We calculate with 0.9 m/s and do not count small islands as a place to stop (ASSUMED, stricter).**

## 3. Problems today

On the page, from Thomas's notes and our measurements:

| | Problem | Basis |
|---|---|---|
| 1 | Children and cars turning from the north-west have green at the same time in front of the school. Seen in every cycle. | MEASURED 18 Dec |
| 2 | The crossing in front of the school is 23.6 m from kerb to kerb: four lanes and a cycle lane, two islands too small to wait on. | MEASURED, city map |
| 3 | The light shows children red for 76, 86 and 92 s. Many people cross at Biberhaufenweg instead. | red MEASURED (three phases), the rest SEEN |
| 4 | Gymnasium pupils get off the 97A and cross twice; cars queue back onto the crossing. | SEEN |

Also noted:

- Drivers from the north-west barely see the pedestrian light behind several poles. SEEN (note 44)
- Large groups cross in the dark, in clothing without reflectors. SEEN (note 48)
- People choose the police crossing because of the officer and the nicer path on the east side. SEEN (note 66)
- **People take the shortest way with the shortest wait.** Every idea has to pass this test. (note 67)
- Once a village (a municipality of its own until 1904, [Wien Geschichte Wiki](https://www.geschichtewiki.wien.gv.at/Gemeindegasse)), today four to five lanes of asphalt, dusty, not a place to stay. SEEN (note 79)
- The approach from the north-west: two lanes become one without any order. SEEN (note 69)
- **Crash of 5 December 2026, 00:45:** a car broke through the school's wall, one passenger badly hurt. No school traffic at that hour. The cause is officially open; "much too fast" is hearsay, so never state a speed. [S6, S7, S9]
- **The approach from the north-west points straight at the school:** continued straight, it meets the wall about 65 m after the stop line (calculated, OpenStreetMap). Apart from the signal nothing slows a driver down. In the way stood a signal mast, flower beds and a tree, no tested barrier.
- 23 accidents with injuries within 100 m in 13 years (2013 to 2025). None can be identified as involving a school child. [`data/accidents.md`]

The ranked list of risks R1 to R7 is in `analysis/diagnosis.md`. It was written before the measurements of 18 December.

## 4. Measured

| What | Value |
|---|---|
| Cycle of the main junction | 122 and 147 s, so not a fixed time |
| Green for people in front of the school | 34 and 54 s |
| Cars from the north-west to the south | 49 and 70 s; people's green ends 16 to 18 s earlier |
| Crossing over Siegesplatz | no car drives across while people have green; length of the green not measured |
| Löwenschule | cycle about 73 s, one full cycle only |
| Kerb to kerb | school 23.6 m, Siegesplatz 18.1 m, north-west 13.0 m |

Taps by hand, good to about 2 s, few cycles. Raw data: `data/observations/2026-12-18-thomas/`.

## 5. Assumptions, and how we made them

| What | Value | How |
|---|---|---|
| Children at the Volksschule | 400 | 16 classes × 25 (Thomas). The school's website says 14 classes and a pre-school class. |
| Pupils at the Gymnasium | 740 | 25 × 4 classes × 8 years = 800, less those who leave early |
| of them coming through here | about 370 | about half. Fewer people probably live towards the Lobau; they are too young to drive. |
| of these on foot from the north | 74 | our split, agreed with Thomas |
| riding on to the stops at the Gymnasium (93A, 98A) | about 86 | timetable of Wiener Linien, split by departures |
| changing at the U2 | nobody walks from there, they take tram 25 or a bus | Thomas; the station is about 840 m away (map) |
| Walking speed | children 1.15 m/s, teenagers 1.4 m/s | model |
| Cycle in the simulation | 135 s, fixed | between the two measured ones |
| Extra way of the 97A to the Gymnasium's stop | about 520 m, 2 to 3 minutes | map and 20 km/h; timetable and turning place not checked |

Still missing: how many pupils get off the 97A, children at the police crossing, turning cars per lane, the full signal programme.

## 6. What research says about measures (all SUMMARY)

| Measure | Finding | Careful |
|---|---|---|
| Middle island | 46 % fewer pedestrian crashes at marked crossings ([FHWA](https://highways.dot.gov/safety/pedestrian-bicyclist/safety-benefits-raised-medians-and-pedestrian-refuge-areas-brochure)) | apparently mostly without signals, do not promise it for ours |
| Railings | contradictory results in London after removal ([TfL](https://content.tfl.gov.uk/pedestrian-railings-removal-report.pdf), [TransportXtra](https://www.transportxtra.com/publications/local-transport-today/news/27567/accidents-up-where-guardrail-cut), [Auto Express](https://www.autoexpress.co.uk/car-news/102772/removing-safety-railings-cuts-pedestrian-deaths)) | open, recommend neither |
| Head start for people at the light | 13 % fewer crashes between cars and people [A6] | United States |
| Speed | risk of death for people on foot: 5 % at 30 km/h, 10 % at 37, 50 % at 59 [A4] | speed at the impact |
| Waiting | above about 30 s people become impatient and take risks [A17] | from memory, to be checked |
| Barrier in front of the school | energy of a 1.8 t car: 0.17 MJ at 50 km/h, 0.69 MJ at 100 km/h. Barriers are tested with a given vehicle at a given speed. One tested with a 1,500 kg car at 64 km/h is enough for a 1.8 t car only up to about 58 km/h (products tested at 80 km/h exist too); our proposal is 7,500 kg at 64 km/h, about 1.2 MJ, behind an element that yields (`analysis/options.md`, `concepts/README.md`) | calculated; standards IWA 14-1 and RVS 05.02.31 not read. A rigid post alone is dangerous for the people in the car. |
| Slow and still busy | Köniz (Switzerland), main road through the centre at 30 km/h: mean speed 29.4 km/h ([federal office](https://www.bafu.admin.ch/dam/de/sd-web/uHTpj0m-wU5a/bafu-t30_bsp_02_koeniz_20200515.pdf)), a third fewer accidents and less congestion by the municipality's own account. Poynton (England): about 26,000 vehicles a day over two flat roundabouts without signals ([CNU](https://www.cnu.org/node/930)). | No independent evaluation found. In Poynton the paving crumbles and groups for blind people object to such designs ([press](https://www.pressreader.com/uk/macclesfield-express/20190904/281560882473003)). Vehicles per day in Köniz not found. Ours: about 26,900 a day on the B3. |
| Roundabout against speeding | whoever follows the road has to slow down and steer. The straight line runs over the ring's middle and then still towards the school. | not simulated; whether the middle stops a car has to be designed and checked |
| Zip merging | shorter queues in some studies, hardly any effect in others ([Minnesota](https://www.dot.state.mn.us/trafficeng/workzone/doc/When-latemerge-zipper.pdf), [North Carolina](https://connect.ncdot.gov/projects/research/RNAProjDocs/2015-08%20Final%20Report.pdf)) | mostly road works and motorways |

More, with examples from other cities: `concepts/precedents.md`, `analysis/sources.md`.

## 7. What the simulation shows so far (MODEL, not for the page)

One seed on the corrected main junction. Differences of a few seconds are within chance. The final runs are still to come.

| | Today | Own green phase | Own green phase and light at Biberhaufenweg |
|---|---|---|---|
| Children in front of the school on a lane whose cars have green | 109 of 109 | 0 | 0 |
| Wait per child | 42 s | 44 s | 42 s |
| Whole way | 177 s | 177 s | 187 s |
| Delay per car | 150 s | 151 s | 115 s |

What it cannot show: accidents, mistakes, shortcuts over the roadway, drivers who do not see a light. The queue at the police crossing is missing so far.

**Do not quote any more:** all counts of near misses and close passes, all figures from before the corrections of 18 December (route choice, length of the crossings, Löwenschule).

## 8. Who decides

| What | Who |
|---|---|
| Signs, speed limits, crossings, signal programmes | MA 46 |
| Building roads, pavements, islands | MA 28 |
| Signal hardware, lighting | MA 33, with MA 28 and MA 46 |
| Bus lines and stops | Wiener Linien, with MA 46, MA 28 and the district |
| Requests, resolutions, part of the money | Bezirksvertretung Donaustadt |
| Enforcement, officer at the crossing | Landespolizeidirektion Wien |

Details and open points: `data/ownership.md`.

## 9. Where to find more

| Topic | File |
|---|---|
| Sources with keys S1 to S30 / A1 to A20 | `data/sources.md` / `analysis/sources.md` |
| Thomas's numbered notes | `data/observations/2026-12-11-thomas/`, `data/observations/2026-12-18-thomas/` |
| Law and traffic figures from the first round | `data/traffic.md` |
| Ideas and concepts | `concepts/README.md`, `concepts/ideas.md` |
| How the model is built | `sim/wide/README.md` |
| Rules for texts to the outside | `docs/sprachstil.md` |

**Keeping it up to date:** whoever finds a law, a measurement or a result adds one line here with its mark and source, in the same commit.
