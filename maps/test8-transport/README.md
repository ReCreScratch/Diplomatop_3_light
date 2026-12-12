# Test 8: Transport und Verbund

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Flotte versenkt Transport:** Zug 1: Rot (5) sticht in See, Blau baut 3 Schiffe. Zug 2: Blaus Flotte greift den Transport an (12 Schaden gegen 5 Trefferpunkte): Rot ist weg, die Flotte verliert nichts.
2. **Verbund und Tank-Regel:** Zug 1: Rot sticht mit 4 Divisionen in See und baut 2 Schiffe auf demselben Feld; Blau baut 2 Schiffe. Zug 2: Rot verbindet Flotte und Armee und zieht 1 Feld (verbunden nur 1). Zug 3: Blau greift an – der Schaden (8) trifft zuerst die Schiffe, die Armee bleibt heil; Blaus Flotte ist vernichtet.
3. **Flotte schützt Armee, Restschaden kommt durch:** Zug 2: Rot (3 Schiffe, 12 Schaden) gegen Blaus 2 Schiffe + 4 Divisionen auf einem Feld: 8 Schaden versenken die Schiffe, die restlichen 4 die Armee. Rot behält 1 Schiff.
4. **Verbund greift an:** Zug 2: Blau verbindet 3 Schiffe + 4 Divisionen und zieht. Zug 3: der Verbund greift Rot (2 Schiffe) an, verliert 2 Schiffe, die Armee bleibt heil; beide rücken zusammen nach.
5. **Verbund wird von zwei Flotten angegriffen:** Zug 2: Blau (2 Schiffe + 5 Divisionen verbunden). Rot (1) geht unter, kostet aber 1 Schiff. Violett (2) versenkt das letzte und 4 Divisionen; beide überleben: Blau 1 Division ohne Schutz, Violett 1 Schiff auf seinem Feld.
6. **Transport gegen Transport:** Zug 2: Rot (8) greift Blau (4) auf See an, beide nur mit 0,25: Rot behält 7, Blau 2, keiner rückt vor.
7. **Hafenblockade hält:** Zug 1: Blau legt 1 Schiff vor Rots Hafen. Rot (8) läuft dagegen aus: 2 Schaden reichen nicht, Rot verliert 4 und bleibt im Hafen.
8. **Hafenblockade wird durchbrochen:** Wie davor mit 20 Divisionen (5 Schaden): das Schiff sinkt, 16 stechen in See.
9. **Flotte jagt zwei Transporte:** Rot sticht mit 3 und 4 Divisionen in See. Blau (2 Schiffe) versenkt in Zug 2 den ersten, in Zug 3 den zweiten Transport, ohne ein Schiff zu verlieren.
