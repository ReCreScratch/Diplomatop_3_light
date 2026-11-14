"""Recruiting and disbanding."""
import engine
from conftest import A1_CAP, A1_MID, A2_CAP, B1_CAP, make_game, of_kind, put


def recruit(field, count):
    return {"type": "recruit", "field": field, "count": count}


def test_recruit_on_empty_capital_creates_army():
    state = make_game()
    events = engine.resolve_turn(state, {"AA": [recruit(A1_CAP, 2)]})
    army = state.armies["a1"]
    assert army["owner"] == "AA" and army["field"] == A1_CAP and army["divisions"] == 2
    assert of_kind(events, "recruit")[0]["text"] == "Aland rekrutiert 2 Divisionen in Nordalandstadt."
    # 10 - 10 gold, then income 4 and upkeep 2 x 0.25
    assert state.players["AA"]["gold"] == 10 - 10 + 4 - 0.5


def test_recruit_joins_army_on_capital():
    state = make_game()
    put(state, "AA", A1_CAP, 2)
    engine.resolve_turn(state, {"AA": [recruit(A1_CAP, 1)]})
    assert len(state.armies) == 1 and state.armies["a1"]["divisions"] == 3


def test_no_recruiting_on_own_army_outside_a_city():
    state = make_game()
    put(state, "AA", A1_MID, 2)
    assert engine.validate_orders(state, "AA", [recruit(A1_MID, 1)]) == [["Rekrutieren geht nur in eigenen Städten."]]


def test_recruit_invalid_places():
    state = make_game()
    put(state, "BB", A1_MID, 2)
    errors = engine.validate_orders(state, "AA", [
        recruit(A1_MID, 1),     # enemy army there
        recruit([1, 1], 1),     # own field without a city
        recruit(B1_CAP, 1),     # foreign capital
        recruit([0, 0], 1),     # sea
        recruit(A1_CAP, 0),     # zero
    ])
    assert all(errors)


def test_there_is_no_recruit_limit_only_gold_counts():
    state = make_game(start_gold=1000)
    assert "recruit_limit_per_province" not in state.rules
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 50), recruit(A2_CAP, 50)]) == [[], []]
    poor = make_game(start_gold=10)
    assert engine.validate_orders(poor, "AA", [recruit(A1_CAP, 2), recruit(A2_CAP, 1)])[1] == ["Nicht genug Gold."]


def test_recruit_gold_check_at_entry():
    state = make_game()  # 10 gold, cost 5
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 2)]) == [[]]
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 3)])[0]


def test_division_cost_comes_from_rules():
    state = make_game(division_cost=3)
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 3)]) == [[]]
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 4)])[0]


def test_fresh_divisions_cannot_move_when_the_setting_is_off():
    state = make_game(start_gold=100, recruits_can_move_same_turn=False)
    put(state, "AA", A1_CAP, 2)
    engine.resolve_turn(state, {"AA": [recruit(A1_CAP, 3),
                                       {"type": "move", "army": "a1", "count": 2, "path": [A1_MID]}]})
    here = state.army_at(A1_CAP)
    moved = state.army_at(A1_MID)
    assert here["divisions"] == 3 and moved["divisions"] == 2


def test_move_order_for_more_than_movable_moves_only_movable():
    state = make_game(recruits_can_move_same_turn=False)
    put(state, "AA", A1_CAP, 5, fresh=2)
    engine.resolve_turn(state, {"AA": [{"type": "move", "army": "a1", "count": 5, "path": [A1_MID]}]})
    assert state.army_at(A1_MID)["divisions"] == 3
    assert state.army_at(A1_CAP)["divisions"] == 2


def test_all_fresh_army_cannot_be_ordered():
    state = make_game(recruits_can_move_same_turn=False)
    put(state, "AA", A1_CAP, 3, fresh=3)
    assert engine.validate_orders(state, "AA", [{"type": "move", "army": "a1", "count": 3, "path": [A1_MID]}])[0]


def test_recruits_can_move_setting_on_a_standing_fresh_army():
    state = make_game(recruits_can_move_same_turn=True)
    put(state, "AA", A1_CAP, 5, fresh=2)
    engine.resolve_turn(state, {"AA": [{"type": "move", "army": "a1", "count": 5, "path": [A1_MID]}]})
    assert state.army_at(A1_MID)["divisions"] == 5


def test_fresh_reset_at_turn_start():
    state = make_game(start_gold=100)
    engine.resolve_turn(state, {"AA": [recruit(A1_CAP, 3)]})
    assert state.armies["a1"]["fresh"] == 0
    engine.resolve_turn(state, {"AA": [{"type": "move", "army": "a1", "count": 3, "path": [A1_MID]}]})
    assert state.army_at(A1_MID)["divisions"] == 3


# --- disband -------------------------------------------------------
def test_disband_refund_and_events():
    state = make_game()
    put(state, "AA", A1_CAP, 4)
    events = engine.resolve_turn(state, {"AA": [{"type": "disband", "army": "a1", "count": 3}]})
    assert state.armies["a1"]["divisions"] == 1
    assert state.players["AA"]["gold"] == 10 + 6 + 4 - 0.25  # refund, income, upkeep 1 x 0.25
    assert of_kind(events, "disband")[0]["count"] == 3


def test_disband_all_removes_army():
    state = make_game()
    put(state, "AA", A1_CAP, 2)
    engine.resolve_turn(state, {"AA": [{"type": "disband", "army": "a1", "count": 2}]})
    assert not state.armies


def test_disband_refund_not_spendable_in_same_turn():
    state = make_game(start_gold=0)
    put(state, "AA", A1_CAP, 4)
    orders = [{"type": "disband", "army": "a1", "count": 3}, recruit(A1_CAP, 1)]  # refund 6 would pay 5
    errors = engine.validate_orders(state, "AA", orders)
    assert errors[0] == [] and errors[1]
    engine.resolve_turn(state, {"AA": [orders[0]]})
    assert state.players["AA"]["gold"] >= 5  # spendable next turn
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 1)]) == [[]]


def test_disband_validation():
    state = make_game()
    put(state, "AA", A1_CAP, 2)
    put(state, "BB", B1_CAP, 2)
    errors = engine.validate_orders(state, "AA", [
        {"type": "disband", "army": "a1", "count": 3},
        {"type": "disband", "army": "a2", "count": 1},
        {"type": "disband", "army": "a9", "count": 1},
        {"type": "disband", "army": "a1", "count": 0}])
    assert all(errors)


def test_disband_only_in_own_city():
    state = make_game()
    put(state, "AA", A1_MID, 2)
    put(state, "AA", B1_CAP, 2)   # standing on a foreign city
    errors = engine.validate_orders(state, "AA", [{"type": "disband", "army": "a1", "count": 1},
                                                  {"type": "disband", "army": "a2", "count": 1}])
    assert errors == [["Abrüsten geht nur in eigenen Städten."]] * 2


def test_disband_does_not_count_against_recruit_limit():
    state = make_game(start_gold=100)
    put(state, "AA", A1_CAP, 2)
    errors = engine.validate_orders(state, "AA", [{"type": "disband", "army": "a1", "count": 2},
                                                  recruit(A1_CAP, 6)])
    assert errors == [[], []]


# --- recruits that move in the turn they are recruited (recruits_can_move_same_turn, on by default) ------------
def move(army, count, *path):
    return {"type": "move", "army": army, "count": count, "path": [list(p) for p in path]}


def test_recruits_may_move_at_once_by_default():
    assert make_game().rules["recruits_can_move_same_turn"] is True


def test_recruits_join_an_army_and_move_with_it():
    state = make_game(start_gold=100)
    put(state, "AA", A1_CAP, 2)
    orders = [recruit(A1_CAP, 3), move("a1", 5, A1_MID)]            # 2 standing + 3 ordered
    assert engine.validate_orders(state, "AA", orders) == [[], []]
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 3), move("a1", 6, A1_MID)])[1]   # one too many
    engine.resolve_turn(state, {"AA": orders})
    assert state.army_at(A1_MID)["divisions"] == 5 and state.army_at(A1_CAP) is None


def test_recruits_on_an_empty_city_move_by_field_reference():
    state = make_game(start_gold=100)
    orders = [recruit(A1_CAP, 4), move("@0,2", 3, A1_MID)]            # the field the units appear on
    assert engine.validate_orders(state, "AA", orders) == [[], []]
    engine.resolve_turn(state, {"AA": orders})
    assert state.army_at(A1_MID)["divisions"] == 3 and state.army_at(A1_CAP)["divisions"] == 1
    assert state.army_at(A1_MID)["owner"] == "AA"


def test_two_moves_split_the_new_recruits_and_cannot_use_more_than_ordered():
    state = make_game(start_gold=100)
    orders = [recruit(A1_CAP, 3), move("@0,2", 2, A1_MID), move("@0,2", 1, A1_MID, A2_CAP)]
    assert engine.validate_orders(state, "AA", orders) == [[], [], []]
    assert engine.validate_orders(state, "AA", orders + [move("@0,2", 1, A1_MID)])[3]


def test_field_reference_needs_a_recruit_order_before_the_move():
    state = make_game(start_gold=100)
    assert engine.validate_orders(state, "AA", [move("@0,2", 1, A1_MID)])[0] == ["Dort steht keine eigene Einheit."]
    assert engine.validate_orders(state, "AA", [move("@0,2", 1, A1_MID), recruit(A1_CAP, 1)])[0]
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 1), move("@1,2", 1, A1_MID)])[1]   # another field
    assert engine.validate_orders(state, "AA", [move("@x", 1, A1_MID)])[0]


def test_recruits_cannot_move_at_once_when_the_setting_is_off():
    state = make_game(start_gold=100, recruits_can_move_same_turn=False)
    put(state, "AA", A1_CAP, 2)
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 3), move("a1", 5, A1_MID)])[1]
    state = make_game(start_gold=100, recruits_can_move_same_turn=False)   # empty city: the new units cannot be named
    assert engine.validate_orders(state, "AA", [recruit(A1_CAP, 3), move("@0,2", 1, A1_MID)])[1] == ["Dort steht keine eigene Einheit."]


def test_new_recruits_pay_upkeep_and_the_move_survives_a_failed_recruit_at_resolution():
    state = make_game(start_gold=5)
    orders = [recruit(A1_CAP, 1), move("@0,2", 1, A1_MID)]
    engine.resolve_turn(state, {"AA": orders})
    assert state.army_at(A1_MID)["divisions"] == 1
    assert state.players["AA"]["gold"] == 5 - 5 + 4 - 0.25
    state = make_game(start_gold=0)   # recruit order invalid (no gold) -> skipped, the move finds nobody: skipped too
    events = engine.resolve_turn(state, {"AA": orders})
    assert not state.armies and [e["kind"] for e in events].count("skipped") == 2


def test_preview_knows_units_about_to_be_recruited():
    state = make_game(start_gold=100)
    r = engine.preview_move(state, "AA", "@0,2", 2, [A1_MID], None, [recruit(A1_CAP, 2)])
    assert r["valid"] and r["end_field"] == A1_MID
    assert not engine.preview_move(state, "AA", "@0,2", 2, [A1_MID])["valid"]
