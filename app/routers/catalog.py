"""Community channel catalog (Channel Registry > From community catalog).

Reads the CC0 catalog at github.com/marcelverdult/meshcore-channels and hands
the browser a validated, per-country channel list. The browser picks entries
and adds them to its registry; nothing here touches the radio.

Catalog file (``channels-by-country.json``)::

    {"generated_at": "...", "license": "CC0-1.0",
     "countries": {"nl": [{"channel": "#amsterdam", "description": "..."},
                          {"channel": "public", "description": "...",
                           "key": "<base64 of 16 bytes>"}]}}

Hashtag channels (name starts with ``#``) carry no key: it is derived from the
name, the same way ``POST /channels`` does. Other channels must carry a base64
key, returned here as hex.

The MCCL masterlist (github.com/Elektr0Vodka/MCCL, ``list_nl/channel-rainbow.json``)
is a second source: a flat ``{"#name": "<hex key>"}`` object without countries
or descriptions.

Regions (Settings > Radio > Known Regions > From community catalog) come from
the CC0 catalog at github.com/marcelverdult/meshcore-regions, ``index.json``::

    {"generated_at": "...",
     "tree": [{"code": "nl", "name": "Netherlands",
               "regions": [{"code": "nl-nh", "name": "Noord-Holland",
                            "regions": [{"code": "nl-nh-ams", "name": "ams"}]}]}],
     "flat": [{"path": "nl-nh-ams", "name": "ams"}]}

Only ``tree`` is read. The ``code`` is what goes into ``known_regions``: it is
the name repeaters are configured with (meshwiki.nl lists ``nl``, ``nl-nh``,
``nl-ams``, ``nl-nh-ams``), and ``name`` is a display label only. A code can
sit under more than one parent (``be-lgg`` today); it is kept in each place.
"""

import asyncio
import base64
import binascii
import json
import logging
import re
import time
from hashlib import sha256

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.config import settings as server_settings

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/catalog", tags=["catalog"])

DEFAULT_CHANNELS_BASE_URL = "https://raw.githubusercontent.com/marcelverdult/meshcore-channels/main"
CHANNELS_FILE = "channels-by-country.json"
DEFAULT_MCCL_URL = (
    "https://raw.githubusercontent.com/Elektr0Vodka/MCCL/main/list_nl/channel-rainbow.json"
)

DEFAULT_REGIONS_BASE_URL = "https://raw.githubusercontent.com/marcelverdult/meshcore-regions/main"
REGIONS_FILE = "index.json"

# Guards: the whole file is about 350 KB today (2026-12), 2390 entries for nl.
MAX_CATALOG_BYTES = 8 * 1024 * 1024
MAX_COUNTRIES = 500
MAX_CHANNELS_PER_COUNTRY = 20_000
# MCCL had 4483 entries on 2026-12-04.
MAX_MCCL_CHANNELS = 50_000
CACHE_TTL_SECONDS = 3600.0
# Region tree: index.json was 520 KB with 252 roots, 2861 nodes and depth 6 on
# 2026-12-04. Deeper or bigger trees are refused as a whole.
MAX_REGION_ROOTS = 1000
MAX_REGION_NODES = 50_000
MAX_REGION_DEPTH = 12

# Patterns from the catalog's own schema (schema/channel.schema.json).
_COUNTRY_RE = re.compile(r"^[a-z0-9]{1,29}$")
_CHANNEL_RE = re.compile(r"^#?[a-z0-9]{1,29}(-[a-z0-9]{1,29})*$")
_KEY_RE = re.compile(r"^[A-Za-z0-9+/]{22}==$")
_MAX_DESCRIPTION = 200
_HEX_KEY_RE = re.compile(r"^[0-9A-Fa-f]{32}$")
# Region codes (schema/region.schema.json): lowercase, segments <= 29 chars.
_REGION_CODE_RE = re.compile(r"^[a-z0-9]{1,29}(-[a-z0-9]{1,29})*$")
_MAX_REGION_NAME = 200
# The radio's channel name field holds 32 UTF-8 bytes.
_MAX_NAME_BYTES = 32


class CatalogCountry(BaseModel):
    code: str
    count: int


class CatalogCountriesResponse(BaseModel):
    countries: list[CatalogCountry]
    generated_at: str | None
    license: str | None
    source_url: str


class CatalogChannel(BaseModel):
    name: str
    description: str
    key: str  # 32 uppercase hex chars
    hashtag: bool


class CatalogChannelsResponse(BaseModel):
    country: str
    channels: list[CatalogChannel]
    skipped: int
    generated_at: str | None
    license: str | None
    source_url: str


class CatalogListResponse(BaseModel):
    channels: list[CatalogChannel]
    skipped: int
    source_url: str


class CatalogRegion(BaseModel):
    code: str
    name: str
    regions: list["CatalogRegion"] = []


class CatalogRegionCountry(BaseModel):
    code: str
    name: str
    count: int  # region codes in the tree, the country's own code included


class CatalogRegionCountriesResponse(BaseModel):
    countries: list[CatalogRegionCountry]
    generated_at: str | None
    source_url: str


class CatalogRegionsResponse(BaseModel):
    country: str
    tree: CatalogRegion
    count: int
    skipped: int
    generated_at: str | None
    source_url: str


class _ParsedRegions(BaseModel):
    generated_at: str | None
    source_url: str
    trees: dict[str, CatalogRegion]
    counts: dict[str, int]
    skipped: dict[str, int]


class _ParsedList(BaseModel):
    channels: list[CatalogChannel]
    skipped: int
    source_url: str


class _ParsedCatalog(BaseModel):
    generated_at: str | None
    license: str | None
    source_url: str
    countries: dict[str, list[CatalogChannel]]
    skipped: dict[str, int]


_cache: dict[str, tuple[float, BaseModel]] = {}
_cache_lock = asyncio.Lock()


def reset_cache() -> None:
    """Drop the cached catalog (tests)."""
    _cache.clear()


def channels_source_url() -> str:
    base = server_settings.catalog_channels_base_url.strip() or DEFAULT_CHANNELS_BASE_URL
    return f"{base.rstrip('/')}/{CHANNELS_FILE}"


def mccl_source_url() -> str:
    return server_settings.catalog_mccl_url.strip() or DEFAULT_MCCL_URL


def regions_source_url() -> str:
    base = server_settings.catalog_regions_base_url.strip() or DEFAULT_REGIONS_BASE_URL
    return f"{base.rstrip('/')}/{REGIONS_FILE}"


def _derived_key(name: str) -> str:
    return sha256(name.encode("utf-8")).digest()[:16].hex().upper()


def _parse_entry(raw: object) -> CatalogChannel | None:
    """One catalog entry, or None when it does not match the schema."""
    if not isinstance(raw, dict):
        return None
    name = raw.get("channel")
    description = raw.get("description")
    key = raw.get("key")
    if not isinstance(name, str) or not _CHANNEL_RE.match(name):
        return None
    if not isinstance(description, str) or not 0 < len(description) <= _MAX_DESCRIPTION:
        return None
    hashtag = name.startswith("#")
    if hashtag:
        key_hex = _derived_key(name)
    else:
        if not isinstance(key, str) or not _KEY_RE.match(key):
            return None
        try:
            key_bytes = base64.b64decode(key, validate=True)
        except (binascii.Error, ValueError):
            return None
        if len(key_bytes) != 16:
            return None
        key_hex = key_bytes.hex().upper()
    return CatalogChannel(name=name, description=description, key=key_hex, hashtag=hashtag)


def _parse_catalog(payload: object, source_url: str) -> _ParsedCatalog:
    if not isinstance(payload, dict) or not isinstance(payload.get("countries"), dict):
        raise HTTPException(
            status_code=502,
            detail="Catalog returned unexpected format (expected an object with 'countries')",
        )
    raw_countries: dict = payload["countries"]
    if len(raw_countries) > MAX_COUNTRIES:
        raise HTTPException(
            status_code=502,
            detail=f"Catalog has too many countries ({len(raw_countries)} > {MAX_COUNTRIES})",
        )

    countries: dict[str, list[CatalogChannel]] = {}
    skipped: dict[str, int] = {}
    for code, entries in raw_countries.items():
        if not isinstance(code, str) or not _COUNTRY_RE.match(code):
            continue
        if not isinstance(entries, list):
            raise HTTPException(
                status_code=502,
                detail=f"Catalog returned unexpected format (country {code} is not a list)",
            )
        if len(entries) > MAX_CHANNELS_PER_COUNTRY:
            raise HTTPException(
                status_code=502,
                detail=(
                    f"Catalog has too many channels for {code} "
                    f"({len(entries)} > {MAX_CHANNELS_PER_COUNTRY})"
                ),
            )
        parsed: list[CatalogChannel] = []
        seen: set[str] = set()
        bad = 0
        for raw in entries:
            entry = _parse_entry(raw)
            if entry is None or entry.name in seen:
                bad += 1
                continue
            seen.add(entry.name)
            parsed.append(entry)
        countries[code] = parsed
        skipped[code] = bad

    generated_at = payload.get("generated_at")
    license_id = payload.get("license")
    return _ParsedCatalog(
        generated_at=generated_at if isinstance(generated_at, str) else None,
        license=license_id if isinstance(license_id, str) else None,
        source_url=source_url,
        countries=countries,
        skipped=skipped,
    )


def _parse_mccl(payload: object, source_url: str) -> _ParsedList:
    """MCCL: ``{"#name": "<hex key>"}``. A ``#`` name must carry its derived key
    (the app derives hashtag keys from the name); other names are keyed channels."""
    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=502,
            detail="MCCL returned unexpected format (expected an object of name to key)",
        )
    if len(payload) > MAX_MCCL_CHANNELS:
        raise HTTPException(
            status_code=502,
            detail=f"MCCL has too many channels ({len(payload)} > {MAX_MCCL_CHANNELS})",
        )
    channels: list[CatalogChannel] = []
    seen: set[str] = set()
    skipped = 0
    for name, key in payload.items():
        if (
            not isinstance(name, str)
            or not isinstance(key, str)
            or not _HEX_KEY_RE.match(key)
            or not name.strip()
            or name != name.strip()
            or not name.isprintable()
            or len(name.encode("utf-8")) > _MAX_NAME_BYTES
            or name == "#"
            or name.lower() in seen
        ):
            skipped += 1
            continue
        key_hex = key.upper()
        hashtag = name.startswith("#")
        if hashtag and key_hex != _derived_key(name):
            skipped += 1
            continue
        seen.add(name.lower())
        channels.append(CatalogChannel(name=name, description="", key=key_hex, hashtag=hashtag))
    return _ParsedList(channels=channels, skipped=skipped, source_url=source_url)


def _parse_region_node(
    raw: object, depth: int, seen_nodes: list[int]
) -> tuple[CatalogRegion | None, int, int]:
    """One region node with its children: (node or None, codes kept, nodes skipped).

    A node that fails validation is left out together with its children, and
    counts as one skipped node. Too many nodes or too deep a tree raises 502.
    """
    seen_nodes[0] += 1
    if seen_nodes[0] > MAX_REGION_NODES:
        raise HTTPException(
            status_code=502,
            detail=f"Region catalog has too many regions (> {MAX_REGION_NODES})",
        )
    if depth > MAX_REGION_DEPTH:
        raise HTTPException(
            status_code=502,
            detail=f"Region catalog is nested deeper than {MAX_REGION_DEPTH} levels",
        )
    if not isinstance(raw, dict):
        return None, 0, 1
    code = raw.get("code")
    name = raw.get("name")
    children = raw.get("regions")
    if children is None:
        children = []
    if (
        not isinstance(code, str)
        or not _REGION_CODE_RE.match(code)
        or not isinstance(name, str)
        or not name.strip()
        or len(name) > _MAX_REGION_NAME
        or not isinstance(children, list)
    ):
        return None, 0, 1
    kept = 1
    skipped = 0
    parsed: list[CatalogRegion] = []
    for child in children:
        node, child_kept, child_skipped = _parse_region_node(child, depth + 1, seen_nodes)
        kept += child_kept
        skipped += child_skipped
        if node is not None:
            parsed.append(node)
    return CatalogRegion(code=code, name=name.strip(), regions=parsed), kept, skipped


def _parse_regions(payload: object, source_url: str) -> _ParsedRegions:
    if not isinstance(payload, dict) or not isinstance(payload.get("tree"), list):
        raise HTTPException(
            status_code=502,
            detail="Region catalog returned unexpected format (expected an object with 'tree')",
        )
    raw_tree: list = payload["tree"]
    if len(raw_tree) > MAX_REGION_ROOTS:
        raise HTTPException(
            status_code=502,
            detail=f"Region catalog has too many countries ({len(raw_tree)} > {MAX_REGION_ROOTS})",
        )
    seen_nodes = [0]
    trees: dict[str, CatalogRegion] = {}
    counts: dict[str, int] = {}
    skipped: dict[str, int] = {}
    dropped_roots = 0
    for raw in raw_tree:
        node, kept, bad = _parse_region_node(raw, 1, seen_nodes)
        if node is None or node.code in trees:
            dropped_roots += 1
            continue
        trees[node.code] = node
        counts[node.code] = kept
        skipped[node.code] = bad
    if dropped_roots:
        logger.warning("Region catalog: %d malformed countries left out", dropped_roots)
    generated_at = payload.get("generated_at")
    return _ParsedRegions(
        generated_at=generated_at if isinstance(generated_at, str) else None,
        source_url=source_url,
        trees=trees,
        counts=counts,
        skipped=skipped,
    )


async def _fetch_json(url: str) -> object:
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
            async with client.stream("GET", url) as response:
                if response.status_code != 200:
                    raise HTTPException(
                        status_code=502,
                        detail=f"Catalog returned HTTP {response.status_code}",
                    )
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_CATALOG_BYTES:
                        raise HTTPException(
                            status_code=502,
                            detail=f"Catalog is larger than {MAX_CATALOG_BYTES} bytes",
                        )
    except httpx.HTTPError as exc:
        logger.warning("Catalog fetch failed for %s: %s", url, exc)
        raise HTTPException(status_code=502, detail=f"Could not reach catalog: {exc}") from exc

    try:
        payload = json.loads(bytes(body))
    # RecursionError: absurdly nested JSON, which json.loads refuses that way.
    except (ValueError, RecursionError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Catalog returned unexpected format (not JSON)",
        ) from exc
    return payload


async def _get_catalog() -> _ParsedCatalog:
    url = channels_source_url()
    async with _cache_lock:
        cached = _cache.get(url)
        if (
            cached is not None
            and isinstance(cached[1], _ParsedCatalog)
            and time.monotonic() - cached[0] < CACHE_TTL_SECONDS
        ):
            return cached[1]
        parsed = _parse_catalog(await _fetch_json(url), url)
        logger.info(
            "Channel catalog: %d channels in %d countries from %s",
            sum(len(v) for v in parsed.countries.values()),
            len(parsed.countries),
            url,
        )
        _cache[url] = (time.monotonic(), parsed)
        return parsed


async def _get_mccl() -> _ParsedList:
    url = mccl_source_url()
    async with _cache_lock:
        cached = _cache.get(url)
        if (
            cached is not None
            and isinstance(cached[1], _ParsedList)
            and time.monotonic() - cached[0] < CACHE_TTL_SECONDS
        ):
            return cached[1]
        parsed = _parse_mccl(await _fetch_json(url), url)
        logger.info(
            "MCCL: %d channels (%d skipped) from %s", len(parsed.channels), parsed.skipped, url
        )
        _cache[url] = (time.monotonic(), parsed)
        return parsed


async def _get_regions() -> _ParsedRegions:
    url = regions_source_url()
    async with _cache_lock:
        cached = _cache.get(url)
        if (
            cached is not None
            and isinstance(cached[1], _ParsedRegions)
            and time.monotonic() - cached[0] < CACHE_TTL_SECONDS
        ):
            return cached[1]
        parsed = _parse_regions(await _fetch_json(url), url)
        logger.info(
            "Region catalog: %d regions in %d countries from %s",
            sum(parsed.counts.values()),
            len(parsed.trees),
            url,
        )
        _cache[url] = (time.monotonic(), parsed)
        return parsed


@router.get("/channels/countries", response_model=CatalogCountriesResponse)
async def catalog_channel_countries() -> CatalogCountriesResponse:
    """Countries in the community channel catalog, with their channel counts.

    Returns 502 if the catalog cannot be reached or has an unexpected shape.
    """
    catalog = await _get_catalog()
    return CatalogCountriesResponse(
        countries=[
            CatalogCountry(code=code, count=len(entries))
            for code, entries in sorted(catalog.countries.items())
        ],
        generated_at=catalog.generated_at,
        license=catalog.license,
        source_url=catalog.source_url,
    )


@router.get("/channels", response_model=CatalogChannelsResponse)
async def catalog_channels(
    country: str = Query(description="Lowercase country code, e.g. nl"),
) -> CatalogChannelsResponse:
    """Channels of one country from the community channel catalog.

    Keys are hex: derived from the name for hashtag channels, decoded from the
    catalog's base64 for the others. Entries that fail validation are left out
    and counted in ``skipped``. Returns 400 for a malformed country code, 404
    for a country the catalog does not list, 502 when the catalog fails.
    """
    code = country.strip().lower()
    if not _COUNTRY_RE.match(code):
        raise HTTPException(status_code=400, detail="Invalid country code")
    catalog = await _get_catalog()
    if code not in catalog.countries:
        raise HTTPException(status_code=404, detail=f"Country {code} is not in the catalog")
    return CatalogChannelsResponse(
        country=code,
        channels=catalog.countries[code],
        skipped=catalog.skipped.get(code, 0),
        generated_at=catalog.generated_at,
        license=catalog.license,
        source_url=catalog.source_url,
    )


@router.get("/mccl", response_model=CatalogListResponse)
async def catalog_mccl() -> CatalogListResponse:
    """Channels from the MCCL masterlist.

    Keys are hex as MCCL lists them. A ``#`` name whose key is not the one
    derived from the name is left out (the registry stores names only and the
    app would derive a different key), as are malformed entries; both are
    counted in ``skipped``. Returns 502 when the list fails.
    """
    parsed = await _get_mccl()
    return CatalogListResponse(
        channels=parsed.channels, skipped=parsed.skipped, source_url=parsed.source_url
    )


@router.get("/regions/countries", response_model=CatalogRegionCountriesResponse)
async def catalog_region_countries() -> CatalogRegionCountriesResponse:
    """Countries in the community region catalog, with their region counts.

    ``count`` includes the country's own code. Returns 502 if the catalog
    cannot be reached or has an unexpected shape.
    """
    catalog = await _get_regions()
    return CatalogRegionCountriesResponse(
        countries=[
            CatalogRegionCountry(code=code, name=tree.name, count=catalog.counts[code])
            for code, tree in sorted(catalog.trees.items())
        ],
        generated_at=catalog.generated_at,
        source_url=catalog.source_url,
    )


@router.get("/regions", response_model=CatalogRegionsResponse)
async def catalog_regions(
    country: str = Query(description="Lowercase country code, e.g. nl"),
) -> CatalogRegionsResponse:
    """The region tree of one country from the community region catalog.

    Each node's ``code`` is the region name to merge into ``known_regions``;
    ``name`` is a display label. Nodes that fail validation are left out with
    their children and counted in ``skipped``. Returns 400 for a malformed
    country code, 404 for a country the catalog does not list, 502 when the
    catalog fails.
    """
    code = country.strip().lower()
    if not _REGION_CODE_RE.match(code):
        raise HTTPException(status_code=400, detail="Invalid country code")
    catalog = await _get_regions()
    tree = catalog.trees.get(code)
    if tree is None:
        raise HTTPException(status_code=404, detail=f"Country {code} is not in the catalog")
    return CatalogRegionsResponse(
        country=code,
        tree=tree,
        count=catalog.counts[code],
        skipped=catalog.skipped.get(code, 0),
        generated_at=catalog.generated_at,
        source_url=catalog.source_url,
    )
