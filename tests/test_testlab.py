"""The testlab map (tools/make_testlab.py): scripted scenario orders and the scripted test players."""
from pathlib import Path

import engine
from test_lobby_session import Table

ROOT = Path(__file__).resolve().parent.parent
EXPECTED_KINDS = {"move", "fight", "conquest", "conquest_failed", "merge", "forced_march", "move_blocked", "recruit",
                  "disband", "build_ship", "link", "alliance", "buy", "send_gold", "give_province", "no_attack"}


def test_scenario_orders_are_valid_and_cover_the_mechanics():
    map_data = engine.load_map(ROOT / "maps" / "testlab")
    rules = engine.load_rules(map_data["rules"], {})
    bots = map_data["scenario"]["bots"]
    state = engine.new_game(map_data, {n: n for n in bots}, rules, 1, ai=["GA"])
    seen = set()
    for turn in range(1, 6):
        scripted = map_data["scenario"]["orders"].get(str(turn), {})
        for nation in bots:
            orders = scripted.get(nation, [])
            assert all(not errors for errors in engine.validate_orders(state, nation, orders)), (turn, nation)
        events = engine.resolve_turn(state, scripted)
        assert not [e for e in events if e["kind"] == "skipped"]
        seen |= {e["kind"] for e in events}
    assert EXPECTED_KINDS <= seen, EXPECTED_KINDS - seen


def test_server_loads_scripted_orders_and_bots(tmp_path):
    t = Table(tmp_path)
    gid = t.c.post("/api/games", json={"map": "testlab"}).json()
    t.gid, t.host_secret = gid["game_id"], gid["host_token"]
    token = t.join("Ich", "RO", host=True)
    assert t.post("start", token).status_code == 200
    game = t.game
    assert game.orders["RO"] and game.orders["BL"]            # turn 1 is loaded for everybody
    assert game.ready["BL"] and not game.ready["RO"]           # the bots are ready, the human decides
    assert "GA" in game.state.ai and "GA" not in game.state.players
    assert t.ready(token).status_code == 200
    assert game.state.turn == 2 and game.orders["RO"]          # resolved; turn 2 orders (the Gewaltmarsch end) loaded
    assert all(game.ready[n] for n in game.state.players if n != "RO")
