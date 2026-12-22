# Zwei mögliche Ampelprogramme am Siegesplatz

**Bei beiden Programmen versetzt SUMO Busse.** Für einen Vergleich der Busfahrzeiten reicht dieser Test mit Startwert 3876 deshalb nicht aus. Bis zur Messung vor Ort bleibt das getrennte Grün voreingestellt. Am Abend sinkt der Rückstau bei beiden Programmen. In der Früh beenden bei gemeinsamem Grün nur 386 Fahrten über die Zufahrt ihre Fahrt. Die kürzere mittlere Verzögerung gilt nur für diese Fahrten.

| Zeit | Programm | Rückstau max. (m) | Zeitverlust (s) | Angekommen | Versetzt (davon Busse) | Grünphasen mit stehendem Pkw auf Schutzweg 3 | Längster Stillstand (s) | Abbiegekonflikte |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Schulweg | Bisher | 241 | 177,3 | 589 | 14 (0) | 3/8 | 348,5 | – |
| Schulweg | Getrennt | 177 | 183,4 | 579 | 23 (1) | 6/25 | 300 | – |
| Schulweg | Gemeinsam | 141 | 154,5 | 386 | 11 (0) | 4/25 | 417 | 40 |
| Abend | Bisher | 416 | 492,8 | 404 | 159 (7) | 3/10 | 600,5 | – |
| Abend | Getrennt | 200 | 146,2 | 627 | 48 (0) | 2/15 | 395,5 | – |
| Abend | Gemeinsam | 128 | 153,0 | 442 | 70 (2) | 3/15 | 411,5 | 14 |
| Nacht | Bisher | 23 | 75,8 | 57 | 0 (0) | 0/10 | ≤120 | – |
| Nacht | Getrennt | 22 | 75,5 | 57 | 0 (0) | 0/15 | ≤120 | – |
| Nacht | Gemeinsam | 30 | 76,2 | 57 | 0 (0) | 0/15 | ≤120 | 4 |

Rückstau, Zeitverlust und abgeschlossene Fahrten beziehen sich auf die Zufahrt Siegesplatz. Die übrigen Werte gelten für den Schutzweg oder das gesamte erfasste Netz. [Bisher](../before-lane-repair/) bezeichnet den Stand vor der Fahrstreifenkorrektur. Die beiden neuen Programme verwenden drei allgemeine Fahrstreifen und 120 Sekunden Umlaufzeit. Der Schutzweg bekommt 12 Sekunden Grün, in der Früh in jedem Umlauf, sonst in jedem zweiten. Diese Häufigkeit und die Zeiten sind Annahmen.

[Getrennt](separate/) behält die bisherige Reihenfolge. [Gemeinsam](note21/) beginnt mit den Gruppen 1 und 2, dann folgen 7 und 2, danach 4 und 5 mit dem angeforderten Fußgängergrün und schließlich 5 und 6. Die Radphase bleibt erhalten. Gruppe 4 muss bei gleichzeitigem Grün den Fußgängern Vorrang geben. Als Abbiegekonflikt zählt jedes Fahrzeug aus Nordwesten einmal, wenn es mit mindestens 0,5 m/s über den Schutzweg fährt und gleichzeitig jemand darauf geht. Das sagt nichts über den Abstand zur Person aus.

In der Früh stehen bei getrenntem Grün in sechs Umläufen Linksabbieger vom Siegesplatz auf dem Schutzweg, bei gemeinsamem Grün in vier. Die Dateien `*-crossing.csv` nennen je Grünphase die Fahrzeuge unter 0,5 m/s auf dem Schutzweg selbst. Die Spalte ganz rechts zählt nur Pkw. Die allgemeine Kennzahl im JSON erfasst auch Fahrzeuge im Kreuzungsbereich. Die Dateien `*-stands.csv` enthalten Stillstände unter 0,1 m/s über mehr als 120 Sekunden einschließlich Vorlauf und Nachlauf. Ein langer Halt allein belegt keine gegenseitige Blockade.

Die Dateien `*-events.csv` nennen Fahrzeug, Fahrstreifen, Zeitpunkt und Grund jeder Versetzung vor und nach der Änderung. Bei getrenntem Grün trifft es in der Früh den 98A auf dem Biberhaufenweg. Bei gemeinsamem Grün trifft es am Abend den 26A und den 93A.

## Warum der 92A am Polizeischutzweg stand

Der [Zwischenlauf mit drei Fahrstreifen und bisheriger Ampel](../three-general/) ergab in der Früh 50 Versetzungen. Am Asperner Heldenplatz waren es zehn Pkw und zwei Lkw, auf der Aspernstraße sechs Pkw und ein Lkw, auf dem Biberhaufenweg fünf Pkw und zwei Busse. Auf die Hauptkreuzung samt Radzufahrten entfielen drei Pkw und sechs Fahrräder. Weitere Pkw entfielen auf die Oberdorfstraße (4), Langobardenstraße (2), Eisenhutgasse (1), Hausfeldstraße (1) und andere Kreuzungen (7).

Der 92A Richtung Osten stand von Sekunde 2536 bis 2835,5 vor dem Schutzweg Richtung Norden. Die Polizei gab in dieser Zeit 68,5 Sekunden frei. In Gegenrichtung passierten 24 Fahrzeuge den Schutzweg. Die Schlange reichte vom 92A über vier versetzte Pkw bis zum 93A zurück. Diese sechs Fälle könnten mit der Fahrstreifenführung zusammenhängen.

Nach dem Schutzweg bleiben 14,14 m bis zur Kreuzung. Das Modell führt die einzige Fahrspur von dort nur auf den inneren Streifen des 8,90 m langen Anschlusses. Im anschließenden Abschnitt war der innere Fahrstreifen während der gesamten 299,5 Sekunden belegt, der äußere nur 42,5 Sekunden. Eine zusätzliche Verbindung nach außen für Rechtsabbieger ist ungeprüft. Die OSM-Daten zeigen zwei Fahrstreifen Richtung Norden mit den Pfeilen links und rechts. Die Beobachtung zum reinen Rechtsabbiegen am Rand betrifft die Gegenrichtung. Die Verbindung blieb in diesen Vergleichsläufen unverändert.

## Der kürzere Rückstau bei gemeinsamem Grün erklärt sich zum Teil durch andere Routen

In der Reihenfolge der Gruppen 1 bis 7 ergeben sich bei getrenntem Grün 22, 49, 12, 27, 52, 69 und 17 Sekunden, bei gemeinsamem Grün 22, 44, 12, 27, 52, 37 und 17 Sekunden. Bei Gruppe 3 entfällt außerhalb der Frühspitze jeder zweite Aufruf. Die 17 Sekunden für die Linksabbieger bleiben gleich. Für die Fahrt nach Nordwesten sinkt die Grünzeit um 32 Sekunden.

In der Früh ändern sich die abgeschlossenen Fahrten nach Nordwesten von 427 auf 257 und nach Südwesten von 152 auf 129. Von den bisherigen Fahrten über diese Zufahrt enden 198 auf anderen Routen, fünf kommen hinzu. Am Abend ändern sich die beiden Zahlen von 432 auf 275 und von 195 auf 167. 139 Fahrten enden auf anderen Routen, 48 bleiben unvollendet, zwei kommen hinzu. Die Nachfrage ist jeweils gleich.

## Zwei Fahrstreifen nach Norden ab der Kreuzung am Biberhaufenweg

Im [anschließenden Test](northbound/) mit getrenntem Grün erreichen Fahrzeuge vom Biberhaufenweg aus beide Fahrstreifen. Die Gegenrichtung bleibt unverändert. In der Früh sinken die Versetzungen von 23 auf 9, bei Bussen von einer auf null. Die Zufahrt Siegesplatz erreicht 128 m Rückstau, 139,6 Sekunden Zeitverlust und 578 abgeschlossene Fahrten. In keiner der 25 Grünphasen steht ein Pkw auf Schutzweg 3. Damit fehlt der in Notiz 12 beschriebene regelmäßige Rückstau. Thomas beobachtet vor Ort keine minutenlangen Stillstände. Alle Versetzungen und Stillstände über 120 Sekunden bleiben Modellfehler.

Hinter den Bussen an der Haltestelle 5702 standen [zwei unmittelbar folgende Pkw](northbound/stop-waits.csv) im Median 15,25 Sekunden, höchstens 27 Sekunden. Nach der Abfahrt waren es noch 1 bzw. 1,5 Sekunden (Median und Maximum). Die Auswertung erfasst den nächsten Pkw innerhalb von 30 m hinter der Busfront bei weniger als 0,1 m/s. Sie berücksichtigt beim 92A auch den linken Fahrstreifen in den letzten zwei Sekunden des Halts. Die kleine Stichprobe erlaubt keine allgemeine Aussage.

Der [längste Rückstau je Umlauf](northbound/arm.csv) reicht zweimal fast über den ganzen Südwestarm. Gemessen wird ab der Haltelinie am Biberhaufenweg über beide Fahrstreifen bis zur Fahrzeugfront am Ende der Schlange. Wie bei den übrigen Zufahrten zählen Fahrzeuge unter 2 m/s mit höchstens 22,5 m Abstand zwischen den Fronten. Zwischen 07:50 und 07:54 liegen die beiden Höchstwerte bei 106,0 und 101,1 m. Der Rückstau kann den Schutzweg vor Beginn der Grünphase erreichen.

Am Knoten bei der Löwenschule stehen bei Sekunde 3330 und 3440 dieselben Fahrzeuge auf den internen Verbindungen 9 und 35 zur Langobardenstraße Richtung Westen. Auch die Straßenbahn steht auf Verbindung 6. Der 97A wartet vor dem Knoten trotz insgesamt 69 Sekunden Grün während seines Halts. Die Schlange reicht zum 93A am Asperner Heldenplatz zurück. Er steht von Sekunde 3290,5 bis 3550,5. Am Biberhaufenweg wartet der Linksabbieger S-W.11 auf die volle Straße. Dahinter stehen S-E.11 und der 92A. Dessen Halt von Sekunde 3393,5 bis 3559,5 liegt nach dem Ende der Polizeiregelung. Zu prüfen sind die Freigaben, Räumzeiten und die gemeinsame Ausfahrt der Verbindungen 9 und 35 mit der Straßenbahn am Knoten bei der Löwenschule.
