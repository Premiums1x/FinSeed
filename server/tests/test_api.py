"""Exercise migrations, import, and the HTTP boundary on a disposable database."""

import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, select
from sqlalchemy.orm import Session

from app import trading
from app.db import ROOT, connect
from app.main import create_app
from app.market import import_data
from app.models import Account, Bar, Entry, Order, Replay, User

R = "/api/v1/replay"


@pytest.fixture(scope="module")
def engine(tmp_path_factory):
    url = (
        os.getenv("FINSEED_TEST_URL")
        or "sqlite:///" + (tmp_path_factory.mktemp("db") / "test.db").as_posix()
    )
    db = connect(url)
    if inspect(db).get_table_names():
        pytest.fail("Use an empty dedicated test database")
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("FINSEED_DATABASE_URL", url)
        command.upgrade(Config(str(ROOT / "alembic.ini")), "head")
    assert import_data(db)[1] == 10080
    assert import_data(db)[1] == 0
    with Session(db) as s:
        assert s.scalar(select(func.count()).select_from(Bar)) == 10080
    yield db
    db.dispose()


@pytest.fixture
def client(engine):
    with TestClient(create_app(engine)) as c:
        yield c


def begin_request(c, n=1):
    o = c.get(R + "/options").json()
    return {"commandId": str(uuid4()), "datasetId": o["datasetId"], "startAt": o["starts"][n]}


def new(c, n=1):
    r = c.post(R + "/sessions", json=begin_request(c, n))
    assert r.status_code == 200, r.text[:300]
    return R + "/sessions/" + r.json()["id"]


def trade(version, quantity, side="BUY", symbol="600519"):
    return {
        "commandId": str(uuid4()),
        "expectedVersion": version,
        "quantity": quantity,
        "side": side,
        "symbol": symbol,
    }


def step(version, mode="BAR"):
    return {"commandId": str(uuid4()), "expectedVersion": version, "mode": mode}


def test_preview(client, engine):
    o = client.get(R + "/options").json()
    assert len(o["starts"]) == 105
    with Session(engine) as db:
        before = db.scalar(select(func.count()).select_from(Replay))
    p = client.get(R + "/preview", params={"startAt": o["defaultStartAt"]}).json()
    assert p["startAt"] == "2026-07-22T11:00:00+08:00"
    assert [q["previousCloseMills"] for q in p["quotes"]] == [1308000, 4787]
    for q in p["quotes"]:
        assert len(q["bars"]) == 66 and max(b["at"] for b in q["bars"]) == p["startAt"]
    assert client.get(R + "/preview", params={"startAt": "2026-07-22 12:01"}).status_code == 422
    with Session(engine) as db:
        assert before == db.scalar(select(func.count()).select_from(Replay))
    assert client.get(new(client, 0)).json()["quotes"][0]["previousCloseMills"] is None


def test_fills_and_retry(client, engine):
    p = new(client)
    cmd = trade(0, 10)
    a = client.post(p + "/orders", json=cmd).json()
    assert a["snapshot"]["account"]["cashMills"] == 87060100
    assert a["snapshot"]["account"]["unrealizedMills"] == -21900
    assert a["fill"]["priceMills"] == 1293990
    b = client.post(p + "/orders", json=trade(1, 10, "SELL")).json()
    assert b["fill"]["realizedMills"] == -12400
    assert b["snapshot"]["positions"] == []
    assert client.post(p + "/orders", json=cmd).json() == a
    assert (
        client.post(p + "/orders", json={**cmd, "quantity": 1}).json()["code"] == "COMMAND_CONFLICT"
    )
    assert client.get(p + "/equity").json()["items"][-1]["pnlMills"] == -12400
    assert client.get(p + "/fills").json()["items"] == [b["fill"], a["fill"]]
    with TestClient(create_app(engine)) as fresh:
        assert fresh.get(p).json() == b["snapshot"]
    with Session(engine) as db:
        aid = db.get(Replay, p.split("/")[-1]).account_id
        assert db.scalar(select(func.sum(Entry.delta)).where(Entry.account_id == aid)) == 99987600


def test_rejections(client):
    p = new(client)
    for cmd, reason in [
        (trade(0, True), "INVALID_QUANTITY"),
        (trade(0, 78), "INSUFFICIENT_CASH"),
        (trade(0, 1, "SELL"), "INSUFFICIENT_POSITION"),
        (trade(0, 1, symbol="unknown"), "UNKNOWN_SYMBOL"),
    ]:
        r = client.post(p + "/orders", json=cmd)
        assert r.status_code == 422 and r.json()["code"] == reason
    assert client.get(p).json()["version"] == 0
    gap = client.post(p + "/orders", json=trade(0, 20772, symbol="510300")).json()
    assert gap["reason"] == "GAP_INSUFFICIENT_CASH" and gap["fill"] is None
    assert gap["snapshot"]["version"] == 1 and gap["snapshot"]["account"]["cashMills"] == 100000000
    assert client.get(p + "/fills").json()["items"] == []


def test_split(client):
    p = new(client)
    for cmd in (trade(0, 10), trade(1, 100, symbol="510300"), trade(2, 4, "SELL")):
        snap = client.post(p + "/orders", json=cmd).json()["snapshot"]
    assert {i["symbol"]: i["costMills"] for i in snap["positions"]}["600519"] == 7763940
    snap = client.post(p + "/orders", json=trade(3, 6, "SELL")).json()["snapshot"]
    assert [(i["symbol"], i["quantity"]) for i in snap["positions"]] == [("510300", 100)]
    assert client.get(p + "/equity").json()["items"][-1]["pnlMills"] == snap["account"]["pnlMills"]


def test_cycle_marks_and_cash_are_bound_to_revealed_bars(client):
    p = new(client)
    snapshots = [client.get(p).json()]
    commands = [
        trade(0, 11), trade(1, 123, symbol="510300"), trade(2, 7),
        trade(3, 5, "SELL"), trade(4, 123, "SELL", "510300"), trade(5, 13, "SELL"),
        trade(6, 1), trade(7, 1, "SELL"),
    ]
    for cmd in commands:
        snapshots.append(client.post(p + "/orders", json=cmd).json()["snapshot"])
    curve = client.get(p + "/equity").json()
    assert curve["version"] == 8
    for point, snap in zip(curve["items"], snapshots, strict=True):
        assert point["at"] == snap["currentAt"]
        assert point["closesMills"] == {
            q["symbol"]: q["bars"][-1]["closeMills"] for q in snap["quotes"]
        }
        for key in ("cashMills", "totalMills", "pnlMills"):
            assert point[key] == snap["account"][key]
    fills = client.get(p + "/fills").json()["items"]
    assert sum(f["realizedMills"] or 0 for f in fills) == curve["items"][-1]["pnlMills"]
    assert snapshots[-1]["positions"] == []


def test_gap_marks_existing_position_to_market(client):
    p = new(client, 0)
    client.post(p + "/advance", json=step(0, "NEXT_DAY"))
    for i in range(1, 17):
        s = client.post(p + "/advance", json=step(i)).json()
    assert "10:55" in s["currentAt"]
    before = client.post(p + "/orders", json=trade(17, 10)).json()["snapshot"]
    assert before["account"]["totalMills"] == 99996400
    attempt = trade(18, 18084, symbol="510300")
    after = client.post(p + "/orders", json=attempt).json()
    assert after["status"] == "REJECTED"
    account = after["snapshot"]["account"]
    assert account["cashMills"] == before["account"]["cashMills"] == 87056500
    assert account["totalMills"] == 99974500
    assert client.post(p + "/orders", json=attempt).json() == after
    assert len(client.get(p + "/fills").json()["items"]) == 1


def test_request_bounds_and_failure_replay(client):
    planned = begin_request(client)
    bad = {**planned, "datasetId": "unknown"}
    r = client.post(R + "/sessions", json=bad)
    assert r.status_code == 409 and r.json()["code"] == "DATASET_CHANGED"
    assert client.post(R + "/sessions", json=planned).json()["code"] == "COMMAND_CONFLICT"
    p = new(client)
    invalid = trade(0, 1, "SELL")
    assert client.post(p + "/orders", json=invalid).json()["code"] == "INSUFFICIENT_POSITION"
    assert client.post(p + "/orders", json={**trade(0, 1), "priceMills": 1}).status_code == 422
    assert client.post(p + "/orders", json=trade(0, 1)).status_code == 200
    assert client.post(p + "/orders", json=invalid).json()["code"] == "INSUFFICIENT_POSITION"
    assert client.get(p).json()["version"] == 1


def test_showcase(client):
    p = new(client)
    client.post(p + "/orders", json=trade(0, 60))
    for v in range(1, 11):
        s = client.post(p + "/advance", json=step(v)).json()
        if v == 6:
            assert "13:05" in s["currentAt"]
    f = client.post(p + "/orders", json=trade(11, 60, "SELL")).json()["fill"]
    assert f["realizedMills"] == 330600
    assert f["realizedMills"] * 23 // 60 == 126730
    assert min(x["pnlMills"] for x in client.get(p + "/equity").json()["items"]) == -457800


def test_last_day(client):
    p = new(client, -2)
    s = client.post(p + "/advance", json=step(0, "NEXT_DAY")).json()
    assert not s["hasNextDay"] and len(s["quotes"][0]["bars"]) == 164
    assert len(client.get(p + "/equity").json()["items"]) == 32
    assert client.post(p + "/advance", json=step(1, "NEXT_DAY")).json()["code"] == "NO_NEXT_DAY"
    for i in range(1, 47):
        assert client.post(p + "/advance", json=step(i)).status_code == 200
    end = client.post(p + "/orders", json=trade(47, 1)).json()["snapshot"]
    assert end["status"] == "FINISHED" and end["positions"]
    assert client.post(p + "/advance", json=step(48)).json()["code"] == "SESSION_FINISHED"


def test_concurrent(client):
    cmd = begin_request(client)
    with ThreadPoolExecutor(max_workers=2) as pool:
        ids = list(
            pool.map(lambda _: client.post(R + "/sessions", json=cmd).json()["id"], range(2))
        )
        assert ids[0] == ids[1]
        p = R + "/sessions/" + ids[0]
        submit = lambda c: client.post(p + "/orders", json=c)
        same = trade(0, 10)
        a, b = pool.map(submit, [same, same])
        assert a.status_code == 200 and a.json() == b.json()
        replies = list(pool.map(submit, [trade(1, 1), trade(1, 2)]))
        assert sorted(r.status_code for r in replies) == [200, 409]
        assert len(client.get(p + "/fills").json()["items"]) == 2


def test_rollback(client, engine, monkeypatch):
    p = new(client)
    cmd = trade(0, 10)
    original = trading.settle

    def fault(*args):
        original(*args)
        args[0].flush()
        raise RuntimeError("injected")

    with monkeypatch.context() as mp:
        mp.setattr(trading, "settle", fault)
        with pytest.raises(RuntimeError, match="injected"):
            client.post(p + "/orders", json=cmd)
    assert client.get(p).json()["version"] == 0
    assert client.get(p + "/fills").json()["items"] == []
    with Session(engine) as db:
        aid = db.get(Replay, p.split("/")[-1]).account_id
        assert db.get(Account, aid).cash == 100000000
        assert not db.scalar(select(Order).where(Order.account_id == aid))
    assert client.post(p + "/orders", json=cmd).json()["status"] == "FILLED"


def test_owner_before_retry(client, engine):
    p = new(client)
    cmd = step(0)
    assert client.post(p + "/advance", json=cmd).status_code == 200
    with Session(engine) as db, db.begin():
        db.add(User(id="other"))
        db.flush()
        db.get(Replay, p.split("/")[-1]).user_id = "other"
    assert client.get(p).status_code == 404
    assert client.post(p + "/advance", json=cmd).status_code == 404
