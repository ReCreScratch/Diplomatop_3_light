# Test 5: Wirtschaft und Diplomatie

Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.

Erzeugt von `python tools/make_testlab.py`.

1. **Abrüsten:** Gelb rüstet 3 von 5 Divisionen ab und bekommt je 2 Gold zurück.
2. **Gold senden, Provinz schenken und verkaufen:** Zug 1: Grün schickt Orange 20 Gold, schenkt Provinz A an Violett und bietet B für 15 Gold an Orange an. Zug 2: Orange kauft B.
3. **Nichtangriffs-Abkommen:** Zug 1: beide schalten „nicht angreifen“ ein und befehlen den Angriff – beide Züge werden blockiert. Zug 2: Gelb (6) schaltet es aus, Violett (4) nicht: einseitig = feindlich, Gelb greift an und gewinnt.
4. **Bündnis:** Zug 1: Grün lädt Orange ein. Zug 2: Orange nimmt an (Bündnis), Grün will durch Oranges Feld ziehen und bleibt davor stehen (verbündete Felder darf man nicht besetzen); der Marschbefehl bleibt stehen und wird jede Runde neu versucht. Zug 3: Orange zieht weiter, danach läuft Grüns Marsch bis ans Ziel (Zug 4–5).
5. **Schiffe abrüsten:** Zug 1: Gelb baut 3 Schiffe. Zug 2: rüstet 2 davon neben dem Hafen ab (je 2 Gold zurück).
6. **Verbündete Flotten verteidigen gemeinsam:** Zug 2: Grün (2) und Orange (1), verbündet seit diesem Zug, teilen sich ein Seefeld. Zug 3: Rot (2) greift an und kämpft gegen beide zusammen: Rot sinkt, Grün verliert 2, Orange behält sein Schiff.
7. **Flotte schützt die Armee des Verbündeten:** Zug 2: Grüns Flotte (2) fährt zu Oranges Armee (4) auf See. Zug 3: Blau (2) greift an: beide Flotten sinken, Oranges Armee bleibt unversehrt.
8. **Nichtangriffspakt auf See:** Grün und Violett greifen einander nicht an (beide eingeschaltet). Zug 2: Violett will auf Grüns Seefeld und bleibt stehen – anders als Verbündete dürfen sie kein Feld teilen. Der Befehl bleibt als Marsch bestehen.
