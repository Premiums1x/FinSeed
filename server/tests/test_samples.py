"""Export anonymized, deterministic snapshots only when explicitly requested."""

import json
import os
from pathlib import Path

from test_api import new, trade
from test_reports import BASE, items, order, showcase
from test_review_jobs import Stub

from app import review_jobs as jobs
from app.report_schema import Detail


def test_export(client, engine):
    samples = {
        "_note": "真实五分钟历史行情，模拟委托。标识已脱敏。READY 使用测试替身，FAILED 和缺行情为人工故障示例。",
        "sessions": {},
        "reports": {},
        "contexts": {},
        "states": {},
        "errors": {
            "missingMarket": {
                "status": 503,
                "body": {"code": "MARKET_DATA_UNAVAILABLE", "message": "行情数据尚未导入或不完整"},
            }
        },
    }
    p, _, sell, rid = showcase(client)
    ids = {p.split("/")[-1]: "sample-session", rid: "sample-report-1"}
    states = samples["states"]
    states["PENDING"] = client.get(BASE + rid).json()
    jobs.process(engine, rid)
    states["DEGRADED"] = client.get(BASE + rid).json()
    client.post(BASE + rid + "/retry")

    class Capture(Stub):
        def __call__(self, prompt):
            states["PROCESSING"] = client.get(BASE + rid).json()
            return super().__call__(prompt)

    jobs.process(engine, rid, Capture())
    states["READY"] = client.get(BASE + rid).json()
    states["FAILED"] = states["PENDING"] | {
        "status": "FAILED",
        "failureCode": "CALCULATION_FAILED",
        "retryable": True,
        "limitations": ["核算未通过，请检查行情和成交流水。"],
    }
    for state, r in states.items():
        assert Detail.model_validate(r).status == state
    q = new(client)
    for v, cmd in enumerate(
        [
            (11, "BUY", "600519"),
            (123, "BUY", "510300"),
            (7, "BUY", "600519"),
            (5, "SELL", "600519"),
            (123, "SELL", "510300"),
            (13, "SELL", "600519"),
        ]
    ):
        order(client, q, trade(v, *cmd))
    ids[q.split("/")[-1]] = "batch-session"
    for i, row in enumerate(items(client, q)):
        ids[row["id"]] = f"batch-report-{i + 1}"
        jobs.process(engine, row["id"])
    for path in (p, q):
        sid = path.split("/")[-1]
        listing = client.get(path + "/reports").json()
        samples["sessions"][sid] = listing
        for item in listing["items"]:
            key = item["id"]
            detail = client.get(BASE + key).json()
            samples["reports"][key] = detail
            assert detail["metrics"]
            for e in detail["evidence"]:
                fid = e["fill"]["id"]
                ids[fid] = ids[key] + "-" + e["id"]
                context = client.get(path + "/fills/" + fid + "/context")
                assert context.status_code == 200
                samples["contexts"][sid + "/" + fid] = context.json()
    for name, res in [
        ("denied", client.get(q + "/fills/" + sell["id"] + "/context")),
        ("retry", client.post(BASE + rid + "/retry")),
    ]:
        samples["errors"][name] = {"status": res.status_code, "body": res.json()}
    raw = json.dumps(samples, ensure_ascii=False, indent=2)
    for original, alias in ids.items():
        raw = raw.replace(original, alias)
    dest = Path(__file__).resolve().parents[2] / "docs" / "samples" / "reports.json"
    if os.getenv("FINSEED_EXPORT_SAMPLES") == "1":
        dest.parent.mkdir(exist_ok=True)
        dest.write_text(raw + "\n", encoding="utf8")
    assert json.loads(dest.read_text(encoding="utf8")) == json.loads(raw)
