# Aspern Kreuzung Ideen — Schulweg am Asperner Heldenplatz (Wien 22)

Interaktive 3D-Verkehrssimulation und offene Datengrundlage für einen sichereren Schulweg rund um die Volksschule am **Asperner Heldenplatz / Biberhaufenweg / Siegesplatz** in Wien-Donaustadt.

🌐 **Live-Demo (GitHub Pages):** https://tomw1808.github.io/aspern-kreuzung-ideen/  
💡 **Idee oder Zähldaten einreichen:** [GitHub Issues](https://github.com/tomw1808/aspern-kreuzung-ideen/issues)

---

## Worum geht es?

Vor der Volksschule Aspern treffen morgens zwischen **07:40 und 08:00 Uhr** große Kindergruppen auf starken Durchzugs-, Bus- und Abbiegeverkehr. Statt Meinungen gegeneinander zu stellen, rechnen wir konkrete Umbau-Ideen in der mikroskopischen Verkehrssimulation **Eclipse SUMO** durch und machen sie im Browser interaktiv in **3D** vergleichbar:

- **14 durchgerechnete Szenarien** in 5 Ausbaustufen (*Heute*, *Neue Ampelschaltung*, *Kleiner Kreisverkehr*, *Turbokreisverkehr*, *Dorfplatz Aspern* inkl. *Grüner Siegesplatz* und *Ampel Biberhaufenweg Nord*).
- **Mehrfach-Simulation statt Einzelzufall:** Jede Variante wird über **5 Zufalls-Seeds** und **3 Routenzuweisungen** gerechnet, damit Ausweichverkehr in Wohnstraßen, Bus-Fahrzeiten (26A, 92A, 93A, 97A) und geteilte Grünphasen transparent sichtbar werden.
- **3D-Ansicht & Zoom-Out-Verkehrskarte:** Echte Wiener Gebäudekubaturen (Open Data), ein eigenes Blender-Modell der Volksschule Aspern, **Sommer- und Wintermorgen-Beleuchtung** (Dezember, 07:45) sowie eine beim Herauszoomen einblendende **5-Seed-Verkehrskarte**.
- **Stadtstraße Aspern im Realitätscheck:** Einordnung der offiziellen UVP-Zahlen (Wachstum durch Seestadt Nord) und SUMO-Sensitivitätstest für mögliche Entlastungs- oder Wachstumsszenarien ab 2027.

> **Wichtiger Hinweis zur Einordnung:** Viele Eingangsgrößen (u. a. genaue Kinderzahlen, reale Ampelprogramme und lokale Abbiegeströme) beruhen derzeit auf offenen Daten, Schätzungen und punktuellen Vor-Ort-Beobachtungen. Die Seite kennzeichnet Annahmen offen — echte Zähldaten und Korrekturen sind jederzeit über [GitHub Issues](https://github.com/tomw1808/aspern-kreuzung-ideen/issues) willkommen.

---

## English Summary

This open-source repository combines a wide-area **Eclipse SUMO** microscopic traffic simulation (`sim/wide/`) with a zero-framework **TypeScript + Three.js + Vite** interactive 3D showcase (`game3d/`) for the primary school junction at **Asperner Heldenplatz, Vienna (22nd district)**.

It is intentionally built to be **reusable and AI-agent-friendly**: you can fork it and adapt the pipeline to evaluate traffic, pedestrian safety, roundabouts, or greening concepts for another problematic junction in Vienna or anywhere using OpenStreetMap data. See [`AGENTS.md`](AGENTS.md) for the adaptation playbook.

---

## Lokal starten (3D-Webseite)

Voraussetzung: Node.js ≥ 20.

```bash
cd game3d
npm ci
npm run dev
```

Die Webseite läuft anschließend unter `http://localhost:5173/`.

### Tests & Produktions-Build

```bash
cd game3d
npm run build      # TypeScript-Prüfung + Vite-Build nach game3d/dist/
npm test           # 12 Vitest-Suiten (Mikrosimulation, Signale, Heatmap, Seite)
```

---

## Verkehrssimulation (Eclipse SUMO)

Die mikroskopische Simulation liegt in [`sim/wide/`](sim/wide/README.md) (entwickelt und geprüft mit **Eclipse SUMO 1.27.1** und Python ≥ 3.11):

```bash
python3 -m venv sim/.venv
source sim/.venv/bin/activate
pip install -r sim/requirements.txt
```

- Netz-Patches und Varianten: `sim/wide/concepts/`
- Verifizierte 5-Seed-Ergebnisse (JSON): `sim/wide/results/`
- Export nach `game3d/public/data/`: `game3d/tools/export.py` und `game3d/tools/export_heatmap.py`
- 3D-Gebäudemodell Volksschule (Blender 5.x): `game3d/blender/make_school.py`

---

## Projektstruktur

```text
├── game3d/                  # Interaktive 3D-Webseite (TypeScript, Three.js, Vite)
│   ├── blender/             # Prozedurales Blender-Skript für die Volksschule Aspern
│   ├── dressing/            # 3D-Ausstattung pro Variante (Bäume, Schanigarten, Markt, Inseln)
│   ├── public/              # Statische Assets (5-Seed-Daten, GLB-Modell, anonymisierte Fotos, Fonts)
│   ├── src/                 # 3D-Welt, Web-Worker-Mikrosimulation, UI & Benchmark-Tabelle
│   ├── tests/               # Automatisierte Vitest- & Seiten-Checks
│   └── tools/               # SUMO -> 3D- und Heatmap-Exporter
├── sim/wide/                # Eclipse-SUMO-Weitraummodell (Netze, Patches, 5-Seed-Ergebnisse)
├── data/                    # Öffentliche Ausgangsdaten (Unfälle, Zählstellen, Quellen, OSM)
├── docs/                    # Methoden-Referenz und Sprachstil
├── api/submit.ts            # Optionale Vercel-Serverless-API: Webformular -> GitHub Issue
├── vercel.json              # Vercel-Build-Konfiguration (game3d/dist + /api/submit)
├── .github/workflows/       # Automatisches GitHub-Pages-Deployment (pages.yml)
├── AGENTS.md                # Leitfaden für eigene Kreuzungen (auch mit Coding-Agents)
└── CONTRIBUTING.md          # Mitmachen: Ideen, echte Zähldaten & Pull Requests
```

---

## Hosting auf Vercel (inkl. Webformular ohne GitHub-Konto)

Auf **GitHub Pages** öffnet „Idee oder Daten schicken“ direkt die GitHub-Issues. Wenn du das Repo zusätzlich auf **Vercel** verbindest (`vercel.json` ist fertig eingerichtet), schaltet sich im Modal automatisch das integrierte 3-Felder-Webformular (`/api/submit`) frei — ohne GitHub-Konto für Bürger:innen.

Umgebungsvariablen in Vercel (*Project Settings → Environment Variables*):

| Variable | Pflicht | Zweck |
|---|---|---|
| `GITHUB_TOKEN` | Ja | Fine-Grained PAT mit **ausschließlich** `Issues: Read and write` auf dem Ziel-Repo |
| `GITHUB_REPO` | Optional | Standard: `tomw1808/aspern-kreuzung-ideen` (oder ein privates Triage-Repo wie `tomw1808/aspern-inbox`) |
| `PUBLIC_ISSUES` | Optional | `false` setzen, falls an ein privates Triage-Repo gesendet wird (Standard: `true`) |
| `TURNSTILE_SITE_KEY` | Optional | Cloudflare Turnstile Site Key (unsichtbarer Bot-Schutz im Formular) |
| `TURNSTILE_SECRET_KEY` | Optional | Cloudflare Turnstile Secret Key (serverseitige Prüfung) |

Jede Einsendung über das Formular wird automatisch bereinigt (kein rohes HTML, keine externen Bild-Embeds), per IP-Rate-Limit & Honeypot geschützt und mit dem Label **`eingereicht`** (plus `idee` oder `daten`) zur manuellen Sichtung angelegt.

---

## Mitmachen / Eigene Kreuzung bauen

- **Idee oder Zähldaten für Aspern?** Einfach ein [Issue öffnen](https://github.com/tomw1808/aspern-kreuzung-ideen/issues) — Programmierkenntnisse sind nicht nötig. Details in [`CONTRIBUTING.md`](CONTRIBUTING.md).
- **Eine andere Kreuzung simulieren?** Schau in [`AGENTS.md`](AGENTS.md) für die Struktur, Qualitätsprüfungen und wie du die Pipeline auf eine neue Adresse überträgst.

---

## Lizenz & Datenquellen

- **Code, Skripte & 3D-Quelltext:** [MIT-Lizenz](LICENSE)
- **Geodaten Stadt Wien:** Stadt Wien – [data.wien.gv.at](https://data.wien.gv.at) (Luftbild, Baumkataster, Flächen-Mehrzweckkarte, Bauwerke), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de), bearbeitet.
- **Straßennetz & weitere Kartendaten:** © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright), ODbL.
