"""One transaction per intention. Persist outcomes without duplicating historical bars."""

import hashlib
import json
from uuid import uuid4

from sqlalchemy import select

from . import cycles, market, trading
from .market import DAY, OWNER, ApiError, iso, now
from .models import Command, Dataset, Replay, User


def owned(db, sid, lock=False):
    stmt = select(Replay).where(Replay.id == sid, Replay.user_id == OWNER)
    game = db.scalar(stmt.with_for_update() if lock else stmt)
    if not game:
        raise ApiError(404, "NOT_FOUND", "找不到该练习")
    return game


def snapshot(db, game):
    account, positions = trading.holdings(db, game)
    ds = db.get(Dataset, game.dataset_id)
    bars = market.window(db, ds.id, game.current, game.current)
    amounts, items = trading.valuation(account, positions, {s: v[0].c for s, v in bars.items()})
    return {
        "id": game.id,
        "datasetId": ds.id,
        "rulesVersion": game.rules,
        "version": game.version,
        "startAt": ds.starts[game.start // DAY],
        "currentAt": iso(bars["600519"][0].end_at),
        "status": game.status,
        "hasNextDay": game.current // DAY + 1 < len(ds.starts),
        "account": amounts,
        "positions": items,
    }


def expand(db, small, seq):
    return {**small, "quotes": market.quotes(db, small["datasetId"], seq)}


def create(db, intent):
    ds = market.latest(db)
    if intent.dataset_id != ds.id:
        raise ApiError(409, "DATASET_CHANGED", "行情版本已变更，请重新选择日期")
    seq = market.start_index(ds, intent.start_at)
    account = trading.create_account(db, OWNER)
    game = Replay(
        id=str(uuid4()),
        account_id=account.id,
        user_id=OWNER,
        dataset_id=ds.id,
        rules="replay-1",
        start=seq,
        current=seq,
        version=0,
        status="ACTIVE",
        updated_at=now(),
    )
    db.add(game)
    db.flush()
    return game


def advance(db, game, action, intent, key):
    if intent.expected_version != game.version:
        raise ApiError(409, "VERSION_CONFLICT", "进度已变化，请核对行情")
    if game.status == "FINISHED":
        raise ApiError(409, "SESSION_FINISHED", "本局已结束")
    ds = db.get(Dataset, game.dataset_id)
    skip = action == "advance" and intent.mode == "NEXT_DAY"
    target = (game.current // DAY + 1) * DAY if skip else game.current + 1
    if target >= ds.size:
        raise ApiError(409, "NO_NEXT_DAY", "没有下一交易日")
    result = None
    if action == "orders":
        account, positions = trading.holdings(db, game, lock=True)
        current = market.window(db, ds.id, game.current, game.current)
        trading.precheck(account, positions, intent, {s: v[0].c for s, v in current.items()})
        decision = current[intent.symbol][0]
        bar = market.window(db, ds.id, target, target)[intent.symbol][0]
        before = positions[intent.symbol].quantity if intent.symbol in positions else 0
        if before:
            cycles.ensure_legacy_position(db, game, intent.symbol)
        result, fill = trading.settle(
            db, account, positions, intent, key, game.version + 1, decision, bar
        )
        if fill is not None:
            db.flush()
            cycles.record(db, game, fill, before, target, game.version + 1)
    game.current = target
    game.version += 1
    game.updated_at = now()
    if target == ds.size - 1:
        game.status = "FINISHED"
    db.flush()
    return result


def command(db, sid, action, intent):
    key = hashlib.sha256(intent.command_id.encode()).hexdigest()
    # Absent plans must reproduce pre-M2 command fingerprints byte for byte.
    payload = json.dumps([sid, action, intent.model_dump(exclude_none=True)], sort_keys=True)
    fingerprint = hashlib.sha256(payload.encode()).hexdigest()
    # Lock a session for updates. Creation has no session yet, so lock its owner.
    if sid is None:
        if not db.get(User, OWNER, with_for_update=True):
            raise market.unavailable()
        game = None
    else:
        game = owned(db, sid, lock=True)
    previous = db.get(Command, (OWNER, key))
    if previous:
        if previous.fingerprint != fingerprint:
            raise ApiError(409, "COMMAND_CONFLICT", "操作编号已用于其他请求")
        status, outcome = previous.http_status, previous.outcome
    else:
        try:
            if game is None:
                game = create(db, intent)
                result = None
            else:
                result = advance(db, game, action, intent, key)
            status = 200
            outcome = {"seq": game.current, "state": snapshot(db, game), "result": result}
        except ApiError as exc:
            if exc.status not in (409, 422):
                raise
            status, outcome = exc.status, exc.body
        db.add(
            Command(
                user_id=OWNER,
                key_hash=key,
                command_id=intent.command_id,
                session_id=game.id if game else None,
                action=action,
                fingerprint=fingerprint,
                http_status=status,
                outcome=outcome,
            )
        )
        db.flush()
    if status != 200:
        return status, outcome
    state = expand(db, outcome["state"], outcome["seq"])
    return status, state if outcome["result"] is None else {**outcome["result"], "snapshot": state}
