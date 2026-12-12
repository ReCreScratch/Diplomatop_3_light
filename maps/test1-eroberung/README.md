# Test 1: Eroberung

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Eroberung einer neutralen Hauptstadt:** Rot (6) zieht in die neutrale Hauptstadt und erobert sie für 3 Divisionen; 3 bleiben übrig.
2. **Eroberung scheitert (zu wenig Divisionen):** Rot (2) reicht für die Eroberung (Kosten 4) nicht und weicht zurück; die Provinz bleibt neutral.
3. **Armee verpufft bei Eroberung:** Rot (4) hat genau so viele Divisionen wie die Eroberung kostet: Provinz erobert, die Armee verschwindet.
4. **Kampf und Eroberung in einem Zug:** Rot (12) schlägt Blaus Besatzung (4) in der Hauptstadt (8 übrig) und erobert sie dann für 3 (5 bleiben).
5. **Kampf gewonnen, Eroberung scheitert:** Rot (8) schlägt die Besatzung (4), hat aber nur noch 4 – für die Eroberung (6) zu wenig. Rot weicht zurück, die Hauptstadt ist leer, bleibt aber blau.
6. **Angriff auf eine KI-Nation:** Die KI rekrutiert vor der Bewegung eine Division (2 → 3). Rot (8) schlägt sie (5 übrig) und erobert für 3 (2 bleiben).
7. **Der Zweite bekommt die Stadt:** Gelb (5) schlägt Blaus Besatzung (3), hat aber nur noch 2 und kann die Stadt (Kosten 4) nicht nehmen. Rot (6) spaziert danach hinein und erobert sie (2 übrig).
8. **Stadt im selben Zug zurückerobert:** Blau (4) erobert Oranges leere Stadt (3 übrig). Orange (5) ist später dran, schlägt Blau und holt sie zurück (1 übrig).
9. **Frisch Rekrutierte verteidigen mit:** Orange rekrutiert 3 zur Besatzung (1). Rekrutiert wird vor der Bewegung: Rot (6) kämpft gegen 4, erobert mit 1 übrig.
