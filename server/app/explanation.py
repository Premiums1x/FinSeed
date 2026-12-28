"""A model can prioritize supported observations. It cannot write facts or see raw trades."""

import json
import os
from dataclasses import dataclass
from decimal import Decimal
from http.client import HTTPSConnection
from urllib.parse import urlsplit

from pydantic import Field

from .market import SYMBOLS
from .schemas import Schema

VERSION = "replay-observations-v1"
DEEPSEEK_URL = "https://api.deepseek.com/chat/completions"


class ProviderRejected(ValueError):
    """Non-transient access failures. Do not persist provider messages or credentials."""

    def __init__(self, status):
        self.code = "PROVIDER_BALANCE" if status == 402 else "PROVIDER_AUTH"
        super().__init__(self.code)


class Choice(Schema):
    code: str
    evidence_ids: list[str]


class Selection(Schema):
    findings: list[Choice] = Field(min_length=1, max_length=3)


def candidates(packet):
    metrics, evidence = packet["metrics"], packet["evidence"]
    supported = {}
    delta = metrics["deviationBps"]
    if delta and packet["plan"] and packet["plan"]["targetWeightBps"] is not None:
        supported["OVER_TARGET" if delta > 0 else "UNDER_TARGET"] = [evidence[0]["id"]]
    pnl = metrics["realizedMills"]
    if pnl:
        supported["CLOSED_GAIN" if pnl > 0 else "CLOSED_LOSS"] = [
            e["id"] for e in evidence if e["fill"]["side"] == "SELL"
        ]
    partial = [e["id"] for e in evidence if e["fill"]["side"] == "SELL" and e["remainingQuantity"]]
    if partial:
        supported["PARTIAL_EXIT"] = partial
    return supported


def render(packet, choice):
    """Use only the frozen ledger and metrics, never numbers or prose from the model."""
    metrics = packet["metrics"]
    if choice.code in ("OVER_TARGET", "UNDER_TARGET"):
        target = Decimal(packet["plan"]["targetWeightBps"]) / 100
        actual = Decimal(metrics["entryWeightBps"]) / 100
        delta = abs(actual - target)
        direction = "高出" if actual > target else "低于"
        text = (
            f"计划仓位 {target:.2f}%，建仓当根收盘仓位 {actual:.2f}%，"
            f"{direction}计划 {delta:.2f} 个百分点。可核对首次买入数量与计划预算。"
        )
        return text, "仓位偏差"
    if choice.code == "PARTIAL_EXIT":
        first = next(e for e in packet["evidence"] if e["id"] == choice.evidence_ids[0])
        unit = SYMBOLS[first["fill"]["symbol"]][1]
        text = (
            f"本轮有 {len(choice.evidence_ids)} 次减仓。首次减仓后仍持有 "
            f"{first['remainingQuantity']} {unit}，后续波动会影响剩余持仓。"
        )
        return text, "分批交易"
    pnl = metrics["realizedMills"]
    amount = Decimal(abs(pnl)) / 1000
    money = format(amount, ".3f" if pnl % 10 else ".2f")
    if choice.code == "CLOSED_GAIN":
        return f"本轮清仓时累计盈利 {money} 元。可对照持有期间的最低收盘浮盈亏。", "持有风险"
    if choice.code == "CLOSED_LOSS":
        return f"本轮清仓时累计亏损 {money} 元。可逐笔检查卖出时结转的成本。", "成本核算"
    raise ValueError("unsupported observation")


def explain(packet, provider):
    supported = candidates(packet)
    if not supported:
        raise ValueError("no supported observations")
    prompt = {
        "asset": "A",
        "phase": "after_close",
        "metrics": {
            k: packet["metrics"][k]
            for k in ("holdingBars", "deviationBps", "returnBps", "lowUnrealizedMills")
        },
        "choices": [{"code": code, "evidenceIds": list(ids)} for code, ids in supported.items()],
    }
    selection = Selection.model_validate(provider(prompt))
    findings = []
    for choice in selection.findings:
        if supported.pop(choice.code, None) != choice.evidence_ids:
            raise ValueError("unsupported, repeated or misattributed claim")
        text, topic = render(packet, choice)
        findings.append({**choice.model_dump(by_alias=True), "text": text, "topic": topic})
    return {"model": provider.model, "promptVersion": VERSION, "findings": findings}


def messages(prompt):
    example = json.dumps({"findings": prompt["choices"][:1]})
    return [
        {
            "role": "system",
            "content": "仅从 choices 中选出最值得复习的 1 到 3 项，优先计划偏差或分批风险。"
            f"按重要性排序，原样复制 code 和 evidenceIds。只输出 JSON，禁止增加字段。格式示例 {example}",
        },
        {"role": "user", "content": json.dumps(prompt)},
    ]


@dataclass(frozen=True, repr=False)
class ChatProvider:
    endpoint: str
    key: str
    model: str

    def __call__(self, prompt):
        url = urlsplit(self.endpoint)
        if url.scheme != "https" or not url.hostname or url.username or url.query or url.fragment:
            raise ValueError("expected HTTPS chat completions endpoint")
        payload = {
            "model": self.model,
            "response_format": {"type": "json_object"},
            "messages": messages(prompt),
        }
        if self.endpoint == DEEPSEEK_URL:
            payload.update(thinking={"type": "disabled"}, max_tokens=512, stream=False)
        conn = HTTPSConnection(url.hostname, url.port, timeout=15)
        try:
            conn.request(
                "POST",
                url.path,
                json.dumps(payload).encode(),
                {"Content-Type": "application/json", "Authorization": "Bearer " + self.key},
            )
            response = conn.getresponse()
            if response.status == 429 or response.status >= 500:
                raise OSError("temporary provider failure")
            if response.status in (401, 402, 403):
                raise ProviderRejected(response.status)
            if response.status != 200:
                raise ValueError("provider rejected request")
            raw = response.read(65537)
            if len(raw) > 65536:
                raise ValueError("response too large")
            choice = json.loads(raw)["choices"][0]
            if not isinstance(choice, dict) or choice.get("finish_reason", "stop") != "stop":
                raise ValueError("incomplete provider response")
            content = choice["message"]["content"]
            if not isinstance(content, str) or not content.strip():
                raise ValueError("empty provider response")
            return json.loads(content)
        finally:
            conn.close()


def configured():
    settings = [os.getenv("FINSEED_REVIEW_" + k) for k in ("URL", "KEY", "MODEL")]
    return ChatProvider(*settings) if all(settings) else None


def deepseek():
    # Never forward the DeepSeek key to a separately configured compatible endpoint.
    key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    model = os.getenv("DEEPSEEK_MODEL", "").strip() or "deepseek-flash"
    if not key or not key.isascii() or not key.isprintable() or " " in key:
        raise ValueError("set DEEPSEEK_API_KEY in the server environment")
    return ChatProvider(DEEPSEEK_URL, key, model)
