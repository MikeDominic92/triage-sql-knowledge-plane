"""Provider neutral LLM adapter.

`mock` (default) is deterministic and needs zero keys: it returns the
evidence assembled draft unchanged. `http` and `ollama` modes call any
OpenAI compatible `/chat/completions` endpoint configured only through
environment variables. Every live draft is still re-verified by the citation
verifier, and any failure falls back to the deterministic mock draft.
"""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass

from ..config import Settings

SYSTEM_PROMPT = (
    "You polish customer support drafts. Keep every numbered evidence line and its bracketed "
    "citation tag exactly as given. Do not add facts, links, promises, or new numbered lines. "
    "Only improve greeting and closing tone. Return the full draft text only."
)


@dataclass
class DraftResult:
    text: str
    mode: str
    fallback: bool = False
    error: str | None = None


class LLMAdapter:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.mode = settings.llm_mode if settings.llm_mode in {"mock", "http", "ollama"} else "mock"

    def _endpoint(self) -> str | None:
        if self.mode == "http" and self.settings.llm_api_base_url:
            return self.settings.llm_api_base_url.rstrip("/") + "/chat/completions"
        if self.mode == "ollama" and self.settings.ollama_base_url:
            return self.settings.ollama_base_url.rstrip("/") + "/v1/chat/completions"
        return None

    def polish(self, draft: str) -> DraftResult:
        if self.mode == "mock":
            return DraftResult(text=draft, mode="mock")
        url = self._endpoint()
        if not url:
            return DraftResult(text=draft, mode="mock", fallback=True, error="no endpoint configured")
        body = json.dumps(
            {
                "model": self.settings.llm_model,
                "temperature": 0,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": draft},
                ],
            }
        ).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self.settings.llm_api_key:
            headers["Authorization"] = f"Bearer {self.settings.llm_api_key}"
        request = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=15) as response:  # noqa: S310 - operator configured URL
                data = json.loads(response.read().decode("utf-8"))
            text = data["choices"][0]["message"]["content"].strip()
            if not text:
                raise ValueError("empty completion")
            return DraftResult(text=text, mode=self.mode)
        except (urllib.error.URLError, TimeoutError, KeyError, IndexError, ValueError, json.JSONDecodeError) as exc:
            return DraftResult(text=draft, mode="mock", fallback=True, error=type(exc).__name__)
