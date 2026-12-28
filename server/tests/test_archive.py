from sqlalchemy.orm import Session
from test_api import new
from test_reports import items, order, showcase

from app import review_jobs as jobs
from app.models import Replay, User


def finish(client, engine, path, rid):
    jobs.process(engine, rid)
    return client.get("/api/v1/reports/" + rid).json()


def test_archive_lists_across_sessions(client, engine):
    first, _, _, rid = showcase(client)
    finish(client, engine, first, rid)
    second = new(client)
    order(client, second, {"commandId": "archive-buy", "expectedVersion": 0, "symbol": "510300", "side": "BUY", "quantity": 100})
    order(client, second, {"commandId": "archive-sell", "expectedVersion": 1, "symbol": "510300", "side": "SELL", "quantity": 100})
    other = items(client, second)[0]["id"]
    finish(client, engine, second, other)

    listed = client.get("/api/v1/reports?limit=50").json()["items"]
    ids = {row["id"] for row in listed}
    assert {rid, other} <= ids
    page = client.get("/api/v1/reports?limit=1").json()
    assert len(page["items"]) == 1 and page["nextCursor"]
    nxt = client.get("/api/v1/reports?limit=1&cursor=" + page["nextCursor"]).json()
    assert nxt["items"][0]["id"] != page["items"][0]["id"]
    scoped = client.get("/api/v1/reports?sessionId=" + first.split("/")[-1]).json()["items"]
    assert [row["id"] for row in scoped] == [rid]

    only_etf = client.get("/api/v1/reports?symbol=510300&limit=50").json()["items"]
    assert other in {row["id"] for row in only_etf}
    assert {row["symbol"] for row in only_etf} == {"510300"}
    only_stock = client.get("/api/v1/reports?symbol=600519&limit=50").json()["items"]
    assert rid in {row["id"] for row in only_stock}
    assert {row["symbol"] for row in only_stock} == {"600519"}

    sessions = client.get("/api/v1/replay/sessions?limit=50").json()["items"]
    assert {row["id"] for row in sessions} >= {first.split("/")[-1], second.split("/")[-1]}
    me = client.get("/api/v1/me").json()
    assert me["kind"] == "LOCAL_DEMO" and me["sessionCount"] >= 2 and me["reportCount"] >= 2
    assert me["latestReport"]["id"] in {rid, other}


def test_archive_hides_other_users(client, engine):
    path, *_rest, rid = showcase(client)
    finish(client, engine, path, rid)
    with Session(engine) as db, db.begin():
        db.add(User(id="archive-other"))
        db.flush()
        db.get(Replay, path.split("/")[-1]).user_id = "archive-other"
    assert client.get("/api/v1/reports/" + rid).status_code == 404
    assert rid not in {row["id"] for row in client.get("/api/v1/reports").json()["items"]}
    assert path.split("/")[-1] not in {row["id"] for row in client.get("/api/v1/replay/sessions").json()["items"]}
    assert client.get("/api/v1/reports?cursor=" + rid).status_code == 404
    assert client.get("/api/v1/reports?sessionId=" + path.split("/")[-1]).status_code == 404


def test_archive_rejects_bad_filters(client):
    assert client.get("/api/v1/reports?limit=0").json()["code"] == "INVALID_INPUT"
    assert client.get("/api/v1/reports?symbol=000001").json()["code"] == "UNKNOWN_SYMBOL"
    assert client.get("/api/v1/reports?status=UNKNOWN").json()["code"] == "INVALID_INPUT"
