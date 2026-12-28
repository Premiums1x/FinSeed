import hashlib
import json

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_api import new, trade

from app.market import OWNER
from app.models import Command, InvestmentPlan, Order, Replay


def test_decision_and_legacy(client, engine):
    p = new(client)
    before = client.get(p).json()
    cmd = trade(0, 10) | {"plan": {"reason": "  测试  ", "targetWeightBps": 3000, "holdingBars": 4}}
    receipt = client.post(p + "/orders", json=cmd).json()
    assert receipt["fill"]["plan"] == {
        "reason": "测试",
        "targetWeightBps": 3000,
        "holdingBars": 4,
        "decisionVersion": 0,
        "decisionSeq": 65,
        "decisionAt": before["currentAt"],
        "decisionCloseMills": before["quotes"][0]["bars"][-1]["closeMills"],
    }
    assert client.post(p + "/orders", json=cmd).json() == receipt
    changed = cmd | {"plan": {"targetWeightBps": 0}}
    assert client.post(p + "/orders", json=changed).status_code == 409
    legacy = trade(1, 1)
    response = client.post(p + "/orders", json=legacy).json()
    assert response["fill"]["plan"] is None
    assert client.post(p + "/orders", json=legacy | {"plan": {"reason": "  "}}).json() == response
    assert client.get(p + "/fills").json()["items"] == [response["fill"], receipt["fill"]]
    with Session(engine) as db:
        key = hashlib.sha256(legacy["commandId"].encode()).hexdigest()
        raw = {
            "command_id": legacy["commandId"],
            "expected_version": 1,
            "quantity": 1,
            "symbol": "600519",
            "side": "BUY",
        }
        payload = json.dumps([before["id"], "orders", raw], sort_keys=True)
        assert (
            db.get(Command, (OWNER, key)).fingerprint
            == hashlib.sha256(payload.encode()).hexdigest()
        )


@pytest.mark.parametrize(
    "plan",
    [
        {"reason": "x" * 61},
        {"holdingBars": 0},
        {"holdingBars": 5041},
        {"targetWeightBps": True},
        {"targetWeightBps": 10001},
        {"targetWeightBps": -1},
        {"decisionVersion": 1},
    ],
)
def test_invalid_plan(client, plan):
    p = new(client)
    assert client.post(p + "/orders", json=trade(0, 1) | {"plan": plan}).status_code == 422
    assert client.get(p).json()["version"] == 0


def test_rejected_plans(client, engine):
    p = new(client)
    plan = {"plan": {"targetWeightBps": 0}}
    for cmd in [trade(0, 1, "SELL"), trade(0, 78)]:
        assert client.post(p + "/orders", json=cmd | plan).status_code == 422
    assert (
        client.post(p + "/orders", json=trade(0, 20772, symbol="510300") | plan).json()["fill"]
        is None
    )
    with Session(engine) as db:
        aid = db.get(Replay, p.split("/")[-1]).account_id
        order = db.scalars(select(Order).where(Order.account_id == aid)).one()
        assert order.status == "REJECTED"
        assert db.get(InvestmentPlan, order.id).target_weight_bps == 0
