#!/usr/bin/env python3
"""Insert the scorecard table into concepts/README.md between the TABELLE markers.
    python3 sim/wide/tools/readme_table.py"""
import re
from pathlib import Path

import scorecard

COLS = [("today", "Heute"), ("k1_ordnen", "K1"), ("k1_ordnen_wohnfilter", "K1 mit Filtern"),
        ("k1_ohne_freihalten", "K1 ohne Freihalten"),
        ("k2_gruener_platz", "K2 (1. Fassung, Stand 0392a85)"), ("k2b_gruener_platz", "K2b"), ("k2c_gruener_platz", "K2c"),
        ("k2d_busspur", "K2d Busspur"), ("k2d_busvorrang", "K2d"), ("k2d_busvorrang_wohnfilter", "K2d mit Filtern"),
        ("k2d_busvorrang_wohnfilter_zach", "K2d mit Filtern und Abbiegeverbot"),
        ("k2d_busvorrang_wohnfilter_rechts", "K2d mit Filtern, Rechtsabbieger ohne Busverkürzung"),
        ("k2d_busvorrang_wohnfilter_zach_rechts", "K2d mit Filtern und Abbiegeverbot, Rechtsabbieger ohne Busverkürzung"),
        ("k2b_verdunstung", "K2b, −10 % Verkehr"),
        ("k3_busschleuse", "K3 (Stand 0392a85)")]
README = Path(__file__).resolve().parents[3] / "concepts" / "README.md"
NOTE = ("\n\nModellprüfung: Ein Teleport bedeutet, dass ein Fahrzeug fünf Minuten nicht weiterkam und das Modell es"
        " versetzt hat. Das ist ein Fehler im Modell, kein Ergebnis. Für „Heute“ gilt bis zur Messung der Ampelzeiten"
        " vor Ort eine Zwischenregel: In der Schulweg-Spitze darf in 4 von 5 Läufen kein Bus versetzt werden. Der eine"
        " Bus im fünften Lauf stand hinter einer Blockade im Knoten Biberhaufenweg/Benjowskigasse (07:52–07:57)."
        " Dieser Fall wird mit dem gemessenen Signalplan erneut geprüft.\n\n"
        "Radfahrer an der Südost-Ecke: Dort gibt es keine eigene Radampel (Thomas, 16. Dezember). Der gemeinsame"
        " Geh- und Radweg endet, es gibt nur den Schutzweg mit Ampel und Taster. In „Heute“ queren die Radfahrer"
        " deshalb mit der Fußgängerampel. Die Konzepte K1 bis K3 haben die eigene Radampel aus dem alten Modell"
        " übernommen; bei der nächsten Rechnung wird das angeglichen.\n\n"
        "Zwischenzeiten: Die Ampelpläne von K1, K2b, K2c und K2d lassen zwischen dem Ende einer Freigabe und dem"
        " Beginn einer kreuzenden Freigabe genug Zeit zum Räumen. Für Fußgängerinnen und Fußgänger sind 0,8 m/s"
        " angesetzt (Gruppen von Schulkindern), für Autos 3 s Gelb und 7 m/s beim Abbiegen bzw. 10 m/s geradeaus."
        " Ein Auto, das bei Grün ohne Halt an den Schutzweg heranfährt, ist dabei berücksichtigt. Diese Annahmen"
        " sind noch nach RVS 05.04.32 zu prüfen. Die Zeit stammt zuerst aus den Fußgängerphasen, die dafür später"
        " beginnen oder früher enden (mindestens 10 s Grün). Wo das nicht reicht oder Gruppen nicht mehr in einer"
        " Grünphase über die Straße kommen, wird der Umlauf länger: K2b, K2c und K2d von 120 auf 133 s, abends K2b von"
        " 139 auf 149 s und K2c/K2d von 149 auf 159 s. Der Schutzweg Ost behält dort 17 s Grün, weil bei 13 s Gruppen"
        " von bis zu 45 Kindern nicht mehr in einer Grünphase hinüberkamen. In K1 bleibt das"
        " Grün über den 16 m langen Schutzweg Ost bei 18 s. Die Phase für Rechtsabbieger von Süden nach Osten läuft"
        " deshalb vor dieser Fußgängerphase; so deckt die Radphase den größten Teil der Räumzeit ab. Der Umlauf von"
        " K1 wird 138 statt 120 s. Der heutige Plan bleibt unverändert und erhält die gemessenen Zeiten.\n\n"
        "Wohnstraßen und Hauptkreuzung: Mit den längeren Zwischenzeiten bekommt in K2d die Linksabbiegung von Osten"
        " nach Süden mehr Grün. Mehr Fahrten wählen dann die Hauptkreuzung statt der Wohnstraßen: weniger"
        " Kfz-km in Wohnstraßen, aber mehr Zeitverlust an der Zufahrt Siegesplatz. Beide Zeilen gehören zusammen.\n\n"
        "Abendspitze K2c und K2d: Der Rückstau in der Aspernstraße hängt davon ab, wie der Umlauf der"
        " Hauptkreuzung zum angenommenen 90-s-Plan der Kreuzung Aspernstraße/Erzherzog-Karl-Straße/Hausfeldstraße"
        " liegt. Diese Ampel ist noch nicht vermessen. Mit einem um 30 s oder 60 s verschobenen Plan blieb K2c in"
        " keinem von fünf Läufen stecken, mit dem heutigen Modellplan in drei. Die Abendwerte von K2c und K2d sind"
        " deshalb unsicher, bis die Zeiten dieser Kreuzung gemessen sind.\n\n"
        "Kinder: Die verbleibenden Konflikte liegen in allen Konzepten an zwei Stellen. Die erste ist der Schutzweg"
        " ohne Ampel über den Südwest-Arm am Knoten Biberhaufenweg, mit etwa 35 Konflikten je Morgen, davon 20–23"
        " mit Kindern. Die zweite ist der Schutzweg mit Polizeiregelung, mit etwa 10 Konflikten. Keines der Konzepte"
        " ändert bisher etwas an diesen Stellen. An der Hauptkreuzung selbst gibt es mit den neuen Zwischenzeiten in K2"
        " keinen Konflikt mit Kindern mehr. Der längere Umlauf macht den Weg über die Hauptkreuzung aber weniger"
        " attraktiv: Weniger Familien gehen dort, die übrigen über den Schutzweg ohne Ampel. Deshalb sinkt der Anteil"
        " voll geschützter Kinder, obwohl die Kreuzung sicherer ist; die Konflikte je 100 Kinder bleiben etwa gleich."
        " Die Zeile mit fester Aufteilung der Familien zeigt die Wirkung der Planung allein.\n\n"
        "K1, Querung Südwest: Die wenigen Konflikte mit Kindern sind ein Fehler im Modell. Ein Radfahrer bleibt auf der"
        " schrägen Radverbindung in der Kreuzung stehen, weil am Ende seines Weges Kinder auf die Querung Südwest"
        " warten. Ein Auto wartet hinter ihm und quert erst später, wenn die Kinder schon gehen. Das wird im"
        " Grundmodell geklärt.\n\n"
        "K2d mit Filtern (beide Fassungen): Die Filter leiten den Schleichverkehr auf einen einzigen Abbiegestrom um,"
        " nämlich vom Siegesplatz nach rechts in Richtung Nordwesten (etwa 520 statt 320 Autos in der Schulweg-Spitze)."
        " Diese Ampel ist dafür zu kurz. Etwa 105 Autos kommen bis zum Ende der Messung nicht an, und der Stau reicht über"
        " einen Kilometer in die Groß-Enzersdorfer Straße zurück. Die Teleports in diesen Spalten stammen aus diesem Stau."
        " Die Fassungen „Rechtsabbieger ohne Busverkürzung“ prüfen, ob es reicht, diese Phase für den Bus nicht mehr zu"
        " verkürzen. Eine solche Änderung gilt als angenommen, wenn an den Querungen c0–c3 nicht mehr Konflikte"
        " entstehen als in derselben Fassung ohne sie, keiner davon mit Kindern, und der Anteil voll geschützter Kinder"
        " bei fester Aufteilung der Familien (eigene Zeile) nicht sinkt. Die feste Aufteilung trennt die Wirkung der"
        " Planung von der angenommenen Wegewahl der Familien. Beide Fassungen erfüllen das.\n\n"
        "K2 (1. Fassung, Stand 0392a85): Diese Fassung ist durch K2b überholt. Abends blockiert die Kreuzung, weil"
        " Südwest → Siegesplatz und Nord → Siegesplatz gleichzeitig in den einen Fahrstreifen fahren. Die Zahlen werden"
        " nicht mehr neu gerechnet.\n\n"
        "K2d Busspur: Die Busspur ist nur über zwei stehende Fahrstreifen erreichbar. Die Busse kommen von der Haltestelle"
        " am rechten Fahrbahnrand und müssen auf 29 m zwei Fahrstreifen queren. In der Schulweg-Spitze bleiben sie in"
        " zwei von fünf Läufen hängen.\n\n"
        "K3 (Stand 0392a85): Die Umleitung über die Wohnstraßen bricht zusammen (Benjowskigasse, Haberlandtgasse,"
        " Pilotengasse, Langobardenstraße). Die Teleports stammen aus diesem Stau. Die Zahlen zeigen daher nur die"
        " Größenordnung. K3 wird nicht weiterverfolgt und nicht mehr neu gerechnet.\n")

table = scorecard.table([c for c, _ in COLS], [t for _, t in COLS]).replace("today", "Heute") + NOTE
text = README.read_text()
text, found = re.subn(r"(<!-- TABELLE START -->\n).*?(<!-- TABELLE ENDE -->)", lambda m: m.group(1) + table + "\n" + m.group(2),
                      text, flags=re.S)  # also matches an empty block between the markers
if found != 1:
    raise SystemExit("TABELLE markers not found in " + str(README))
README.write_text(text)
print("Tabelle eingefügt:", README)
