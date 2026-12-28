from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event

import pytest
from sqlalchemy.orm import Session
from test_reports import BASE, items, short, showcase

from app import cycles
from app import review_jobs as jobs
from app.market import now
from app.models import ReviewJob


class Stub:
    model = "offline-test"

    def __call__(self, prompt):
        assert "观察" not in str(prompt) and "600519" not in str(prompt)
        return {"findings": prompt["choices"][:1]}


def expire(engine, rid):
    with Session(engine) as db, db.begin():
        db.get(ReviewJob, rid).due = now() - timedelta(seconds=1)


def test_fractional_deadlines(client, engine, monkeypatch):
    """The second half of a wall-clock second used to round to the next second on MySQL."""
    clock = now().replace(microsecond=800001)
    monkeypatch.setattr(cycles, "now", lambda: clock)
    monkeypatch.setattr(jobs, "now", lambda: clock)
    _, rid = short(client)
    with Session(engine) as db:
        assert db.get(ReviewJob, rid).due == clock
    assert jobs.process(engine, rid)
    assert client.post(BASE + rid + "/retry").json()["status"] == "PENDING"
    token = jobs.claim(engine, rid)[1]
    clock += timedelta(seconds=jobs.LEASE_SECONDS, microseconds=-1)
    assert jobs.claim(engine, rid) is None
    clock += timedelta(microseconds=1)
    assert not jobs.save(engine, rid, token, failure="EXPIRED")
    assert jobs.claim(engine, rid)[1] != token


def test_job_lease(client, engine):
    p, rid = short(client)
    url = BASE + rid
    with ThreadPoolExecutor(2) as pool:
        leases = list(pool.map(lambda _: jobs.claim(engine, rid), range(2)))
    assert leases.count(None) == 1
    old = next(x for x in leases if x)[1]
    assert client.get(url).json()["status"] == "PROCESSING"
    expire(engine, rid)
    assert not jobs.save(engine, rid, old, failure="STALE")
    assert jobs.process(engine, rid)
    assert not jobs.save(engine, rid, old, failure="STALE")
    assert client.get(url).json()["failureCode"] == "MODEL_DISABLED"
    for _ in range(2):
        assert client.post(url + "/retry").json()["status"] == "PENDING"
    assert jobs.process(engine, rid, Stub())
    detail = client.get(url).json()
    assert detail["status"] == "READY" and detail["content"]["findings"][0]["code"] == "CLOSED_LOSS"
    assert client.post(url + "/retry").status_code == 409
    assert client.get(p).json()["version"] == 2


@pytest.mark.parametrize(
    "choice",
    [
        {"code": "CLOSED_GAIN", "evidenceIds": ["E999"]},
        {"code": "OVER_TARGET", "evidenceIds": ["E1"]},
        {"code": "CLOSED_LOSS", "evidenceIds": ["E2"], "text": "bad"},
        {"code": "CLOSED_LOSS", "evidenceIds": ["E1"]},
    ],
)
def test_invalid_claim(client, engine, choice):
    _, rid = short(client)

    class Bad(Stub):
        def __call__(self, prompt):
            return {"findings": [choice]}

    jobs.process(engine, rid, Bad())
    r = client.get(BASE + rid).json()
    assert r["status"] == "DEGRADED" and r["metrics"] and not r["content"]
    assert r["failureCode"] == "INVALID_EXPLANATION"


def test_timeout_and_recovery(client, engine):
    p, _, _, rid = showcase(client)

    class Slow(Stub):
        def __call__(self, prompt):
            assert client.get(BASE + rid).json()["metrics"]["entryWeightBps"] == 7761
            assert client.get(p).json()["version"] == 12
            raise TimeoutError()

    for i in range(3):
        assert jobs.process(engine, rid, Slow())
        if i < 2:
            assert client.get(BASE + rid).json()["status"] == "PENDING"
            expire(engine, rid)
    assert client.get(BASE + rid).json()["failureCode"] == "PROVIDER_UNAVAILABLE"
    client.post(BASE + rid + "/retry")
    jobs.process(engine, rid, Stub())
    r = client.get(BASE + rid).json()
    assert r["content"]["findings"][0]["code"] == "OVER_TARGET"


def test_offline_retry_stays_numeric(client, engine, monkeypatch):
    p = new_legacy_closed(client, engine, monkeypatch)
    rid = items(client, p)[0]["id"]
    with monkeypatch.context() as mp:

        def fail(*args):
            raise ArithmeticError()

        mp.setattr(jobs.reports, "build", fail)
        for _ in range(3):
            expire(engine, rid)
            assert jobs.process(engine, rid, provider=lambda _: pytest.fail("must stay offline"))
    failed = client.get(BASE + rid).json()
    assert failed["status"] == "FAILED" and failed["retryable"] is True
    retried = client.post(BASE + rid + "/retry")
    assert retried.status_code == 200 and retried.json()["status"] == "PENDING"
    with Session(engine) as db:
        assert db.get(ReviewJob, rid).offline
    assert jobs.process(engine, rid, provider=lambda _: pytest.fail("must stay offline"))
    done = client.get(BASE + rid).json()
    assert done["status"] == "DEGRADED" and done["failureCode"] == "HISTORICAL"
    assert done["retryable"] is False and done["metrics"]


def new_legacy_closed(client, engine, monkeypatch):
    from test_api import new, step, trade
    from test_reports import order

    p = new(client)
    sid = p.split("/")[-1]
    with monkeypatch.context() as mp:
        mp.setattr(cycles, "record", lambda *args, **kwargs: None)
        order(client, p, trade(0, 10))
        client.post(p + "/advance", json=step(1, "NEXT_DAY"))
        order(client, p, trade(2, 10, "SELL"))
    assert cycles.run(engine, True, sid)["reports"] == 1
    return p


def test_failed_computation_and_retry(client, engine, monkeypatch):
    _, rid = short(client)
    with monkeypatch.context() as mp:

        def fail(*args):
            raise ArithmeticError()

        mp.setattr(jobs.reports, "build", fail)
        for _ in range(3):
            expire(engine, rid)
            assert jobs.process(engine, rid, Stub())
    r = client.get(BASE + rid).json()
    assert r["status"] == "FAILED" and not r["metrics"] and not r["content"]
    assert client.post(BASE + rid + "/retry").json()["id"] == rid
    assert jobs.process(engine, rid)
    assert client.get(BASE + rid).json()["metrics"]


def test_lease_limit(client, engine):
    _, rid = short(client)
    for _ in range(3):
        assert jobs.claim(engine, rid)[1]
        expire(engine, rid)
    assert jobs.claim(engine, rid)[1] is None
    assert client.get(BASE + rid).json()["failureCode"] == "LEASE_EXHAUSTED"


def test_slow_model_does_not_block_next_order_or_reclaim(client, engine):
    from test_api import trade

    p, rid = short(client)
    started, release = Event(), Event()

    class Waiting(Stub):
        def __call__(self, prompt):
            started.set()
            assert release.wait(timeout=20)
            return super().__call__(prompt)

    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(jobs.process, engine, rid, Waiting())
        try:
            assert started.wait(timeout=10)
            in_progress = client.get(BASE + rid).json()
            assert in_progress["status"] == "PROCESSING"
            assert in_progress["metrics"]["realizedMills"] == -2480
            assert client.post(BASE + rid + "/retry").json()["status"] == "PROCESSING"
            assert not jobs.process(engine, rid, retry_now=True)
            fill = client.post(p + "/orders", json=trade(2, 3)).json()
            assert fill["snapshot"]["version"] == 3
        finally:
            release.set()
        assert future.result(timeout=10)
    report = client.get(BASE + rid).json()
    assert report["status"] == "READY"
    assert report["cutoffVersion"] == 2
    assert report["metrics"] == in_progress["metrics"]
    assert report["evidence"] == in_progress["evidence"]
