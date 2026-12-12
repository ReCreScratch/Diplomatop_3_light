"""Scenario (test) maps are watch-only: every human observes, every nation is a scripted bot, the host advances the turns."""
from test_lobby_session import Table

MAP = "test1-eroberung"


def lab(tmp_path):
    t = Table(tmp_path)
    r = t.c.post("/api/games", json={"map": MAP}).json()
    t.gid, t.host_secret = r["game_id"], r["host_token"]
    return t


def test_lobby_tells_the_client_it_is_a_scenario_map(tmp_path):
    t = lab(tmp_path)
    assert t.lobby()["scenario"] is True
    assert Table(tmp_path / "b").lobby()["scenario"] is False


def test_everybody_who_joins_is_an_observer(tmp_path):
    t = lab(tmp_path)
    host = t.join("Felix", "RO", host=True)                     # the nation is ignored
    anna = t.c.post(t.url("join"), json={"name": "Anna", "nation": "BL", "observer": False}).json()["token"]
    players = {p["name"]: p for p in t.lobby(host)["players"]}
    assert all(p["observer"] and p["nation"] is None for p in players.values()) and len(players) == 2
    assert t.lobby(anna)["joined"] == {} and t.lobby(host)["is_host"]


def test_choosing_a_nation_or_playing_again_is_refused(tmp_path):
    t = lab(tmp_path)
    host = t.join("Felix", host=True)
    r = t.post("nation", host, nation="RO")
    assert r.status_code == 400 and "Testkarten" in r.json()["detail"]
    assert t.post("nation", host, nation=None).status_code == 200      # nothing to give back
    r = t.post("observer", host, observer=False)
    assert r.status_code == 400 and "Testkarten" in r.json()["detail"]
    assert t.post("observer", host, observer=True).status_code == 200
    assert t.lobby()["joined"] == {}


def test_start_with_only_observers_makes_every_nation_a_bot(tmp_path):
    t = lab(tmp_path)
    host = t.join("Felix", host=True)
    assert t.post("start", t.join("Anna")).status_code == 403          # host only
    assert t.post("start", host).status_code == 200
    g = t.game
    nations = g.state.map["nations"]
    bots = set(g.state.map["scenario"]["bots"])
    assert set(g.state.players) == bots and bots <= set(nations)
    assert all(g.member_of(n)["bot"] for n in bots) and all(g.ready[n] for n in bots)
    assert set(nations) - bots == set(g.state.ai)                      # nations without a script stay AI nations
    v = t.state(host)
    assert v["observer"] is True and v["scenario"] is True and v["is_host"] and v["me"] is None
    assert set(v["all_orders"]) == bots


def test_advance_is_for_the_host_only_and_resolves_the_turn(tmp_path):
    t = lab(tmp_path)
    host, anna = t.join("Felix", host=True), t.join("Anna")
    assert t.post("advance", host).status_code == 400                  # not running yet
    t.post("start", host)
    assert t.post("advance", anna).status_code == 403
    assert t.post("advance", "bad").status_code == 403
    assert t.post("advance", host).status_code == 200
    v = t.state(anna)
    assert v["turn"] == 2 and v["last_turn"]["turn"] == 1 and v["last_turn"]["events"]      # the replay data is there
    assert all(t.game.ready[n] for n in t.game.state.players)           # bots are ready again for turn 2
    assert t.state(host)["replay"]["turn"] == 1
    assert t.post("advance", host).status_code == 200 and t.state(host)["turn"] == 3


def test_advance_is_refused_on_normal_games_and_with_a_human_player(tmp_path):
    t = Table(tmp_path)
    host = t.join("Felix", "GB", host=True)
    t.join("Fritz", "FR")
    t.post("start", host)
    r = t.post("advance", host)
    assert r.status_code == 400 and "Testkarten" in r.json()["detail"]
    assert t.state(host)["scenario"] is False and t.state(host)["turn"] == 1
    # a scenario game where one nation is not a bot (a player was added by an old save): refused
    t2 = lab(tmp_path / "b")
    h2 = t2.join("Felix", host=True)
    t2.post("start", h2)
    g = t2.game
    nation = next(iter(g.state.players))
    g.member_of(nation).pop("bot")
    assert t2.post("advance", h2).status_code == 400 and t2.state(h2)["turn"] == 1


def test_a_finished_scenario_game_cannot_advance(tmp_path):
    t = lab(tmp_path)
    host = t.join("Felix", host=True)
    t.post("start", host)
    t.game.status = "finished"
    assert t.post("advance", host).status_code == 400
