"""Local inference for the review worker. No model downloads or API keys."""

import json
import logging
import re
from dataclasses import dataclass
from http.client import HTTPConnection
from time import monotonic

from .explanation import messages

log = logging.getLogger(__name__)


def schema(choices):
    """Constrain generation, then independently check the exact pairs in explain()."""
    codes = [c["code"] for c in choices]
    refs = sorted({ref for c in choices for ref in c["evidenceIds"]})
    return {
        "type": "object",
        "properties": {
            "findings": {
                "type": "array",
                "minItems": 1,
                "maxItems": min(3, len(codes)),
                "items": {
                    "type": "object",
                    "properties": {
                        "code": {"type": "string", "enum": codes},
                        "evidenceIds": {
                            "type": "array",
                            "minItems": 1,
                            "maxItems": max(len(c["evidenceIds"]) for c in choices),
                            "items": {"type": "string", "enum": refs},
                        },
                    },
                    "required": ["code", "evidenceIds"],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["findings"],
        "additionalProperties": False,
    }


@dataclass(frozen=True)
class OllamaProvider:
    model: str
    port: int = 11434

    def __post_init__(self):
        if (
            not 1 <= self.port <= 65535
            or not re.fullmatch(r"[\w./-]+:[\w.-]+", self.model, re.ASCII)
            or "cloud" in self.model.lower()
            or ".." in self.model
        ):
            raise ValueError("expected a local Ollama model:tag and loopback port")

    def _post(self, path, payload, timeout):
        # Fixed loopback endpoint. HTTPConnection does not follow redirects or env proxies.
        conn = HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        try:
            conn.request(
                "POST", path, json.dumps(payload).encode(), {"Content-Type": "application/json"}
            )
            response = conn.getresponse()
            if response.status != 200:
                raise OSError(f"local model HTTP {response.status}")
            limit = 262144 if path == "/api/show" else 65536
            body = response.read(limit + 1)
            if len(body) > limit:
                raise ValueError("local response too large")
            data = json.loads(body)
            if not isinstance(data, dict):
                raise TypeError("expected an object")
            return data
        finally:
            conn.close()

    def __call__(self, prompt):
        info = self._post("/api/show", {"model": self.model}, timeout=5)
        if info.get("remote_model") or info.get("remote_host") or not info.get("model_info"):
            raise ValueError("local weights required")
        payload = {
            "model": self.model,
            "stream": False,
            "keep_alive": "1m",
            "options": {"temperature": 0, "num_ctx": 2048, "num_predict": 256, "num_thread": 4},
            "format": schema(prompt["choices"]),
            "messages": messages(prompt),
        }
        if "thinking" in info.get("capabilities", []):
            payload["think"] = False
        started = monotonic()
        result = self._post("/api/chat", payload, timeout=60)
        counts = [result.get(k) for k in ("prompt_eval_count", "eval_count")]
        log.info(
            "Ollama model=%s elapsed_ms=%d prompt_tokens=%s generated_tokens=%s",
            self.model,
            round(1000 * (monotonic() - started)),
            *(v if isinstance(v, int) else None for v in counts),
        )
        if (
            result.get("model") != self.model
            or result.get("done") is not True
            or result.get("done_reason") != "stop"
        ):
            raise ValueError("unexpected model or incomplete output")
        return json.loads(result["message"]["content"])
