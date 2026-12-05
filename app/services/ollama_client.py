"""The small Ollama chat client shared by unread summaries and Translate."""

from __future__ import annotations

from urllib.parse import urlparse

import httpx

DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434"
OLLAMA_TIMEOUT_SECONDS = 60.0


class OllamaConfigError(ValueError):
    """The configured Ollama URL is unusable."""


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
        raise OllamaConfigError("Ollama URL must start with http:// or https://")
    if not parsed.hostname:
        raise OllamaConfigError("Ollama URL must include a host")
    return cleaned


async def ollama_chat(*, base_url: str, model: str, system: str, user: str) -> str:
    """Send one system + user turn to Ollama's ``/api/chat`` and return the reply.

    Raises on a bad URL, a transport or HTTP error, and an empty reply.
    """
    url = f"{normalize_ollama_base_url(base_url)}/api/chat"
    payload = {
        "model": model,
        "stream": False,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    }

    async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT_SECONDS) as client:
        response = await client.post(url, json=payload)
        response.raise_for_status()
        data = response.json()

    message = data.get("message") if isinstance(data, dict) else None
    content = message.get("content") if isinstance(message, dict) else None
    if not isinstance(content, str) or not content.strip():
        raise RuntimeError("Ollama returned an empty reply")
    return content.strip()
