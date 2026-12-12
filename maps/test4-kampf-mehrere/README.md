# Test 4: Kampf – mehrere Seiten

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Zange: zwei Angreifer nacheinander:** Reihenfolge Blau, Gelb, …, Rot: Gelb (3) greift Blau (5) an und wird vernichtet (Blau behält 2); danach schlägt Rot (5) die 2 übrigen, rückt nach und erobert die Hauptstadt (Kosten 1).
2. **Drei Nationen gegen eine:** Gelb (3), Orange (4) und Rot (5) greifen Blau (9) an. Jeder kämpft einzeln, nacheinander: Blau 9 → 6 → 2, Rot gewinnt und hält das Feld mit 3.
3. **Stadt von allen sechs Seiten umzingelt:** Sechs Angriffe auf Blaus Stadt (10): Gelb, Grün, Orange, Rot (je 2) zermürben sie, Rots zweite Armee (5) siegt und erobert (1 übrig) – und Violett (4) nimmt Rot die Stadt im selben Zug wieder ab (1 übrig).
4. **Eine Nation greift von drei Seiten an:** Rot greift Blau (5) mit 3, 3 und 4 an. Die Armeen schlagen nacheinander zu: die erste fällt, die zweite siegt mit 1, die dritte rückt nach und vereinigt sich zu 5.
5. **Angriff im Kreis:** Blau (3) greift Gelb (5) an, Gelb greift Rot (4) an, Rot greift Blau an. Blau fällt, Gelb fällt mit den übrigen 2, Rot (2) findet Blaus Stadt leer vor und erobert sie (1 übrig).
6. **Wettlauf auf ein leeres Feld:** Blau (3), Gelb (5) und Rot (4) ziehen auf dasselbe leere Feld: Blau ist zuerst da, Gelb vertreibt Blau, Rot vertreibt Gelb und bleibt mit 2.
7. **Verstärkung kommt rechtzeitig:** Blau ist vor Rot dran und verstärkt 2 auf 5. Rot (4) scheitert, Blau behält 1.
8. **Verstärkung kommt zu spät:** Gelb (3) ist vor Rot dran und schlägt Rots 2 (1 übrig). Rots Verstärkung (3) muss das Feld zurückerkämpfen: 2 übrig.
9. **Armee teilt sich und kämpft an zwei Fronten:** Rot (10) greift mit 6 Blau (3) und mit 4 Gelb (2) an und gewinnt beide: 3 und 2 übrig.
