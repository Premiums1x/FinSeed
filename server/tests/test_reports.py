from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_api import new, step, trade

from app import cycles
from app import review_jobs as jobs
from app.market import ApiError
from app.models import Bar, Cycle, Entry, Fill, InvestmentPlan, Replay, Report, ReviewJob

BASE = "/api/v1/reports/"
PLAN = {"reason": "观察开盘后的波动", "targetWeightBps": 3000, "holdingBars": 11}


def order(c, p, cmd):
    res = c.post(p + "/orders", json=cmd)
    assert res.status_code == 200, res.text[:200]
    return res.json()["fill"]


def items(c, p):
    return c.get(p + "/reports").json()["items"]


def showcase(c):
    p = new(c)
    buy = order(c, p, trade(0, 60) | {"plan": PLAN})
    for v in range(1, 11):
        assert c.post(p + "/advance", json=step(v)).status_code == 200
    sell = order(c, p, trade(11, 60, "SELL"))
    return p, buy, sell, items(c, p)[0]["id"]


def short(c):
    p = new(c)
    order(c, p, trade(0, 2))
    order(c, p, trade(1, 2, "SELL"))
    return p, items(c, p)[0]["id"]


def test_report(client, engine):
    p, buy, sell, rid = showcase(client)
    url = BASE + rid
    assert client.get(url).json()["status"] == "PENDING"
    assert items(client, p)[0]["realizedMills"] is None
    assert jobs.process(engine, rid) and not jobs.process(engine, rid)
    data = client.get(url).json()
    assert data["status"] == "DEGRADED", data
    assert data["cutoffVersion"] == 12 and data["cutoffSeq"] == 77
    assert data["plan"] == buy["plan"]
    assert [e["fill"] for e in data["evidence"]] == [buy, sell]
    assert data["closingFillId"] == sell["id"]
    assert items(client, p)[0]["realizedMills"] == 330600
    m = data["metrics"]
    assert [
        m[k]
        for k in (
            "holdingBars",
            "realizedMills",
            "lowUnrealizedMills",
            "entryWeightBps",
            "deviationBps",
        )
    ] == [11, 330600, -457800, 7761, 4761]
    assert [
        m["trial"][k]
        for k in ("plannedQty", "plannedRealizedMills", "plannedLowMills", "plannedWeightBps")
    ] == [23, 126730, -175490, 2973]
    assert client.post(p + "/advance", json=step(12, "NEXT_DAY")).status_code == 200
    assert client.get(url).json() == data
    snapshot = client.get(p).json()
    path = "/fills/" + buy["id"] + "/context"
    ctx = client.get(p + path).json()
    assert ctx["bars"][-1]["at"] == buy["barEndAt"] == ctx["anchorAt"]
    assert ctx["bars"][-2]["at"] == buy["plan"]["decisionAt"]
    assert client.get(new(client) + path).status_code == 404
    assert client.get(p).json() == snapshot
    with Session(engine) as db, db.begin():
        from app.models import User

        db.add(User(id="report-other"))
        db.flush()
        db.get(Replay, data["sessionId"]).user_id = "report-other"
    assert client.get(url).status_code == client.post(url + "/retry").status_code == 404
    assert client.get(p + path).status_code == 404


def test_interleaved(client, engine):
    p = new(client)
    cmds = [
        trade(0, 11) | {"plan": PLAN},
        trade(1, 123, symbol="510300"),
        trade(2, 7) | {"plan": {"reason": "加仓"}},
        trade(3, 5, "SELL"),
        trade(4, 123, "SELL", "510300"),
        trade(5, 13, "SELL"),
        trade(6, 1),
        trade(7, 1, "SELL"),
    ]
    for cmd in cmds[:4]:
        order(client, p, cmd)
        assert not items(client, p)
    for cmd in cmds[4:-1]:
        order(client, p, cmd)
    with ThreadPoolExecutor(2) as pool:
        a, b = pool.map(lambda _: order(client, p, cmds[-1]), range(2))
        assert a == b
    reports = []
    for item in reversed(items(client, p)):
        assert jobs.process(engine, item["id"])
        reports.append(client.get(BASE + item["id"]).json())
    results = [r["metrics"]["realizedMills"] for r in reports]
    assert results == [1230, -107140, 2560]
    assert sum(results) == client.get(p).json()["account"]["pnlMills"] == -103350
    batch = reports[1]
    assert batch["metrics"]["trial"] is None and batch["plan"]["reason"] == PLAN["reason"]
    assert [e["remainingQuantity"] for e in batch["evidence"]] == [11, 18, 13, 0]
    assert reports[0]["metrics"]["trialReason"] == "NO_TARGET"
    assert reports[2]["plan"] is None


def test_old_and_rollback(client, engine, monkeypatch):
    p = new(client)
    sid = p.split("/")[-1]
    with monkeypatch.context() as mp:
        original = cycles.record

        def fail(*args):
            original(*args)
            args[0].flush()
            raise RuntimeError("rollback")

        mp.setattr(cycles, "record", fail)
        with pytest.raises(RuntimeError, match="rollback"):
            order(client, p, trade(0, 10) | {"plan": PLAN})
    assert client.get(p).json()["version"] == 0
    with monkeypatch.context() as mp:
        mp.setattr(cycles, "record", lambda *args, **kwargs: None)
        order(client, p, trade(0, 10))
        client.post(p + "/advance", json=step(1, "NEXT_DAY"))
        order(client, p, trade(2, 10, "SELL"))
    assert cycles.run(engine, False, sid)["reports"] == 1 and not items(client, p)
    assert cycles.run(engine, True, sid)["reports"] == 1
    assert cycles.run(engine, True, sid)["cycles"] == 0
    rid = items(client, p)[0]["id"]
    with Session(engine) as db:
        assert db.get(ReviewJob, rid).offline
        report = db.get(Report, rid)
        assert report.cutoff_version == 3
        assert db.scalar(select(Cycle).where(Cycle.opening_id == report.opening_id)).quantity == 0
    assert jobs.process(engine, rid, provider=lambda _: pytest.fail("must stay offline"))
    r = client.get(BASE + rid).json()
    assert r["metrics"]["holdingBars"] == 31 and r["failureCode"] == "HISTORICAL"
    assert r["retryable"] is False
    retry = client.post(BASE + rid + "/retry")
    assert retry.status_code == 409 and retry.json()["code"] == "REPORT_NOT_RETRYABLE"
    with Session(engine) as db:
        assert db.get(ReviewJob, rid).offline
        assert db.get(Report, rid).status == "DEGRADED"


def test_zero_plan(client, engine):
    p = new(client, 4)
    buy = order(client, p, trade(0, 10) | {"plan": {"targetWeightBps": 0}})
    assert len(client.get(p + "/fills/" + buy["id"] + "/context").json()["bars"]) == 164
    order(client, p, trade(1, 10, "SELL"))
    rid = items(client, p)[0]["id"]
    jobs.process(engine, rid)
    m = client.get(BASE + rid).json()["metrics"]
    assert m["trial"]["plannedQty"] == 0 and m["trialReason"] == "ZERO_QUANTITY"


def test_closed_cycle_and_queue_roll_back_together(client, engine, monkeypatch):
    p = new(client)
    buy = order(client, p, trade(0, 3))
    sell = trade(1, 3, "SELL")
    original = cycles.record

    def interrupt(db, *args):
        original(db, *args)
        db.flush()
        raise RuntimeError("after enqueue")

    with monkeypatch.context() as mp:
        mp.setattr(cycles, "record", interrupt)
        with pytest.raises(RuntimeError, match="after enqueue"):
            order(client, p, sell)
    with Session(engine) as db:
        assert db.get(Cycle, buy["id"]).quantity == 3
        assert not db.scalar(select(Report).where(Report.opening_id == buy["id"]))
    assert not items(client, p)
    assert client.get(p).json()["version"] == 1
    order(client, p, sell)
    assert len(items(client, p)) == 1


def test_incomplete_history_is_not_silently_reconstructed(client, engine, monkeypatch):
    p = new(client)
    sid = p.split("/")[-1]
    with monkeypatch.context() as mp:
        mp.setattr(cycles, "record", lambda *args, **kwargs: None)
        order(client, p, trade(0, 3))
        order(client, p, trade(1, 3, "SELL"))
    with Session(engine) as db:
        game = db.get(Replay, sid)
        # Roll this simulated data loss back without changing the shared fixture.
        db.delete(db.get(Bar, (game.dataset_id, "600519", game.current)))
        db.flush()
        with pytest.raises(ApiError, match="行情"):
            cycles.backfill(db, game, apply=True)
    assert not items(client, p)
    with Session(engine) as db, db.begin():
        account_id = db.get(Replay, sid).account_id
        db.delete(db.get(Entry, (account_id, 2)))
    assert cycles.run(engine, True, sid)["reports"] == 1
    rid = items(client, p)[0]["id"]
    assert jobs.process(engine, rid)
    report = client.get(BASE + rid).json()
    assert report["cutoffVersion"] is None
    assert report["metrics"]["realizedMills"] == -3720


def test_legacy_open_position_can_close_after_upgrade(client, engine, monkeypatch):
    p = new(client)
    with monkeypatch.context() as mp:
        mp.setattr(cycles, "record", lambda *args, **kwargs: None)
        first = order(client, p, trade(0, 3))
    order(client, p, trade(1, 1, "SELL"))
    assert not items(client, p)
    order(client, p, trade(2, 2, "SELL"))
    (row,) = items(client, p)
    assert row["openingFillId"] == first["id"]
    assert jobs.process(engine, row["id"])
    assert client.get(BASE + row["id"]).json()["metrics"]["trialReason"] == "MULTIPLE_FILLS"


@pytest.mark.parametrize("seq", [1, 2])
def test_missing_ledger_blocks_versioned_report(client, engine, seq):
    p, rid = short(client)
    with Session(engine) as db, db.begin():
        account = db.get(Replay, p.split("/")[-1]).account_id
        db.delete(db.get(Entry, (account, seq)))
    assert jobs.process(engine, rid, provider=lambda _: pytest.fail("missing ledger entry"))
    report = client.get(BASE + rid).json()
    assert report["failureCode"] == "CALCULATION_FAILED"
    assert report["metrics"] is None and report["content"] is None


def test_corrupt_decision_evidence_blocks_model(client, engine):
    p = new(client)
    buy = order(client, p, trade(0, 3) | {"plan": PLAN})
    order(client, p, trade(1, 3, "SELL"))
    rid = items(client, p)[0]["id"]
    with Session(engine) as db, db.begin():
        db.get(InvestmentPlan, db.get(Fill, buy["id"]).order_id).decision_close += 1
    assert jobs.process(engine, rid, provider=lambda _: pytest.fail("bad evidence"))
    data = client.get(BASE + rid).json()
    assert data["failureCode"] == "CALCULATION_FAILED" and data["metrics"] is None
