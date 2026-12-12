# Test 6: Flottenkampf

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Flottengefecht:** Blau baut 3 Schiffe und fährt 3 Felder in die Mitte, Violett baut 2 und fährt ebenfalls hin und greift an (Schiff: Kampfwert 4, 4 Trefferpunkte): Violett wird vernichtet, Blau behält 1 Schiff.
2. **Drei Flotten gegen eine:** Zug 1: Blau (6 Schiffe) läuft in die Mitte, Gelb (2), Orange (2) und Rot (3) bauen ringsum. Zug 2: alle drei greifen nacheinander an, Blau 6 → 4 → 2, Rot gewinnt mit 1.
3. **Eine Nation mit drei Flotten:** Zug 2: Rot greift Blau (4) aus drei Häfen mit je 2 an: die erste geht unter, die zweite reißt Blau mit in die Tiefe, die dritte besetzt das freie Feld (2).
4. **Flotte von allen Seiten eingekreist:** Zug 2: fünf Flotten gegen Blau (8): Gelb, Grün, Orange (je 2) gehen unter, Rot (2) und Blaus letzte 2 vernichten sich, Violett (3) nimmt das leere Feld kampflos.
5. **Flotte weicht aus:** Zug 2: Blau (2) ist zuerst dran und fährt weg, Rot (3) stößt ins Leere.
6. **Gegenseitiger Angriff auf See:** Zug 2: Blau (3) greift Rot (4) an und sinkt; Rots letztes Schiff fährt danach auf Blaus leeres Feld.
7. **Flotte teilt sich auf zwei Gegner auf:** Zug 2: Rot (5) greift mit 3 Blau (2) und mit 2 Gelb (1) an und gewinnt beide mit je 1.
8. **Vereinigte Flotte verteidigt sich:** Zug 1: Rot vereinigt 2 + 2 Schiffe. Zug 2: Violett (3) greift an und sinkt, Rot behält 1.
9. **Flotte wird unterwegs gestoppt:** Zug 2: Rot (4) will 3 Felder weit, trifft auf dem zweiten auf Blau (1): Kampf, 3 übrig, die Fahrt endet dort.
