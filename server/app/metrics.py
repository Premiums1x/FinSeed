"""Pure replay-1 arithmetic. Inputs are limited to the closing bar by the reader."""

from .report_schema import Evidence, Metrics
from .trading import cost_basis


def bps(value, total):
    if total <= 0:
        raise ArithmeticError("non-positive basis")
    rounded = (2 * abs(value) * 10000 + total) // (2 * total)
    return rounded if value >= 0 else -rounded


def calculate(points, trades, others):
    """First point is the decision close. trades contains only this cycle, in order."""
    first, last = trades[0], trades[-1]
    symbol = first["symbol"]
    decision, entry = points[:2]
    close = entry["closesMills"][symbol]
    price = first["priceMills"]
    bought = first["quantity"]
    plan = first["plan"]
    target = plan["targetWeightBps"] if plan else None
    weight = bps(bought * close, entry["totalMills"])
    if (
        first["decisionAt"] != decision["at"]
        or first["barEndAt"] != entry["at"]
        or (last["barEndAt"] != points[-1]["at"] or last["side"] != "SELL")
    ):
        raise ArithmeticError("cycle endpoints disagree")
    path = [{"at": decision["at"], "pnlMills": 0}]
    evidence = []
    qty = cost = spent = realized = 0
    spare = decision["cashMills"]
    low = None
    for i, point in enumerate(points[1:], 1):
        at = point["at"]
        before = points[i - 1]
        if len(evidence) < len(trades) and trades[len(evidence)]["barEndAt"] == at:
            f = trades[len(evidence)]
            amount, n = f["amountMills"], f["quantity"]
            if amount != n * f["priceMills"] or f["decisionAt"] != before["at"]:
                raise ArithmeticError("invalid execution")
            if f["side"] == "BUY":
                qty += n
                cost += amount
                spent += amount
            else:
                basis = cost_basis(cost, qty, n)
                if amount - basis != f["realizedMills"]:
                    raise ArithmeticError("invalid cost basis")
                cost -= basis
                realized += amount - basis
                qty -= n
            fill = f.copy()
            decided = fill.pop("decisionAt")
            evidence.append(
                Evidence.model_validate(
                    {
                        "id": f"E{len(evidence) + 1}",
                        "fill": fill,
                        "decisionAt": decided,
                        "remainingQuantity": qty,
                        "remainingCostMills": cost,
                    }
                ).model_dump(by_alias=True)
            )
        mark = point["closesMills"][symbol]
        unrealized = qty * mark - cost
        if qty and (low is None or unrealized < low[0]):
            low = unrealized, at, mark
        if i < len(points) - 1:
            if qty <= 0:
                raise ArithmeticError("early close")
            spare = min(spare, point["cashMills"])
        if other := others.get(at):
            # The other buy must pass both its precheck and execution.
            reserve = other["quantity"] * before["closesMills"][other["symbol"]]
            spare = min(spare, before["cashMills"] - reserve)
        path.append({"at": at, "pnlMills": realized + unrealized})
    if qty or cost or len(evidence) != len(trades) or low is None or spare < 0:
        raise ArithmeticError("cycle reconciliation failed")
    trial, reason = None, "MULTIPLE_FILLS"
    if len(trades) == 2:
        prev_close = decision["closesMills"][symbol]
        maximum = min(decision["cashMills"] // prev_close, bought + spare // price)
        if maximum < bought:
            raise ArithmeticError("actual quantity exceeds limit")
        planned = (
            None
            if target is None
            else min(maximum, decision["totalMills"] * target // (10000 * price))
        )
        reason = "NO_TARGET" if planned is None else "ZERO_QUANTITY" if not planned else None
        trial = {
            "maxQty": maximum,
            "actualQty": bought,
            "plannedQty": planned,
            "plannedRealizedMills": planned * (last["priceMills"] - price) if planned else None,
            "plannedLowMills": planned * (low[2] - price) if planned else None,
            "plannedWeightBps": bps(
                planned * close, entry["totalMills"] + (planned - bought) * (close - price)
            )
            if planned
            else None,
            "decisionTotalMills": decision["totalMills"],
            "entryTotalMills": entry["totalMills"],
            "decisionCloseMills": prev_close,
            "entryCloseMills": close,
        }
    metrics = Metrics.model_validate(
        {
            "holdingBars": len(points) - 2,
            "spentMills": spent,
            "realizedMills": realized,
            "returnBps": bps(realized, spent),
            "entryWeightBps": weight,
            "deviationBps": weight - target if target is not None else None,
            "lowAt": low[1],
            "lowCloseMills": low[2],
            "lowUnrealizedMills": low[0],
            "path": path,
            "trial": trial,
            "trialReason": reason,
        }
    )
    return {"plan": plan, "metrics": metrics.model_dump(by_alias=True), "evidence": evidence}
