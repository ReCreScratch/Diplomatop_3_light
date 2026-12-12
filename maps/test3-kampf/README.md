# Test 3: Kampf – zwei Armeen

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Kampf: Angreifer klar stärker (10 gegen 4):** Zug 1: Rot (10) schlägt Blau (4) auf freiem Feld, 6 überleben und rücken nach. Zug 2: weiter in Blaus Hauptstadt (Kosten 2), 4 bleiben.
2. **Kampf: gleich stark (4 gegen 4):** Beide Armeen werden vernichtet; niemand rückt nach.
3. **Gewaltmarsch-Angriff (10 gegen 4):** Gelb marschiert 3 Felder im Gewaltmarsch (Kampfwert 0,5 je Division = 5 Schaden), Orange (4) wird vernichtet, Gelb behält 6.
4. **Gewaltmarsch: beide überleben:** Gelb (10, Gewaltmarsch) gegen Orange (8): Gelb behält 2, Orange 3 – beide überleben, Gelb bleibt auf dem Feld, von dem es kam.
5. **Gegenseitiger Angriff, der Erste scheitert:** Blau (4) und Rot (6) greifen einander an. Blau ist zuerst dran und fällt; Rots übrige 2 führen ihren Befehl trotzdem aus und erobern Blaus leere Stadt (1 übrig).
6. **Gegenseitiger Angriff, der Erste siegt:** Wie davor, aber Blau (5) schlägt Rot (3), bevor Rot dran ist, und erobert die Stadt. Rots Befehl entfällt („Armee existiert nicht mehr“).
7. **Verteidiger zieht nur zum Teil ab:** Blau (6) zieht 4 in die Stadt ab; Rot (3) trifft nur noch auf 2 und siegt mit 1.
8. **Verteidiger im Gewaltmarsch:** 4 gegen 4, aber Blau steht im Gewaltmarsch (Kampfwert 0,5): Blau fällt, Rot behält 2.
9. **Beide im Gewaltmarsch:** 4 gegen 4, beide mit Kampfwert 0,5: beide behalten 2, Rot bleibt auf seinem Feld.
