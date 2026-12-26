"""Download the spam site's data from the address the user typed.

A plain GET that says nothing about this install: no identifier, no version, no
cookie. Nothing that was heard on the mesh goes with it, and it is refused while
LAN observer data is handled.

Where it may go: the host the user typed. A public name must resolve to public
addresses only; a name or address of the own network (an IP literal, ``.lan``,
``.local`` and the like) is the user's choice and is followed, except link-local
addresses. Each request goes to the address that was checked. A redirect is
followed only on the same host and port (or from ``http`` to ``https``).

The body is taken uncompressed, reading stops at the size cap, and the whole
download has one deadline. It is done at most once a minute per address.
"""

from __future__ import annotations

import asyncio
import contextvars
import logging
import time
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

from app.event_sources import spam_site
from app.event_sources.spam_site import SpamSiteError
from app.outbound_guard import OutboundPath, check_outbound
from app.services import url_safety

USER_AGENT = "RTFM-EV"
TIMEOUT = 10.0
DEADLINE = 20.0
MAX_REDIRECTS = 3
MAX_URL_LENGTH = 2048
MIN_INTERVAL = 60.0
# Set by the tests.
TRANSPORT: httpx.AsyncBaseTransport | None = None

# What the last download of an address gave, so changes close together make one.
_recent: dict[str, tuple[float, list[spam_site.Day] | str]] = {}
_fetching: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "spam_site_fetching", default=False
)


class _NoRequestLine(logging.Filter):
    """httpx logs each request with its full URL, whose query may hold a token."""

    def filter(self, record: logging.LogRecord) -> bool:
        return not _fetching.get()


logging.getLogger("httpx").addFilter(_NoRequestLine())


def forget() -> None:
    """Drop what was downloaded before (tests)."""
    _recent.clear()


def check_url(url: str) -> str:
    """The address as it is stored and fetched. SpamSiteError when it cannot be."""
    cleaned = url.strip()
    bad = SpamSiteError("The address must be an http or https address without a user name")
    if len(cleaned) > MAX_URL_LENGTH:
        raise SpamSiteError("The address is too long")
    try:
        parts = urlsplit(cleaned)
        parts.port  # noqa: B018 - raises for a port that is not one
    except ValueError:
        raise bad from None
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username:
        raise bad
    if parts.password is not None:
        raise bad
    return urlunsplit((parts.scheme, parts.netloc, parts.path or "/", parts.query, ""))


def _same_place(start: str, target: str) -> bool:
    a, b = urlsplit(start), urlsplit(target)
    if (a.hostname or "").lower() != (b.hostname or "").lower():
        return False
    if (a.scheme, b.scheme) == ("http", "https"):
        return a.port in (None, 80) and b.port in (None, 443)
    return a.scheme == b.scheme and a.port == b.port


async def _download(start: str) -> bytes:
    current = start
    async with httpx.AsyncClient(
        timeout=TIMEOUT, follow_redirects=False, transport=TRANSPORT, trust_env=False
    ) as client:
        # Only the four headers below, whatever the library adds by itself.
        client.headers.clear()
        for _hop in range(MAX_REDIRECTS + 1):
            try:
                address = await asyncio.to_thread(url_safety.resolve_typed_ip, current)
            except url_safety.UnresolvedHostError:
                raise SpamSiteError("The host name was not found") from None
            except url_safety.UnsafeUrlError:
                raise SpamSiteError(
                    "The address points somewhere a download may not go: a public name "
                    "into your own network, or a link-local address"
                ) from None
            parts = urlsplit(current)
            netloc = f"[{address}]" if ":" in address else address
            if parts.port:
                netloc = f"{netloc}:{parts.port}"
            async with client.stream(
                "GET",
                urlunsplit((parts.scheme, netloc, parts.path or "/", parts.query, "")),
                headers={
                    "Host": parts.netloc,
                    "User-Agent": USER_AGENT,
                    "Accept": "application/json",
                    "Accept-Encoding": "identity",
                    "Connection": "keep-alive",
                },
                # The certificate is checked against the name, not the address.
                extensions={"sni_hostname": parts.hostname or ""},
            ) as response:
                location = response.headers.get("location")
                if response.is_redirect and location:
                    current = check_url(urljoin(current, location))
                    if not _same_place(start, current):
                        raise SpamSiteError("The site sends the download somewhere else")
                    continue
                if response.status_code != 200:
                    raise SpamSiteError(f"The site answered with status {response.status_code}")
                encoding = response.headers.get("content-encoding", "").strip().lower()
                if encoding not in ("", "identity"):
                    raise SpamSiteError("The site sent the data compressed, which is not taken")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > spam_site.MAX_BYTES:
                        break
                return bytes(body)
    raise SpamSiteError("The site redirects too often")


async def fetch(url: str) -> list[spam_site.Day]:
    """The days the site at ``url`` publishes. SpamSiteError says why it could not."""
    check_outbound(OutboundPath.SPAM_SITE)
    start = check_url(url)
    recent = _recent.get(start)
    if recent is None or time.monotonic() - recent[0] >= MIN_INTERVAL:
        quiet = _fetching.set(True)
        result: list[spam_site.Day] | str
        try:
            async with asyncio.timeout(DEADLINE):
                body = await _download(start)
            result = await asyncio.to_thread(spam_site.read, body)
        except SpamSiteError as exc:
            result = str(exc)
        except (TimeoutError, httpx.TimeoutException):
            result = "The site did not answer in time"
        except (httpx.HTTPError, httpx.InvalidURL, ValueError, OSError):
            result = "The site could not be reached"
        finally:
            _fetching.reset(quiet)
        recent = _recent[start] = (time.monotonic(), result)
    if isinstance(recent[1], str):
        raise SpamSiteError(recent[1])
    return recent[1]
