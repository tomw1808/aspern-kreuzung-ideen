# Sensitivity Check: Stadtstraße Aspern Relief vs. Seestadt Nord Growth

> **Status: 1-seed provisional (`school_rush`, seed `3876`).**  
> All figures below come from a single-seed sensitivity sweep using fresh dynamic route assignment (`duaIterate`), rather than the 5-seed / 3-assignment benchmark used for the main comparison table. Treat exact second-by-second differences as indicative and read them alongside the caveats in Section 6.

## 1. Context & Question

A recurring argument against redesigning Asperner Heldenplatz today is that the **Stadtstraße Aspern** (3.3 km east–west link roughly 2 km north, connecting A23 Hirschstetten and Seestadt West, scheduled to open in 2027 without the S1-Spange / Lobautunnel) will divert enough traffic that the school crossing stops being a problem. At the same time, environmental impact assessment (UVP) filings indicate that ongoing **Seestadt Nord** development is projected to push absolute daily volumes *up* rather than down (Siegesplatz: ~26.7k → 31.6–35.2k Kfz/24h; Biberhaufenweg: ~14.3k → 18.2–19.3k Kfz/24h).

This sensitivity sweep tests both narratives directly inside the `sim/wide` morning school-rush model (`07:20–08:10`, warm-up from `07:10`):

1. Does optimistic east–west diversion from Stadtstraße Aspern fix child safety or shared-green conflicts on today's layout (**Heute**)?
2. Does east–west relief unlock **Dorfplatz + Grüner Siegesplatz** without spilling heavy rat-running into residential side streets?
3. What breaks across layouts if Seestadt Nord growth produces **+15%** higher overall car demand?

## 2. Transparent Demand OD Classification

In `sim/wide/model.json`, morning car demand is generated from 6 major external zones (`E`, `NW_EKS`, `N_HAUSFELD`, `N_ASPERNSTR`, `S`, `W`) and 8 local residential zones (`L_*`). To model what a northern east–west expressway (~2 km north) could plausibly divert, baseline `school_rush` car trips are split cleanly into two buckets:

| Traffic bucket | OD pairs included | Scheduled car trips (`07:10–08:10`) | Window trips (`07:20–08:10`) | Cars passing Asperner Heldenplatz (`Heute` s0) |
|---|---|---:|---:|---:|
| **Divertible E–W through-traffic** | `E ↔ NW_EKS` (Groß-Enzersdorfer Str. ↔ B3 Erzherzog-Karl-Str.), `E ↔ N_HAUSFELD` (↔ Hausfeldstr. north), `E ↔ N_ASPERNSTR` (↔ Aspernstr. north / U2) | **815 / 2,110 (38.6%)** | **687 / 1,761 (39.0%)** | **617 / 1,221 (50.5%)** |
| **Non-divertible local & south–north traffic** | All trips involving `S` (Biberhaufenweg / Lobau), `W` (Langobardenstr. / Klinik Donaustadt), or any local Aspern zone `L_*` | **1,295 / 2,110 (61.4%)** | **1,074 / 1,761 (61.0%)** | **604 / 1,221 (49.5%)** |

**Key structural fact:** Roughly **half (49.5%)** of all cars passing Asperner Heldenplatz in the morning school rush are local or south–north trips (Biberhaufenweg, Langobardenstraße, Klinik Donaustadt, local Aspern) that an east–west bypass 2 km to the north cannot plausibly remove.

All pedestrian volumes (primary school children, Gymnasium pupils, parents, adults) and public transport timetables (**26A, 92A, 93A, 97A, 98A, Tram 25**) remain **100% unchanged** across every case.

## 3. Sensitivity Cases & Method

Three car-demand cases were simulated against each layout's `s0` (`seed 3876`) baseline:

- **`stadtstrasse_ew_minus20`**: **-20%** on the 6 divertible E–W through-traffic OD pairs (`E ↔ {NW_EKS, N_HAUSFELD, N_ASPERNSTR}`); all other OD pairs unchanged (`1.00×`). Represents realistic partial relief without S1-Spange / Lobautunnel.
- **`stadtstrasse_ew_minus40`**: **-40%** on the same 6 E–W through-traffic OD pairs; all other OD pairs unchanged (`1.00×`). Represents an optimistic best-case diversion claim.
- **`seestadt_growth_plus15`**: **+15%** uniformly across all car OD pairs (`1.15×`). Represents UVP growth where Seestadt Nord expansion outweighs diversion.

**Method:**
- Five layouts tested: `today` (**Heute**), `today_eigenes_gruen_biber_nord_mit_c3` (**Ampel + Biber-Nord**), `k4b_semi_turbo_biber_nord` (**Semi-Turbo + Biber-Nord**), `k2d_dorfplatz_siegesplatz` (**Dorfplatz + Siegesplatz**), and `k2d_dorfplatz_siegesplatz_biber_nord_mit_c3` (**Dorfplatz + Siegesplatz + BN**).
- Exact production network geometry (`net.xml`) reused per layout; every `(layout, case)` ran a fresh full `duaIterate` dynamic user assignment matching the run's signals (`signals of the run`), followed by the model's `crossing_choice` / `way_choice` rerun (`today` run first within each demand case so crossing choice references that case's `today`).
- Metrics follow the canonical definitions in `game3d/tools/figures.py`:
  - **Junc. cars**: `trips_through_main_junction` (measured `07:20–08:10`).
  - **Child wait**: mean seconds standing (`< 0.1 m/s`) within 60 m of the main junction for children using a main-junction crossing (`>60s` = share waiting over 60 s).
  - **Shared greens**: children on the school-arm crossing without full signal protection (`children_shared_green`).
  - **Car delay**: network-wide `mean_delay_s` across motor vehicles.
  - **Side-st. km**: residential street vehicle-kilometres (`residential_vkt`).
  - **Buses**: mean route travel time (s) for lines `26A / 92A / 93A / 97A`.
  - **Locks**: pedestrian striping lock check (stands `≥ 120 s` not caused by a red light).

## 4. Full Comparison Table (1-Seed Provisional, `school_rush`, Seed `3876`)

| Layout | Demand case | Junc. cars (Δ vs. base) | Child wait (`>60 s`) | Shared greens | Car delay | Side-st. km | Buses `26A / 92A / 93A / 97A` (s) | Teleports / Unfin. / Locks |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **Heute** (`today`) | baseline | 1,221 (+0.0%) | 41.7 s (28%) | **110** | 144.4 s | 260.5 | 291 / 421 / 448 / 412 | 0 / 0 / 0 |
| **Heute** | `ew_minus20` | 1,104 (-9.6%) | 41.9 s (31%) | **110** | 159.0 s | 284.7 | 264 / 414 / 583 / 403 | 1 (1 bus) / 0 / 0 |
| **Heute** | `ew_minus40` | 999 (-18.2%) | 42.7 s (31%) | **110** | 145.3 s | 232.3 | 270 / 411 / 502 / 350 | 0 / 0 / 0 |
| **Heute** | `growth_plus15` | 1,428 (+17.0%) | 41.7 s (31%) | **109** | **216.5 s** | **393.1** | 300 / 509 / 608 / 411 | 1 / **19** / 0 |
| **Ampel + Biber-Nord** | baseline | 1,216 (+0.0%) | 41.6 s (33%) | 3¹ | 112.1 s | 235.6 | 278 / 315 / 284 / 413 | 0 / 0 / 0 |
| **Ampel + Biber-Nord** | `ew_minus20` | 1,111 (-8.6%) | 39.6 s (32%) | 4¹ | 112.5 s | 244.7 | 260 / 321 / 277 / 383 | 0 / 0 / 0 |
| **Ampel + Biber-Nord** | `ew_minus40` | 996 (-18.1%) | 40.8 s (32%) | **0** | **107.3 s** | **206.7** | 258 / 291 / 279 / 382 | 0 / 0 / 0 |
| **Ampel + Biber-Nord** | `growth_plus15` | 1,401 (+15.2%) | 39.2 s (29%) | 3¹ | **153.3 s** | **332.7** | 293 / 392 / 364 / 438 | **0 / 0 / 0** |
| **Semi-Turbo + Biber-Nord** | baseline² | 1,239 (+0.0%) | 25.3 s (6%) | **0** | 154.4 s² | 235.1 | 364 / 366 / 302 / 529 | 1 / 0 / 0 |
| **Semi-Turbo + Biber-Nord** | `ew_minus20` | 1,112 (-10.3%) | **20.0 s (3%)** | **0** | 115.8 s | 250.9 | 277 / 329 / 318 / 382 | 0 / 0 / 0 |
| **Semi-Turbo + Biber-Nord** | `ew_minus40` | 1,039 (-16.1%) | **22.2 s (3%)** | **0** | **99.1 s** | **179.2** | 291 / 272 / 258 / 382 | 0 / 0 / 0 |
| **Semi-Turbo + Biber-Nord** | `growth_plus15` | 1,430 (+15.4%) | **22.3 s (5%)** | **0** | 206.1 s | **312.3** | 381 / 464 / 366 / 558 | 4 / **22** / 0 |
| **Dorfplatz + Siegesplatz** | baseline | 1,078 (+0.0%) | 49.0 s (37%) | **0** | 224.1 s | 430.2 | 370 / 522 / 499 / 532 | 0 / 0 / 0 |
| **Dorfplatz + Siegesplatz** | `ew_minus20` | 1,008 (-6.5%) | 59.4 s (51%) | **0** | 200.7 s | **454.3** | 380 / 402 / 482 / 591 | 2 / 0 / 0 |
| **Dorfplatz + Siegesplatz** | `ew_minus40` | 927 (-14.0%) | 43.9 s (34%) | **0** | 174.6 s | 267.9 | 329 / 485 / 483 / 438 | 0 / 0 / 1³ |
| **Dorfplatz + Siegesplatz** | `growth_plus15` | 1,080 (+0.2%) | 59.7 s (54%) | **0** | **265.3 s** | **647.3** | 368 / 488 / 436 / 595 | 0 / 9 / 0 |
| **Dorfplatz + Siegespl. + BN** | baseline | 1,152 (+0.0%) | 49.2 s (38%) | **0** | 186.3 s | 335.8 | 362 / 352 / 307 / 464 | 0 / 12 / 0 |
| **Dorfplatz + Siegespl. + BN** | `ew_minus20` | 1,081 (-6.2%) | 45.7 s (41%) | **0** | 186.8 s | **323.8** | 329 / 389 / 326 / 494 | 0 / 0 / 0 |
| **Dorfplatz + Siegespl. + BN** | `ew_minus40` | 966 (-16.1%) | 47.6 s (39%) | **0** | **142.4 s** | **230.1** | 313 / 350 / 266 / 446 | 0 / 0 / 0 |
| **Dorfplatz + Siegespl. + BN** | `growth_plus15` | 1,147 (-0.4%) | 48.0 s (33%) | **0** | **268.7 s** | **473.5** | 409 / 429 / 256 / 614 | 0 / 0 / 0 |

¹ **`Ampel + Biber-Nord`** uses a fully separate protected pedestrian phase on `c3` (`97–100%` protected, `0` straight car conflicts); the small `3–4` count comes from late-clearing edge ticks / 1–2 turning conflicts, not a shared car green phase.  
² **`Semi-Turbo + Biber-Nord`** baseline `s0` (`154.4 s` delay, `26.1%` circle standing) is the single highest-variance seed in the 5-seed benchmark (5-seed mean: `117.7 s`; seeds `3877–3880`: `105.0–113.3 s`).  
³ **14/15** new sensitivity runs passed the pedestrian lock gate with **0 locks**. The single lock (`9` people, `200 s` striping release at the un-widened Benjowskigasse NE corner stub) occurred in `Dorfplatz + Siegesplatz` `ew_minus40`; all `Biber-Nord` layouts include the wider real-pavement corner stub and recorded **0 locks** across every case.

## 5. Key Findings

### (a) Does optimistic Stadtstraße relief fix child safety on *Heute*?
**No — zero safety improvement.** Even under an optimistic **-40%** cut in east–west through-traffic, **more than 80% of cars still pass Asperner Heldenplatz** (`999` vs. `1,221`, `-18.2%`), and **110/110 children (100%) still cross the school arm `c3` on a shared green with live NW → S cars** (recorded `c3` child conflicts actually tick *up* from `45` to `58` because NW → S is non-divertible south–north traffic moving more freely). Mean child wait does not improve (`41.7 s` → `42.7 s`, still `31% > 60 s`), and overall car delay stays near `145 s` because today's bottleneck is driven by the SW-arm merge stall, the police-managed zebra, and the signal plan rather than east–west volume alone.

### (b) Does Stadtstraße relief unlock *Dorfplatz + Grüner Siegesplatz* without side-street spillover?
- **At realistic -20% relief: No.** Side-street traffic remains high at **454.3 km** (`Dorfplatz + Siegesplatz`) and **323.8 km** (`Dorfplatz + Siegesplatz + BN`) — well above `Heute`'s baseline (`260.5 km`) — with mean car delays still `187–201 s`.
- **Only at optimistic -40% relief does `Dorfplatz + Siegesplatz + Biber-Nord` unlock cleanly:** side-street VKT falls from `335.8` to **230.1 km** (below `Heute` baseline `260.5 km` and matching `Heute ew_minus40` `232.3 km`), car delay drops to **142.4 s**, with `0` shared greens, `0` teleports, `0` unfinished trips, and `0` locks.
- In short, `Dorfplatz + Grüner Siegesplatz + Biber-Nord` works **only** if Stadtstraße Aspern delivers a full `-40%` east–west diversion *and* Seestadt growth does not offset it. By contrast, **Ampel + Biber-Nord** and **Semi-Turbo + Biber-Nord** deliver protected crossings and low side-street traffic **today, under -20%, and under -40%**.

### (c) What breaks under +15% Seestadt Nord growth?
- **Heute breaks severely:** delay surges `+72 s` to **216.5 s**, **19 cars** fail to finish by the end of the window, side-street rat-running jumps `+51%` to **393.1 km**, bus lines `92A`/`93A` stretch to **509 / 608 s**, and `109` children still face shared greens.
- **Both `Dorfplatz` variants hit a hard throughput ceiling:** main-junction throughput caps out (`1,080` and `1,147` cars, `+0.2%` / `-0.4%`), forcing the entire `+15%` growth wave onto residential side streets (**647.3 km** on `Dorfplatz + Siegesplatz`, **473.5 km** on `Dorfplatz + Siegesplatz + BN`, with `Siegesplatz` approach delay reaching `526.5 s` and `97A` `614 s`).
- **Semi-Turbo + Biber-Nord** keeps children safest (`0` shared greens, **22.3 s** wait, `4.9% > 60 s`) and holds side-street VKT lowest (**312.3 km**), but `+15%` pushes the 35 m roundabout ring into saturation on this seed (`206.1 s` delay, `4` teleports, `22` unfinished cars, `17.5%` circle standing).
- **Ampel + Biber-Nord is the most resilient layout under +15% growth:** **153.3 s** car delay (roughly equal to `Heute` *today*), **0 teleports, 0 unfinished cars, 0 locks**, **332.7 km** side streets (`-60 km` vs. `Heute +15%`), and the fastest buses across all lines (`293 / 392 / 364 / 438 s`).

## 6. Caveats & Limitations

1. **1-seed provisional:** Only `seed 3876` (one random arrival/driver draw and one `duaIterate` assignment per case) was run. Single-seed stochastic variance can shift delay by `±10–20 s` (and more near saturation, as seen on `Semi-Turbo + Biber-Nord` baseline `s0`). Any scenario promoted to the main benchmark should be verified across 5 seeds and 3 independent route assignments (`s0`–`s2`).
2. **Assumed diversion shares:** The `-20%` and `-40%` reductions on `E ↔ {NW_EKS, N_HAUSFELD, N_ASPERNSTR}` and `+15%` uniform growth are scenario brackets, not outputs of a regional Vienna-wide macroscopic demand model. Local modal shift, induced demand, or different growth ratios between east–west and south–north corridors would move the exact numbers while preserving the structural mechanism (nearly half of Asperner Heldenplatz cars are non-divertible local/south–north trips).
3. **Unchanged pedestrian & bus demand:** Under Seestadt Nord growth, real-world bus frequencies and pupil numbers would likely also grow; holding them fixed isolates the pure car-volume effect cleanly.
