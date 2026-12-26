"""Free investing. Quote selection is separate from replay and its next-bar rules."""

import json
from datetime import UTC, datetime
from hashlib import sha256
from uuid import uuid4

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import invest_schema as dto
from . import quotes, trading
from .market import OWNER, SYMBOLS, ApiError, iso, now, unavailable
from .models import Entry, InvestCommand, InvestFill, Investment, Order, QuoteFrame, User
from .schemas import Write


def owned(db, sid, live):
    game = db.scalar(select(Investment).where(Investment.id == sid, Investment.user_id == OWNER))
    if not game or (game.feed == quotes.LIVE) != live:
        raise ApiError(404, "NOT_FOUND", "找不到该模拟账户")
    return game


def history(account, positions, rows, frames, start):
    """Undo fills after valuing each frame, including multiple orders on one quote."""
    cash = account.cash
    qty = {p.symbol: p.quantity for p in positions.values()}
    result = []
    i = 0
    for frame in reversed(frames):
        if frame.id < start:
            break
        value = sum(n * frame.quotes[s]["lastMills"] for s, n in qty.items())
        result.append({"at": frame.received_at, "totalMills": cash + value})
        while i < len(rows) and rows[i][0].frame == frame.id:
            _, order, entry = rows[i]
            cash -= entry.delta
            qty[order.symbol] = qty.get(order.symbol, 0) + (
                -order.quantity if order.side == "BUY" else order.quantity
            )
            i += 1
    return result[::-1]


def state(db, game, live):
    _, frames = quotes.window(db, live, game)
    market = quotes.describe(frames, live, game is not None)
    if game is None:
        return {"account": None, "market": market}
    if not frames:
        raise unavailable()
    account, positions = trading.holdings(db, game)
    amounts, items = trading.valuation(
        account, positions, {q["symbol"]: q["lastMills"] for q in market["quotes"]}
    )
    rows = db.execute(
        select(InvestFill, Order, Entry)
        .join(Order, Order.id == InvestFill.order_id)
        .join(Entry, (Entry.account_id == InvestFill.account_id) & (Entry.seq == InvestFill.seq))
        .where(InvestFill.account_id == account.id)
        .order_by(InvestFill.seq.desc())
    ).all()
    fills, orders, ledger = [], [], []
    for fill, order, entry in rows:
        common = {
            "symbol": order.symbol,
            "side": order.side,
            "quantity": order.quantity,
            "quoteTime": iso(fill.quote_time),
        }
        orders.append(dict(**common, id=order.id, status=order.status, fillId=fill.id))
        fills.append(
            dict(
                **common,
                id=fill.id,
                orderId=order.id,
                priceMills=fill.price,
                amountMills=abs(entry.delta),
                realizedMills=fill.realized,
                cashBeforeMills=entry.cash_after - entry.delta,
                cashAfterMills=entry.cash_after,
            )
        )
        ledger.append(
            {
                "id": f"{account.id}-{entry.seq}",
                "type": entry.kind,
                "amountMills": entry.delta,
                "balanceMills": entry.cash_after,
                "at": common["quoteTime"],
                "fillId": entry.ref,
            }
        )
    initial = db.get(Entry, (account.id, 0))
    opened = db.get(QuoteFrame, game.start) if live else frames[game.start]
    ledger.append(
        {
            "id": f"{account.id}-0",
            "type": initial.kind,
            "amountMills": initial.delta,
            "balanceMills": initial.cash_after,
            "at": opened.received_at,
            "fillId": None,
        }
    )
    return {
        "market": market,
        "account": dict(
            **amounts,
            id=game.id,
            version=game.version,
            positions=items,
            orders=orders,
            fills=fills,
            ledger=ledger,
            history=history(account, positions, rows, frames, game.start),
        ),
    }


def execute_order(db, game, intent, key, frames, live):
    market = quotes.describe(frames, live, True)
    if market["status"] == "ENDED":
        raise ApiError(409, "SAMPLE_ENDED", "本段样本已读完")
    if market["status"] == "CLOSED":
        raise ApiError(409, "MARKET_CLOSED", "当前不在模拟交易时段")
    if intent.symbol not in SYMBOLS:
        raise ApiError(422, "UNKNOWN_SYMBOL", "暂不支持该标的")
    q = next((q for q in market["quotes"] if q["symbol"] == intent.symbol), None)
    if not q or q["status"] == "MISSING":
        raise ApiError(409, "QUOTE_MISSING", "没有可用报价")
    if q["status"] != "VALID":
        raise ApiError(409, "QUOTE_STALE", "报价已过期，请等待更新")
    if q["id"] != intent.quote_id:
        raise ApiError(409, "QUOTE_CHANGED", "报价已更新，请重新核对")
    account, positions = trading.holdings(db, game, lock=True)
    price = q["lastMills"]
    trading.precheck(account, positions, intent, {intent.symbol: price})
    order = Order(
        id=str(uuid4()),
        account_id=account.id,
        command_key=key,
        symbol=intent.symbol,
        side=intent.side,
        quantity=intent.quantity,
        decided_at=now(),
        status="FILLED",
    )
    db.add(order)
    db.flush()
    seq = game.version + 1
    profit, fill_id = trading.book(db, account, positions, intent, seq, price * intent.quantity)
    stamp = datetime.fromisoformat(q["sourceTime"]).astimezone(UTC).replace(tzinfo=None)
    db.add(
        InvestFill(
            id=fill_id,
            order_id=order.id,
            account_id=account.id,
            seq=seq,
            frame=frames[-1].id,
            quote_id=q["id"],
            quote_time=stamp,
            price=price,
            realized=profit,
        )
    )


def apply(db, game, action, intent, key, live):
    if game and game.version != intent.expected_version:
        raise ApiError(409, "VERSION_CONFLICT", "账户已更新，请重新核对")
    if action in ("open", "reset"):
        feed, frames = quotes.window(db, live, None)
        if not frames:
            raise ApiError(409, "QUOTE_MISSING", "尚无可用行情")
        account = trading.create_account(db, OWNER, mode="INVEST")
        if game is None:
            game = Investment(id=str(uuid4()), user_id=OWNER, version=0)
            db.add(game)
        else:
            game.version += 1
        game.account_id = account.id
        game.feed = feed
        game.cursor = game.start = frames[-1].id
    elif action == "next":
        if live:
            raise ApiError(409, "LIVE_ONLY", "盘中行情自动更新")
        quotes.window(db, False, game)
        if game.cursor + 1 >= len(quotes.sample()[1]):
            raise ApiError(409, "SAMPLE_ENDED", "样本已读完")
        game.cursor += 1
        game.version += 1
    else:
        _, frames = quotes.window(db, live, game)
        execute_order(db, game, intent, key, frames, live)
        game.version += 1
    db.flush()
    return game


def response(db, game, live, action, key):
    result = state(db, game, live)
    if action == "order":
        # Retried requests may race a later fill or reset. Never guess from fills[0].
        result["executedFillId"] = db.scalar(
            select(InvestFill.id)
            .join(Order, Order.id == InvestFill.order_id)
            .where(Order.account_id == game.account_id, Order.command_key == key)
        )
    return result


def command(db, live, sid, action, intent):
    # The fixed demo owner serializes both new-account requests and snapshot publication.
    if not db.get(User, OWNER, with_for_update=True):
        raise unavailable()
    key = sha256(intent.command_id.encode()).hexdigest()
    payload = json.dumps([live, sid, action, intent.model_dump()], sort_keys=True)
    fingerprint = sha256(payload.encode()).hexdigest()
    previous = db.get(InvestCommand, (OWNER, key))
    if previous:
        if previous.fingerprint != fingerprint:
            raise ApiError(409, "COMMAND_CONFLICT", "该操作编号已用于其他请求")
        if previous.error:
            return JSONResponse(previous.error, status_code=previous.status)
        return response(db, owned(db, previous.investment_id, live), live, action, key)
    game = owned(db, sid, live) if sid else None
    error, status = None, 200
    try:
        game = apply(db, game, action, intent, key, live)
    except ApiError as exc:
        if not game or exc.status not in (409, 422):
            raise
        # All business checks happen before the first posting.
        error, status = exc.body, exc.status
    db.add(
        InvestCommand(
            user_id=OWNER,
            key_hash=key,
            fingerprint=fingerprint,
            investment_id=game.id,
            status=status,
            error=error,
        )
    )
    if error:
        return JSONResponse(error, status_code=status)
    return response(db, game, live, action, key)


def router(engine, live):
    api = APIRouter(prefix="/api/v1/invest" + ("/live" if live else ""), tags=["invest"])
    writer = engine.execution_options(writer=True)

    def write(sid, action, intent):
        with Session(writer) as db, db.begin():
            result = command(db, live, sid, action, intent)
            model = dto.OrderResult if action == "order" else dto.State
            return result if isinstance(result, JSONResponse) else model.model_validate(result)

    @api.get("/market", response_model=dto.State)
    def market():
        with Session(engine) as db:
            return state(db, None, live)

    @api.post("/accounts", response_model=dto.State)
    def create(intent: dto.Open):
        return write(None, "open", intent)

    @api.get("/accounts/{sid}", response_model=dto.State)
    def account(sid: str):
        with Session(engine) as db:
            return state(db, owned(db, sid, live), live)

    @api.post("/accounts/{sid}/orders", response_model=dto.OrderResult)
    def order(sid: str, intent: dto.OrderIntent):
        return write(sid, "order", intent)

    @api.post("/accounts/{sid}/reset", response_model=dto.State)
    def reset(sid: str, intent: Write):
        return write(sid, "reset", intent)

    if not live:

        @api.post("/accounts/{sid}/next", response_model=dto.State)
        def advance(sid: str, intent: Write):
            return write(sid, "next", intent)

    return api
