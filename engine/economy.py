"""Gold breakdown of one player: income per province, upkeep, and the gold effects of the player's valid orders
(RULES.md 4.1). A projection for the coming resolution; combat losses are not foreseen."""
from .config import as_number, exact
from .orders import check_list
from .phases.gold import income_of, upkeep_lines


def gold_breakdown(state, player, orders):
    """{gold, income {total, items}, upkeep {total, items}, orders [ledger entries], net, after}.
    Upkeep is paid for the units standing after recruitment and disbanding (the gold phase comes after them).
    Per-army upkeep counts the armies standing now."""
    items = [item for order, errors in check_list(state, player, orders) if order and not errors
             for item in order.gold_items(state, player)]
    lines, upkeep = upkeep_lines(state, player, sum(i.get("divisions", 0) for i in items), sum(i.get("ships", 0) for i in items))
    provinces = state.map["provinces"]
    income = [{"province": code, "name": provinces[code]["name"], "amount": provinces[code]["income"]}
              for code in state.provinces_of(player)]
    gold, total = state.players[player]["gold"], exact(income_of(state, player))
    net = total - exact(upkeep) + sum(exact(i["amount"]) for i in items)
    return {"gold": gold, "income": {"total": as_number(total), "items": income},
            "upkeep": {"total": upkeep, "items": lines}, "orders": items,
            "net": as_number(net), "after": as_number(exact(gold) + net)}
