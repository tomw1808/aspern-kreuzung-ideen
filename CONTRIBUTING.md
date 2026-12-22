# Mitmachen / Contributing

Jeder Beitrag hilft — ob du Anrainer:in, Elternteil, Verkehrsplaner:in oder Entwickler:in bist.

## 1. Ohne Programmierkenntnisse: Ideen & echte Daten einreichen

Öffne einfach ein **[GitHub Issue](https://github.com/tomw1808/aspern-kreuzung-ideen/issues/new/choose)**:

- **💡 Neue Idee für die Kreuzung:** Beschreibe kurz, was sich ändern soll (z. B. Ampelphase, Lage eines Schutzwegs, Abbiegeverbot, Radweg, Begrünung) und welches Problem es löst. Wir prüfen jede Idee nach denselben Maßstäben: Kommen Kindergruppen sicher hinüber, und was passiert mit Autos, Bussen und Nebenstraßen?
- **📊 Echte Daten & Beobachtungen vor Ort:** Besonders wertvoll sind:
  - Verkehrszählungen (Pkw, Lkw, Rad, Fußgänger:innen)
  - Genaue Ampelprogramme / Phasenzeiten
  - Beobachtungen zu Busverspätungen, Rückstaus oder Gruppengrößen am Schulweg
  - Hinweise auf Fehler in der 3D-Darstellung oder im Straßennetz

Bitte lade **keine** Fotos mit erkennbaren Gesichtern oder Kfz-Kennzeichen hoch (Gesichter und Kennzeichen bitte vorab unkenntlich machen und EXIF-Metadaten entfernen).

---

## 2. Mit Code, SUMO oder Blender beitragen

### Voraussetzungen
- **3D-Webseite (`game3d/`):** Node.js ≥ 20
- **Verkehrssimulation (`sim/wide/`):** Eclipse SUMO ≥ 1.27 und Python ≥ 3.11
- **3D-Gebäude (`game3d/blender/`):** Blender 5.x (headless CLI)

### Qualitäts-Checks vor einem Pull Request

1. **Webseite (`game3d/`):**
   ```bash
   cd game3d
   npm ci
   npm run build
   npm test
   ```
2. **Neue SUMO-Varianten (`sim/wide/`):**
   - Niemals nur einen einzelnen Seed als Endergebnis präsentieren — endgültige Varianten werden über **5 Seeds** (plus Routenzuweisungen) gerechnet und auf **0 Deadlocks / 0 blockierte Fußgänger:innen** geprüft.
   - Vorläufige 1-Seed-Tests bitte immer klar als vorläufig kennzeichnen.
   - Keine externen Web-Requests zur Laufzeit (Schriften, Daten und Assets liegen lokal in `game3d/public/`).
3. **Datenschutz & Urheberrecht:**
   - Nur offene Daten (CC BY 4.0 / ODbL) oder eigene, anonymisierte Fotos committen.
   - Keine Google-Street-View-Bilder als Texturen oder Dateien einchecken.

Danke fürs Mitdenken und Mitbauen!
