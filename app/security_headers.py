"""Security response headers.

Every HTTP answer carries ``X-Content-Type-Options: nosniff``. The HTML pages of
the web app (the SPA shell and the wardrive page) also carry a content security
policy and a frame policy. ``/docs`` and the database update page are not the
app shell and get no policy.

What the policy has to leave open, because users choose these addresses: map
tiles and terrain tiles (images and requests to any http or https host), and
Giphy images. Scripts come only from this app: the inline script of the page is
allowed by its hash, and WebAssembly (the packet decoder) may be compiled.
"""

import base64
import hashlib
import logging
from html.parser import HTMLParser
from pathlib import Path

from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger(__name__)


class _InlineScripts(HTMLParser):
    """Collect the text of the ``<script>`` elements that have no ``src``."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.bodies: list[str] = []
        self._parts: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "script" and not any(name == "src" for name, _ in attrs):
            self._parts = []

    def handle_data(self, data: str) -> None:
        if self._parts is not None:
            self._parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self._parts is not None:
            self.bodies.append("".join(self._parts))
            self._parts = None


# file -> (mtime_ns, hashes)
_hash_cache: dict[Path, tuple[int, list[str]]] = {}


def inline_script_hashes(page: str) -> list[str]:
    """CSP hash sources for the inline scripts of ``page``.

    The browser hashes a script after normalising line ends to LF.
    """
    parser = _InlineScripts()
    parser.feed(page.replace("\r\n", "\n"))
    parser.close()
    hashes: list[str] = []
    for body in parser.bodies:
        if not body:
            continue
        digest = base64.b64encode(hashlib.sha256(body.encode("utf-8")).digest()).decode("ascii")
        hashes.append(f"'sha256-{digest}'")
    return hashes


def content_security_policy(script_hashes: list[str]) -> str:
    scripts = " ".join(["'self'", "'wasm-unsafe-eval'", *script_hashes])
    return "; ".join(
        [
            "default-src 'self'",
            f"script-src {scripts}",
            # React and the libraries set style attributes and style elements.
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob: http: https:",
            "connect-src 'self' data: blob: http: https: ws: wss:",
            "font-src 'self' data:",
            "media-src 'self' data: blob:",
            "worker-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'self'",
        ]
    )


def shell_security_headers(page_file: Path) -> dict[str, str]:
    """The policy headers for the HTML page at ``page_file``."""
    try:
        mtime = page_file.stat().st_mtime_ns
        cached = _hash_cache.get(page_file)
        if cached is None or cached[0] != mtime:
            cached = (mtime, inline_script_hashes(page_file.read_text(encoding="utf-8")))
            _hash_cache[page_file] = cached
    except OSError:
        # Without the hashes a policy would block the page's own script.
        logger.warning("Could not read %s; serving it without a content policy", page_file)
        return {"X-Frame-Options": "SAMEORIGIN"}
    return {
        "Content-Security-Policy": content_security_policy(cached[1]),
        "X-Frame-Options": "SAMEORIGIN",
    }


class NoSniffMiddleware:
    """Add ``X-Content-Type-Options: nosniff`` to every HTTP response."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_header(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                if not any(name.lower() == b"x-content-type-options" for name, _ in headers):
                    headers.append((b"x-content-type-options", b"nosniff"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_header)
