# Testlabor

Testkarte mit lauter kleinen Szenarien (je eine Zeile aus Feldern). Alle Befehle für Zug 1 und die folgenden sind schon eingetragen; die anderen Nationen spielen als Test-Spieler und sind sofort „Fertig“. Du wählst eine beliebige Nation, siehst deren Befehle in der Befehlsliste und drückst „Fertig“, um den Zug auszuwerten. Zugreihenfolge ist fest (alphabetisch nach Kürzel: BL, GE, GR, OR, RO, VI).

Neu erzeugen: `python tools/make_testlab.py`. Die Provinznamen beginnen mit dem Buchstaben der Zeile.

- **A – Eroberung einer neutralen Hauptstadt:** Rot (6) zieht in die neutrale Hauptstadt und erobert sie für 3 Divisionen; 3 bleiben übrig.
- **B – Eroberung scheitert (zu wenig Divisionen):** Rot (2) reicht für die Eroberung (Kosten 4) nicht und weicht zurück; die Provinz bleibt neutral.
- **C – Armee verpufft bei Eroberung:** Rot (4) hat genau so viele Divisionen wie die Eroberung kostet: Provinz erobert, die Armee verschwindet.
- **D – Gewaltmarsch durch feindliche Hauptstadt:** Zug 1: Gewaltmarsch über 3 Felder an Blaus leerer Hauptstadt vorbei – dort wird nicht erobert. Zug 2: Gewaltmarsch aus, ein Feld weiter in Gelbs Hauptstadt (Eroberung, Kosten 2).
- **E – Kampf: Angreifer klar stärker (10 gegen 4):** Zug 1: Rot (10) schlägt Blau (4) auf freiem Feld, 6 überleben und rücken nach. Zug 2: weiter in Blaus Hauptstadt (Kosten 2), 4 bleiben.
- **F – Kampf: gleich stark (4 gegen 4):** Beide Armeen werden vernichtet; niemand rückt nach.
- **G – Gewaltmarsch-Angriff (10 gegen 4):** Gelb marschiert 3 Felder im Gewaltmarsch (Kampfwert 0,5 je Division = 5 Schaden), Orange (4) wird vernichtet, Gelb behält 6.
- **H – Gewaltmarsch: beide überleben:** Gelb (10, Gewaltmarsch) gegen Orange (8): Gelb behält 2, Orange 3 – beide überleben, Gelb bleibt auf dem Feld, von dem es kam.
- **I – Kampf und Eroberung in einem Zug:** Rot (12) schlägt Blaus Besatzung (4) in der Hauptstadt (8 übrig) und erobert sie dann für 3 (5 bleiben).
- **J – Kampf gewonnen, Eroberung scheitert:** Rot (8) schlägt die Besatzung (4), hat aber nur noch 4 – für die Eroberung (6) zu wenig. Rot weicht zurück, die Hauptstadt ist leer, bleibt aber blau.
- **K – Ziel ist schon weggezogen:** Blau zieht in seiner Reihenfolge zuerst ab; Rot (später dran) rückt auf das leere Feld, kein Kampf.
- **L – Zange: zwei Angreifer nacheinander:** Reihenfolge Blau, Gelb, …, Rot: Gelb (3) greift Blau (5) an und wird vernichtet (Blau behält 2); danach schlägt Rot (5) die 2 übrigen, rückt nach und erobert die Hauptstadt (Kosten 1).
- **M – Marschbefehl über mehrere Züge:** Ein einziger Befehl über 4 Felder: Rot rückt jede Runde ein Feld vor (grüne Auto-Züge im Protokoll), in Zug 4 Eroberung (Kosten 3). Du kannst unterwegs einen Halt-Befehl geben.
- **N – Armee teilen:** Zwei Befehle für eine Armee (10): 4 ziehen nach Westen (erobern, 1 bleibt), 6 nach Osten (erobern, 2 bleiben).
- **O – Zwei Armeen vereinigen sich:** Beide Armeen (3 und 4) ziehen aufs mittlere Feld und werden zu einer Armee (7).
- **P – Rekrutieren und sofort ziehen:** Blau rekrutiert 6 Divisionen (30 Gold) und zieht noch im selben Zug damit los: Eroberung, 3 bleiben.
- **Q – Abrüsten:** Gelb rüstet 3 von 5 Divisionen ab und bekommt je 2 Gold zurück.
- **R – Gold senden, Provinz schenken und verkaufen:** Zug 1: Grün schickt Orange 20 Gold, schenkt Provinz A an Violett und bietet B für 15 Gold an Orange an. Zug 2: Orange kauft B.
- **S – Nichtangriffs-Abkommen:** Zug 1: beide schalten „nicht angreifen“ ein und befehlen den Angriff – beide Züge werden blockiert. Zug 2: Gelb (6) schaltet es aus, Violett (4) nicht: einseitig = feindlich, Gelb greift an und gewinnt.
- **T – Bündnis:** Zug 1: Grün lädt Orange ein. Zug 2: Orange nimmt an (Bündnis), Grün will durch Oranges Feld ziehen und bleibt davor stehen (verbündete Felder darf man nicht besetzen); der Marschbefehl bleibt stehen und wird jede Runde neu versucht. Zug 3: Orange zieht weiter, danach läuft Grüns Marsch bis ans Ziel (Zug 4–5).
- **U – Angriff auf eine KI-Nation:** Die KI rekrutiert vor der Bewegung eine Division (2 → 3). Rot (8) schlägt sie (5 übrig) und erobert für 3 (2 bleiben).
- **V – Flottengefecht:** Blau baut 3 Schiffe und fährt 3 Felder in die Mitte, Violett baut 2 und fährt ebenfalls hin und greift an (Schiff: Kampfwert 4, 4 Trefferpunkte): Violett wird vernichtet, Blau behält 1 Schiff.
- **W – Landung auf leerer Hauptstadt:** Zug 1: Rot (6) sticht vom Hafen in See. Zug 2: Landung auf Blaus leerer Hauptstadt, Eroberung (3), 3 bleiben.
- **X – Landung gegen Verteidiger:** Zug 2: Rot (8) landet, als Transport mit Kampfwert 0,25: 2 Schaden gegen Blaus 1 Division, Rot verliert 1, rückt ein und erobert (2), 5 bleiben.
- **Y – Flotte versenkt Transport:** Zug 1: Rot (5) sticht in See, Blau baut 3 Schiffe. Zug 2: Blaus Flotte greift den Transport an (12 Schaden gegen 5 Trefferpunkte): Rot ist weg, die Flotte verliert nichts.
- **Z – Verbund und Tank-Regel:** Zug 1: Rot sticht mit 4 Divisionen in See und baut 2 Schiffe auf demselben Feld; Blau baut 2 Schiffe. Zug 2: Rot verbindet Flotte und Armee und zieht 1 Feld (verbunden nur 1). Zug 3: Blau greift an – der Schaden (8) trifft zuerst die Schiffe, die Armee bleibt heil; Blaus Flotte ist vernichtet.
- **a – Schiffe abrüsten:** Zug 1: Gelb baut 3 Schiffe. Zug 2: rüstet 2 davon neben dem Hafen ab (je 2 Gold zurück).
