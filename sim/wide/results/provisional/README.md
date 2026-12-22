# Vorläufige Prüfung der Busfahrten am 15. Dezember 2026

**Die Fahrzeiten reichen noch nicht für die Wahl einer Variante.** SUMO versetzt Fahrzeuge nach 300 Sekunden Stillstand. Das kann die gemessene Fahrzeit verkürzen. Die Fahrzeiten erfassen nur abgeschlossene Fahrten. Die Empfehlung bleibt unverändert.

Die [Gegenprobe mit drei Fahrstreifen und zwei Ampelprogrammen](signals/README.md) verwendet je einen Startwert. Die folgenden fünf Läufe stammen aus dem älteren Netz.

## Der 92A wechselt nach dem Halt auf den linken Fahrstreifen

**In der Schulweg-Spitze gelang der Wechsel in allen 15 Fällen je Variante.** Die Fahrzeugpositionen im Abstand von 0,5 Sekunden zeigen den Wechsel nach 30 Sekunden Halt an der Haltestelle 5702. Die Zeit bis zum Wechsel enthält auch Wartezeit durch Rückstau. Sie ist eine Obergrenze für die reine Lückensuche.

| Messung nach der Korrektur | Heute | K1 |
|---|---:|---:|
| Mittel | 1,13 s | 1,33 s |
| Median | 0 s | 0 s |
| Höchstwert | 11 s | 12,5 s |

Zuvor stand ein Rechtsabbieger nach einem Überholversuch neben dem Bus. Beide brauchten den jeweils anderen Fahrstreifen. Die längsten gleichzeitigen Stillstände nach dem Halt sanken morgens von 281 auf 3,5 Sekunden (heute) und abends von 298,5 auf 1,5 Sekunden (K1). Bei K2d gibt es hier nur einen Fahrstreifen. Auf dem Abschnitt 85704885 versetzte SUMO morgens bei „Heute“ vor und nach der Korrektur je fünf Fahrzeuge. Im betroffenen Lauf 3876 entfielen beide Versetzungen. Im Lauf 3879 kamen zwei andere dazu. Bei K1 entfiel abends die Versetzung des 92A im Lauf 3879. Im Einzelversuch 3876 wartete der zweite Bus ohne Einfädelhilfe 10,5 Sekunden, ohne Abfahrtsvorrang 0 Sekunden. Die Ankunftszeiten änderten sich mit. Ein einzelner Auslöser lässt sich daraus nicht ableiten.

Die Linien 93A und 98A fahren in beiden Richtungen. An der Haltestelle 8590 bleibt das folgende Fahrzeug beim Ausfahren des Busses zurück. Annahmen zum Blinken, Bremsen und Einfädeln stehen in `../../README.md`. Die Tabelle zählt geplante Fahrten aus `sim/demand/flows.csv`. Die Morgenzeilen betreffen 07:35–08:05 Uhr. Alle 55 Routendateien stimmen mit den Fahrplanzeilen überein.

| Linie und Richtung | Schulweg | Abend | Nacht |
|---|---:|---:|---:|
| 26A Ost / Nordwest | 7 / 7 | 10 / 9 | 4 / 5 |
| 92A Zachgasse / Kaisermühlen | 3 / 3 | 5 / 5 | 4 / 4 |
| 93A West / Süd | 2 / 2 | 4 / 4 | 2 / 2 |
| 97A aus Osten | 3 | 6 | 2 |
| 98A West / Süd | 5 / 3 | 6 / 6 | 4 / 4 |

## Die Busse kommen vom Siegesplatz

**Die OSM-Relation 5229310 führt den 92A von Osten zum Südwestarm.** Beim 97A zeigen 3250295 und 6192373 dieselbe Zufahrt. Die Variante 6192372 kommt von Nordwesten. Thomas bestätigte die Zufahrt von Osten. Der frühere Versuch mit Zufahrt von Nordwesten ist abgeschlossen. Im kurzen Funktionstest ohne Pkw hielten beide Linien 30 Sekunden an 5702. Die Ampel verlängerte einmal um 10 Sekunden. Diese Variante gehört nicht zum Vergleich mit fünf Läufen.

## Der Versuch am Siegesplatz verändert den Abendstau stark

**Dieser frühere Versuch mit Busspur ist überholt.** Die Tabelle vergleicht die OSM-Tags aus `data/osm/junction.osm` mit dem SUMO-Netz von heute Richtung Westen. Thomas bestätigte inzwischen drei allgemeine Fahrstreifen ohne Busspur (Bild 34). Alle drei Wege haben in Gegenrichtung zwei Fahrstreifen. Keiner trägt ein eigenes Tag `bus:lanes`.

| OSM-Weg | Fahrstreifen gesamt / westwärts | Allgemein / öffentlicher Verkehr westwärts | turn:lanes:forward | SUMO westwärts |
|---|---:|---:|---|---|
| 449056620 | 5 / 3 | 2 / 1 | through · through · merge_to_left | 1 und 2 allgemein, 0 Bus, Reisebus, Taxi und Einsatz |
| 961013926 | 5 / 3 | 2 / 1 | through · through · merge_to_left | wie zuvor |
| 449054470 | 4 / 2 | 2 / 0 | left · right | 0 und 1 allgemein |

Die ersten beiden Wege tragen `lanes:psv:forward=1`. Im importierten Netz führt 1 auf 0 und 2 auf 1. Fahrstreifen 0 hat keinen Anschluss. Im Versuch bleiben 0, 1 und 2 durchgehend verbunden. Am Ende mündet 0 zusätzlich in 0. Die bisherigen Verbindungen von 1 auf 0 und 2 auf 1 bleiben dort erhalten. Die Abbiegebeziehungen der Hauptkreuzung bleiben gleich.

| Heute, Lauf 3876 | Rückstau Siegesplatz | Mittlerer Zeitverlust je abgeschlossener Fahrt über die Zufahrt | Abgeschlossene Fahrten über die Zufahrt | Versetzungen gesamt / Busse |
|---|---:|---:|---:|---:|
| Schulweg vorher | 241 m | 177,3 s | 589 | 14 / 0 |
| Schulweg Versuch | 241 m | 180,7 s | 566 | 77 / 5 |
| Abend vorher | 416 m | 492,8 s | 404 | 159 / 7 |
| Abend Versuch | 227 m | 135,1 s | 538 | 82 / 3 |

Morgens kamen 74 Ereignisse hinzu und 11 entfielen. Drei stimmen nach Fahrzeug und laufender Nummer überein. Das ergibt netto 63 zusätzliche Versetzungen. Von den 77 Ereignissen lagen je 14 auf dem Asperner Heldenplatz und innerhalb der Hauptkreuzung, zehn am Biberhaufenweg. 40 fielen in die Nachlaufzeit ab 08:10 Uhr. Die Häufung deutet auf Rückstau im anschließenden Netz hin. Die Zahl abgeschlossener Fahrten über die Zufahrt sank. Die Einzeldaten stehen in [morning-events.csv](lane-repair/morning-events.csv). Auf 961013926 wurde in diesem Lauf weder vorher noch nachher ein Bus versetzt. Der Fehler beim 97A trat zuvor bei K2c und K2d auf. Eine Behebung ist dort noch nicht nachgewiesen.

## Datenstand

**Die Dateien sind Diagnosewerte.** `before-lane-repair` enthält fünf Läufe je Zeitfenster vor dem Fahrstreifenversuch, einschließlich der vier Empfindlichkeitsprüfungen nur am Morgen. `lane-repair` enthält nur den Versuch mit Lauf 3876 für zwei Spitzen. Die interne Bezeichnung in diesen beiden Dateien ist noch `today`. Die frühere Versuchsvariante wurde entfernt.

[Buszeiten mit Spannweiten](before-lane-repair/bus-times.csv) und [Versetzungen](before-lane-repair/teleports.csv) sind gemeinsam zu lesen. 68 von 275 Läufen enthalten nachgewiesene Busversetzungen. Bei 54 weiteren fehlt eine vollständige Zuordnung. Der 97A braucht abends in K2d rechnerisch 645,74 statt 496,74 Sekunden. Die Differenz von 149 Sekunden ist vorläufig. Versetzungen und unterschiedliche Anteile abgeschlossener Fahrten verhindern einen belastbaren Vergleich.

## Der zusätzliche Filter an der Lobaugasse entlastet die Bienefeldgasse im Modell

**Die direkte Zufahrt von Westen allein reicht in K1 nicht aus.** Von der Lobaugasse gelangen weiterhin Autos über die Wimpffengasse in die Bienefeldgasse. Die zweite K1-Variante sperrt auch diese Geradeausfahrt und das Rechtsabbiegen von der Gemeindegasse in die Zachgasse. Beide Linien unterbinden die Einfahrt von Osten in die Wimpffengasse und die Bienefeldgasse sowie das Rechtsabbiegen von der Springenfelsgasse in die Zachgasse. K2d übernimmt das Abbiegeverbot an der Gemeindegasse aus der Ausgangsvariante.

| Schulweg, Mittel aus fünf Läufen | Wohnstraßen (Kfz-km) | Bienefeldgasse | Wacquantgasse | Zachgasse | Zeitverlust je Kfz (s) |
|---|---:|---:|---:|---:|---:|
| Heute | 497,10 | 0 | 115,2 | 34,8 | 238,8 |
| K1 mit bisherigen Filtern | 384,98 | 376,0 | 300,2 | 65,6 | 233,38 |
| K1 Zufahrt von Westen | 372,86 | 101,4 | 0 | 151,4 | 244,02 |
| K1 zusätzlich Lobaugasse und Gemeindegasse | 305,52 | 0,8 | 0 | 68,2 | 262,30 |
| K2d mit bisherigen Filtern und Abbiegeverbot | 382,40 | 381,4 | 320,8 | 67,8 | 288,22 |
| K2d Zufahrt von Westen | 316,44 | 36,2 | 0 | 89,2 | 250,60 |

Die drei Straßenspalten zählen Fahrten je Straße. Die Vergleichsgrenzen liegen bei 50, 165,2 und 84,8 Fahrten. Die geschätzte Nachfrage bleibt gleich. Beobachtete Abbiegezahlen fehlen. Alle im Ausgangsnetz von der B3 aus erreichbaren Straßenabschnitte bleiben im Modell erreichbar. Das gilt auch für den Rückweg. Einzelne Hauseinfahrten bildet das Netz nicht ab. Die Busfahrten und die Verbindungen für Radverkehr und Einsatzfahrzeuge bleiben erhalten.

Am Schutzweg Südwest warten Kinder in der zweiten K1-Variante im Mittel 48,48 Sekunden (48–49). Gegenüber K1 mit bisherigen Filtern beträgt die Differenz 0,00 Sekunden. Das 95-%-Intervall reicht von −0,28 bis +0,28 Sekunden. 35,2 % der Grünphasen sind blockiert (32–36 %). Bei K2d steigt die mittlere Wartezeit um 9,12 Sekunden. Das Intervall reicht von −13,26 bis +31,50 Sekunden. Fünf Läufe erlauben hier keine sichere Aussage.

Die [Einzelprüfung](before-lane-repair/cells.txt) zeigt für jeden Schutzweg die Spannweite und das zweiseitige 95-%-Intervall der fünf paarweisen Differenzen bei gleichem Startwert (t-Verteilung mit vier Freiheitsgraden). Die erste Gegenprobe verwendet die bisherigen Filter, die zweite die Variante ohne Filter. Eine Zunahme gilt als auffällig, wenn die Untergrenze über null liegt. Wegen versetzter Busse bleibt die Gesamtbewertung offen.
