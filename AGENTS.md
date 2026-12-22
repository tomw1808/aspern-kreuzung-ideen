# AGENTS.md — Open-Source Junction Simulation Playbook

This repository is designed so humans and AI coding agents can both **extend the Aspern study** and **fork/adapt the workflow to any other problematic junction** (in Vienna or worldwide).

---

## Architecture at a Glance

```text
OpenStreetMap + Open City Data (e.g. Vienna OGD)
        │
        ▼
  sim/wide/  (Eclipse SUMO microscopic traffic simulation)
   ├── concepts/<variant>/     # Patch-based geometry, signals & crossings
   ├── traci_run.py / wide.py  # Multi-seed + multi-assignment runner
   └── results/*.json          # Verified 5-seed metrics & ranges
        │
        ▼  game3d/tools/export.py + export_heatmap.py
  game3d/    (Vanilla TypeScript + Three.js + Vite static web app)
   ├── public/data/            # Exported network, demand, figures, heatmap, city.json
   ├── public/models/          # Optional lightweight Blender GLBs (<800 KB)
   ├── src/sim/                # Browser Web-Worker micro-sim on exact SUMO lanes
   ├── src/world/              # 3D scene, lighting (summer/winter), heatmap overlay
   └── src/ui/                 # Scenario switcher, benchmark matrix, details drawer
```

`game3d/` compiles with `base: "./"` into a pure static folder (`game3d/dist/`) with zero external runtime network requests, ready for GitHub Pages or embedding in any website.

---

## Guardrails & Engineering Standards

When working on this repo (or adapting it to a new crossing), follow these non-negotiable checks:

1. **Honest measured vs. assumed separation:** Never present estimated demand or assumed signal timings as field measurements. Keep assumptions explicit in docs and UI copy.
2. **Multi-seed SUMO verification:** Single-seed runs are fine for rapid exploration (always label them **1-seed provisional**), but promoted variants must pass multi-seed evaluation (default: 5 seeds + route re-assignment) with **0 vehicle deadlocks** and **0 trapped pedestrians**.
3. **Check side-street spillover:** Always simulate a wide enough surrounding network (~1–1.5 km radius) so rat-running into residential side streets and bus delays are captured, not hidden.
4. **Verify every build cleanly:**
   ```bash
   cd game3d && npm run build && npm test
   ```
5. **Privacy & licensing:** Strip EXIF metadata and blur faces/license plates on any site photos. Never commit raw Street View imagery or copyrighted assets. Keep fonts and assets self-hosted under `game3d/public/`.

---

## Adapting This Project to a Different Crossing

If a user says *"I live at Address X — simulate the junction and test a roundabout / bike lane / signal change"*:

1. **Bootstrap the base network & city geometry:**
   - Download an OpenStreetMap extract (~1.5 km radius around the target junction) via Overpass API and convert with SUMO `netconvert` (preserving sidewalks, crossings, and bus/tram lanes).
   - Build `game3d/public/data/city.json` (building footprints, heights, roofs, trees) from municipal Open Data (e.g. Vienna OGD WFS) or OpenStreetMap / Overture Maps as a worldwide fallback.
2. **Calibrate a baseline (`today`):**
   - Import public traffic counts and transit timetables where available; clearly tag any estimated turning ratios or pedestrian flows.
   - Verify baseline queues, crossing wait times, and shared-green conflicts against real-world observations.
3. **Create patch-based concepts (`sim/wide/concepts/<variant>/`):**
   - Express each redesign (new signal phase, relocated crossing, roundabout, narrowed avenue, green plaza) as clean XML patches (`*.nod.xml`, `*.edg.xml`, `*.con.xml`, `*.tll.xml`) rather than editing the base network by hand.
   - Run 1-seed fast probes to discard broken ideas early; promote promising designs to 5-seed runs.
4. **Export & configure the 3D showcase (`game3d/`):**
   - Run `game3d/tools/export.py` and `game3d/tools/export_heatmap.py` to generate `game3d/public/data/<variant>/`.
   - Update `game3d/public/data/scenarios.json` (origin, camera presets, scenario list, `issuesUrl`), `game3d/index.html` (local problems, context, sources), and optional 3D `dressing/*.json` or Blender hero landmarks (`game3d/blender/`).
   - Remove or replace Aspern-specific landmark helpers (`game3d/src/world/school.ts`, `landmarks.ts`, `clutterData.ts`).
5. **Deploy to GitHub Pages:**
   - Push to `main` — `.github/workflows/pages.yml` automatically builds `game3d/dist/` and publishes it to GitHub Pages.
