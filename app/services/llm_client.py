"""The one model client behind unread summaries and Translate.

Three providers: an Ollama server, any OpenAI-compatible chat completions API,
and the Anthropic Messages API. Callers get a config with ``llm_config`` (None
while the feature is off or unfinished) and send one system + user turn with
``llm_chat``. ``llm_settings_update`` decides what a settings change stores.

The API key only ever goes to the origin it was saved for: a new provider or a
base URL on another origin drops it, and redirects are never followed. Nothing
an API answers is put in an error, because it can echo the key or the text.
"""

from __future__ import annotations

import asyncio
import json
import re
from dataclasses import dataclass, field
from typing import Any, Literal
from urllib.parse import urlparse

import httpx

from app.models import AppSettings, LlmProvider

DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434"
DEFAULT_ANTHROPIC_BASE_URL = "https://api.anthropic.com"
ANTHROPIC_VERSION = "2026-10-21"

LLM_TIMEOUT_SECONDS = 60.0
# Covers the model's reasoning too, which counts as output on both hosted APIs.
MAX_OUTPUT_TOKENS = 4096
MAX_REPLY_CHARS = 16_000
MAX_RESPONSE_BYTES = 1024 * 1024
MAX_API_KEY_CHARS = 1024

LlmErrorCode = Literal[
    "bad_key",
    "not_found",
    "quota",
    "rate_limit",
    "timeout",
    "refused",
    "empty",
    "too_long",
    "unreachable",
    "server_error",
    "rejected",
]

# English text per code, for API clients. The frontend translates the code.
LLM_ERROR_TEXT: dict[LlmErrorCode, str] = {
    "bad_key": "The model provider refused the API key",
    "not_found": "The model provider does not know this model or address",
    "quota": "The model provider account has no credit left or reached its spend limit",
    "rate_limit": "The model provider is limiting requests, try again later",
    "timeout": "The model provider did not answer in time",
    "refused": "The model declined to answer",
    "empty": "The model gave an empty answer",
    "too_long": "The model's answer was too long and was cut off",
    "unreachable": "Could not reach the model provider",
    "server_error": "The model provider has a problem, try again later",
    "rejected": "The model provider did not accept the request",
}


class LlmConfigError(ValueError):
    """A model provider setting is unusable. The text is safe to show."""


class LlmError(RuntimeError):
    """A model call failed. Holds a code and the HTTP status, never API text."""

    def __init__(self, code: LlmErrorCode, status: int | None = None) -> None:
        super().__init__(f"{code} (HTTP {status})" if status else code)
        self.code: LlmErrorCode = code
        self.status = status


@dataclass(frozen=True)
class LlmConfig:
    provider: LlmProvider
    base_url: str
    model: str
    api_key: str = field(default="", repr=False)


# --- Settings -------------------------------------------------------------


def normalize_ollama_base_url(url: str | None) -> str:
    """Validate and normalize an Ollama base URL.

    The server POSTs to whatever this resolves to, so the scheme and host are
    checked here rather than trusting an operator-supplied string blindly.
    """
    cleaned = (url or "").strip().rstrip("/")
    if not cleaned:
        return DEFAULT_OLLAMA_BASE_URL
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise LlmConfigError("Ollama URL must start with http:// or https://")
    if not parsed.hostname:
        raise LlmConfigError("Ollama URL must include a host")
    return cleaned


def normalize_llm_base_url(url: str | None, provider: LlmProvider) -> str:
    """Validate the base URL of a hosted-style API; empty gives the default.

    Parsed with ``httpx.URL``, the parser that also sends the request, so the
    checked host is the host the key goes to.
    """
    cleaned = (url or "").strip().rstrip("/")
    if not cleaned:
        return DEFAULT_ANTHROPIC_BASE_URL if provider == "anthropic" else ""
    if re.search(r"[\s\\]", cleaned):
        raise LlmConfigError("The API address must not contain spaces or backslashes")
    try:
        parsed = httpx.URL(cleaned)
    except httpx.InvalidURL as exc:
        raise LlmConfigError("The API address is not a valid URL") from exc
    if parsed.scheme not in ("http", "https"):
        raise LlmConfigError("The API address must start with http:// or https://")
    if not parsed.host:
        raise LlmConfigError("The API address must include a host")
    if parsed.port is not None and not 0 < parsed.port < 65536:
        raise LlmConfigError("The API address has an invalid port")
    if parsed.userinfo:
        raise LlmConfigError("Put the key in the API key field, not in the API address")
    if parsed.query or parsed.fragment or "?" in cleaned or "#" in cleaned:
        raise LlmConfigError("The API address must not contain ? or #")
    # People paste the full endpoint; the client adds this part itself.
    endpoints = ("/v1/messages", "/v1") if provider == "anthropic" else ("/chat/completions",)
    for endpoint in endpoints:
        if cleaned.endswith(endpoint):
            return cleaned.removesuffix(endpoint).rstrip("/")
    return cleaned


def _origin(url: str) -> tuple[str, str, int | None] | None:
    if not url:
        return None
    parsed = httpx.URL(url)
    return parsed.scheme, parsed.host, parsed.port


def _clean_api_key(key: str) -> str:
    cleaned = key.strip()
    # Anything else cannot go in a header, and the HTTP library would quote the
    # whole value in its error.
    if len(cleaned) > MAX_API_KEY_CHARS or not re.fullmatch(r"[\x21-\x7e]*", cleaned):
        raise LlmConfigError("The API key contains characters that cannot be sent")
    return cleaned


def llm_settings_update(
    current: AppSettings,
    *,
    provider: LlmProvider | None = None,
    base_url: str | None = None,
    model: str | None = None,
    api_key: str | None = None,
    enabled: bool | None = None,
) -> dict[str, Any]:
    """The settings to store for a change to the provider fields.

    A new provider starts clean and switched off, unless the same change also
    switches it on. A base URL on another origin drops the stored key. An empty
    ``api_key`` removes the key; None keeps it.

    Provider, address and key are always returned together, so two changes that
    arrive at once can never leave the key of one next to the address of the
    other.
    """
    new_provider = provider or current.llm_provider
    result: dict[str, Any] = {}
    if new_provider == current.llm_provider:
        url, key = current.llm_base_url, current.llm_api_key
    else:
        url, key = normalize_llm_base_url("", new_provider), ""
        result["llm_model"] = ""
        result["ollama_enabled"] = enabled is True
    if base_url is not None:
        new_url = normalize_llm_base_url(base_url, new_provider)
        if _origin(new_url) != _origin(url):
            key = ""
        url = new_url
    if api_key is not None:
        key = _clean_api_key(api_key)
        if key and (new_provider == "ollama" or not url):
            raise LlmConfigError("Set the API address before the API key")
    if model is not None:
        result["llm_model"] = model.strip()
    return result | {"llm_provider": new_provider, "llm_base_url": url, "llm_api_key": key}


def llm_config(settings: AppSettings) -> LlmConfig | None:
    """The provider to call, or None while the feature is off or unfinished."""
    if not settings.ollama_enabled:
        return None
    if settings.llm_provider == "ollama":
        model = settings.ollama_model.strip()
        return LlmConfig("ollama", settings.ollama_base_url, model) if model else None
    model = settings.llm_model.strip()
    if not model or not settings.llm_base_url:
        return None
    return LlmConfig(settings.llm_provider, settings.llm_base_url, model, settings.llm_api_key)


# --- Requests -------------------------------------------------------------


async def _post(url: str, headers: dict[str, str], payload: dict[str, Any]) -> tuple[int, Any]:
    """POST JSON and return (status, parsed body or None). Bounded time and size."""
    body = bytearray()
    status = 0
    try:
        async with asyncio.timeout(LLM_TIMEOUT_SECONDS):
            async with httpx.AsyncClient(
                timeout=LLM_TIMEOUT_SECONDS, follow_redirects=False
            ) as client:
                async with client.stream("POST", url, json=payload, headers=headers) as response:
                    status = response.status_code
                    async for chunk in response.aiter_bytes():
                        body += chunk
                        if len(body) > MAX_RESPONSE_BYTES:
                            raise LlmError("too_long", status)
    except (TimeoutError, httpx.TimeoutException):
        raise LlmError("timeout") from None
    except httpx.HTTPError:
        raise LlmError("unreachable") from None
    try:
        return status, json.loads(body)
    except ValueError:
        return status, None


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _error_for(status: int, data: Any) -> LlmError:
    """Map an error answer to a code by status and the API's own error code."""
    error = _dict(_dict(data).get("error"))
    details = _dict(error.get("details"))
    names = {str(v) for v in (error.get("type"), error.get("code"), details.get("error_code"))}
    if status == 402 or any(
        "insufficient_quota" in n
        or "spend_limit" in n
        or "credit_balance" in n
        or "usage_limit" in n
        for n in names
    ):
        return LlmError("quota", status)
    if status in (401, 403):
        return LlmError("bad_key", status)
    if status == 404 or "model_not_found" in names:
        return LlmError("not_found", status)
    if status == 429:
        return LlmError("rate_limit", status)
    if status in (408, 504):
        return LlmError("timeout", status)
    if status >= 500:
        return LlmError("server_error", status)
    return LlmError("rejected", status)


def _checked_text(content: Any) -> str:
    text = content.strip() if isinstance(content, str) else ""
    if not text:
        raise LlmError("empty")
    if len(text) > MAX_REPLY_CHARS:
        raise LlmError("too_long")
    return text


async def _ollama_chat(config: LlmConfig, system: str, user: str) -> str:
    status, data = await _post(
        f"{normalize_ollama_base_url(config.base_url)}/api/chat",
        {},
        {
            "model": config.model,
            "stream": False,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        },
    )
    if not 200 <= status < 300:
        raise _error_for(status, data)
    return _checked_text(_dict(_dict(data).get("message")).get("content"))


async def _openai_chat(config: LlmConfig, system: str, user: str) -> str:
    headers = {"Authorization": f"Bearer {config.api_key}"} if config.api_key else {}
    # OpenAI deprecated max_tokens and its reasoning models refuse it; several
    # compatible servers only know max_tokens. Start with the likely one and
    # try the other when the API names the field in its error.
    limits = ["max_tokens", "max_completion_tokens"]
    if httpx.URL(config.base_url).host == "api.openai.com":
        limits.reverse()
    status, data = 0, None
    for limit in limits:
        status, data = await _post(
            f"{config.base_url}/chat/completions",
            headers,
            {
                "model": config.model,
                "stream": False,
                limit: MAX_OUTPUT_TOKENS,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
            },
        )
        if status != 400 or _dict(_dict(data).get("error")).get("param") != limit:
            break
    if not 200 <= status < 300:
        raise _error_for(status, data)

    choices = _dict(data).get("choices")
    choice = _dict(choices[0]) if isinstance(choices, list) and choices else {}
    # Routers can report a failed upstream inside a 200, with its status as code.
    for holder in (choice, _dict(data)):
        error = _dict(holder.get("error"))
        if error:
            code = error.get("code")
            raise _error_for(code if isinstance(code, int) else 400, {"error": error})
    message = _dict(choice.get("message"))
    finish = choice.get("finish_reason")
    if finish == "content_filter" or message.get("refusal"):
        raise LlmError("refused")
    if finish == "length":
        raise LlmError("too_long")
    return _checked_text(message.get("content"))


async def _anthropic_chat(config: LlmConfig, system: str, user: str) -> str:
    headers = {"anthropic-version": ANTHROPIC_VERSION}
    if config.api_key:
        headers["Authorization"] = f"Bearer {config.api_key}"
    # No thinking or sampling fields: which ones a model accepts differs per
    # model, and every model accepts a request without them.
    status, data = await _post(
        f"{config.base_url}/v1/messages",
        headers,
        {
            "model": config.model,
            "max_tokens": MAX_OUTPUT_TOKENS,
            "system": system,
            "messages": [{"role": "user", "content": user}],
        },
    )
    if not 200 <= status < 300:
        raise _error_for(status, data)

    reply = _dict(data)
    stop = reply.get("stop_reason")
    if stop == "refusal":
        raise LlmError("refused")
    if stop in ("max_tokens", "model_context_window_exceeded"):
        raise LlmError("too_long")
    blocks = reply.get("content")
    texts = [
        block["text"]
        for block in (blocks if isinstance(blocks, list) else [])
        if _dict(block).get("type") == "text" and isinstance(block.get("text"), str)
    ]
    return _checked_text("".join(texts))


async def llm_chat(config: LlmConfig, *, system: str, user: str) -> str:
    """Send one system + user turn to the configured provider and return the reply.

    Raises ``LlmError`` for every way the call can fail, an empty reply included.
    """
    if config.provider == "ollama":
        return await _ollama_chat(config, system, user)
    if config.provider == "anthropic":
        return await _anthropic_chat(config, system, user)
    return await _openai_chat(config, system, user)
