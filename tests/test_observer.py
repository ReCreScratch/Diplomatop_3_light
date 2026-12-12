"""Observer mode: lobby observers and surrendered players see all orders of all nations live; they never play."""
from server.games import Game

from test_lobby_session import Table, make, running

import json


def joined_obs(t, name, host=False):
    body = {"name": name, "observer": True, **({"host_token": t.host_secret} if host else {})}
    r = t.c.post(t.url("join"), json=body)
    assert r.status_code == 200, r.text
    return r.json()["token"]


def players_of(t, token=""):
    return {p["name"]: p for p in t.lobby(token)["players"]}


def obs_game(tmp_path, rules=None):
    """GB, FR, DE play (host Felix = GB), Olga observes. Returns (table, (gb, fr, de), olga)."""
    t = Table(tmp_path, rules)
    gb, fr, de = t.join("Felix", "GB", host=True), t.join("Fritz", "FR"), t.join("Dora", "DE")
    olga = joined_obs(t, "Olga")
    assert t.post("start", gb).status_code == 200
    return t, (gb, fr, de), olga


# --- lobby ----------------------------------------------------------------
def test_join_as_observer_and_toggle(tmp_path):
    t = Table(tmp_path)
    host, anna = t.join("Felix", host=True), t.join("Anna")
    obs = t.c.post(t.url("join"), json={"name": "Olga", "observer": True, "nation": "GB"}).json()["token"]   # nation is ignored
    lob = t.lobby(obs)
    me = [p for p in lob["players"] if p["you"]][0]
    assert me["observer"] is True and me["nation"] is None and lob["me"] is None and lob["joined"] == {}
    assert [p["observer"] for p in lob["players"]] == [False, False, True]
    assert t.post("nation", obs, nation=None).status_code == 200              # nothing to give back
    assert t.post("nation", host, nation="GB").status_code == 200
    # the observer picks a nation: back to playing
    assert t.post("nation", obs, nation="GB").status_code == 400              # taken
    assert t.post("nation", obs, nation="FR").status_code == 200
    me = players_of(t)["Olga"]
    assert me["observer"] is False and me["nation"] == "FR"
    # toggle: observing gives the nation back, playing again comes without one
    assert t.post("observer", obs, observer=True).status_code == 200
    assert players_of(t)["Olga"]["nation"] is None and players_of(t)["Olga"]["observer"] is True
    assert t.lobby()["joined"] == {"GB": "Felix"}
    assert t.post("observer", obs, observer=False).status_code == 200
    assert players_of(t)["Olga"]["observer"] is False and players_of(t)["Olga"]["nation"] is None
    assert t.post("observer", anna, observer="yes").status_code == 400
    assert t.post("observer", "bad", observer=True).status_code == 403
    # the host may observe too
    assert t.post("observer", host, observer=True).status_code == 200
    lob = t.lobby(host)
    assert lob["is_host"] and lob["joined"] == {} and players_of(t)["Felix"]["observer"] is True


def test_observers_do_not_take_player_slots(tmp_path):
    t = Table(tmp_path)
    for i in range(7):                                                        # 7 nations on Europa
        t.join(f"P{i}")
    assert t.join("Zu viel").status_code == 400
    obs = joined_obs(t, "Olga")                                               # observers always fit
    assert t.post("observer", obs, observer=False).status_code == 400 and "voll" in t.post("observer", obs, observer=False).json()["detail"]
    assert t.post("nation", obs, nation="GB").status_code == 400              # no room as a player either
    assert players_of(t)["Olga"]["observer"] is True
    joined_obs(t, "Otto")
    assert len(t.lobby()["players"]) == 9


def test_observer_toggle_in_random_mode_and_draw_ignores_observers(tmp_path):
    t = Table(tmp_path)
    host, anna = t.join("Felix", host=True), t.join("Anna")
    obs = joined_obs(t, "Olga")
    t.post("settings", host, rules={"nation_reveal_pause_seconds": 0}, nation_mode="random")
    assert t.post("nation", obs, nation="GB").status_code == 400              # random mode: the host draws
    assert t.post("assign_random", host).status_code == 200
    lob = t.lobby(host)
    assert sorted(e["name"] for e in lob["reveal"]["entries"]) == ["Anna", "Felix"]
    by = players_of(t)
    assert by["Olga"]["nation"] is None and by["Olga"]["observer"] and by["Anna"]["nation"] and by["Felix"]["nation"]
    assert t.post("observer", obs, observer=False).status_code == 200         # works in random mode too
    assert t.lobby()["reveal"] is None                                        # the toggle resets the reveal
    assert t.post("observer", obs, observer=True).status_code == 200
    # only observers in the lobby: nothing to draw
    t2 = Table(tmp_path / "b")
    h2 = joined_obs(t2, "Olga", host=True)
    assert t2.post("assign_random", h2).status_code == 400
    assert "Noch keine Spieler" in t2.post("assign_random", h2).json()["detail"]


def test_start_ignores_observers_and_works_with_an_observing_host(tmp_path):
    t = Table(tmp_path)
    host = joined_obs(t, "Felix", host=True)
    assert t.post("start", host).status_code == 400                           # nobody plays
    anna = t.join("Anna", "GB")
    bert = t.join("Bert")                                                      # a player without nation blocks the start
    assert t.post("start", host).status_code == 400
    t.post("observer", bert, observer=True)
    assert t.post("start", host).status_code == 200
    v = t.state(host)
    assert v["observer"] is True and v["me"] is None and v["spectator"] is True and v["my_nation"] is None and v["is_host"]
    assert set(v["players"]) == {"GB"}
    assert t.state(anna)["observer"] is False
    assert sorted(o["name"] for o in t.state(anna)["observers"]) == ["Bert", "Felix"]      # everybody sees who observes
    assert t.state(anna)["all_orders"] is None


def test_joining_a_running_game_is_not_possible(tmp_path):
    t, tokens, olga = obs_game(tmp_path)
    r = t.c.post(t.url("join"), json={"name": "Spion", "observer": True})
    assert r.status_code == 400
    assert t.post("observer", olga, observer=False).status_code == 400


def test_kick_an_observer_in_the_lobby_and_in_a_game(tmp_path):
    t = Table(tmp_path)
    host = t.join("Felix", "GB", host=True)
    obs = joined_obs(t, "Olga")
    oid = players_of(t)["Olga"]["id"]
    assert t.post("kick", host, member=oid).status_code == 200
    assert "Olga" not in players_of(t) and t.lobby(obs)["me_name"] is None
    obs2 = joined_obs(t, "Otto")
    t.join("Dora", "DE")
    t.post("start", host)
    oid = next(o["id"] for o in t.state(host)["observers"])
    assert t.post("kick", host, member=oid).status_code == 200
    v = t.state(host)
    assert v["observers"] == [] and v["notices"][-1]["kind"] == "kick" and "Otto" in v["notices"][-1]["text"]
    assert t.c.get(t.url("state"), params={"token": obs2}).status_code == 403


# --- running game ----------------------------------------------------------
def test_all_orders_appear_live_for_observers_only(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path)
    assert t.state(olga)["all_orders"] == {n: {"orders": [], "errors": [], "gold": t.state(gb)["my_gold"]} for n in ("GB", "FR", "DE")}
    v0 = t.state(olga)["version"]
    cap = t.state(gb)["map"]["provinces"]["GB1"]["capital"]
    assert t.orders(gb, [{"type": "recruit", "field": cap, "count": 1}, {"type": "nonsense"}]).status_code == 200
    t.orders(fr, [{"type": "send_gold", "to": "DE", "amount": 2}])
    v = t.state(olga)
    assert v["version"] > v0                                                   # live: the orders bumped the version
    ao = v["all_orders"]
    assert ao["GB"]["orders"][0] == {"type": "recruit", "field": cap, "count": 1} and len(ao["GB"]["orders"]) == 2
    assert ao["GB"]["errors"][0] == [] and ao["GB"]["errors"][1]               # the invalid order carries its error text
    assert ao["FR"]["orders"] == [{"type": "send_gold", "to": "DE", "amount": 2}] and ao["DE"]["orders"] == []
    assert ao["GB"]["gold"] == t.state(gb)["my_gold"]
    assert v["me"] is None and v["my_orders"] == [] and v["order_errors"] == [] and v["my_gold"] is None
    assert v["pause_available"] is False and v["my_rejoin_code"] is None and v["gold_breakdown"] is None
    # active players never get anything of the sort
    for tok in (gb, fr, de):
        s = t.state(tok)
        assert s["all_orders"] is None and s["observer"] is False
    assert "all_orders" in t.state(gb)
    assert t.state(de)["my_orders"] == []


def test_active_players_do_not_see_foreign_routes_but_observers_do(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path)
    st = t.game.state
    fr_army = st.new_army("FR", st.map["provinces"]["FR1"]["capital"], 1)["id"]
    gb_army = st.new_army("GB", st.map["provinces"]["GB1"]["capital"], 1)["id"]
    for i in (fr_army, gb_army):
        st.armies[i]["route"] = [[1, 1], [1, 2]]
    t.games._save(t.game)
    assert "route" not in t.state(gb)["armies"][fr_army] and t.state(gb)["armies"][gb_army]["route"]
    assert "route" not in t.state(de)["armies"][fr_army]
    ov = t.state(olga)["armies"]
    assert ov[fr_army]["route"] == [[1, 1], [1, 2]] and ov[gb_army]["route"] == [[1, 1], [1, 2]]


def test_observers_see_all_sale_offers(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path)
    st = t.game.state
    prov = next(c for c, o in st.owners.items() if o == "FR")
    st.offers.append({"province": prov, "from": "FR", "to": "DE", "price": 7, "turn": st.turn})
    t.games._save(t.game)
    assert t.state(olga)["offers"]["incoming"] == [{"province": prov, "from": "FR", "to": "DE", "price": 7, "turn": st.turn}]
    assert t.state(gb)["offers"]["incoming"] == [] and t.state(de)["offers"]["incoming"][0]["price"] == 7
    assert t.state(fr)["offers"]["incoming"] == [] and t.state(fr)["offers"]["outgoing"][0]["to"] == "DE"


def test_a_surrendered_player_sees_all_orders(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path)
    t.orders(de, [{"type": "send_gold", "to": "GB", "amount": 1}])
    assert t.state(fr)["all_orders"] is None
    assert t.post("surrender", fr).status_code == 200
    v = t.state(fr)
    assert v["spectator"] is True and v["observer"] is False and v["my_nation"] == "FR"
    assert set(v["all_orders"]) == {"GB", "DE"}                                # FR is AI now
    assert v["all_orders"]["DE"]["orders"] == [{"type": "send_gold", "to": "GB", "amount": 1}]
    assert t.state(gb)["all_orders"] is None                                   # still playing: nothing


def test_an_observer_cannot_act(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path, {"turn_timer_seconds": 60})
    checks = [
        t.orders(olga, []),
        t.ready(olga),
        t.post("preview", olga, army="a1", count=1, path=[[1, 1]]),
        t.post("surrender", olga),
        t.post("chat", olga, to=None, text="hallo"),
        t.post("chat", olga, to="FR", text="hallo"),
        t.post("pause", olga, paused=True),
        t.post("pause", olga, paused=False),
        t.post("replay", olga, speed=2),
        t.post("kick", olga, member="x"),
        t.post("settings", olga, rules={}),
        t.post("start", olga),
        t.post("nation", olga, nation="GB"),
        t.post("observer", olga, observer=False),
        t.post("assign_random", olga),
        t.c.post(t.url("rejoin"), json={"nation": None}),
    ]
    for r in checks:
        assert 400 <= r.status_code < 500, (r.request.url, r.status_code, r.text)
    assert t.post("pause", olga, paused=True).json()["detail"] == "Beobachter können nicht pausieren."
    assert t.state(gb)["pause"] is None and t.state(gb)["chat"] == []
    assert not any(t.state(gb)["ready"].values())
    # the observer is no member of the "all ready" set: the players alone end the turn
    for tok in (gb, fr, de):
        t.ready(tok)
    assert t.state(olga)["turn"] == 2
    # a finished-game chat and stats lookup work without 500s too
    assert t.post("chat", olga, to=None, text="x").status_code == 403


def test_observing_host_can_pause_steer_the_replay_and_kick(tmp_path):
    t = Table(tmp_path, {"turn_timer_seconds": 60})
    host = joined_obs(t, "Felix", host=True)
    fr, de = t.join("Fritz", "FR"), t.join("Dora", "DE")
    assert t.post("start", host).status_code == 200
    assert t.post("pause", host, paused=True).status_code == 200
    v = t.state(de)
    assert v["pause"] == {"by": None, "host": True, "name": "Felix"}
    assert v["notices"][-1]["text"] == "Der Spielleiter (Felix) hat die Pause gestartet."
    assert t.state(host)["pause"]["name"] == "Felix"
    assert t.post("replay", host, speed=2).status_code == 200
    assert t.post("pause", host, paused=False).status_code == 200
    assert t.state(host)["pause"] is None
    # answering rejoin requests: host token only
    rid = t.c.post(t.url("rejoin"), json={"nation": "FR"}).json()["request_id"]
    assert t.state(host)["rejoin_requests"][0]["nation"] == "FR"
    assert t.post(f"rejoin/{rid}/answer", host, accept=False).status_code == 200
    assert t.post("kick", host, nation="DE").status_code == 200
    assert t.state(host)["ai"]["DE"]["reason"] == "kick"
    assert t.post("kick", host, member=players_of(t, host)["Felix"]["id"]).status_code == 400   # not himself


def test_pause_name_is_stored_and_old_saves_still_work(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path, {"turn_timer_seconds": 60})
    t.post("pause", fr, paused=True)
    assert t.state(olga)["pause"] == {"by": "FR", "host": False, "name": "Fritz"}
    del t.game.pause["name"]                                                   # an older save
    t.games._save(t.game)
    assert t.state(olga)["pause"]["name"] == "Fritz"


def test_chat_of_players_is_readable_publicly_only_by_observers(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path)
    t.post("chat", gb, to=None, text="public")
    t.post("chat", gb, to="FR", text="secret")
    assert [m["text"] for m in t.state(olga)["chat"]] == ["public"]
    assert [m["text"] for m in t.state(fr)["chat"]] == ["public", "secret"]


def test_stats_open_for_observers_at_the_end(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path)
    assert t.c.get(t.url("stats"), params={"token": olga}).status_code == 400   # still running
    for tok in (fr, de):
        t.post("surrender", tok)
    t.post("surrender", gb)                                                    # nobody left: the game ends
    v = t.state(olga)
    assert v["status"] == "finished" and v["observer"] is True and v["all_orders"] == {}
    assert t.c.get(t.url("stats"), params={"token": olga}).status_code == 200
    assert t.c.get(t.url("history"), params={"token": olga}).status_code == 200
    assert t.post("pause", olga, paused=True).status_code in (400, 403)


def test_observers_survive_save_and_load(tmp_path):
    t, (gb, fr, de), olga = obs_game(tmp_path)
    t.orders(fr, [{"type": "send_gold", "to": "DE", "amount": 1}])
    again = make(tmp_path)
    v = again.get(t.url("state"), params={"token": olga}).json()
    assert v["observer"] is True and v["all_orders"]["FR"]["orders"] == [{"type": "send_gold", "to": "DE", "amount": 1}]
    assert [o["name"] for o in v["observers"]] == ["Olga"]
    # an old save without the observer key: everybody is a player
    g = Game(json.loads(json.dumps(t.game.to_dict())))
    for m in g.members:
        m.pop("observer", None)
    assert [g.is_observer(m) for m in g.members] == [False] * 4
    assert g.member_of(None) is None
