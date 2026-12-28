"""Replay fills are immutable. Reconstruct old cycles without touching account balances."""

import argparse
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import connect
from .market import OWNER, now, unavailable
from .models import Bar, Cycle, Entry, Fill, Replay, Report, ReviewJob


def record(db, game, fill, before, seq, version, *, offline=False):
    symbol = fill.symbol
    if not before:
        if fill.side != "BUY":
            raise ArithmeticError("unexpected sale")
        db.add(
            Cycle(
                opening_id=fill.id,
                account_id=game.account_id,
                symbol=symbol,
                active_symbol=symbol,
                quantity=fill.quantity,
            )
        )
        db.flush()
        return
    row = db.scalars(
        select(Cycle).where(Cycle.account_id == game.account_id, Cycle.active_symbol == symbol)
    ).one()
    if before != row.quantity:
        raise ArithmeticError("position and cycle disagree")
    row.quantity += fill.quantity if fill.side == "BUY" else -fill.quantity
    if row.quantity:
        return
    row.active_symbol = None
    row.closing_id = fill.id
    report = Report(
        id=str(uuid4()),
        opening_id=row.opening_id,
        session_id=game.id,
        dataset_id=game.dataset_id,
        rules=game.rules,
        cutoff_seq=seq,
        cutoff_at=fill.bar_end_at,
        cutoff_version=version,
        status="PENDING",
    )
    db.add(report)
    db.flush()
    db.add(ReviewJob(report_id=report.id, due=now(), attempts=0, offline=offline))


def backfill(db, game, *, apply=False):
    """Only insert missing cycles, never update an existing report or infer a version."""
    existing = set(db.scalars(select(Cycle.opening_id).where(Cycle.account_id == game.account_id)))
    rows = db.execute(
        select(Fill, Bar.seq, Entry.seq)
        .outerjoin(
            Bar,
            (Bar.dataset_id == game.dataset_id)
            & (Bar.symbol == Fill.symbol)
            & (Bar.end_at == Fill.bar_end_at),
        )
        .outerjoin(
            Entry,
            (Entry.account_id == Fill.account_id)
            & (Entry.ref == Fill.id)
            & (Entry.kind == Fill.side),
        )
        .where(Fill.account_id == game.account_id)
        .order_by(Fill.bar_end_at)
    ).all()
    held = {}
    new_cycles = closed = 0
    for f, seq, version in rows:
        # Do not silently omit a fill when an imported bar is incomplete.
        if seq is None or not game.start < seq <= game.current:
            raise unavailable()
        qty, missing = held.get(f.symbol, (0, f.id not in existing))
        if f.side == "SELL" and f.quantity > qty:
            raise ArithmeticError("incomplete position history")
        if missing:
            new_cycles += int(qty == 0)
            if apply:
                record(db, game, f, qty, seq, version, offline=True)
        qty += f.quantity if f.side == "BUY" else -f.quantity
        if qty:
            held[f.symbol] = qty, missing
        else:
            closed += int(missing)
            held.pop(f.symbol)
    return new_cycles, closed


def ensure_legacy_position(db, game, symbol):
    if not db.scalar(
        select(Cycle.opening_id).where(
            Cycle.account_id == game.account_id, Cycle.active_symbol == symbol
        )
    ):
        backfill(db, game, apply=True)


def run(engine, apply=False, sid=None):
    with Session(engine) as db:
        query = select(Replay.id).where(Replay.user_id == OWNER)
        ids = db.scalars(query.where(Replay.id == sid) if sid else query).all()
    cycles = reports = 0
    for key in ids:
        with Session(engine.execution_options(writer=apply)) as db, db.begin():
            stmt = select(Replay).where(Replay.id == key, Replay.user_id == OWNER)
            game = db.scalar(stmt.with_for_update() if apply else stmt)
            if game:
                added, closed = backfill(db, game, apply=apply)
                cycles += added
                reports += closed
    return {"apply": apply, "cycles": cycles, "reports": reports}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--session")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(run(connect(), args.apply, args.session))
