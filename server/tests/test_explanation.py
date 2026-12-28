"""Verify the provider boundary offline. No credentials or network needed."""

import io
import json

import pytest
from test_reports import BASE, short, showcase

from app import explanation
from app import review_jobs as jobs


@pytest.mark.parametrize("deepseek", [False, True])
def test_provider_transport_and_privacy(client, engine, monkeypatch, deepseek):
    path, buy, sell, rid = showcase(client)
    sent = []

    class Connection:
        def __init__(self, host, port, timeout):
            expected = "api.deepseek.com" if deepseek else "model.invalid"
            assert (host, port, timeout) == (expected, None, 15)

        def request(self, method, endpoint, body, headers):
            assert method == "POST"
            assert endpoint == ("/chat/completions" if deepseek else "/v1/chat/completions")
            assert headers["Authorization"] == (
                "Bearer api-only" if deepseek else "Bearer test-only"
            )
            payload = json.loads(body)
            assert payload["response_format"] == {"type": "json_object"}
            assert payload["model"] == ("deepseek-flash" if deepseek else "offline-test")
            if deepseek:
                assert payload["thinking"] == {"type": "disabled"}
                assert payload["max_tokens"] == 512 and not payload["stream"]
                assert "JSON" in payload["messages"][0]["content"]
            else:
                assert "thinking" not in payload
            sent.append(json.loads(payload["messages"][1]["content"]))

        def getresponse(self):
            selection = {"findings": [sent[0]["choices"][0]]}
            data = {"choices": [{"message": {"content": json.dumps(selection)}}]}
            response = io.BytesIO(json.dumps(data).encode())
            response.status = 200
            return response

        def close(self):
            self.closed = True

    monkeypatch.setattr(explanation, "HTTPSConnection", Connection)
    monkeypatch.setenv("FINSEED_REVIEW_URL", "https://model.invalid/v1/chat/completions")
    monkeypatch.setenv("FINSEED_REVIEW_MODEL", "offline-test")
    monkeypatch.delenv("FINSEED_REVIEW_KEY", raising=False)
    assert explanation.configured() is None
    monkeypatch.setenv("FINSEED_REVIEW_KEY", "test-only")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "api-only")
    monkeypatch.delenv("DEEPSEEK_MODEL", raising=False)
    monkeypatch.setattr(jobs, "connect", lambda: engine)
    jobs.main(["--report", rid, "--deepseek" if deepseek else "--model"])
    (prompt,) = sent
    assert set(prompt) == {"asset", "phase", "metrics", "choices"}
    assert prompt["asset"] == "A" and prompt["phase"] == "after_close"
    assert prompt["metrics"]["deviationBps"] == 4761
    for private in (
        buy["id"],
        sell["id"],
        path.split("/")[-1],
        rid,
        "600519",
        buy["plan"]["reason"],
    ):
        assert private not in str(prompt)
    result = client.get(BASE + rid).json()
    assert result["status"] == "READY"
    assert result["content"]["model"] == ("deepseek-flash" if deepseek else "offline-test")
    (finding,) = result["content"]["findings"]
    assert finding["evidenceIds"] == [result["evidence"][0]["id"]]
    assert finding["code"] == "OVER_TARGET" and finding["text"]


def test_deepseek_config_before_claim(monkeypatch):
    monkeypatch.setattr(jobs, "connect", lambda: pytest.fail("must not claim"))
    monkeypatch.setenv("DEEPSEEK_API_KEY", "  ")
    with pytest.raises(SystemExit, match="2"):
        jobs.main(["--deepseek"])
    monkeypatch.setenv("DEEPSEEK_API_KEY", "local-test-key")
    monkeypatch.setenv("DEEPSEEK_MODEL", "deepseek-v4-pro")
    assert explanation.deepseek().model == "deepseek-v4-pro"
    assert "local-test-key" not in repr(explanation.deepseek())
    for flag in (["--ollama", "local:1b"], ["--model"]):
        with pytest.raises(SystemExit, match="2"):
            jobs.main(["--deepseek", *flag])


@pytest.mark.parametrize(
    "status,finish,body,code",
    [
        (401, None, "", "PROVIDER_AUTH"),
        (402, None, "", "PROVIDER_BALANCE"),
        (200, "stop", "   ", "INVALID_EXPLANATION"),
        (
            200,
            "length",
            '{"findings":[{"code":"CLOSED_LOSS","evidenceIds":["E2"]}]}',
            "INVALID_EXPLANATION",
        ),
    ],
)
def test_deepseek_degrades_without_rebilling(
    client, engine, monkeypatch, status, finish, body, code
):
    _, rid = short(client)

    class Connection:
        def __init__(self, *args, **kwargs):
            pass

        def request(self, *args):
            pass

        def getresponse(self):
            choice = {"finish_reason": finish, "message": {"content": body}}
            response = io.BytesIO(json.dumps({"choices": [choice]}).encode())
            response.status = status
            return response

        def close(self):
            pass

    monkeypatch.setenv("DEEPSEEK_API_KEY", "test-only")
    monkeypatch.setattr(explanation, "HTTPSConnection", Connection)
    assert jobs.process(engine, rid, explanation.deepseek())
    report = client.get(BASE + rid).json()
    assert report["status"] == "DEGRADED" and report["failureCode"] == code
    assert report["metrics"]["realizedMills"] == -2480 and report["content"] is None
    assert not jobs.process(engine, rid, explanation.deepseek())


@pytest.mark.parametrize("status,error", [(401, ValueError), (429, OSError), (503, OSError)])
def test_provider_errors(monkeypatch, status, error):
    class Connection:
        def __init__(self, *args, **kwargs):
            self.status = status

        def request(self, *args):
            pass

        def getresponse(self):
            return self

        def close(self):
            pass

    monkeypatch.setattr(explanation, "HTTPSConnection", Connection)
    with pytest.raises(error):
        explanation.ChatProvider("https://model.invalid/path", "test", "offline-test")(
            {"choices": [{"code": "CLOSED_GAIN", "evidenceIds": ["E2"]}]}
        )


def test_render_frozen_facts_including_fractional_mills():
    packet = {
        "metrics": {"entryWeightBps": 2973, "realizedMills": -1241},
        "plan": {"targetWeightBps": 3000},
        "evidence": [{"id": "E2", "fill": {"symbol": "510300"}, "remainingQuantity": 37}],
    }

    def render(code):
        choice = explanation.Choice.model_validate({"code": code, "evidenceIds": ["E2"]})
        return explanation.render(packet, choice)[0]

    assert "低于计划 0.27 个百分点" in render("UNDER_TARGET")
    assert "1.241 元" in render("CLOSED_LOSS")
    assert "37 份" in render("PARTIAL_EXIT")
