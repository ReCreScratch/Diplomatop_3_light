# Test 7: Landung

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Landung auf leerer Hauptstadt:** Zug 1: Rot (6) sticht vom Hafen in See. Zug 2: Landung auf Blaus leerer Hauptstadt, Eroberung (3), 3 bleiben.
2. **Landung gegen Verteidiger:** Zug 2: Rot (8) landet, als Transport mit Kampfwert 0,25: 2 Schaden gegen Blaus 1 Division, Rot verliert 1, rückt ein und erobert (2), 5 bleiben.
3. **Landung wird abgewehrt:** Zug 2: Rot (4) landet gegen Blau (5) und geht unter; Blau verliert 1.
4. **Landung ohne Entscheidung:** Zug 2: Rot (6) gegen Blau (3): Rot behält 3 und bleibt auf See, Blau behält 2.
5. **Insel wird von drei Seiten gestürmt:** Zug 2: Gelb (8), Rot (10) und Violett (8) landen auf Blaus Insel (6). Gelb und Rot werden zurückgeworfen (2 und 6 übrig), Violett nimmt die geschwächte Insel und erobert sie (5 übrig).
6. **Angriff von Land und See zugleich:** Zug 2: Gelb (8) landet bei Blau (5): Blau behält 3, Gelb 3 auf See. Rot (5) greift über Land an, siegt und erobert (1 übrig).
7. **Landung aus dem Verbund:** Zug 2: Rot fährt verbunden (2 Schiffe + 4 Divisionen). Zug 3: die Armee landet allein und erobert (3 übrig), die Verbindung endet, die Flotte bleibt auf See.
8. **Abgefangen und trotzdem gelandet:** Zug 2: Blaus Flotte (2) greift Rots Transport (10) zuerst an: 8 Divisionen sinken, die Flotte verliert nichts. Die letzten 2 landen danach trotzdem und erobern Blaus leere Stadt (1 übrig).
