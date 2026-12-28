"""The only writer of balances, positions, fills and ledger entries."""

from uuid import uuid4

from sqlalchemy import select

from .market import SYMBOLS, ApiError, iso
from .models import Account, Entry, Fill, InvestmentPlan, Order, Position

PRINCIPAL = 100_000_000


def create_account(db, owner, mode="REPLAY"):
    account = Account(id=str(uuid4()), user_id=owner, mode=mode, cash=PRINCIPAL, initial=PRINCIPAL)
    db.add(account)
    db.flush()
    db.add(
        Entry(
            account_id=account.id,
            seq=0,
            kind="INITIAL",
            ref=account.id,
            delta=PRINCIPAL,
            cash_after=PRINCIPAL,
        )
    )
    return account


def holdings(db, game, lock=False):
    a = select(Account).where(Account.id == game.account_id, Account.user_id == game.user_id)
    p = select(Position).where(Position.account_id == game.account_id).order_by(Position.symbol)
    account = db.scalars(a.with_for_update() if lock else a).one()
    positions = {x.symbol: x for x in db.scalars(p.with_for_update() if lock else p)}
    return account, positions


def valuation(account, positions, prices):
    items = []
    for s, p in positions.items():
        value = p.quantity * prices[s]
        items.append(
            {
                "symbol": s,
                "quantity": p.quantity,
                "costMills": p.cost,
                "marketValueMills": value,
                "unrealizedMills": value - p.cost,
            }
        )
    value = sum(p["marketValueMills"] for p in items)
    unrealized = sum(p["unrealizedMills"] for p in items)
    total = account.cash + value
    pnl = total - account.initial
    if account.realized + unrealized != pnl or total > 2**53 - 1:
        raise ArithmeticError("account reconciliation failed")
    return {
        "initialMills": account.initial,
        "cashMills": account.cash,
        "marketValueMills": value,
        "totalMills": total,
        "realizedMills": account.realized,
        "unrealizedMills": unrealized,
        "pnlMills": pnl,
    }, items


def precheck(account, positions, intent, prices):
    s = intent.symbol
    if s not in SYMBOLS:
        raise ApiError(422, "UNKNOWN_SYMBOL", "暂不支持该标的")
    if intent.side == "BUY" and prices[s] * intent.quantity > account.cash:
        raise ApiError(422, "INSUFFICIENT_CASH", "当前可用资金不足")
    if intent.side == "SELL" and (s not in positions or positions[s].quantity < intent.quantity):
        raise ApiError(422, "INSUFFICIENT_POSITION", "可卖数量不足")


def plan_view(plan, decided_at):
    if plan is None:
        return None
    return {
        "reason": plan.reason,
        "targetWeightBps": plan.target_weight_bps,
        "holdingBars": plan.holding_bars,
        "decisionVersion": plan.decision_version,
        "decisionSeq": plan.decision_seq,
        "decisionAt": iso(decided_at),
        "decisionCloseMills": plan.decision_close,
    }


def recorded_plans(db, game):
    rows = db.execute(
        select(InvestmentPlan, Order.decided_at)
        .join(Order, InvestmentPlan.order_id == Order.id)
        .where(Order.account_id == game.account_id)
    )
    return {p.order_id: plan_view(p, at) for p, at in rows}


def fill_view(f, plan=None):
    return {
        "plan": plan,
        "id": f.id,
        "symbol": f.symbol,
        "side": f.side,
        "quantity": f.quantity,
        "priceMills": f.price,
        "amountMills": f.amount,
        "barEndAt": iso(f.bar_end_at),
        "cashAfterMills": f.cash_after,
        "realizedMills": f.realized,
    }


def settle(db, account, positions, intent, key, seq, decision, bar):
    s, q = intent.symbol, intent.quantity
    amount = bar.o * q
    buying = intent.side == "BUY"
    rejected = buying and amount > account.cash
    order = Order(
        id=str(uuid4()),
        account_id=account.id,
        command_key=key,
        symbol=s,
        side=intent.side,
        quantity=q,
        decided_at=decision.end_at,
        status="REJECTED" if rejected else "FILLED",
        reason="GAP_INSUFFICIENT_CASH" if rejected else None,
    )
    db.add(order)
    db.flush()
    plan = None
    if intent.plan:
        plan = InvestmentPlan(
            order_id=order.id,
            **intent.plan.model_dump(),
            decision_version=seq - 1,
            decision_seq=decision.seq,
            decision_close=decision.c,
        )
        db.add(plan)
    if rejected:
        return {"status": order.status, "reason": order.reason, "fill": None}, None
    profit, fill_id = book(db, account, positions, intent, seq, amount)
    fill = Fill(
        id=fill_id,
        order_id=order.id,
        account_id=account.id,
        symbol=s,
        side=intent.side,
        quantity=q,
        price=bar.o,
        amount=amount,
        realized=profit,
        cash_after=account.cash,
        bar_end_at=bar.end_at,
    )
    db.add(fill)
    return {
        "status": order.status,
        "reason": None,
        "fill": fill_view(fill, plan_view(plan, order.decided_at)),
    }, fill


def cost_basis(cost, quantity, sold):
    """Allocate integer mills using half-up rounding, including the final sale."""
    if not 0 < sold <= quantity:
        raise ArithmeticError("invalid sale quantity")
    return (2 * cost * sold + quantity) // (2 * quantity)


def book(db, account, positions, intent, seq, amount):
    """Post a validated fill. Price selection and execution time belong to the caller."""
    s, q = intent.symbol, intent.quantity
    buying = intent.side == "BUY"
    fill_id = str(uuid4())
    p = positions.get(s)
    profit = None
    if buying:
        if p is None:
            p = Position(account_id=account.id, symbol=s, quantity=0, cost=0)
            db.add(p)
        p.quantity += q
        p.cost += amount
    else:
        basis = cost_basis(p.cost, p.quantity, q)
        profit = amount - basis
        account.realized += profit
        p.quantity -= q
        p.cost -= basis
        if p.quantity == 0:
            db.delete(p)
    delta = -amount if buying else amount
    account.cash += delta
    db.add(
        Entry(
            account_id=account.id,
            seq=seq,
            kind=intent.side,
            ref=fill_id,
            delta=delta,
            cash_after=account.cash,
        )
    )
    return profit, fill_id


def history(db, game):
    return list(
        db.scalars(select(Fill).where(Fill.account_id == game.account_id).order_by(Fill.bar_end_at))
    )


def curve(db, game, bars, *, executions=None):
    fills = {f.bar_end_at: f for f in (history(db, game) if executions is None else executions)}
    principal = db.get(Account, game.account_id).initial
    cash = principal
    quantities = dict.fromkeys(SYMBOLS, 0)
    result = []
    for i, b in enumerate(bars["600519"]):
        f = fills.get(b.end_at)
        if f:
            cash = f.cash_after
            quantities[f.symbol] += f.quantity if f.side == "BUY" else -f.quantity
        closes = {s: bars[s][i].c for s in SYMBOLS}
        total = cash + sum(q * closes[s] for s, q in quantities.items())
        result.append(
            {
                "at": iso(b.end_at),
                "closesMills": closes,
                "cashMills": cash,
                "totalMills": total,
                "pnlMills": total - principal,
            }
        )
    return result
