"""Generates maps/testlab: a test map with many small scenario lanes (march, combat, conquest, sea, diplomacy) and the
orders that run them. The orders are stored in the map (key "scenario"), so a game on it starts with every nation's
turn-1 orders already loaded; the other nations are scripted test players (see API.md, "Scenario maps").

    python tools/make_testlab.py          # writes maps/testlab/{map.json,theme.json,README.md}, prints the simulation

Every lane is one row of hex fields (provinces are runs of fields), so a lane reads left to right. Lane-relative field
numbers (`L.f(i)`) are turned into [column, row] here, so changing a lane means editing it and rerunning this file.
"""
import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import engine  # noqa: E402

OUT = ROOT / "maps" / "testlab"
SEA, GAP = "~~", ".."
BLOCK_W, BLOCKS = 8, 4   # fields per lane; four lanes side by side (one gap column between), then the next row of lanes
NATIONS = {"BL": "Blau", "GE": "Gelb", "GR": "Grün", "OR": "Orange", "RO": "Rot", "VI": "Violett", "GA": "Grau (KI)"}
COLORS = {"BL": "#3c6edc", "GE": "#e6c83c", "GR": "#4aa84a", "OR": "#e8892c", "RO": "#c8281e", "VI": "#9050c0",
          "GA": "#8c8c8c"}
BOTS = ["BL", "GE", "GR", "OR", "RO", "VI"]    # scripted when nobody picks them; GA stays a real AI nation
RULES = {"start_gold": 200, "turn_order_rule": "fixed", "victory_share_single": 2, "victory_share_alliance": 2}   # fixed order = reproducible

LANES, START, ORDERS = [], [], {}    # ORDERS[turn][nation] = [order, ...]


class Lane:
    def __init__(self, key, title, tokens, provs, expect):
        n = len(LANES)
        self.key, self.title, self.tokens, self.provs, self.expect = key, title, tokens, provs, expect
        self.x0 = (n % BLOCKS) * (BLOCK_W + 1)
        self.y = (n // BLOCKS) * 2
        LANES.append(self)

    def f(self, i):
        return [self.x0 + i, self.y]

    def army(self, owner, i, count):
        START.append({"owner": owner, "field": self.f(i), "divisions": count})
        return f"a{len(START)}"


def P(owner, income, cap, name, ports=()):
    return {"owner": owner, "income": income, "cap": cap, "name": name, "ports": list(ports)}


def order(turn, nation, *orders):
    ORDERS.setdefault(turn, {}).setdefault(nation, []).extend(orders)


def move(army, count, fields):
    return {"type": "move", "army": army, "count": count, "path": fields}


def forced(army, on):
    return {"type": "forced_march", "army": army, "on": on}


# --- land: conquest ------------------------------------------------------------------------------------------------
L = Lane("A", "Eroberung einer neutralen Hauptstadt", ["A1", "A2"],
         {"A1": P("RO", 1, 0, "Rot-Start"), "A2": P(None, 3, 1, "Neutral (Kosten 3)")},
         "Rot (6) zieht in die neutrale Hauptstadt und erobert sie für 3 Divisionen; 3 bleiben übrig.")
order(1, "RO", move(L.army("RO", 0, 6), 6, [L.f(1)]))

L = Lane("B", "Eroberung scheitert (zu wenig Divisionen)", ["B1", "B2"],
         {"B1": P("RO", 1, 0, "Rot-Start"), "B2": P(None, 4, 1, "Neutral (Kosten 4)")},
         "Rot (2) reicht für die Eroberung (Kosten 4) nicht und weicht zurück; die Provinz bleibt neutral.")
order(1, "RO", move(L.army("RO", 0, 2), 2, [L.f(1)]))

L = Lane("C", "Armee verpufft bei Eroberung", ["C1", "C2"],
         {"C1": P("RO", 1, 0, "Rot-Start"), "C2": P(None, 4, 1, "Neutral (Kosten 4)")},
         "Rot (4) hat genau so viele Divisionen wie die Eroberung kostet: Provinz erobert, die Armee verschwindet.")
order(1, "RO", move(L.army("RO", 0, 4), 4, [L.f(1)]))

L = Lane("D", "Gewaltmarsch durch feindliche Hauptstadt", ["D1", "D2", "D2", "D3", "D3"],
         {"D1": P("RO", 1, 0, "Rot-Start"), "D2": P("BL", 2, 1, "Blau (leer)"), "D3": P("GE", 2, 4, "Gelb (leer)")},
         "Zug 1: Gewaltmarsch über 3 Felder an Blaus leerer Hauptstadt vorbei – dort wird nicht erobert. "
         "Zug 2: Gewaltmarsch aus, ein Feld weiter in Gelbs Hauptstadt (Eroberung, Kosten 2).")
a = L.army("RO", 0, 5)
order(1, "RO", forced(a, True), move(a, 5, [L.f(1), L.f(2), L.f(3)]))
order(2, "RO", forced(a, False), move(a, 5, [L.f(4)]))

# --- land: combat ----------------------------------------------------------------------------------------------------
L = Lane("E", "Kampf: Angreifer klar stärker (10 gegen 4)", ["E1", "E2", "E2", "E3"],
         {"E1": P("RO", 1, 0, "Rot-Start"), "E2": P("BL", 2, 2, "Blau"), "E3": P("BL", 1, 3, "Blau-Hinterland")},
         "Zug 1: Rot (10) schlägt Blau (4) auf freiem Feld, 6 überleben und rücken nach. "
         "Zug 2: weiter in Blaus Hauptstadt (Kosten 2), 4 bleiben.")
a = L.army("RO", 0, 10)
L.army("BL", 1, 4)
order(1, "RO", move(a, 10, [L.f(1)]))
order(2, "RO", move(a, 6, [L.f(2)]))

L = Lane("F", "Kampf: gleich stark (4 gegen 4)", ["F1", "F2", "F2"],
         {"F1": P("RO", 1, 0, "Rot-Start"), "F2": P("BL", 1, 2, "Blau")},
         "Beide Armeen werden vernichtet; niemand rückt nach.")
L.army("BL", 1, 4)
order(1, "RO", move(L.army("RO", 0, 4), 4, [L.f(1)]))

L = Lane("G", "Gewaltmarsch-Angriff (10 gegen 4)", ["G1", "G2", "G2", "G2", "G2"],
         {"G1": P("GE", 1, 0, "Gelb-Start"), "G2": P("OR", 2, 4, "Orange")},
         "Gelb marschiert 3 Felder im Gewaltmarsch (Kampfwert 0,5 je Division = 5 Schaden), Orange (4) wird vernichtet, "
         "Gelb behält 6.")
a = L.army("GE", 0, 10)
L.army("OR", 3, 4)
order(1, "GE", forced(a, True), move(a, 10, [L.f(1), L.f(2), L.f(3)]))

L = Lane("H", "Gewaltmarsch: beide überleben", ["H1", "H2", "H2", "H2", "H2"],
         {"H1": P("GE", 1, 0, "Gelb-Start"), "H2": P("OR", 2, 4, "Orange")},
         "Gelb (10, Gewaltmarsch) gegen Orange (8): Gelb behält 2, Orange 3 – beide überleben, Gelb bleibt auf dem Feld, "
         "von dem es kam.")
a = L.army("GE", 0, 10)
L.army("OR", 3, 8)
order(1, "GE", forced(a, True), move(a, 10, [L.f(1), L.f(2), L.f(3)]))

L = Lane("I", "Kampf und Eroberung in einem Zug", ["I1", "I2"],
         {"I1": P("RO", 1, 0, "Rot-Start"), "I2": P("BL", 3, 1, "Blau (Kosten 3)")},
         "Rot (12) schlägt Blaus Besatzung (4) in der Hauptstadt (8 übrig) und erobert sie dann für 3 (5 bleiben).")
L.army("BL", 1, 4)
order(1, "RO", move(L.army("RO", 0, 12), 12, [L.f(1)]))

L = Lane("J", "Kampf gewonnen, Eroberung scheitert", ["J1", "J2"],
         {"J1": P("RO", 1, 0, "Rot-Start"), "J2": P("BL", 6, 1, "Blau (Kosten 6)")},
         "Rot (8) schlägt die Besatzung (4), hat aber nur noch 4 – für die Eroberung (6) zu wenig. Rot weicht zurück, "
         "die Hauptstadt ist leer, bleibt aber blau.")
L.army("BL", 1, 4)
order(1, "RO", move(L.army("RO", 0, 8), 8, [L.f(1)]))

L = Lane("K", "Ziel ist schon weggezogen", ["K1", "K1", "K2", "K2"],
         {"K1": P("RO", 1, 0, "Rot"), "K2": P("BL", 1, 3, "Blau")},
         "Blau zieht in seiner Reihenfolge zuerst ab; Rot (später dran) rückt auf das leere Feld, kein Kampf.")
a = L.army("RO", 1, 5)
b = L.army("BL", 2, 3)
order(1, "BL", move(b, 3, [L.f(3)]))
order(1, "RO", move(a, 5, [L.f(2)]))

L = Lane("L", "Zange: zwei Angreifer nacheinander", ["L1", "L2", "L3"],
         {"L1": P("GE", 1, 0, "Gelb"), "L2": P("BL", 1, 1, "Blau (Kosten 1)"), "L3": P("RO", 1, 2, "Rot")},
         "Reihenfolge Blau, Gelb, …, Rot: Gelb (3) greift Blau (5) an und wird vernichtet (Blau behält 2); danach "
         "schlägt Rot (5) die 2 übrigen, rückt nach und erobert die Hauptstadt (Kosten 1).")
a = L.army("GE", 0, 3)
L.army("BL", 1, 5)
b = L.army("RO", 2, 5)
order(1, "GE", move(a, 3, [L.f(1)]))
order(1, "RO", move(b, 5, [L.f(1)]))

# --- land: marching --------------------------------------------------------------------------------------------------
L = Lane("M", "Marschbefehl über mehrere Züge", ["M1", "M1", "M2", "M2", "M3"],
         {"M1": P("RO", 1, 0, "Rot-Start"), "M2": P("RO", 1, 2, "Rot-Hinterland"), "M3": P(None, 3, 4, "Neutral (Kosten 3)")},
         "Ein einziger Befehl über 4 Felder: Rot rückt jede Runde ein Feld vor (grüne Auto-Züge im Protokoll), "
         "in Zug 4 Eroberung (Kosten 3). Du kannst unterwegs einen Halt-Befehl geben.")
a = L.army("RO", 0, 8)
order(1, "RO", move(a, 8, [L.f(1), L.f(2), L.f(3), L.f(4)]))

L = Lane("N", "Armee teilen", ["N1", "N2", "N3"],
         {"N1": P(None, 3, 0, "Neutral West (Kosten 3)"), "N2": P("RO", 1, 1, "Rot"), "N3": P(None, 4, 2, "Neutral Ost (Kosten 4)")},
         "Zwei Befehle für eine Armee (10): 4 ziehen nach Westen (erobern, 1 bleibt), 6 nach Osten (erobern, 2 bleiben).")
a = L.army("RO", 1, 10)
order(1, "RO", move(a, 4, [L.f(0)]), move(a, 6, [L.f(2)]))

L = Lane("O", "Zwei Armeen vereinigen sich", ["O1", "O1", "O1"],
         {"O1": P("RO", 1, 0, "Rot")},
         "Beide Armeen (3 und 4) ziehen aufs mittlere Feld und werden zu einer Armee (7).")
a = L.army("RO", 0, 3)
b = L.army("RO", 2, 4)
order(1, "RO", move(a, 3, [L.f(1)]), move(b, 4, [L.f(1)]))

# --- economy ---------------------------------------------------------------------------------------------------------
L = Lane("P", "Rekrutieren und sofort ziehen", ["P1", "P2"],
         {"P1": P("BL", 2, 0, "Blau-Start"), "P2": P(None, 3, 1, "Neutral (Kosten 3)")},
         "Blau rekrutiert 6 Divisionen (30 Gold) und zieht noch im selben Zug damit los: Eroberung, 3 bleiben.")
order(1, "BL", {"type": "recruit", "field": L.f(0), "count": 6}, move(f"@{L.f(0)[0]},{L.f(0)[1]}", 6, [L.f(1)]))

L = Lane("Q", "Abrüsten", ["Q1", "Q1"],
         {"Q1": P("GE", 1, 0, "Gelb")},
         "Gelb rüstet 3 von 5 Divisionen ab und bekommt je 2 Gold zurück.")
a = L.army("GE", 0, 5)
order(1, "GE", {"type": "disband", "army": a, "count": 3})

L = Lane("R", "Gold senden, Provinz schenken und verkaufen", ["R1", "R2", "R3"],
         {"R1": P("GR", 2, 0, "Grün A (wird verschenkt)"), "R2": P("GR", 3, 1, "Grün B (wird verkauft)"),
          "R3": P("OR", 2, 2, "Orange")},
         "Zug 1: Grün schickt Orange 20 Gold, schenkt Provinz A an Violett und bietet B für 15 Gold an Orange an. "
         "Zug 2: Orange kauft B.")
order(1, "GR", {"type": "send_gold", "to": "OR", "amount": 20}, {"type": "give_province", "province": "R1", "to": "VI"},
      {"type": "offer_sale", "province": "R2", "to": "OR", "price": 15})
order(2, "OR", {"type": "buy", "province": "R2"})

# --- diplomacy -------------------------------------------------------------------------------------------------------
L = Lane("S", "Nichtangriffs-Abkommen", ["S1", "S1", "S2", "S2"],
         {"S1": P("GE", 1, 0, "Gelb"), "S2": P("VI", 1, 3, "Violett")},
         "Zug 1: beide schalten „nicht angreifen“ ein und befehlen den Angriff – beide Züge werden blockiert. "
         "Zug 2: Gelb (6) schaltet es aus, Violett (4) nicht: einseitig = feindlich, Gelb greift an und gewinnt.")
a = L.army("GE", 1, 6)
b = L.army("VI", 2, 4)
order(1, "GE", {"type": "no_attack", "to": "VI", "on": True}, move(a, 6, [L.f(2)]))
order(1, "VI", {"type": "no_attack", "to": "GE", "on": True}, move(b, 4, [L.f(1)]))
order(2, "GE", {"type": "no_attack", "to": "VI", "on": False}, move(a, 6, [L.f(2)]))

L = Lane("T", "Bündnis", ["T1", "T2", "T2", "T3"],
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
L = Lane("U", "Angriff auf eine KI-Nation", ["U1", "U2"],
         {"U1": P("RO", 1, 0, "Rot-Start"), "U2": P("GA", 3, 1, "Grau (KI, Kosten 3)")},
         "Die KI rekrutiert vor der Bewegung eine Division (2 → 3). Rot (8) schlägt sie (5 übrig) und erobert für 3 (2 bleiben).")
L.army("GA", 1, 2)
order(1, "RO", move(L.army("RO", 0, 8), 8, [L.f(1)]))

# --- sea -------------------------------------------------------------------------------------------------------------
L = Lane("V", "Flottengefecht", ["V1", SEA, SEA, SEA, SEA, SEA, SEA, "V2"],
         {"V1": P("BL", 1, 0, "Blau-Hafen", ports=[0]), "V2": P("VI", 1, 7, "Violett-Hafen", ports=[7])},
         "Blau baut 3 Schiffe und fährt 3 Felder in die Mitte, Violett baut 2 und fährt ebenfalls hin und greift an "
         "(Schiff: Kampfwert 4, 4 Trefferpunkte): Violett wird vernichtet, Blau behält 1 Schiff.")
order(1, "BL", {"type": "build_ship", "field": L.f(1), "count": 3},
      move(f"@{L.f(1)[0]},{L.f(1)[1]}", 3, [L.f(2), L.f(3), L.f(4)]))
order(1, "VI", {"type": "build_ship", "field": L.f(6), "count": 2},
      move(f"@{L.f(6)[0]},{L.f(6)[1]}", 2, [L.f(5), L.f(4)]))

L = Lane("W", "Landung auf leerer Hauptstadt", ["W1", SEA, "W2"],
         {"W1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "W2": P("BL", 3, 2, "Blau (Kosten 3)")},
         "Zug 1: Rot (6) sticht vom Hafen in See. Zug 2: Landung auf Blaus leerer Hauptstadt, Eroberung (3), 3 bleiben.")
a = L.army("RO", 0, 6)
order(1, "RO", move(a, 6, [L.f(1)]))
order(2, "RO", move(a, 6, [L.f(2)]))

L = Lane("X", "Landung gegen Verteidiger", ["X1", SEA, "X2"],
         {"X1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "X2": P("BL", 2, 2, "Blau (Kosten 2)")},
         "Zug 2: Rot (8) landet, als Transport mit Kampfwert 0,25: 2 Schaden gegen Blaus 1 Division, Rot verliert 1, "
         "rückt ein und erobert (2), 5 bleiben.")
a = L.army("RO", 0, 8)
L.army("BL", 2, 1)
order(1, "RO", move(a, 8, [L.f(1)]))
order(2, "RO", move(a, 8, [L.f(2)]))

L = Lane("Y", "Flotte versenkt Transport", ["Y1", SEA, SEA, SEA, "Y2"],
         {"Y1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "Y2": P("BL", 1, 4, "Blau-Hafen", ports=[4])},
         "Zug 1: Rot (5) sticht in See, Blau baut 3 Schiffe. Zug 2: Blaus Flotte greift den Transport an (12 Schaden "
         "gegen 5 Trefferpunkte): Rot ist weg, die Flotte verliert nichts.")
a = L.army("RO", 0, 5)
order(1, "RO", move(a, 5, [L.f(1)]))
order(1, "BL", {"type": "build_ship", "field": L.f(3), "count": 3})
order(2, "BL", {"type": "move", "_unit_at": L.f(3), "_unit": "ship", "count": 3, "path": [L.f(2), L.f(1)]})

L = Lane("Z", "Verbund und Tank-Regel", ["Z1", SEA, SEA, SEA, SEA, SEA, "Z2"],
         {"Z1": P("RO", 1, 0, "Rot-Hafen", ports=[0]), "Z2": P("BL", 1, 6, "Blau-Hafen", ports=[6])},
         "Zug 1: Rot sticht mit 4 Divisionen in See und baut 2 Schiffe auf demselben Feld; Blau baut 2 Schiffe. "
         "Zug 2: Rot verbindet Flotte und Armee und zieht 1 Feld (verbunden nur 1). Zug 3: Blau greift an – der Schaden "
         "(8) trifft zuerst die Schiffe, die Armee bleibt heil; Blaus Flotte ist vernichtet.")
a = L.army("RO", 0, 4)
order(1, "RO", {"type": "build_ship", "field": L.f(1), "count": 2}, move(a, 4, [L.f(1)]))
order(1, "BL", {"type": "build_ship", "field": L.f(5), "count": 2})
order(2, "RO", {"type": "link", "_fleet_at": L.f(1), "_army_at": L.f(1)}, move(a, 4, [L.f(2)]))
order(3, "BL", {"type": "move", "_unit_at": L.f(5), "_unit": "ship", "count": 2, "path": [L.f(4), L.f(3), L.f(2)]})

L = Lane("a", "Schiffe abrüsten", ["a1", SEA, SEA],
         {"a1": P("GE", 1, 0, "Gelb-Hafen", ports=[0])},
         "Zug 1: Gelb baut 3 Schiffe. Zug 2: rüstet 2 davon neben dem Hafen ab (je 2 Gold zurück).")
order(1, "GE", {"type": "build_ship", "field": L.f(1), "count": 3})
order(2, "GE", {"type": "disband", "_unit_at": L.f(1), "_unit": "ship", "count": 2})

TURNS = 5


# --- build ---------------------------------------------------------------------------------------------------------------
def build_map():
    rows = -(-len(LANES) // BLOCKS) * 2 - 1
    cols = BLOCKS * (BLOCK_W + 1) - 1
    grid = [[GAP] * cols for _ in range(rows)]
    provinces = {}
    for lane in LANES:
        for i, token in enumerate(lane.tokens):
            grid[lane.y][lane.x0 + i] = token
        for code, p in lane.provs.items():
            name = f"{lane.key}: {p['name']}"
            provinces[code] = {"name": name, "capital_name": name, "capital": lane.f(p["cap"]), "income": p["income"],
                               "owner": p["owner"], "ports": [lane.f(i) for i in p["ports"]]}
    return {
        "name": "Testlabor (Szenarien mit Befehlen)", "version": 1,
        "layout": {"orientation": "flat-top", "odd_columns": "raised half a field",
                   "coords": "[column,row] counted from the top-left token"},
        "legend": {"~~": "Meer", "##": "Rand (nicht spielbar)", "..": "kein Feld", "andere": "Provinzcode"},
        "nations": {n: {"name": NATIONS[n]} for n in NATIONS},
        "provinces": provinces, "grid": [" ".join(r) for r in grid], "start_armies": START, "rules": RULES,
        "scenario": {"bots": BOTS, "orders": {}},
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


def simulate(map_data):
    """Play the scripted turns with the engine; fills map_data['scenario']['orders'] and returns a report."""
    rules = engine.load_rules(map_data["rules"], {})
    players = {n: "Test " + n for n in BOTS}
    state = engine.new_game(map_data, players, rules, 1, ai=["GA"])
    report = []
    for turn in range(1, TURNS + 1):
        orders = {n: fill(state, n, o) for n, o in ORDERS.get(turn, {}).items()}
        if orders:
            map_data["scenario"]["orders"][str(turn)] = orders
        for nation in players:
            errors = engine.validate_orders(state, nation, orders.get(nation, []))
            for o, e in zip(orders.get(nation, []), errors):
                if e:
                    raise SystemExit(f"Turn {turn} {nation}: {o} -> {e}")
        events = engine.resolve_turn(state, orders)
        report.append((turn, [e["text"] for e in events if e["kind"] not in ("turn_start", "income", "upkeep")]))
    return report


def readme(map_data):
    lines = ["# Testlabor", "",
             "Testkarte mit lauter kleinen Szenarien (je eine Zeile aus Feldern). Alle Befehle für Zug 1 und die "
             "folgenden sind schon eingetragen; die anderen Nationen spielen als Test-Spieler und sind sofort „Fertig“. "
             "Du wählst eine beliebige Nation, siehst deren Befehle in der Befehlsliste und drückst „Fertig“, um "
             "den Zug auszuwerten. Zugreihenfolge ist fest (alphabetisch nach Kürzel: BL, GE, GR, OR, RO, VI).", "",
             "Neu erzeugen: `python tools/make_testlab.py`. Die Provinznamen beginnen mit dem Buchstaben der Zeile.", ""]
    for lane in LANES:
        lines += [f"- **{lane.key} – {lane.title}:** {lane.expect}"]
    return "\n".join(lines) + "\n"


def main():
    map_data = build_map()
    report = simulate(map_data)
    theme = json.loads((ROOT / "maps" / "europa10" / "theme.json").read_text(encoding="utf-8"))
    theme["nation_colors"] = COLORS
    OUT.mkdir(exist_ok=True)
    (OUT / "map.json").write_text(json.dumps(map_data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (OUT / "theme.json").write_text(json.dumps(theme, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (OUT / "README.md").write_text(readme(map_data), encoding="utf-8")
    engine.load_map(OUT)    # must pass the engine's own validation
    for turn, texts in report:
        print(f"--- Zug {turn}")
        for text in texts:
            print("  ", text)


if __name__ == "__main__":
    main()
