"""Generates the test maps maps/test*: small scenarios (march, combat, conquest, sea, diplomacy) and the orders that run
them, one map per topic (MAPS below). The orders are stored in the map (key "scenario"), so a game on it starts with every
nation's turn-1 orders already loaded; the other nations are scripted test players (see API.md, "Scenario maps").

    python tools/make_testlab.py          # writes maps/test*/{map.json,theme.json,README.md}, prints the simulation

Two kinds of scenarios: a Lane is one row of hex fields read left to right, a Spot is a small drawing of fields for
fights from several sides. The first argument is the map it belongs to. Both use local field numbers that are turned into
[column, row] here, so changing a scenario means editing it and rerunning this file. `after(...)` states the expected
result; the simulation checks it.
"""
import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import engine  # noqa: E402
from engine.hexgrid import neighbours  # noqa: E402

MAPS_DIR = ROOT / "maps"
SEA, GAP = "~~", ".."
CELL_W, PER_ROW = 10, 3   # columns per scenario (even, so all have the same hex neighbours) and scenarios side by side
NATIONS = {"BL": "Blau", "GE": "Gelb", "GR": "Grün", "OR": "Orange", "RO": "Rot", "VI": "Violett", "GA": "Grau (KI)"}
COLORS = {"BL": "#3c6edc", "GE": "#e6c83c", "GR": "#4aa84a", "OR": "#e8892c", "RO": "#c8281e", "VI": "#9050c0",
          "GA": "#8c8c8c"}
AI = "GA"    # never scripted: a real AI nation
RULES = {"start_gold": 1000, "turn_order_rule": "fixed", "victory_share_single": 2, "victory_share_alliance": 2}   # fixed order = reproducible



class Lab:
    """One test map: its scenarios, start armies, orders[turn][nation] and expected results."""

    def __init__(self, folder, name):
        self.folder, self.name = folder, name
        self.scenarios, self.start, self.orders, self.checks = [], [], {}, []
        self.next_row, self.shelf_height = 0, 0

    def place(self, height):
        """Top left corner of the next scenario; the row above it stays free for its title."""
        col = len(self.scenarios) % PER_ROW
        if col == 0:
            self.next_row, self.shelf_height = self.next_row + self.shelf_height, 0
        self.shelf_height = max(self.shelf_height, height + 3)
        return col * CELL_W, self.next_row + 1


MAPS = {
    "eroberung": Lab("test1-eroberung", "Test 1: Eroberung"),
    "marsch": Lab("test2-marsch", "Test 2: Marsch"),
    "kampf": Lab("test3-kampf", "Test 3: Kampf – zwei Armeen"),
    "mehrere": Lab("test4-kampf-mehrere", "Test 4: Kampf – mehrere Seiten"),
    "diplomatie": Lab("test5-diplomatie", "Test 5: Wirtschaft und Diplomatie"),
    "flotten": Lab("test6-flotten", "Test 6: Flottenkampf"),
    "landung": Lab("test7-landung", "Test 7: Landung"),
    "transport": Lab("test8-transport", "Test 8: Transport und Verbund"),
}
CURRENT = None    # the map of the scenario defined last; order() adds to it


class Scenario:
    def __init__(self, lab, title, height, expect):
        global CURRENT
        CURRENT = self.lab = MAPS[lab]
        self.title, self.expect = title, expect
        self.x0, self.y = self.lab.place(height)
        self.lab.scenarios.append(self)
        self.nr = len(self.lab.scenarios)

    def label(self):
        """Title on the map; hovering it shows what should happen."""
        return {"field": [self.x0, self.y - 1], "text": f"{self.nr} · {self.title}", "hint": self.expect}


class Lane(Scenario):
    def __init__(self, lab, title, tokens, provs, expect):
        super().__init__(lab, title, 1, expect)
        self.tokens, self.provs = tokens, provs

    def f(self, i):
        return [self.x0 + i, self.y]

    def army(self, owner, i, count):
        self.lab.start.append({"owner": owner, "field": self.f(i), "divisions": count})
        return f"a{len(self.lab.start)}"

    def fields(self):
        return {tuple(self.f(i)): t for i, t in enumerate(self.tokens)}

    def provinces(self):
        return {code: {"name": f"{self.nr}: {p['name']}", "capital_name": f"{self.nr}: {p['name']}",
                       "capital": self.f(p["cap"]), "income": p["income"], "owner": p["owner"],
                       "ports": [self.f(i) for i in p["ports"]]} for code, p in self.provs.items()}


class Spot(Scenario):
    """A small drawing: '~' sea, '.' nothing, an upper-case letter = the city of that province, the same letter in lower
    case = its other fields. owners: {letter: nation or (nation, income)}. Every coastal province gets one port."""

    def __init__(self, lab, title, rows, owners, expect):
        super().__init__(lab, title, len(rows), expect)
        self.rows, self.owners = rows, owners

    def f(self, at):
        return [self.x0 + at[0], self.y + at[1]]

    def army(self, owner, at, count):
        self.lab.start.append({"owner": owner, "field": self.f(at), "divisions": count})

    def ships(self, turn, owner, at, count, *path):
        """Build ships; with a path they sail in the same turn."""
        c, r = self.f(at)
        order(turn, owner, {"type": "build_ship", "field": [c, r], "count": count})
        if path:
            order(turn, owner, move(f"@{c},{r}", count, [self.f(p) for p in path]))

    def go(self, turn, owner, at, count, *path, unit="division"):
        """Move count divisions (or ships) of the unit standing on `at`."""
        order(turn, owner, {"type": "move", "_unit_at": self.f(at), "_unit": unit, "count": count,
                            "path": [self.f(p) for p in path]})

    def sail(self, turn, owner, at, count, *path):
        self.go(turn, owner, at, count, *path, unit="ship")

    def link(self, turn, owner, at):
        order(turn, owner, {"type": "link", "_fleet_at": self.f(at), "_army_at": self.f(at)})

    def forced(self, turn, owner, at):
        order(turn, owner, {"type": "forced_march", "_unit_at": self.f(at), "_unit": "division", "on": True})

    def after(self, turn, fields, own=None):
        """Expected board after a turn. fields: {at: "RO 3d" | "BL 1s 4d" | ""} (d = divisions, s = ships)."""
        for at, text in fields.items():
            self.lab.checks.append((turn, f"{self.nr} {at}", self.f(at), text))
        for letter, nation in (own or {}).items():
            self.lab.checks.append((turn, f"{self.nr} {letter}", self.code(letter), nation))

    def code(self, letter):
        return f"S{self.nr}{letter}"

    def fields(self):
        """{(column, row): token}"""
        cells = {}
        for r, row in enumerate(self.rows):
            for c, ch in enumerate(row):
                if ch != ".":
                    cells[tuple(self.f((c, r)))] = SEA if ch == "~" else self.code(ch.upper())
        return cells

    def provinces(self):
        cells, result = self.fields(), {}
        for r, row in enumerate(self.rows):
            for c, ch in enumerate(row):
                if not ch.isupper():
                    continue
                owner, income = self.owners[ch] if isinstance(self.owners[ch], tuple) else (self.owners[ch], 1)
                code, cap = self.code(ch), self.f((c, r))
                own = [cap] + [list(f) for f, t in cells.items() if t == code and list(f) != cap]
                ports = [f for f in own if any(cells.get(n) == SEA for n in neighbours(*f))][:1]
                name = f"{self.nr}: {NATIONS.get(owner, 'Neutral')}"
                result[code] = {"name": name, "capital_name": name, "capital": cap, "income": income,
                                "owner": owner, "ports": ports}
        return result


def P(owner, income, cap, name, ports=()):
    return {"owner": owner, "income": income, "cap": cap, "name": name, "ports": list(ports)}


def order(turn, nation, *orders):
    CURRENT.orders.setdefault(turn, {}).setdefault(nation, []).extend(orders)


def move(army, count, fields):
    return {"type": "move", "army": army, "count": count, "path": fields}


def forced(army, on):
    return {"type": "forced_march", "army": army, "on": on}


# --- land: conquest ------------------------------------------------------------------------------------------------
L = Lane("eroberung", "Eroberung einer neutralen Hauptstadt", ["A1", "A2"],
         {"A1": P("RO", 1, 0, "Rot-Start"), "A2": P(None, 3, 1, "Neutral (Kosten 3)")},
         "Rot (6) zieht in die neutrale Hauptstadt und erobert sie für 3 Divisionen; 3 bleiben übrig.")
order(1, "RO", move(L.army("RO", 0, 6), 6, [L.f(1)]))

L = Lane("eroberung", "Eroberung scheitert (zu wenig Divisionen)", ["B1", "B2"],
         {"B1": P("RO", 1, 0, "Rot-Start"), "B2": P(None, 4, 1, "Neutral (Kosten 4)")},
         "Rot (2) reicht für die Eroberung (Kosten 4) nicht und weicht zurück; die Provinz bleibt neutral.")
order(1, "RO", move(L.army("RO", 0, 2), 2, [L.f(1)]))

L = Lane("eroberung", "Armee verpufft bei Eroberung", ["C1", "C2"],
         {"C1": P("RO", 1, 0, "Rot-Start"), "C2": P(None, 4, 1, "Neutral (Kosten 4)")},
         "Rot (4) hat genau so viele Divisionen wie die Eroberung kostet: Provinz erobert, die Armee verschwindet.")
order(1, "RO", move(L.army("RO", 0, 4), 4, [L.f(1)]))

L = Lane("marsch", "Gewaltmarsch durch feindliche Hauptstadt", ["D1", "D2", "D2", "D3", "D3"],
         {"D1": P("RO", 1, 0, "Rot-Start"), "D2": P("BL", 2, 1, "Blau (leer)"), "D3": P("GE", 2, 4, "Gelb (leer)")},
         "Zug 1: Gewaltmarsch über 3 Felder an Blaus leerer Hauptstadt vorbei – dort wird nicht erobert. "
         "Zug 2: Gewaltmarsch aus, ein Feld weiter in Gelbs Hauptstadt (Eroberung, Kosten 2).")
a = L.army("RO", 0, 5)
order(1, "RO", forced(a, True), move(a, 5, [L.f(1), L.f(2), L.f(3)]))
order(2, "RO", forced(a, False), move(a, 5, [L.f(4)]))

# --- land: combat ----------------------------------------------------------------------------------------------------
L = Lane("kampf", "Kampf: Angreifer klar stärker (10 gegen 4)", ["E1", "E2", "E2", "E3"],
         {"E1": P("RO", 1, 0, "Rot-Start"), "E2": P("BL", 2, 2, "Blau"), "E3": P("BL", 1, 3, "Blau-Hinterland")},
         "Zug 1: Rot (10) schlägt Blau (4) auf freiem Feld, 6 überleben und rücken nach. "
         "Zug 2: weiter in Blaus Hauptstadt (Kosten 2), 4 bleiben.")
a = L.army("RO", 0, 10)
L.army("BL", 1, 4)
order(1, "RO", move(a, 10, [L.f(1)]))
order(2, "RO", move(a, 6, [L.f(2)]))

L = Lane("kampf", "Kampf: gleich stark (4 gegen 4)", ["F1", "F2", "F2"],
         {"F1": P("RO", 1, 0, "Rot-Start"), "F2": P("BL", 1, 2, "Blau")},
         "Beide Armeen werden vernichtet; niemand rückt nach.")
L.army("BL", 1, 4)
order(1, "RO", move(L.army("RO", 0, 4), 4, [L.f(1)]))

L = Lane("kampf", "Gewaltmarsch-Angriff (10 gegen 4)", ["G1", "G2", "G2", "G2", "G2"],
         {"G1": P("GE", 1, 0, "Gelb-Start"), "G2": P("OR", 2, 4, "Orange")},
         "Gelb marschiert 3 Felder im Gewaltmarsch (Kampfwert 0,5 je Division = 5 Schaden), Orange (4) wird vernichtet, "
         "Gelb behält 6.")
a = L.army("GE", 0, 10)
L.army("OR", 3, 4)
order(1, "GE", forced(a, True), move(a, 10, [L.f(1), L.f(2), L.f(3)]))

L = Lane("kampf", "Gewaltmarsch: beide überleben", ["H1", "H2", "H2", "H2", "H2"],
         {"H1": P("GE", 1, 0, "Gelb-Start"), "H2": P("OR", 2, 4, "Orange")},
         "Gelb (10, Gewaltmarsch) gegen Orange (8): Gelb behält 2, Orange 3 – beide überleben, Gelb bleibt auf dem Feld, "
         "von dem es kam.")
a = L.army("GE", 0, 10)
L.army("OR", 3, 8)
order(1, "GE", forced(a, True), move(a, 10, [L.f(1), L.f(2), L.f(3)]))

L = Lane("eroberung", "Kampf und Eroberung in einem Zug", ["I1", "I2"],
         {"I1": P("RO", 1, 0, "Rot-Start"), "I2": P("BL", 3, 1, "Blau (Kosten 3)")},
         "Rot (12) schlägt Blaus Besatzung (4) in der Hauptstadt (8 übrig) und erobert sie dann für 3 (5 bleiben).")
L.army("BL", 1, 4)
order(1, "RO", move(L.army("RO", 0, 12), 12, [L.f(1)]))

L = Lane("eroberung", "Kampf gewonnen, Eroberung scheitert", ["J1", "J2"],
         {"J1": P("RO", 1, 0, "Rot-Start"), "J2": P("BL", 6, 1, "Blau (Kosten 6)")},
         "Rot (8) schlägt die Besatzung (4), hat aber nur noch 4 – für die Eroberung (6) zu wenig. Rot weicht zurück, "
         "die Hauptstadt ist leer, bleibt aber blau.")
L.army("BL", 1, 4)
order(1, "RO", move(L.army("RO", 0, 8), 8, [L.f(1)]))

L = Lane("marsch", "Ziel ist schon weggezogen", ["K1", "K1", "K2", "K2"],
         {"K1": P("RO", 1, 0, "Rot"), "K2": P("BL", 1, 3, "Blau")},
         "Blau zieht in seiner Reihenfolge zuerst ab; Rot (später dran) rückt auf das leere Feld, kein Kampf.")
a = L.army("RO", 1, 5)
b = L.army("BL", 2, 3)
order(1, "BL", move(b, 3, [L.f(3)]))
order(1, "RO", move(a, 5, [L.f(2)]))

L = Lane("mehrere", "Zange: zwei Angreifer nacheinander", ["L1", "L2", "L3"],
         {"L1": P("GE", 1, 0, "Gelb"), "L2": P("BL", 1, 1, "Blau (Kosten 1)"), "L3": P("RO", 1, 2, "Rot")},
         "Reihenfolge Blau, Gelb, …, Rot: Gelb (3) greift Blau (5) an und wird vernichtet (Blau behält 2); danach "
         "schlägt Rot (5) die 2 übrigen, rückt nach und erobert die Hauptstadt (Kosten 1).")
a = L.army("GE", 0, 3)
L.army("BL", 1, 5)
b = L.army("RO", 2, 5)
order(1, "GE", move(a, 3, [L.f(1)]))
order(1, "RO", move(b, 5, [L.f(1)]))

# --- land: marching --------------------------------------------------------------------------------------------------
L = Lane("marsch", "Marschbefehl über mehrere Züge", ["M1", "M1", "M2", "M2", "M3"],
         {"M1": P("RO", 1, 0, "Rot-Start"), "M2": P("RO", 1, 2, "Rot-Hinterland"), "M3": P(None, 3, 4, "Neutral (Kosten 3)")},
         "Ein einziger Befehl über 4 Felder: Rot rückt jede Runde ein Feld vor (grüne Auto-Züge im Protokoll), "
         "in Zug 4 Eroberung (Kosten 3). Du kannst unterwegs einen Halt-Befehl geben.")
a = L.army("RO", 0, 8)
order(1, "RO", move(a, 8, [L.f(1), L.f(2), L.f(3), L.f(4)]))

L = Lane("marsch", "Armee teilen", ["N1", "N2", "N3"],
         {"N1": P(None, 3, 0, "Neutral West (Kosten 3)"), "N2": P("RO", 1, 1, "Rot"), "N3": P(None, 4, 2, "Neutral Ost (Kosten 4)")},
         "Zwei Befehle für eine Armee (10): 4 ziehen nach Westen (erobern, 1 bleibt), 6 nach Osten (erobern, 2 bleiben).")
a = L.army("RO", 1, 10)
order(1, "RO", move(a, 4, [L.f(0)]), move(a, 6, [L.f(2)]))

L = Lane("marsch", "Zwei Armeen vereinigen sich", ["O1", "O1", "O1"],
         {"O1": P("RO", 1, 0, "Rot")},
         "Beide Armeen (3 und 4) ziehen aufs mittlere Feld und werden zu einer Armee (7).")
a = L.army("RO", 0, 3)
b = L.army("RO", 2, 4)
order(1, "RO", move(a, 3, [L.f(1)]), move(b, 4, [L.f(1)]))

# --- economy ---------------------------------------------------------------------------------------------------------
L = Lane("marsch", "Rekrutieren und sofort ziehen", ["P1", "P2"],
         {"P1": P("BL", 2, 0, "Blau-Start"), "P2": P(None, 3, 1, "Neutral (Kosten 3)")},
         "Blau rekrutiert 6 Divisionen (30 Gold) und zieht noch im selben Zug damit los: Eroberung, 3 bleiben.")
order(1, "BL", {"type": "recruit", "field": L.f(0), "count": 6}, move(f"@{L.f(0)[0]},{L.f(0)[1]}", 6, [L.f(1)]))

L = Lane("diplomatie", "Abrüsten", ["Q1", "Q1"],
         {"Q1": P("GE", 1, 0, "Gelb")},
         "Gelb rüstet 3 von 5 Divisionen ab und bekommt je 2 Gold zurück.")
a = L.army("GE", 0, 5)
order(1, "GE", {"type": "disband", "army": a, "count": 3})

L = Lane("diplomatie", "Gold senden, Provinz schenken und verkaufen", ["R1", "R2", "R3"],
         {"R1": P("GR", 2, 0, "Grün A (wird verschenkt)"), "R2": P("GR", 3, 1, "Grün B (wird verkauft)"),
          "R3": P("OR", 2, 2, "Orange")},
         "Zug 1: Grün schickt Orange 20 Gold, schenkt Provinz A an Violett und bietet B für 15 Gold an Orange an. "
         "Zug 2: Orange kauft B.")
order(1, "GR", {"type": "send_gold", "to": "OR", "amount": 20}, {"type": "give_province", "province": "R1", "to": "VI"},
      {"type": "offer_sale", "province": "R2", "to": "OR", "price": 15})
order(2, "OR", {"type": "buy", "province": "R2"})

# --- diplomacy -------------------------------------------------------------------------------------------------------
L = Lane("diplomatie", "Nichtangriffs-Abkommen", ["S1", "S1", "S2", "S2"],
         {"S1": P("GE", 1, 0, "Gelb"), "S2": P("VI", 1, 3, "Violett")},
         "Zug 1: beide schalten „nicht angreifen“ ein und befehlen den Angriff – beide Züge werden blockiert. "
         "Zug 2: Gelb (6) schaltet es aus, Violett (4) nicht: einseitig = feindlich, Gelb greift an und gewinnt.")
a = L.army("GE", 1, 6)
b = L.army("VI", 2, 4)
order(1, "GE", {"type": "no_attack", "to": "VI", "on": True}, move(a, 6, [L.f(2)]))
order(1, "VI", {"type": "no_attack", "to": "GE", "on": True}, move(b, 4, [L.f(1)]))
order(2, "GE", {"type": "no_attack", "to": "VI", "on": False}, move(a, 6, [L.f(2)]))

L = Lane("diplomatie", "Bündnis", ["T1", "T2", "T2", "T3"],
         {"T1": P("GR", 1, 0, "Grün"), "T2": P("OR", 1, 1, "Orange"), "T3": P("GR", 1, 3, "Grün-Ost")},
         "Zug 1: Grün lädt Orange ein. Zug 2: Orange nimmt an (Bündnis), Grün will durch Oranges Feld ziehen und bleibt "
         "davor stehen (verbündete Felder darf man nicht besetzen); der Marschbefehl bleibt stehen und wird jede Runde "
         "neu versucht. Zug 3: Orange zieht weiter, danach läuft Grüns Marsch bis ans Ziel (Zug 4–5).")
a = L.army("GR", 0, 4)
b_or = L.army("OR", 1, 4)
order(1, "GR", {"type": "invite", "to": "OR"})
order(2, "OR", {"type": "accept", "from": "GR"})
order(2, "GR", move(a, 4, [L.f(1), L.f(2)]))
order(3, "OR", move(b_or, 4, [L.f(2), L.f(3)]))

# --- AI nation -------------------------------------------------------------------------------------------------------
L = Lane("eroberung", "Angriff auf eine KI-Nation", ["U1", "U2"],
         {"U1": P("RO", 1, 0, "Rot-Start"), "U2": P("GA", 3, 1, "Grau (KI, Kosten 3)")},
         "Die KI rekrutiert vor der Bewegung eine Division (2 → 3). Rot (8) schlägt sie (5 übrig) und erobert für 3 (2 bleiben).")
L.army("GA", 1, 2)
order(1, "RO", move(L.army("RO", 0, 8), 8, [L.f(1)]))

# --- sea -------------------------------------------------------------------------------------------------------------
L = Lane("flotten", "Flottengefecht", ["V1", SEA, SEA, SEA, SEA, SEA, SEA, "V2"],
         {"V1": P("BL", 1, 0, "Blau-Hafen", ports=[0]), "V2": P("VI", 1, 7, "Violett-Hafen", ports=[7])},
         "Blau baut 3 Schiffe und fährt 3 Felder in die Mitte, Violett baut 2 und fährt ebenfalls hin und greift an "
         "(Schiff: Kampfwert 4, 4 Trefferpunkte): Violett wird vernichtet, Blau behält 1 Schiff.")
order(1, "BL", {"type": "build_ship", "field": L.f(1), "count": 3},
      move(f"@{L.f(1)[0]},{L.f(1)[1]}", 3, [L.f(2), L.f(3), L.f(4)]))
order(1, "VI", {"type": "build_ship", "field": L.f(6), "count": 2},
      move(f"@{L.f(6)[0]},{L.f(6)[1]}", 2, [L.f(5), L.f(4)]))

L = Lane("landung", "Landung auf leerer Hauptstadt", ["W1", SEA, "W2"],
         {"W1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "W2": P("BL", 3, 2, "Blau (Kosten 3)")},
         "Zug 1: Rot (6) sticht vom Hafen in See. Zug 2: Landung auf Blaus leerer Hauptstadt, Eroberung (3), 3 bleiben.")
a = L.army("RO", 0, 6)
order(1, "RO", move(a, 6, [L.f(1)]))
order(2, "RO", move(a, 6, [L.f(2)]))

L = Lane("landung", "Landung gegen Verteidiger", ["X1", SEA, "X2"],
         {"X1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "X2": P("BL", 2, 2, "Blau (Kosten 2)")},
         "Zug 2: Rot (8) landet, als Transport mit Kampfwert 0,25: 2 Schaden gegen Blaus 1 Division, Rot verliert 1, "
         "rückt ein und erobert (2), 5 bleiben.")
a = L.army("RO", 0, 8)
L.army("BL", 2, 1)
order(1, "RO", move(a, 8, [L.f(1)]))
order(2, "RO", move(a, 8, [L.f(2)]))

L = Lane("transport", "Flotte versenkt Transport", ["Y1", SEA, SEA, SEA, "Y2"],
         {"Y1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "Y2": P("BL", 1, 4, "Blau-Hafen", ports=[4])},
         "Zug 1: Rot (5) sticht in See, Blau baut 3 Schiffe. Zug 2: Blaus Flotte greift den Transport an (12 Schaden "
         "gegen 5 Trefferpunkte): Rot ist weg, die Flotte verliert nichts.")
a = L.army("RO", 0, 5)
order(1, "RO", move(a, 5, [L.f(1)]))
order(1, "BL", {"type": "build_ship", "field": L.f(3), "count": 3})
order(2, "BL", {"type": "move", "_unit_at": L.f(3), "_unit": "ship", "count": 3, "path": [L.f(2), L.f(1)]})

L = Lane("transport", "Verbund und Tank-Regel", ["Z1", SEA, SEA, SEA, SEA, SEA, "Z2"],
         {"Z1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "Z2": P("BL", 1, 6, "Blau-Hafen", ports=[6])},
         "Zug 1: Rot sticht mit 4 Divisionen in See und baut 2 Schiffe auf demselben Feld; Blau baut 2 Schiffe. "
         "Zug 2: Rot verbindet Flotte und Armee und zieht 1 Feld (verbunden nur 1). Zug 3: Blau greift an – der Schaden "
         "(8) trifft zuerst die Schiffe, die Armee bleibt heil; Blaus Flotte ist vernichtet.")
a = L.army("RO", 0, 4)
order(1, "RO", {"type": "build_ship", "field": L.f(1), "count": 2}, move(a, 4, [L.f(1)]))
order(1, "BL", {"type": "build_ship", "field": L.f(5), "count": 2})
order(2, "RO", {"type": "link", "_fleet_at": L.f(1), "_army_at": L.f(1)}, move(a, 4, [L.f(2)]))
order(3, "BL", {"type": "move", "_unit_at": L.f(5), "_unit": "ship", "count": 2, "path": [L.f(4), L.f(3), L.f(2)]})

L = Lane("diplomatie", "Schiffe abrüsten", ["a1", SEA, SEA],
         {"a1": P("GE", 1, 0, "Gelb-Hafen", ports=[0])},
         "Zug 1: Gelb baut 3 Schiffe. Zug 2: rüstet 2 davon neben dem Hafen ab (je 2 Gold zurück).")
order(1, "GE", {"type": "build_ship", "field": L.f(1), "count": 3})
order(2, "GE", {"type": "disband", "_unit_at": L.f(1), "_unit": "ship", "count": 2})

# --- fights from several sides -----------------------------------------------------------------------------------------
# In the 3x3 drawings every other field touches the middle (1,1).
MID, TOP, LEFT, RIGHT = (1, 1), (1, 0), (0, 0), (2, 0)

L = Spot("mehrere", "Drei Nationen gegen eine", ["ABC", ".x.", ".X."], {"A": "GE", "B": "OR", "C": "RO", "X": "BL"},
         "Gelb (3), Orange (4) und Rot (5) greifen Blau (9) an. Jeder kämpft einzeln, nacheinander: Blau 9 → 6 → 2, "
         "Rot gewinnt und hält das Feld mit 3.")
for n, at, d in (("BL", MID, 9), ("GE", LEFT, 3), ("OR", TOP, 4), ("RO", RIGHT, 5)):
    L.army(n, at, d)
    if n != "BL":
        L.go(1, n, at, d, MID)
L.after(1, {MID: "RO 3d", LEFT: "", TOP: "", RIGHT: ""})

L = Spot("mehrere", "Stadt von allen sechs Seiten umzingelt", ["ABC", "DXE", ".F."],
         {"A": "GE", "B": "GR", "C": "OR", "D": "RO", "E": "RO", "F": "VI", "X": ("BL", 2)},
         "Sechs Angriffe auf Blaus Stadt (10): Gelb, Grün, Orange, Rot (je 2) zermürben sie, Rots zweite Armee (5) siegt "
         "und erobert (1 übrig) – und Violett (4) nimmt Rot die Stadt im selben Zug wieder ab (1 übrig).")
L.army("BL", MID, 10)
for n, at, d in (("GE", LEFT, 2), ("GR", TOP, 2), ("OR", RIGHT, 2), ("RO", (0, 1), 2), ("RO", (2, 1), 5), ("VI", (1, 2), 4)):
    L.army(n, at, d)
    L.go(1, n, at, d, MID)
L.after(1, {MID: "VI 1d"}, {"X": "VI"})

L = Spot("mehrere", "Eine Nation greift von drei Seiten an", ["ABC", ".x.", ".X."], {"A": "RO", "B": "RO", "C": "RO", "X": "BL"},
         "Rot greift Blau (5) mit 3, 3 und 4 an. Die Armeen schlagen nacheinander zu: die erste fällt, die zweite siegt "
         "mit 1, die dritte rückt nach und vereinigt sich zu 5.")
L.army("BL", MID, 5)
for at, d in ((LEFT, 3), (TOP, 3), (RIGHT, 4)):
    L.army("RO", at, d)
    L.go(1, "RO", at, d, MID)
L.after(1, {MID: "RO 5d"})

L = Spot("kampf", "Gegenseitiger Angriff, der Erste scheitert", ["AB"], {"A": "BL", "B": "RO"},
         "Blau (4) und Rot (6) greifen einander an. Blau ist zuerst dran und fällt; Rots übrige 2 führen ihren Befehl "
         "trotzdem aus und erobern Blaus leere Stadt (1 übrig).")
L.army("BL", (0, 0), 4)
L.army("RO", (1, 0), 6)
L.go(1, "BL", (0, 0), 4, (1, 0))
L.go(1, "RO", (1, 0), 6, (0, 0))
L.after(1, {(0, 0): "RO 1d", (1, 0): ""}, {"A": "RO"})

L = Spot("kampf", "Gegenseitiger Angriff, der Erste siegt", ["AB"], {"A": "BL", "B": "RO"},
         "Wie davor, aber Blau (5) schlägt Rot (3), bevor Rot dran ist, und erobert die Stadt. Rots Befehl entfällt "
         "(„Armee existiert nicht mehr“).")
L.army("BL", (0, 0), 5)
L.army("RO", (1, 0), 3)
L.go(1, "BL", (0, 0), 5, (1, 0))
L.go(1, "RO", (1, 0), 3, (0, 0))
L.after(1, {(0, 0): "", (1, 0): "BL 1d"}, {"A": "BL", "B": "BL"})

L = Spot("mehrere", "Angriff im Kreis", ["AB", ".C"], {"A": "BL", "B": "GE", "C": "RO"},
         "Blau (3) greift Gelb (5) an, Gelb greift Rot (4) an, Rot greift Blau an. Blau fällt, Gelb fällt mit den "
         "übrigen 2, Rot (2) findet Blaus Stadt leer vor und erobert sie (1 übrig).")
for n, at, d, to in (("BL", (0, 0), 3, (1, 0)), ("GE", (1, 0), 5, (1, 1)), ("RO", (1, 1), 4, (0, 0))):
    L.army(n, at, d)
    L.go(1, n, at, d, to)
L.after(1, {(0, 0): "RO 1d", (1, 0): "", (1, 1): ""}, {"A": "RO"})

L = Spot("mehrere", "Wettlauf auf ein leeres Feld", ["ABC", ".x.", ".X."], {"A": "BL", "B": "GE", "C": "RO", "X": None},
         "Blau (3), Gelb (5) und Rot (4) ziehen auf dasselbe leere Feld: Blau ist zuerst da, Gelb vertreibt Blau, Rot "
         "vertreibt Gelb und bleibt mit 2.")
for n, at, d in (("BL", LEFT, 3), ("GE", TOP, 5), ("RO", RIGHT, 4)):
    L.army(n, at, d)
    L.go(1, n, at, d, MID)
L.after(1, {MID: "RO 2d"})

L = Spot("kampf", "Verteidiger zieht nur zum Teil ab", [".B.", ".x.", ".X."], {"B": "RO", "X": "BL"},
         "Blau (6) zieht 4 in die Stadt ab; Rot (3) trifft nur noch auf 2 und siegt mit 1.")
L.army("BL", MID, 6)
L.army("RO", TOP, 3)
L.go(1, "BL", MID, 4, (1, 2))
L.go(1, "RO", TOP, 3, MID)
L.after(1, {MID: "RO 1d", (1, 2): "BL 4d"})

L = Spot("mehrere", "Verstärkung kommt rechtzeitig", [".B.", ".x.", ".X."], {"B": "RO", "X": "BL"},
         "Blau ist vor Rot dran und verstärkt 2 auf 5. Rot (4) scheitert, Blau behält 1.")
L.army("BL", MID, 2)
L.army("BL", (1, 2), 3)
L.army("RO", TOP, 4)
L.go(1, "BL", (1, 2), 3, MID)
L.go(1, "RO", TOP, 4, MID)
L.after(1, {MID: "BL 1d", TOP: ""})

L = Spot("mehrere", "Verstärkung kommt zu spät", [".B.", ".x.", ".X."], {"B": "GE", "X": "RO"},
         "Gelb (3) ist vor Rot dran und schlägt Rots 2 (1 übrig). Rots Verstärkung (3) muss das Feld zurückerkämpfen: 2 übrig.")
L.army("RO", MID, 2)
L.army("RO", (1, 2), 3)
L.army("GE", TOP, 3)
L.go(1, "GE", TOP, 3, MID)
L.go(1, "RO", (1, 2), 3, MID)
L.after(1, {MID: "RO 2d"})

L = Spot("kampf", "Verteidiger im Gewaltmarsch", [".B.", ".x.", ".X."], {"B": "RO", "X": "BL"},
         "4 gegen 4, aber Blau steht im Gewaltmarsch (Kampfwert 0,5): Blau fällt, Rot behält 2.")
L.army("BL", MID, 4)
L.army("RO", TOP, 4)
L.forced(1, "BL", MID)
L.go(1, "RO", TOP, 4, MID)
L.after(1, {MID: "RO 2d"})

L = Spot("kampf", "Beide im Gewaltmarsch", [".B.", ".x.", ".X."], {"B": "RO", "X": "BL"},
         "4 gegen 4, beide mit Kampfwert 0,5: beide behalten 2, Rot bleibt auf seinem Feld.")
L.army("BL", MID, 4)
L.army("RO", TOP, 4)
L.forced(1, "BL", MID)
L.forced(1, "RO", TOP)
L.go(1, "RO", TOP, 4, MID)
L.after(1, {MID: "BL 2d", TOP: "RO 2d"})

L = Spot("marsch", "Gewaltmarsch wird unterwegs gestoppt", ["AbbB"], {"A": "RO", "B": "BL"},
         "Rot (8) will 2 Felder weit, trifft aber auf dem ersten auf Blau (2): Kampf, 6 übrig, der Zug endet dort.")
L.army("RO", (0, 0), 8)
L.army("BL", (1, 0), 2)
L.forced(1, "RO", (0, 0))
L.go(1, "RO", (0, 0), 8, (1, 0), (2, 0))
L.after(1, {(1, 0): "RO 6d", (2, 0): ""})

L = Spot("mehrere", "Armee teilt sich und kämpft an zwei Fronten", ["XxAyY"], {"X": "BL", "A": "RO", "Y": "GE"},
         "Rot (10) greift mit 6 Blau (3) und mit 4 Gelb (2) an und gewinnt beide: 3 und 2 übrig.")
L.army("BL", (1, 0), 3)
L.army("RO", (2, 0), 10)
L.army("GE", (3, 0), 2)
L.go(1, "RO", (2, 0), 6, (1, 0))
L.go(1, "RO", (2, 0), 4, (3, 0))
L.after(1, {(1, 0): "RO 3d", (2, 0): "", (3, 0): "RO 2d"})

L = Spot("eroberung", "Der Zweite bekommt die Stadt", ["A.C", ".X."], {"A": "GE", "C": "RO", "X": ("BL", 4)},
         "Gelb (5) schlägt Blaus Besatzung (3), hat aber nur noch 2 und kann die Stadt (Kosten 4) nicht nehmen. Rot (6) "
         "spaziert danach hinein und erobert sie (2 übrig).")
for n, at, d in (("BL", MID, 3), ("GE", LEFT, 5), ("RO", RIGHT, 6)):
    L.army(n, at, d)
    if n != "BL":
        L.go(1, n, at, d, MID)
L.after(1, {LEFT: "GE 2d", MID: "RO 2d"}, {"X": "RO"})

L = Spot("eroberung", "Stadt im selben Zug zurückerobert", ["AXx"], {"A": "BL", "X": "OR"},
         "Blau (4) erobert Oranges leere Stadt (3 übrig). Orange (5) ist später dran, schlägt Blau und holt sie zurück (1 übrig).")
L.army("BL", (0, 0), 4)
L.army("OR", (2, 0), 5)
L.go(1, "BL", (0, 0), 4, (1, 0))
L.go(1, "OR", (2, 0), 5, (1, 0))
L.after(1, {(1, 0): "OR 1d"}, {"X": "OR"})

L = Spot("eroberung", "Frisch Rekrutierte verteidigen mit", ["AX"], {"A": "RO", "X": "OR"},
         "Orange rekrutiert 3 zur Besatzung (1). Rekrutiert wird vor der Bewegung: Rot (6) kämpft gegen 4, erobert mit 1 übrig.")
L.army("RO", (0, 0), 6)
L.army("OR", (1, 0), 1)
order(1, "OR", {"type": "recruit", "field": L.f((1, 0)), "count": 3})
L.go(1, "RO", (0, 0), 6, (1, 0))
L.after(1, {(1, 0): "RO 1d"}, {"X": "RO"})

L = Spot("marsch", "Kampf beendet den Marschbefehl", ["AabbB"], {"A": "RO", "B": "BL"},
         "Rot (8) marschiert 3 Felder weit. Zug 2: Kampf gegen Blau (3), 5 übrig – der Rest des Marsches verfällt.")
L.army("RO", (0, 0), 8)
L.army("BL", (2, 0), 3)
L.go(1, "RO", (0, 0), 8, (1, 0), (2, 0), (3, 0))
L.after(1, {(1, 0): "RO 8d"})
L.after(3, {(2, 0): "RO 5d", (3, 0): ""})

# --- sea, fights from several sides ------------------------------------------------------------------------------------
# Basin: a sea field in the middle, six sea fields around it, each with at most one port behind it.
M, N, NW, NE, SW, SE, S = (2, 2), (2, 1), (1, 2), (3, 2), (1, 3), (3, 3), (2, 3)
PORT = {"A": (2, 0), "B": (0, 1), "C": (4, 1), "D": (0, 3), "E": (4, 3), "F": (2, 4)}   # behind N, NW, NE, SW, SE, S


def basin(lab, title, owners, expect, middle="~"):
    rows = ["..A..", "B.~.C", f".~{middle}~.", "D~~~E", "..F.."]
    rows = ["".join(ch if ch in ".~" or ch in owners else "." for ch in row) for row in rows]
    return Spot(lab, title, rows, owners, expect)


L = basin("flotten", "Drei Flotten gegen eine", {"A": "BL", "B": "GE", "C": "OR", "E": "RO"},
          "Zug 1: Blau (6 Schiffe) läuft in die Mitte, Gelb (2), Orange (2) und Rot (3) bauen ringsum. Zug 2: alle drei "
          "greifen nacheinander an, Blau 6 → 4 → 2, Rot gewinnt mit 1.")
L.ships(1, "BL", N, 6, M)
for n, at, d in (("GE", NW, 2), ("OR", NE, 2), ("RO", SE, 3)):
    L.ships(1, n, at, d)
    L.sail(2, n, at, d, M)
L.after(2, {M: "RO 1s", NW: "", NE: ""})

L = basin("flotten", "Eine Nation mit drei Flotten", {"A": "BL", "B": "RO", "C": "RO", "F": "RO"},
          "Zug 2: Rot greift Blau (4) aus drei Häfen mit je 2 an: die erste geht unter, die zweite reißt Blau mit in "
          "die Tiefe, die dritte besetzt das freie Feld (2).")
L.ships(1, "BL", N, 4, M)
for at in (NW, NE, S):
    L.ships(1, "RO", at, 2)
    L.sail(2, "RO", at, 2, M)
L.after(2, {M: "RO 2s"})

L = basin("flotten", "Flotte von allen Seiten eingekreist", {"A": "BL", "B": "GE", "C": "GR", "D": "OR", "E": "RO", "F": "VI"},
          "Zug 2: fünf Flotten gegen Blau (8): Gelb, Grün, Orange (je 2) gehen unter, Rot (2) und Blaus letzte 2 "
          "vernichten sich, Violett (3) nimmt das leere Feld kampflos.")
L.ships(1, "BL", N, 8, M)
for n, at, d in (("GE", NW, 2), ("GR", NE, 2), ("OR", SW, 2), ("RO", SE, 2), ("VI", S, 3)):
    L.ships(1, n, at, d)
    L.sail(2, n, at, d, M)
L.after(2, {M: "VI 3s"})

L = basin("transport", "Flotte schützt Armee, Restschaden kommt durch", {"A": "BL", "E": "RO"},
          "Zug 2: Rot (3 Schiffe, 12 Schaden) gegen Blaus 2 Schiffe + 4 Divisionen auf einem Feld: 8 Schaden versenken "
          "die Schiffe, die restlichen 4 die Armee. Rot behält 1 Schiff.")
L.army("BL", PORT["A"], 4)
L.ships(1, "BL", N, 2)
L.go(1, "BL", PORT["A"], 4, N)
L.ships(1, "RO", SE, 3)
L.sail(2, "RO", SE, 3, NE, N)
L.after(2, {N: "RO 1s"})

L = basin("transport", "Verbund greift an", {"A": "BL", "F": "RO"},
          "Zug 2: Blau verbindet 3 Schiffe + 4 Divisionen und zieht. Zug 3: der Verbund greift Rot (2 Schiffe) an, verliert "
          "2 Schiffe, die Armee bleibt heil; beide rücken zusammen nach.")
L.army("BL", PORT["A"], 4)
L.ships(1, "BL", N, 3)
L.go(1, "BL", PORT["A"], 4, N)
L.ships(1, "RO", S, 2)
L.link(2, "BL", N)
L.go(2, "BL", N, 4, M)
L.go(3, "BL", M, 4, S)
L.after(3, {S: "BL 1s, BL 4d", M: ""})

L = basin("transport", "Verbund wird von zwei Flotten angegriffen", {"A": "BL", "E": "RO", "D": "VI"},
          "Zug 2: Blau (2 Schiffe + 5 Divisionen verbunden). Rot (1) geht unter, kostet aber 1 Schiff. Violett (2) versenkt "
          "das letzte und 4 Divisionen; beide überleben: Blau 1 Division ohne Schutz, Violett 1 Schiff auf seinem Feld.")
L.army("BL", PORT["A"], 5)
L.ships(1, "BL", N, 2)
L.go(1, "BL", PORT["A"], 5, N)
L.ships(1, "RO", SE, 1)
L.ships(1, "VI", SW, 2)
L.link(2, "BL", N)
L.sail(2, "RO", SE, 1, NE, N)
L.sail(2, "VI", SW, 2, NW, N)
L.after(2, {N: "BL 1d", SE: "", SW: "VI 1s"})

L = basin("transport", "Transport gegen Transport", {"A": "BL", "B": "RO"},
          "Zug 2: Rot (8) greift Blau (4) auf See an, beide nur mit 0,25: Rot behält 7, Blau 2, keiner rückt vor.")
L.army("BL", PORT["A"], 4)
L.army("RO", PORT["B"], 8)
L.go(1, "BL", PORT["A"], 4, N)
L.go(1, "RO", PORT["B"], 8, NW)
L.go(2, "RO", NW, 8, N)
L.after(2, {N: "BL 2d", NW: "RO 7d"})

L = basin("transport", "Hafenblockade hält", {"A": "BL", "B": "RO"},
          "Zug 1: Blau legt 1 Schiff vor Rots Hafen. Rot (8) läuft dagegen aus: 2 Schaden reichen nicht, Rot verliert 4 "
          "und bleibt im Hafen.")
L.army("RO", PORT["B"], 8)
L.ships(1, "BL", N, 1, NW)
L.go(1, "RO", PORT["B"], 8, NW)
L.after(1, {NW: "BL 1s", PORT["B"]: "RO 4d"})

L = basin("transport", "Hafenblockade wird durchbrochen", {"A": "BL", "B": "RO"},
          "Wie davor mit 20 Divisionen (5 Schaden): das Schiff sinkt, 16 stechen in See.")
L.army("RO", PORT["B"], 20)
L.ships(1, "BL", N, 1, NW)
L.go(1, "RO", PORT["B"], 20, NW)
L.after(1, {NW: "RO 16d", PORT["B"]: ""})

L = Spot("landung", "Landung wird abgewehrt", ["A~B"], {"A": "RO", "B": "BL"},
         "Zug 2: Rot (4) landet gegen Blau (5) und geht unter; Blau verliert 1.")
L.army("RO", (0, 0), 4)
L.army("BL", (2, 0), 5)
L.go(1, "RO", (0, 0), 4, (1, 0))
L.go(2, "RO", (1, 0), 4, (2, 0))
L.after(2, {(1, 0): "", (2, 0): "BL 4d"}, {"B": "BL"})

L = Spot("landung", "Landung ohne Entscheidung", ["A~B"], {"A": "RO", "B": "BL"},
         "Zug 2: Rot (6) gegen Blau (3): Rot behält 3 und bleibt auf See, Blau behält 2.")
L.army("RO", (0, 0), 6)
L.army("BL", (2, 0), 3)
L.go(1, "RO", (0, 0), 6, (1, 0))
L.go(2, "RO", (1, 0), 6, (2, 0))
L.after(2, {(1, 0): "RO 3d", (2, 0): "BL 2d"})

L = basin("landung", "Insel wird von drei Seiten gestürmt", {"B": "GE", "C": "VI", "D": "RO", "X": "BL"},
          "Zug 2: Gelb (8), Rot (10) und Violett (8) landen auf Blaus Insel (6). Gelb und Rot werden zurückgeworfen "
          "(2 und 6 übrig), Violett nimmt die geschwächte Insel und erobert sie (5 übrig).", middle="X")
L.army("BL", M, 6)
for n, port, at, d in (("GE", "B", NW, 8), ("RO", "D", SW, 10), ("VI", "C", NE, 8)):
    L.army(n, PORT[port], d)
    L.go(1, n, PORT[port], d, at)
    L.go(2, n, at, d, M)
L.after(2, {M: "VI 5d", NW: "GE 2d", SW: "RO 6d"}, {"X": "VI"})

L = Spot("landung", "Angriff von Land und See zugleich", ["A~XB"], {"A": "GE", "X": "BL", "B": "RO"},
         "Zug 2: Gelb (8) landet bei Blau (5): Blau behält 3, Gelb 3 auf See. Rot (5) greift über Land an, siegt und erobert (1 übrig).")
L.army("GE", (0, 0), 8)
L.army("BL", (2, 0), 5)
L.army("RO", (3, 0), 5)
L.go(1, "GE", (0, 0), 8, (1, 0))
L.go(2, "GE", (1, 0), 8, (2, 0))
L.go(2, "RO", (3, 0), 5, (2, 0))
L.after(2, {(1, 0): "GE 3d", (2, 0): "RO 1d"}, {"X": "RO"})

L = Spot("landung", "Landung aus dem Verbund", ["A~~B"], {"A": "RO", "B": "BL"},
         "Zug 2: Rot fährt verbunden (2 Schiffe + 4 Divisionen). Zug 3: die Armee landet allein und erobert (3 übrig), die "
         "Verbindung endet, die Flotte bleibt auf See.")
L.army("RO", (0, 0), 4)
L.ships(1, "RO", (1, 0), 2)
L.go(1, "RO", (0, 0), 4, (1, 0))
L.link(2, "RO", (1, 0))
L.go(2, "RO", (1, 0), 4, (2, 0))
L.go(3, "RO", (2, 0), 4, (3, 0))
L.after(3, {(2, 0): "RO 2s", (3, 0): "RO 3d"}, {"B": "RO"})

L = Spot("landung", "Abgefangen und trotzdem gelandet", ["A~B", ".~."], {"A": "RO", "B": "BL"},
         "Zug 2: Blaus Flotte (2) greift Rots Transport (10) zuerst an: 8 Divisionen sinken, die Flotte verliert nichts. "
         "Die letzten 2 landen danach trotzdem und erobern Blaus leere Stadt (1 übrig).")
L.army("RO", (0, 0), 10)
L.go(1, "RO", (0, 0), 10, (1, 0))
L.ships(1, "BL", (1, 1), 2)
L.sail(2, "BL", (1, 1), 2, (1, 0))
L.go(2, "RO", (1, 0), 10, (2, 0))
L.after(2, {(1, 0): "", (1, 1): "BL 2s", (2, 0): "RO 1d"}, {"B": "RO"})

L = basin("flotten", "Flotte weicht aus", {"A": "BL", "B": "RO"},
          "Zug 2: Blau (2) ist zuerst dran und fährt weg, Rot (3) stößt ins Leere.")
L.ships(1, "BL", N, 2)
L.ships(1, "RO", NW, 3)
L.sail(2, "BL", N, 2, NE)
L.sail(2, "RO", NW, 3, N)
L.after(2, {NE: "BL 2s", N: "RO 3s"})

L = basin("flotten", "Gegenseitiger Angriff auf See", {"A": "BL", "B": "RO"},
          "Zug 2: Blau (3) greift Rot (4) an und sinkt; Rots letztes Schiff fährt danach auf Blaus leeres Feld.")
L.ships(1, "BL", N, 3)
L.ships(1, "RO", NW, 4)
L.sail(2, "BL", N, 3, NW)
L.sail(2, "RO", NW, 4, N)
L.after(2, {NW: "", N: "RO 1s"})

L = basin("flotten", "Flotte teilt sich auf zwei Gegner auf", {"A": "BL", "D": "GE", "F": "RO"},
          "Zug 2: Rot (5) greift mit 3 Blau (2) und mit 2 Gelb (1) an und gewinnt beide mit je 1.")
L.ships(1, "BL", N, 2)
L.ships(1, "GE", SW, 1)
L.ships(1, "RO", S, 5, M)
L.sail(2, "RO", M, 3, N)
L.sail(2, "RO", M, 2, SW)
L.after(2, {N: "RO 1s", M: "", SW: "RO 1s"})

L = basin("flotten", "Vereinigte Flotte verteidigt sich", {"B": "RO", "D": "RO", "F": "VI"},
          "Zug 1: Rot vereinigt 2 + 2 Schiffe. Zug 2: Violett (3) greift an und sinkt, Rot behält 1.")
L.ships(1, "RO", NW, 2)
L.ships(1, "RO", SW, 2, NW)
L.ships(1, "VI", S, 3)
L.sail(2, "VI", S, 3, SW, NW)
L.after(1, {NW: "RO 4s"})
L.after(2, {NW: "RO 1s", S: "", SW: ""})

L = Spot("flotten", "Flotte wird unterwegs gestoppt", ["A~~~~B"], {"A": "RO", "B": "BL"},
         "Zug 2: Rot (4) will 3 Felder weit, trifft auf dem zweiten auf Blau (1): Kampf, 3 übrig, die Fahrt endet dort.")
L.ships(1, "RO", (1, 0), 4)
L.ships(1, "BL", (4, 0), 1, (3, 0))
L.sail(2, "RO", (1, 0), 4, (2, 0), (3, 0), (4, 0))
L.after(2, {(3, 0): "RO 3s", (4, 0): ""})

L = basin("diplomatie", "Verbündete Flotten verteidigen gemeinsam", {"A": "GR", "C": "OR", "F": "RO"},
          "Zug 2: Grün (2) und Orange (1), verbündet seit diesem Zug, teilen sich ein Seefeld. Zug 3: Rot (2) greift an und "
          "kämpft gegen beide zusammen: Rot sinkt, Grün verliert 2, Orange behält sein Schiff.")
L.ships(1, "GR", N, 2)
L.ships(1, "OR", NE, 1)
L.ships(1, "RO", S, 2)
L.sail(2, "GR", N, 2, M)
L.sail(2, "OR", NE, 1, M)
L.sail(3, "RO", S, 2, M)
L.after(2, {M: "GR 2s, OR 1s"})
L.after(3, {M: "OR 1s", S: ""})

L = basin("diplomatie", "Flotte schützt die Armee des Verbündeten", {"B": "GR", "D": "OR", "F": "BL"},
          "Zug 2: Grüns Flotte (2) fährt zu Oranges Armee (4) auf See. Zug 3: Blau (2) greift an: beide Flotten sinken, "
          "Oranges Armee bleibt unversehrt.")
L.army("OR", PORT["D"], 4)
L.go(1, "OR", PORT["D"], 4, SW)
L.ships(1, "GR", NW, 2)
L.ships(1, "BL", S, 2)
L.sail(2, "GR", NW, 2, SW)
L.sail(3, "BL", S, 2, SW)
L.after(3, {SW: "OR 4d", S: ""})

L = basin("diplomatie", "Nichtangriffspakt auf See", {"A": "GR", "B": "VI"},
          "Grün und Violett greifen einander nicht an (beide eingeschaltet). Zug 2: Violett will auf Grüns Seefeld und "
          "bleibt stehen – anders als Verbündete dürfen sie kein Feld teilen. Der Befehl bleibt als Marsch bestehen.")
order(1, "GR", {"type": "no_attack", "to": "VI", "on": True})
order(1, "VI", {"type": "no_attack", "to": "GR", "on": True})
L.ships(1, "GR", N, 1)
L.ships(1, "VI", NW, 1)
L.sail(2, "VI", NW, 1, N)
L.after(2, {N: "GR 1s", NW: "VI 1s"})

L = basin("transport", "Flotte jagt zwei Transporte", {"A": "BL", "B": "RO", "D": "RO"},
          "Rot sticht mit 3 und 4 Divisionen in See. Blau (2 Schiffe) versenkt in Zug 2 den ersten, in Zug 3 den zweiten "
          "Transport, ohne ein Schiff zu verlieren.")
L.army("RO", PORT["B"], 3)
L.army("RO", PORT["D"], 4)
L.go(1, "RO", PORT["B"], 3, NW)
L.go(1, "RO", PORT["D"], 4, SW)
L.ships(1, "BL", N, 2)
L.sail(2, "BL", N, 2, NW)
L.sail(3, "BL", NW, 2, SW)
L.after(2, {NW: "BL 2s"})
L.after(3, {SW: "BL 2s", NW: ""})

TURNS = 5


# --- build -------------------------------------------------------------------------------------------------------------
def build_map(lab):
    cells, provinces = {}, {}
    for scenario in lab.scenarios:
        cells.update(scenario.fields())
        provinces.update(scenario.provinces())
    grid = [[GAP] * (max(c for c, _ in cells) + 1) for _ in range(max(r for _, r in cells) + 1)]
    for (c, r), token in cells.items():
        grid[r][c] = token
    nations = [n for n in NATIONS if any(p["owner"] == n for p in provinces.values())]
    return {
        "name": lab.name, "version": 1,
        "layout": {"orientation": "flat-top", "odd_columns": "raised half a field",
                   "coords": "[column,row] counted from the top-left token"},
        "legend": {"~~": "Meer", "##": "Rand (nicht spielbar)", "..": "kein Feld", "andere": "Provinzcode"},
        "nations": {n: {"name": NATIONS[n]} for n in nations},
        "provinces": provinces, "grid": [" ".join(r) for r in grid], "start_armies": lab.start, "rules": RULES,
        "scenario": {"bots": [n for n in nations if n != AI], "orders": {}},
        "labels": [scenario.label() for scenario in lab.scenarios],
    }


def unit_id(state, owner, field, unit):
    for army in state.armies.values():
        if army["owner"] == owner and army["field"] == field and state.unit_of(army) == unit:
            return army["id"]
    raise SystemExit(f"Keine Einheit {unit} von {owner} auf {field}")


def fill(state, nation, orders):
    """Replace the placeholders (units that only exist after earlier turns) by their ids."""
    done = []
    for o in copy.deepcopy(orders):
        if "_unit_at" in o:
            o["army"] = unit_id(state, nation, o.pop("_unit_at"), o.pop("_unit"))
        if "_fleet_at" in o:
            o["fleet"] = unit_id(state, nation, o.pop("_fleet_at"), "ship")
            o["army"] = unit_id(state, nation, o.pop("_army_at"), "division")
        done.append(o)
    return done


def board_text(state, where):
    """What stands on a field ("RO 1s 4d"), or the owner of a province code."""
    if isinstance(where, str):
        return state.owners[where]
    return ", ".join(sorted(f"{a['owner']} {a['divisions']}{'s' if state.is_fleet(a) else 'd'}"
                            for a in state.units_at(where)))


def simulate(lab, map_data):
    """Play the scripted turns with the engine; fills map_data['scenario']['orders'] and returns a report."""
    rules = engine.load_rules(map_data["rules"], {})
    players = {n: "Test " + n for n in map_data["scenario"]["bots"]}
    state = engine.new_game(map_data, players, rules, 1, ai=[AI] if AI in map_data["nations"] else [])
    report = []
    for turn in range(1, TURNS + 1):
        orders = {n: fill(state, n, o) for n, o in lab.orders.get(turn, {}).items()}
        if orders:
            map_data["scenario"]["orders"][str(turn)] = orders
        for nation in players:
            errors = engine.validate_orders(state, nation, orders.get(nation, []))
            for o, e in zip(orders.get(nation, []), errors):
                if e:
                    raise SystemExit(f"{lab.name}, Zug {turn} {nation}: {o} -> {e}")
        events = engine.resolve_turn(state, orders)
        for when, label, where, want in lab.checks:
            if when == turn and board_text(state, where) != want:
                raise SystemExit(f"{lab.name}, Zug {turn}, {label}: erwartet {want!r}, ist {board_text(state, where)!r}")
        report.append((turn, [e["text"] for e in events if e["kind"] not in ("turn_start", "income", "upkeep")]))
    return report


def readme(lab):
    lines = [f"# {lab.name}", "",
             "Alle Befehle sind schon eingetragen. Testkarten sind nur zum Zuschauen: Alle Nationen spielen als Test-Spieler, "
             "wer beitritt, beobachtet. Der Spielleiter startet das Spiel und drückt jede Runde „Nächste Runde“; danach läuft "
             "die Zusammenfassung. Die Titel stehen auf der Karte; die Maus darüber zeigt, was passieren soll. "
             "Zugreihenfolge ist fest: Blau, Gelb, Grün, Orange, Rot, Violett.", "",
             "Erzeugt von `python tools/make_testlab.py`.", ""]
    lines += [f"{x.nr}. **{x.title}:** {x.expect}" for x in lab.scenarios]
    return "\n".join(lines) + "\n"


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main():
    theme = json.loads((MAPS_DIR / "europa10" / "theme.json").read_text(encoding="utf-8"))
    theme["nation_colors"] = COLORS
    for lab in MAPS.values():
        map_data = build_map(lab)
        report = simulate(lab, map_data)
        out = MAPS_DIR / lab.folder
        out.mkdir(exist_ok=True)
        write_json(out / "map.json", map_data)
        write_json(out / "theme.json", theme)
        (out / "README.md").write_text(readme(lab), encoding="utf-8")
        engine.load_map(out)    # must pass the engine's own validation
        print(f"=== {lab.name}: {len(lab.scenarios)} Szenarien, {len(map_data['grid'])} Reihen")
        for turn, texts in report:
            print(f"--- Zug {turn}")
            for text in texts:
                print("  ", text)


if __name__ == "__main__":
    main()
