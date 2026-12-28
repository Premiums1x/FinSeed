"""Local HTTP adapter, atomic one-off retries and optional real inference."""

import io
import json
import os

import pytest
from sqlalchemy.orm import Session
from test_reports import BASE, short, showcase

from app import ollama, review_jobs
from app.market import ApiError
from app.models import Replay, ReviewJob, User


class FakeLocal:
    def __init__(self):
        self.calls = []
        self.remote = False
        self.done = True

    def request(self, method, path, body, headers):
        assert method == "POST"
        assert headers == {"Content-Type": "application/json"}
        self.calls.append((path, json.loads(body)))

    def getresponse(self):
        path, body = self.calls[-1]
        if path == "/api/show":
            data = {"model_info": {"general.architecture": "local"}}
            if self.remote:
                data["remote_host"] = "https://remote.invalid"
        else:
            assert path == "/api/chat"
            prompt = json.loads(body["messages"][1]["content"])
            response = {"findings": prompt["choices"]}
            data = {
                "done": self.done,
                "model": body["model"],
                "done_reason": "stop",
                "message": {"content": json.dumps(response)},
            }
        stream = io.BytesIO(json.dumps(data).encode())
        stream.status = 200
        return stream

    def close(self):
        pass


@pytest.fixture
def local(monkeypatch):
    fake = FakeLocal()

    def connection(host, port, timeout):
        assert (host, port) == ("127.0.0.1", 11438)
        assert 0 < timeout < review_jobs.LEASE_SECONDS
        return fake

    monkeypatch.setattr(ollama, "HTTPConnection", connection)
    return fake


def test_real_adapter_with_local_double(client, engine, local, monkeypatch):
    p, buy, _, rid = showcase(client)
    assert review_jobs.process(engine, rid)
    url = BASE + rid
    before = client.get(url).json()
    assert before["failureCode"] == "MODEL_DISABLED"
    monkeypatch.setattr(review_jobs, "connect", lambda: engine)
    review_jobs.main(["--report", rid, "--retry", "--ollama", "local:4b", "--ollama-port", "11438"])
    after = client.get(url).json()
    assert after["status"] == "READY"
    for key in ("metrics", "evidence", "cutoffVersion", "id", "plan"):
        assert after[key] == before[key]
    first, second = after["content"]["findings"]
    assert first["evidenceIds"] == ["E1"]
    assert all(n in first["text"] for n in ["30.00%", "77.61%", "47.61"])
    assert "330.60" in second["text"]
    assert not review_jobs.process(engine, rid)
    assert [path for path, _ in local.calls] == ["/api/show", "/api/chat"]
    payload = local.calls[1][1]
    assert not payload["stream"] and "format" in payload
    for value in (buy["plan"]["reason"], "600519", p.split("/")[-1], buy["id"], rid):
        assert value not in json.dumps(payload, ensure_ascii=False)
    with pytest.raises(ApiError) as exc:
        review_jobs.process(engine, rid, retry_now=True)
    assert exc.value.status == 409


def test_no_cloud_fallback(client, engine, local):
    _, rid = short(client)
    local.remote = True
    provider = ollama.OllamaProvider("alias:latest", 11438)
    assert review_jobs.process(engine, rid, provider)
    assert [path for path, _ in local.calls] == ["/api/show"]
    assert client.get(BASE + rid).json()["status"] == "DEGRADED"
    local.remote = False
    local.done = False
    assert review_jobs.process(engine, rid, provider, retry_now=True)
    r = client.get(BASE + rid).json()
    assert r["status"] == "DEGRADED" and r["content"] is None and r["metrics"]


@pytest.mark.parametrize(
    "args",
    [
        ["--retry"],
        ["--report", ""],
        ["--report", "X", "--retry", "--watch"],
        ["--model", "--ollama", "local:1b"],
        ["--ollama-port", "11434"],
        ["--ollama", "large:cloud"],
        ["--ollama", "local:4b", "--ollama-port", "65536"],
        ["--ollama", "https://example.invalid/x:1b"],
    ],
)
def test_cli_rejects_before_claim(args):
    with pytest.raises(SystemExit) as exc:
        review_jobs.main(args)
    assert exc.value.code == 2


def test_foreign_job_is_not_claimed(client, engine):
    p, rid = short(client)
    with Session(engine) as db, db.begin():
        db.add(User(id="other-job-owner"))
        db.flush()
        db.get(Replay, p.split("/")[-1]).user_id = "other-job-owner"
    assert not review_jobs.process(engine, rid)
    with pytest.raises(ApiError) as exc:
        review_jobs.process(engine, rid, retry_now=True)
    assert exc.value.status == 404
    with Session(engine) as db:
        assert db.get(ReviewJob, rid).attempts == 0


@pytest.mark.skipif(
    not os.getenv("FINSEED_TEST_OLLAMA"), reason="requires an installed local model"
)
def test_installed_model(client, engine):
    _, _, _, rid = showcase(client)
    assert review_jobs.process(engine, rid)
    before = client.get(BASE + rid).json()
    provider = ollama.OllamaProvider(
        os.environ["FINSEED_TEST_OLLAMA"], int(os.getenv("FINSEED_TEST_OLLAMA_PORT", "11434"))
    )
    assert review_jobs.process(engine, rid, provider, retry_now=True)
    report = client.get(BASE + rid).json()
    assert report["status"] == "READY", report["failureCode"]
    assert report["metrics"] == before["metrics"] and report["evidence"] == before["evidence"]
    assert report["content"]["model"] == provider.model
    refs = {e["id"] for e in report["evidence"]}
    for item in report["content"]["findings"]:
        assert item["evidenceIds"] and set(item["evidenceIds"]) <= refs
        print(item["code"], item["evidenceIds"], item["text"])
