"""Read-only report projection and point-in-time calculation."""

from sqlalchemy import select

from . import market, replay, trading
from .market import OWNER, ApiError, iso
from .metrics import calculate
from .models import Bar, Cycle, Entry, Fill, InvestmentPlan, Order, Replay, Report


def build(db, report):
    game = db.get(Replay, report.session_id)
    cycle = db.get(Cycle, report.opening_id)
    if (
        report.dataset_id != game.dataset_id
        or report.rules != game.rules
        or report.cutoff_seq > game.current
        or cycle.account_id != game.account_id
    ):
        raise ArithmeticError("inconsistent snapshot")
    bars = market.window(db, report.dataset_id, game.start, report.cutoff_seq)
    rows = db.execute(
        select(Fill, Order, InvestmentPlan, Entry)
        .join(Order, Order.id == Fill.order_id)
        .outerjoin(InvestmentPlan, InvestmentPlan.order_id == Fill.order_id)
        .outerjoin(
            Entry,
            (Entry.account_id == Fill.account_id)
            & (Entry.ref == Fill.id)
            & (Entry.kind == Fill.side),
        )
        .where(Fill.account_id == game.account_id, Fill.bar_end_at <= report.cutoff_at)
        .order_by(Fill.bar_end_at)
    ).all()
    executions = [row[0] for row in rows]
    points = trading.curve(db, game, bars, executions=executions)
    trades, others = [], {}
    offsets = {bar.end_at: i for i, bar in enumerate(bars[cycle.symbol])}
    for fill, order, plan, ledger in rows:
        i = offsets[fill.bar_end_at]
        series = bars[fill.symbol]
        decision = order.decided_at
        if (
            not i
            or series[i - 1].end_at != decision
            or series[i].o != fill.price
            or order.account_id != game.account_id
            or order.symbol != fill.symbol
            or order.side != fill.side
            or order.quantity != fill.quantity
            or order.status != "FILLED"
        ):
            raise ArithmeticError("order or market mismatch")
        delta = fill.amount if fill.side == "SELL" else -fill.amount
        if points[i - 1]["cashMills"] + delta != fill.cash_after or (
            ledger and (ledger.delta != delta or ledger.cash_after != fill.cash_after)
        ):
            raise ArithmeticError("cash mismatch")
        if plan and (
            plan.decision_seq != series[i - 1].seq
            or plan.decision_close != series[i - 1].c
            or (ledger and plan.decision_version != ledger.seq - 1)
        ):
            raise ArithmeticError("plan mismatch")
        if not trades and fill.id != cycle.opening_id:
            continue
        # Legacy backfills may have no cutoff version. A versioned cycle must
        # reconcile every cash movement from entry through the closing fill.
        if report.cutoff_version is not None and ledger is None:
            raise ArithmeticError("missing ledger entry")
        if fill.id == cycle.closing_id and ledger and ledger.seq != report.cutoff_version:
            raise ArithmeticError("closing version mismatch")
        if fill.symbol == cycle.symbol:
            trades.append(
                trading.fill_view(fill, trading.plan_view(plan, decision))
                | {"decisionAt": iso(decision)}
            )
        elif fill.side == "BUY":
            others[iso(fill.bar_end_at)] = trading.fill_view(fill)
    if (
        not trades
        or trades[-1]["id"] != cycle.closing_id
        or points[-1]["at"] != iso(report.cutoff_at)
    ):
        raise ArithmeticError("incomplete cycle")
    start = offsets[db.get(Fill, cycle.opening_id).bar_end_at] - 1
    return calculate(points[start:], trades, others)


def summary(r, c):
    return {
        "id": r.id,
        "symbol": c.symbol,
        "status": r.status,
        "openingFillId": c.opening_id,
        "closingFillId": c.closing_id,
        "cutoffAt": iso(r.cutoff_at),
        "cutoffVersion": r.cutoff_version,
        "realizedMills": r.packet["metrics"]["realizedMills"] if r.packet else None,
    }


def listing(db, sid):
    game = replay.owned(db, sid)
    # Keep the full path, trading reasons and evidence out of the list query.
    rows = db.execute(
        select(
            Report.id,
            Cycle.symbol,
            Report.status,
            Cycle.opening_id.label("openingFillId"),
            Cycle.closing_id.label("closingFillId"),
            Report.cutoff_at.label("cutoffAt"),
            Report.cutoff_version.label("cutoffVersion"),
            Report.packet["metrics"]["realizedMills"].as_integer().label("realizedMills"),
        )
        .join(Cycle, Cycle.opening_id == Report.opening_id)
        .where(Report.session_id == game.id, Cycle.account_id == game.account_id)
        .order_by(Report.cutoff_seq.desc())
    ).mappings()
    return {
        "version": game.version,
        "items": [dict(row, cutoffAt=iso(row["cutoffAt"])) for row in rows],
    }


def owned(db, rid):
    report = db.scalar(
        select(Report)
        .join(Replay, Report.session_id == Replay.id)
        .where(Report.id == rid, Replay.user_id == OWNER)
    )
    if not report:
        raise ApiError(404, "NOT_FOUND", "找不到该报告")
    return report


def detail(db, r):
    c = db.get(Cycle, r.opening_id)
    limitations = ["仅按五分钟收盘估值，成交费用按零计算。"]
    if r.packet and not r.packet["plan"]:
        limitations.append("首次买入未记录计划。")
    if r.cutoff_version is None:
        limitations.append("旧流水缺少截止版本。")
    if r.status == "DEGRADED":
        limitations.append("解释不可用，仅展示已核算的结果。")
    if r.status == "FAILED":
        limitations.append("核算未通过，请检查行情和成交流水。")
    return {
        **summary(r, c),
        "sessionId": r.session_id,
        "datasetId": r.dataset_id,
        "rulesVersion": r.rules,
        "cutoffSeq": r.cutoff_seq,
        "content": r.content,
        "failureCode": r.failure,
        "retryable": r.status in ("DEGRADED", "FAILED") and r.failure != "HISTORICAL",
        "limitations": limitations,
        **(r.packet or {"metrics": None, "evidence": [], "plan": None}),
    }


def context(db, sid, fid):
    game = replay.owned(db, sid)
    fill = db.scalar(select(Fill).where(Fill.account_id == game.account_id, Fill.id == fid))
    if not fill:
        raise ApiError(404, "NOT_FOUND", "找不到该成交")
    seq = db.scalar(
        select(Bar.seq).where(
            Bar.dataset_id == game.dataset_id,
            Bar.symbol == fill.symbol,
            Bar.end_at == fill.bar_end_at,
            Bar.seq <= game.current,
        )
    )
    if seq is None:
        raise market.unavailable()
    quote = next(q for q in market.quotes(db, game.dataset_id, seq) if q["symbol"] == fill.symbol)
    return {
        "sessionId": game.id,
        "version": game.version,
        "symbol": fill.symbol,
        "fillId": fill.id,
        "decisionAt": iso(db.get(Order, fill.order_id).decided_at),
        "anchorAt": iso(fill.bar_end_at),
        "bars": quote["bars"],
    }
