"""Download the spam site's data from the address the user typed.

A plain GET that says nothing about this install: no identifier, no version, and
no cookie, also none the site set itself. Nothing that was heard on the mesh goes
with it, and it is refused while LAN observer data is handled.

Where it may go: the host the user typed. A public name must resolve to public
addresses only; a name or address of the own network (an IP literal, ``.lan``,
``.local`` and the like) is the user's choice and is followed, except link-local
addresses. Each request goes to the address that was checked. A redirect is
followed only on the same host and port (or from ``http`` to ``https``).

The body is taken uncompressed, reading stops at the size cap, and the whole
download has one deadline. At most one download a minute, whatever the address.
"""

from __future__ import annotations

import asyncio
import contextvars
import logging
import ssl
import time
from http.cookiejar import CookieJar, DefaultCookiePolicy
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


class TooSoon(Exception):
    """The last download was less than ``MIN_INTERVAL`` ago."""


# The last download: when, of which address, and its days when it worked.
_last: tuple[float, str, list[spam_site.Day] | None] | None = None
# One download at a time, so one that asks meanwhile gets the same answer.
_gate = asyncio.Lock()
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
    global _last, _gate
    _last, _gate = None, asyncio.Lock()


def check_url(url: str) -> str:
    """The address as typed, without spaces around it. SpamSiteError when it
    cannot be fetched."""
    cleaned = url.strip()
    if len(cleaned) > MAX_URL_LENGTH:
        raise SpamSiteError("address_long")
    try:
        parts = urlsplit(cleaned)
        parts.port  # noqa: B018 - raises for a port that is not one
    except ValueError:
        raise SpamSiteError("bad_address") from None
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise SpamSiteError("bad_address")
    if parts.username is not None or parts.password is not None:
        raise SpamSiteError("bad_address")
    return cleaned


def _same_place(start: str, target: str) -> bool:
    a, b = urlsplit(start), urlsplit(target)
    if (a.hostname or "").lower() != (b.hostname or "").lower():
        return False
    if (a.scheme, b.scheme) == ("http", "https"):
        return a.port in (None, 80) and b.port in (None, 443)
    return a.scheme == b.scheme and a.port == b.port


def _no_cookies() -> CookieJar:
    """A jar that keeps nothing, so a cookie of a redirect is not sent on."""
    return CookieJar(DefaultCookiePolicy(allowed_domains=[]))


async def _download(start: str) -> bytes:
    current = start
    async with httpx.AsyncClient(
        timeout=TIMEOUT,
        follow_redirects=False,
        transport=TRANSPORT,
        trust_env=False,
        cookies=_no_cookies(),
    ) as client:
        # Only the headers below, whatever the library adds by itself.
        client.headers.clear()
        for _hop in range(MAX_REDIRECTS + 1):
            try:
                address = await asyncio.to_thread(url_safety.resolve_typed_ip, current)
            except url_safety.UnresolvedHostError:
                raise SpamSiteError("host_not_found") from None
            except url_safety.UnsafeUrlError:
                raise SpamSiteError("not_allowed") from None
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
                        raise SpamSiteError("redirect_elsewhere")
                    continue
                if response.status_code != 200:
                    raise SpamSiteError("status", response.status_code)
                encoding = response.headers.get("content-encoding", "").strip().lower()
                if encoding not in ("", "identity"):
                    raise SpamSiteError("compressed")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > spam_site.MAX_BYTES:
                        raise spam_site.too_large()
                return bytes(body)
    raise SpamSiteError("redirects")


def _certificate_failed(exc: BaseException | None) -> bool:
    while exc is not None:
        if isinstance(exc, ssl.SSLCertVerificationError):
            return True
        exc = exc.__cause__ or exc.__context__
    return False


async def fetch(url: str, *, fresh: bool = False) -> list[spam_site.Day]:
    """The days the site at ``url`` publishes. SpamSiteError says why it could not.

    Within a minute of the last download nothing is requested: the same address
    gives the same days when that one worked, unless ``fresh`` asks for a new
    download; otherwise TooSoon.
    """
    global _last
    check_outbound(OutboundPath.SPAM_SITE)
    start = check_url(url)
    async with _gate:
        if _last is not None and time.monotonic() - _last[0] < MIN_INTERVAL:
            if not fresh and _last[1] == start and _last[2] is not None:
                return _last[2]
            raise TooSoon
        _last = (time.monotonic(), start, None)
        quiet = _fetching.set(True)
        try:
            async with asyncio.timeout(DEADLINE):
                body = await _download(start)
            days = await asyncio.to_thread(spam_site.read, body)
        except SpamSiteError:
            raise
        except (TimeoutError, httpx.TimeoutException):
            raise SpamSiteError("timeout") from None
        except (httpx.HTTPError, httpx.InvalidURL, ValueError, OSError) as exc:
            code = "certificate" if _certificate_failed(exc) else "unreachable"
            raise SpamSiteError(code) from None
        finally:
            _fetching.reset(quiet)
        _last = (time.monotonic(), start, days)
        return days
