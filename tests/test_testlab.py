"""The testlab map (tools/make_testlab.py): scripted scenario orders and the scripted test players."""
import importlib.util
from pathlib import Path

import pytest

import engine
from test_lobby_session import Table

ROOT = Path(__file__).resolve().parent.parent
EXPECTED_KINDS = {"move", "fight", "conquest", "conquest_failed", "merge", "forced_march", "move_blocked", "recruit",
                  "disband", "build_ship", "link", "alliance", "buy", "send_gold", "give_province", "no_attack"}


def lab():
    """A fresh copy of the generator (it collects its scenarios in module-level lists)."""
    spec = importlib.util.spec_from_file_location("make_testlab", ROOT / "tools" / "make_testlab.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_every_scenario_ends_as_described():
    """Runs all after(...) expectations of the generator; the stored maps must be what it generates."""
    module = lab()
    for one in module.MAPS.values():
        map_data = module.build_map(one)
        module.simulate(one, map_data)
        assert map_data == engine.load_map(ROOT / "maps" / one.folder)


def test_a_wrong_expectation_is_noticed():
    module = lab()
    one = module.MAPS["mehrere"]
    spot = next(x for x in one.scenarios if isinstance(x, module.Spot))
    spot.after(1, {module.MID: "BL 9d"})
    with pytest.raises(SystemExit):
        module.simulate(one, module.build_map(one))


def test_the_maps_cover_the_mechanics():
    seen, skipped = set(), []
    for one in lab().MAPS.values():
        map_data = engine.load_map(ROOT / "maps" / one.folder)
        bots = map_data["scenario"]["bots"]
        ai = [n for n in map_data["nations"] if n not in bots]
        state = engine.new_game(map_data, {n: n for n in bots}, engine.load_rules(map_data["rules"], {}), 1, ai=ai)
        for turn in range(1, 6):
            events = engine.resolve_turn(state, map_data["scenario"]["orders"].get(str(turn), {}))
            skipped += [e["reason"] for e in events if e["kind"] == "skipped"]
            seen |= {e["kind"] for e in events}
    assert skipped == ["Armee existiert nicht mehr."]   # "Gegenseitiger Angriff, der Erste siegt"
    assert EXPECTED_KINDS <= seen, EXPECTED_KINDS - seen


def test_server_loads_scripted_orders_and_bots(tmp_path):
    t = Table(tmp_path)
    gid = t.c.post("/api/games", json={"map": "test1-eroberung"}).json()
    t.gid, t.host_secret = gid["game_id"], gid["host_token"]
    token = t.join("Ich", host=True)                           # on a test map everybody observes
    assert t.post("start", token).status_code == 200
    game = t.game
    assert game.orders["RO"] and game.orders["OR"]            # turn 1 is loaded for everybody
    assert game.ready["BL"] and game.ready["RO"]               # every nation is a bot: all ready at once
    assert "GA" in game.state.ai and "GA" not in game.state.players
    assert t.post("advance", token).status_code == 200
    assert game.state.turn == 2 and game.last_turn["events"]
    assert all(game.ready[n] for n in game.state.players)
