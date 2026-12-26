"""Server-side link unfurl: fetch a URL and extract OpenGraph-style metadata.

Only used for chat link previews, gated by the ``chat_url_previews`` setting.
Outbound fetches are pinned to a validated public IP (see ``_fetch_once``), read
uncompressed up to a size cap, and bounded by one deadline for the whole fetch.
The page's picture is fetched the same way and handed on as a ``data:`` URI, so
the browser never contacts the site. Cached previews are bounded in number and
size. HTML parsing uses the stdlib ``html.parser`` (no new dep).
"""

import asyncio
import base64
import codecs
import contextvars
import logging
import time
from collections import OrderedDict
from dataclasses import dataclass, replace
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

from app.services.url_safety import UnsafeUrlError, no_cookie_jar, resolve_public_ip
from app.version_info import user_agent

logger = logging.getLogger(__name__)

_fetching: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "link_preview_fetching", default=False
)


class _NoRequestLine(logging.Filter):
    """Drop httpx's request line for these fetches: the address is a link from
    a message, and message text is not written to the log."""

    def filter(self, record: logging.LogRecord) -> bool:
        return not _fetching.get()


logging.getLogger("httpx").addFilter(_NoRequestLine())

# Per network operation (connect, one read). A server that drips bytes stays
# under it, so _FETCH_DEADLINE bounds the fetch as a whole.
_FETCH_TIMEOUT = 6.0
_FETCH_DEADLINE = 12.0
_MAX_BYTES = 256 * 1024
_MAX_REDIRECTS = 3
_CACHE_TTL = 3600.0
_CACHE_MAX_ENTRIES = 200
_CACHE_MAX_BYTES = 8 * 1024 * 1024
_MAX_TITLE = 300
_MAX_DESCRIPTION = 500
_MAX_SITE_NAME = 100
# A bigger picture is left out, not cut.
_MAX_IMAGE_BYTES = 512 * 1024
_IMAGE_DEADLINE = 8.0
# Charsets a page may name for itself (as ``codecs.lookup`` spells them).
# Anything else is read as UTF-8: the page picks the codec, the decode runs on
# the event loop, and some codecs Python knows (``punycode``) take seconds on a
# body built for it.
_CHARSETS = frozenset(
    {"utf-8", "ascii", "iso8859-1", "iso8859-2", "iso8859-15", "cp1250", "cp1251", "cp1252"}
)

# url -> (expires_at, size, LinkPreview), least recently used first
_cache: OrderedDict[str, tuple[float, int, "LinkPreview"]] = OrderedDict()
_cache_lock = asyncio.Lock()


@dataclass
class LinkPreview:
    url: str
    title: str | None = None
    description: str | None = None
    image: str | None = None
    site_name: str | None = None

    def is_empty(self) -> bool:
        return not (self.title or self.description or self.image)


class _MetaExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.meta: dict[str, str] = {}
        self._in_title = False
        self._title_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "title":
            self._in_title = True
            return
        if tag != "meta":
            return
        a = {k.lower(): (v or "") for k, v in attrs}
        key = a.get("property") or a.get("name")
        content = a.get("content")
        if key and content and key.lower() not in self.meta:
            self.meta[key.lower()] = content

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_parts.append(data)

    @property
    def title_tag(self) -> str | None:
        text = "".join(self._title_parts).strip()
        return text or None


def parse_link_preview(html: str, url: str) -> LinkPreview:
    p = _MetaExtractor()
    p.feed(html)
    m = p.meta

    def pick(*keys: str) -> str | None:
        for k in keys:
            if m.get(k):
                return m[k].strip()
        return None

    def cut(value: str | None, limit: int) -> str | None:
        return value[:limit] if value else value

    return LinkPreview(
        url=url,
        title=cut(pick("og:title", "twitter:title") or p.title_tag, _MAX_TITLE),
        description=cut(
            pick("og:description", "twitter:description", "description"), _MAX_DESCRIPTION
        ),
        image=_web_image_url(pick("og:image", "twitter:image", "twitter:image:src")),
        site_name=cut(pick("og:site_name"), _MAX_SITE_NAME),
    )


def _web_image_url(value: str | None) -> str | None:
    """Keep the page's image only when it is an absolute http(s) address.

    The server fetches it, so a page must not hand it another scheme (``data:``,
    ``javascript:``) or a relative path.
    """
    if not value:
        return None
    parts = urlsplit(value)
    if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
        return None
    return value


def _page_charset(declared: str | None) -> str:
    """The codec to read a page with: the one it names if that is a plain one."""
    try:
        name = codecs.lookup(declared or "").name
    except LookupError:
        return "utf-8"
    return name if name in _CHARSETS else "utf-8"


async def _fetch_once(
    client: httpx.AsyncClient,
    target: str,
    *,
    accept: str = "text/html",
    wanted: str = "html",
    cap: int = _MAX_BYTES,
    whole: bool = False,
) -> tuple[str | None, str, bytes]:
    """GET ``target`` at a freshly validated public IP: (redirect, charset, body).

    The host is resolved and checked, then the request is sent to that exact IP
    (via the URL) while the original host is preserved as the ``Host`` header and
    TLS SNI. Because the address that was security-checked is the one actually
    contacted, a rebinding DNS answer cannot redirect the connection to a private
    host after the check (the connection performs no second name resolution).

    The body is only read when its type holds ``wanted`` and it is sent as it is:
    asked for and read uncompressed (unpacking first would let a small answer
    expand far past the cap), and reading stops at the cap. Anything else gives an
    empty body, which makes an empty preview. With ``whole`` a body over the cap
    is dropped instead of cut.
    """
    ip = await asyncio.to_thread(resolve_public_ip, target)
    parts = urlsplit(target)
    host_header = parts.netloc  # original host[:port], sent as Host
    ip_netloc = f"[{ip}]" if ":" in ip else ip
    if parts.port:
        ip_netloc = f"{ip_netloc}:{parts.port}"
    pinned = urlunsplit((parts.scheme, ip_netloc, parts.path or "/", parts.query, ""))
    async with client.stream(
        "GET",
        pinned,
        headers={
            "User-Agent": user_agent(),
            "Accept": accept,
            "Accept-Encoding": "identity",
            "Host": host_header,
        },
        # SNI + certificate verification use the real hostname, not the IP.
        extensions={"sni_hostname": parts.hostname or ""},
    ) as resp:
        location = resp.headers.get("location")
        if resp.is_redirect and location:
            return location, "", b""
        content_type = resp.headers.get("content-type", "")
        packed = resp.headers.get("content-encoding", "").strip().lower()
        if wanted not in content_type.lower() or packed not in ("", "identity"):
            return None, "", b""
        body = bytearray()
        # With no Content-Encoding (checked above) httpx decodes nothing, so these
        # are the bytes as sent and the cap is a cap on memory too.
        async for chunk in resp.aiter_bytes():
            body.extend(chunk)
            if len(body) > cap:
                break
        if whole and len(body) > cap:
            return None, "", b""
        return None, _page_charset(resp.charset_encoding), bytes(body[:cap])


async def _fetch_preview(url: str, transport: httpx.AsyncBaseTransport | None) -> LinkPreview:
    current = url
    async with httpx.AsyncClient(
        timeout=_FETCH_TIMEOUT,
        follow_redirects=False,
        transport=transport,
        cookies=no_cookie_jar(),
    ) as client:
        for _ in range(_MAX_REDIRECTS + 1):
            location, charset, body = await _fetch_once(client, current)
            if location is not None:
                # Resolve against the original-host URL, not the pinned-IP one,
                # then re-validate the new hop on the next iteration.
                current = urljoin(current, location)
                continue
            if not body:
                return LinkPreview(url=url)
            return parse_link_preview(body.decode(charset, "replace"), url)
    raise UnsafeUrlError("too many redirects")


def _image_type(body: bytes) -> str | None:
    """The picture type by its first bytes; None for anything else (also SVG)."""
    if body.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if body.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if body.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if body[:4] == b"RIFF" and body[8:12] == b"WEBP":
        return "image/webp"
    return None


async def _fetch_image(url: str, transport: httpx.AsyncBaseTransport | None) -> str | None:
    """The picture at ``url`` as a ``data:`` URI, or None.

    Same guard as the page. Best effort: a preview without a picture is fine.
    """
    current = url
    try:
        async with asyncio.timeout(_IMAGE_DEADLINE):
            async with httpx.AsyncClient(
                timeout=_FETCH_TIMEOUT,
                follow_redirects=False,
                transport=transport,
                cookies=no_cookie_jar(),
            ) as client:
                for _ in range(_MAX_REDIRECTS + 1):
                    location, _charset, body = await _fetch_once(
                        client,
                        current,
                        accept="image/png,image/jpeg,image/gif,image/webp",
                        wanted="image/",
                        cap=_MAX_IMAGE_BYTES,
                        whole=True,
                    )
                    if location is not None:
                        current = urljoin(current, location)
                        continue
                    kind = _image_type(body)
                    if kind is None:
                        return None
                    return f"data:{kind};base64,{base64.b64encode(body).decode('ascii')}"
    except Exception as exc:  # noqa: BLE001 - the picture is optional
        logger.debug("Preview picture not loaded: %s", type(exc).__name__)
    return None


def _entry_size(url: str, preview: LinkPreview) -> int:
    fields = (preview.title, preview.description, preview.image, preview.site_name)
    return len(url) + sum(len(value) for value in fields if value)


def _store(url: str, preview: LinkPreview) -> None:
    """Cache ``preview``, dropping expired and then least recently used entries."""
    now = time.monotonic()
    for key in [k for k, (expires, _, _) in _cache.items() if expires <= now]:
        del _cache[key]
    _cache[url] = (now + _CACHE_TTL, _entry_size(url, preview), preview)
    _cache.move_to_end(url)
    total = sum(size for _, size, _ in _cache.values())
    while _cache and (len(_cache) > _CACHE_MAX_ENTRIES or total > _CACHE_MAX_BYTES):
        _, (_, size, _) = _cache.popitem(last=False)
        total -= size


async def fetch_link_preview(
    url: str, *, transport: httpx.AsyncBaseTransport | None = None
) -> LinkPreview:
    """Fetch ``url`` (SSRF-guarded, IP-pinned, size/redirect/time capped) and extract a preview.

    Raises ``UnsafeUrlError`` for disallowed targets and ``TimeoutError`` when
    the whole fetch takes longer than ``_FETCH_DEADLINE``. Returns an empty
    preview when the content is not HTML, is compressed, or carries no usable
    metadata. ``transport`` is for tests.
    """
    now = time.monotonic()
    async with _cache_lock:
        hit = _cache.get(url)
        if hit and hit[0] > now:
            _cache.move_to_end(url)
            return hit[2]

    quiet = _fetching.set(True)
    try:
        async with asyncio.timeout(_FETCH_DEADLINE):
            preview = await _fetch_preview(url, transport)
        if preview.image:
            preview = replace(preview, image=await _fetch_image(preview.image, transport))
    finally:
        _fetching.reset(quiet)

    async with _cache_lock:
        _store(url, preview)
    return preview
