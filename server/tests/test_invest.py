"""Check both investment feeds without requesting prices over the network."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import quotes, trading
from app.main import create_app
from app.models import Investment

SAMPLE = "/api/v1/invest"
LIVE = SAMPLE + "/live"
REPLAY = "/api/v1/replay"
STOCK, ETF = "600519", "510300"


def write(client, path, body):
    response = client.post(path, json=body)
    assert response.status_code == 200, response.text[:400]
    return response.json()


def open_account(client, base=SAMPLE):
    body = {"commandId": str(uuid4())}
    state = write(client, base + "/accounts", body)
    assert write(client, base + "/accounts", body) == state
    return base + "/accounts/" + state["account"]["id"], state


def command(state):
    return {"commandId": str(uuid4()), "expectedVersion": state["account"]["version"]}


def order(state, quantity, side="BUY", symbol=STOCK):
    quote = next(q for q in state["market"]["quotes"] if q["symbol"] == symbol)
    return dict(command(state), quantity=quantity, side=side, symbol=symbol, quoteId=quote["id"])


def rejected(client, path, body, status, code):
    response = client.post(path, json=body)
    assert response.status_code == status, response.text[:400]
    assert response.json()["code"] == code


def test_sample_and_replay_use_separate_accounts(client, engine):
    options = client.get(REPLAY + "/options").json()
    session = write(
        client,
        REPLAY + "/sessions",
        {
            "commandId": str(uuid4()),
            "datasetId": options["datasetId"],
            "startAt": options["defaultStartAt"],
        },
    )
    rp = REPLAY + "/sessions/" + session["id"]
    replay = write(
        client,
        rp + "/orders",
        {
            "commandId": str(uuid4()),
            "expectedVersion": 0,
            "side": "BUY",
            "quantity": 123,
            "symbol": ETF,
        },
    )["snapshot"]
    preview = client.get(SAMPLE + "/market").json()
    assert preview["account"] is None and preview["market"]["status"] == "READONLY"
    assert preview["market"]["progress"] == {"read": 4, "total": 13}
    for q in preview["market"]["quotes"]:
        assert len(q["samples"]) == 4 and q["samples"][-1]["at"] == q["sourceTime"]

    path, state = open_account(client)
    initial = state["account"]
    assert initial["ledger"][0]["at"] == initial["history"][0]["at"]
    assert initial["cashMills"] == 100_000_000
    assert client.get(LIVE + "/accounts/" + initial["id"]).status_code == 404
    assert client.get(REPLAY + "/sessions/" + initial["id"]).status_code == 404
    trades = path + "/orders"
    state = write(client, trades, order(state, 10))
    assert state["account"]["cashMills"] == 84_752_500
    state = write(client, path + "/next", command(state))
    assert state["account"]["unrealizedMills"] == -800
    state = write(client, trades, order(state, 3))
    state = write(client, trades, order(state, 100, symbol=ETF))
    state = write(client, trades, order(state, 4, "SELL"))
    stock = next(p for p in state["account"]["positions"] if p["symbol"] == STOCK)
    assert (stock["quantity"], stock["costMills"]) == (9, 13_722_584)
    assert state["account"]["realizedMills"] == -246
    result = write(client, trades, order(state, 9, "SELL"))
    a = result["account"]
    assert [(p["symbol"], p["quantity"]) for p in a["positions"]] == [(ETF, 100)]
    assert [p["totalMills"] for p in a["history"]] == [100_000_000, 99_999_200]
    assert a["totalMills"] == a["cashMills"] + a["marketValueMills"] == 99_999_200
    assert a["pnlMills"] == a["realizedMills"] + a["unrealizedMills"] == -800
    assert sum(e["amountMills"] for e in a["ledger"]) == a["cashMills"]
    assert len(a["fills"]) == 5
    assert result.pop("executedFillId") == a["fills"][0]["id"]
    for o, f, e in zip(a["orders"], a["fills"], a["ledger"][:-1], strict=True):
        assert o["id"] == f["orderId"] and o["fillId"] == f["id"] == e["fillId"]
        assert f["cashBeforeMills"] + e["amountMills"] == f["cashAfterMills"] == e["balanceMills"]
    with TestClient(create_app(engine)) as fresh:
        assert fresh.get(path).json() == result
        assert fresh.get(rp).json() == replay


def test_rejections_do_not_book_or_consume_version(client):
    path, state = open_account(client)
    buy = order(state, 1)
    sell = order(state, 1, "SELL")
    for body, reason in [
        (order(state, True), "INVALID_QUANTITY"),
        (order(state, 100), "INSUFFICIENT_CASH"),
        (sell, "INSUFFICIENT_POSITION"),
        ({**order(state, 1), "symbol": "other"}, "UNKNOWN_SYMBOL"),
        ({**buy, "priceMills": 1}, "INVALID_INPUT"),
    ]:
        rejected(client, path + "/orders", body, 422, reason)
    assert client.get(path).json() == state
    bought = write(client, path + "/orders", buy)
    assert bought.pop("executedFillId") == bought["account"]["fills"][0]["id"]
    rejected(client, path + "/orders", sell, 422, "INSUFFICIENT_POSITION")
    rejected(client, path + "/orders", {**buy, "quantity": 2}, 409, "COMMAND_CONFLICT")
    assert client.get(path).json() == bought


def test_concurrent_orders_and_reset(client, engine):
    path, state = open_account(client)
    body = order(state, 2)

    def send(cmd):
        return client.post(path + "/orders", json=cmd)

    with ThreadPoolExecutor(max_workers=2) as pool:
        a, b = pool.map(send, [body, body])
        assert a.status_code == b.status_code == 200 and a.json() == b.json()
        assert len(a.json()["account"]["fills"]) == 1
        responses = list(pool.map(send, [order(a.json(), 3), order(a.json(), 4)]))
        assert sorted(r.status_code for r in responses) == [200, 409]
        assert (
            next(r.json()["code"] for r in responses if r.status_code == 409) == "VERSION_CONFLICT"
        )
    current = client.get(path).json()
    assert len(current["account"]["fills"]) == 2
    original = a.json()["executedFillId"]
    assert original == current["account"]["fills"][1]["id"]
    assert write(client, path + "/orders", body) == {**current, "executedFillId": original}
    with Session(engine) as db:
        old_id = db.get(Investment, state["account"]["id"]).account_id
    reset = command(current)
    cleared = write(client, path + "/reset", reset)
    assert write(client, path + "/reset", reset) == cleared
    assert cleared["account"]["version"] == 3 and not cleared["account"]["fills"]
    assert cleared["account"]["cashMills"] == 100_000_000
    assert write(client, path + "/orders", body) == {**cleared, "executedFillId": None}
    with Session(engine) as db:
        assert db.get(Investment, state["account"]["id"]).account_id != old_id


def test_sample_exhaustion(client):
    path, state = open_account(client)
    state = write(client, path + "/orders", order(state, 100, symbol=ETF))
    for n in range(5, 14):
        state = write(client, path + "/next", command(state))
        assert state["market"]["progress"]["read"] == n
    assert state["market"]["status"] == "ENDED"
    rejected(client, path + "/next", command(state), 409, "SAMPLE_ENDED")
    rejected(client, path + "/orders", order(state, 1), 409, "SAMPLE_ENDED")
    assert client.get(path).json() == state
    reset = write(client, path + "/reset", command(state))
    assert reset["market"]["progress"]["read"] == 4 and not reset["account"]["positions"]


def test_rollback_after_booking(client, monkeypatch):
    path, state = open_account(client)
    body = order(state, 10)
    book = trading.book

    def fault(db, *args):
        book(db, *args)
        db.flush()
        raise RuntimeError("injected")

    with monkeypatch.context() as mp:
        mp.setattr(trading, "book", fault)
        with pytest.raises(RuntimeError, match="injected"):
            client.post(path + "/orders", json=body)
    assert client.get(path).json() == state
    assert write(client, path + "/orders", body)["account"]["version"] == 1


def test_live_quote_lifecycle(client, engine, monkeypatch):
    # Replay two actual source batches against the live clock without internet access.
    _, frames = quotes.sample()
    writer = engine.execution_options(writer=True)
    clock = datetime.fromisoformat(frames[3].received_at)
    monkeypatch.setattr(quotes, "now", lambda: clock)
    assert client.get(LIVE + "/market").json()["market"]["status"] == "UNAVAILABLE"
    rejected(client, LIVE + "/accounts", {"commandId": str(uuid4())}, 409, "QUOTE_MISSING")
    with Session(writer) as db, db.begin():
        assert quotes.publish(db, frames[3].quotes, clock)
        assert not quotes.publish(db, frames[3].quotes, clock)
        with pytest.raises(ValueError):
            quotes.publish(db, frames[2].quotes, clock)
        with pytest.raises(ValueError):
            quotes.publish(db, frames[4].quotes, clock)
    path, state = open_account(client, LIVE)
    assert state["market"]["mode"] == "LIVE" and state["market"]["status"] == "OPEN"
    assert client.get(SAMPLE + "/accounts/" + state["account"]["id"]).status_code == 404
    buy = order(state, 10)
    state = write(client, path + "/orders", buy)
    old = order(state, 1)
    clock = datetime.fromisoformat(frames[4].received_at)
    with Session(writer) as db, db.begin():
        assert quotes.publish(db, frames[4].quotes, clock)
    rejected(client, path + "/orders", old, 409, "QUOTE_CHANGED")
    latest = client.get(path).json()
    assert latest["account"]["version"] == 1
    assert latest["account"]["unrealizedMills"] == -800
    assert write(client, path + "/orders", buy) == {
        **latest,
        "executedFillId": state["executedFillId"],
    }
    clock += timedelta(seconds=16)
    assert all(q["status"] == "STALE" for q in client.get(path).json()["market"]["quotes"])
    rejected(client, path + "/orders", order(latest, 1), 409, "QUOTE_STALE")
    clock = clock.replace(hour=12)
    assert client.get(path).json()["market"]["status"] == "CLOSED"
    rejected(client, path + "/orders", order(latest, 1), 409, "MARKET_CLOSED")
    assert client.get(path).json()["account"] == latest["account"]
