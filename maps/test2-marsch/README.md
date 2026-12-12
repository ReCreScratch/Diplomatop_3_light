# Test 2: Marsch

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Gewaltmarsch durch feindliche Hauptstadt:** Zug 1: Gewaltmarsch über 3 Felder an Blaus leerer Hauptstadt vorbei – dort wird nicht erobert. Zug 2: Gewaltmarsch aus, ein Feld weiter in Gelbs Hauptstadt (Eroberung, Kosten 2).
2. **Ziel ist schon weggezogen:** Blau zieht in seiner Reihenfolge zuerst ab; Rot (später dran) rückt auf das leere Feld, kein Kampf.
3. **Marschbefehl über mehrere Züge:** Ein einziger Befehl über 4 Felder: Rot rückt jede Runde ein Feld vor (grüne Auto-Züge im Protokoll), in Zug 4 Eroberung (Kosten 3). Du kannst unterwegs einen Halt-Befehl geben.
4. **Armee teilen:** Zwei Befehle für eine Armee (10): 4 ziehen nach Westen (erobern, 1 bleibt), 6 nach Osten (erobern, 2 bleiben).
5. **Zwei Armeen vereinigen sich:** Beide Armeen (3 und 4) ziehen aufs mittlere Feld und werden zu einer Armee (7).
6. **Rekrutieren und sofort ziehen:** Blau rekrutiert 6 Divisionen (30 Gold) und zieht noch im selben Zug damit los: Eroberung, 3 bleiben.
7. **Gewaltmarsch wird unterwegs gestoppt:** Rot (8) will 2 Felder weit, trifft aber auf dem ersten auf Blau (2): Kampf, 6 übrig, der Zug endet dort.
8. **Kampf beendet den Marschbefehl:** Rot (8) marschiert 3 Felder weit. Zug 2: Kampf gegen Blau (3), 5 übrig – der Rest des Marsches verfällt.
