"""Gold phase: income and upkeep for every player, then gold transfers and province gifts."""
from ..config import as_number, exact, round_by
from ..events import make_event
from ..orders import run_phase_orders

PHASE = "gold"


def income_of(state, player):
    """Sum of the income values of the player's provinces."""
    return sum(state.map["provinces"][code]["income"] for code in state.provinces_of(player))


def upkeep_lines(state, player, extra_divisions=0, extra_ships=0):
    """(lines, total): upkeep of the player's units as [{kind, count, each, amount}], and the total, rounded (or not)
    on the nation total. extra_*: units about to be added (negative: removed) for a projection."""
    rules = state.rules
    units = [a for a in state.armies.values() if a["owner"] == player]
    armies = [a for a in units if not state.is_fleet(a)]
    counts = {"division": sum(a["divisions"] for a in armies) + extra_divisions, "army": len(armies),
              "ship": sum(a["divisions"] for a in units if state.is_fleet(a)) + extra_ships}
    each = {"division": rules["upkeep_per_division"], "army": rules["upkeep_per_army"], "ship": rules["upkeep_per_ship"]}
    lines = [{"kind": kind, "count": counts[kind], "each": each[kind], "amount": as_number(exact(each[kind]) * counts[kind])}
             for kind in ("division", "army", "ship")]
    total = sum(exact(each[kind]) * counts[kind] for kind in counts)
    return lines, as_number(round_by(rules["upkeep_rounding"], total))


def upkeep_of(state, player):
    """Upkeep for the player's divisions, armies and ships, rounded (or not) on the nation total."""
    return upkeep_lines(state, player)[1]


def pay(state, events):
    """Income minus upkeep for every player in player order (gold may go negative)."""
    for player in state.player_order:
        info = state.players[player]
        income, upkeep = income_of(state, player), upkeep_of(state, player)
        info["gold"] = as_number(exact(info["gold"]) + income - exact(upkeep))
        name = state.nation_name(player)
        events.append(make_event("income", player, f"{name} erhält {income} Gold Einkommen.", amount=income))
        events.append(make_event("upkeep", player, f"{name} zahlt {upkeep} Gold Unterhalt.", amount=upkeep))


def run(state, parsed, events):
    """Pay income and upkeep, then run all send_gold / give_province orders."""
    pay(state, events)
    run_phase_orders(state, parsed, PHASE, events)
