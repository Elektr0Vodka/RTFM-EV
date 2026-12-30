import asyncio
import logging

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.repository import AppSettingsRepository
from app.version_info import contact_user_agent

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/registry", tags=["registry"])

# Upper bound on wordlist entries one sync source may deliver (per URL). Guards the
# browser's localStorage cache (typically 5-10MB per origin) and the backend
# proxy against a multi-million-line wordlist (see docs/plans/09).
MAX_WORDLIST_ENTRIES = 100_000


class SyncChannel(BaseModel):
    name: str
    key: str


class SyncResponse(BaseModel):
    channels: list[SyncChannel]


class WordlistSyncSource(BaseModel):
    url: str
    ok: bool
    count: int = 0
    error: str | None = None


class WordlistSyncResponse(BaseModel):
    words: list[str]
    sources: list[WordlistSyncSource] = []


@router.get("/sync", response_model=SyncResponse)
async def sync_registry() -> SyncResponse:
    """Fetch the configured remote channel list and return it as a normalised array.

    The remote JSON must be a flat object mapping channel name to hex key:
        { "#amsterdam": "d768f5a0...", ... }

    Returns 400 if no sync URL is configured, 502 if the remote cannot be
    reached or returns unexpected data.
    """
    settings = await AppSettingsRepository.get()
    url = settings.registry_sync_url.strip()

    if not url:
        raise HTTPException(
            status_code=400,
            detail="No sync URL configured. Set one in Settings > Database.",
        )

    try:
        async with httpx.AsyncClient(
            timeout=10.0, follow_redirects=True, headers={"User-Agent": contact_user_agent()}
        ) as client:
            response = await client.get(url)
    except httpx.HTTPError as exc:
        logger.warning("Registry sync fetch failed for %s: %s", url, exc)
        raise HTTPException(status_code=502, detail=f"Could not reach sync URL: {exc}") from exc

    if response.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"Sync source returned HTTP {response.status_code}",
        )

    try:
        payload = response.json()
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail="Sync source returned unexpected format (not JSON)",
        ) from exc

    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=502,
            detail="Sync source returned unexpected format (expected object)",
        )

    channels = [
        SyncChannel(name=name, key=key)
        for name, key in payload.items()
        if isinstance(name, str) and isinstance(key, str)
    ]

    logger.info("Registry sync: fetched %d channels from %s", len(channels), url)
    return SyncResponse(channels=channels)


class _WordlistSourceError(Exception):
    """One wordlist source failed; ``str(exc)`` is the user-facing reason."""


async def _fetch_wordlist_source(client: httpx.AsyncClient, url: str) -> list[str]:
    """Fetch one wordlist URL and return its string entries.

    Raises ``_WordlistSourceError`` when the source cannot be reached, does not
    return HTTP 200, is not a JSON array, or has more than MAX_WORDLIST_ENTRIES
    strings (the per-URL cap).
    """
    try:
        response = await client.get(url)
    except httpx.HTTPError as exc:
        logger.warning("Wordlist sync fetch failed for %s: %s", url, exc)
        raise _WordlistSourceError(f"Could not reach sync URL: {exc}") from exc

    if response.status_code != 200:
        raise _WordlistSourceError(f"Sync source returned HTTP {response.status_code}")

    try:
        payload = response.json()
    except Exception as exc:
        raise _WordlistSourceError("Sync source returned unexpected format (not JSON)") from exc

    if not isinstance(payload, list):
        raise _WordlistSourceError(
            "Sync source returned unexpected format (expected array of strings)"
        )

    words = [word for word in payload if isinstance(word, str)]
    if len(words) > MAX_WORDLIST_ENTRIES:
        raise _WordlistSourceError(
            f"Sync source has too many entries ({len(words)} > {MAX_WORDLIST_ENTRIES} limit)"
        )
    return words


def merge_wordlists(lists: list[list[str]]) -> list[str]:
    """Merge word lists in order: trim, drop blanks and exact duplicates.

    ``Test`` and ``test`` are both kept: a hashtag channel's key follows from
    the name exactly as written, so they are different channels.
    """
    merged: list[str] = []
    seen: set[str] = set()
    for words in lists:
        for raw in words:
            word = raw.strip()
            if not word:
                continue
            if word in seen:
                continue
            seen.add(word)
            merged.append(word)
    return merged


@router.get("/wordlist-sync", response_model=WordlistSyncResponse)
async def sync_wordlist() -> WordlistSyncResponse:
    """Fetch every configured candidate-name list for the channel finder.

    Each remote JSON must be a flat array of strings (candidate channel names,
    with or without a leading ``#``; the browser tries each as written and in
    lowercase). The URLs are fetched in parallel, each with its own timeout and
    MAX_WORDLIST_ENTRIES cap. The words of every source that succeeded are
    merged in URL order, exact duplicates left out; ``sources`` reports
    each URL's outcome so the UI can show which one failed.

    Returns 400 if no sync URL is configured, and 502 only when every source
    failed (the detail names each failure). One failing URL does not drop the
    words of the others.
    """
    settings = await AppSettingsRepository.get()
    urls = [url.strip() for url in settings.wordlist_sync_urls if url.strip()]

    if not urls:
        raise HTTPException(
            status_code=400,
            detail="No wordlist sync URL configured. Set one in Settings > Database.",
        )

    async with httpx.AsyncClient(
        timeout=10.0, follow_redirects=True, headers={"User-Agent": contact_user_agent()}
    ) as client:
        results = await asyncio.gather(
            *(_fetch_wordlist_source(client, url) for url in urls),
            return_exceptions=True,
        )

    sources: list[WordlistSyncSource] = []
    fetched: list[list[str]] = []
    for url, result in zip(urls, results, strict=True):
        if isinstance(result, _WordlistSourceError):
            sources.append(WordlistSyncSource(url=url, ok=False, error=str(result)))
        elif isinstance(result, BaseException):
            # Anything other than the expected per-source failures is a bug;
            # report it for this URL instead of failing the whole sync.
            logger.error("Wordlist sync failed unexpectedly for %s", url, exc_info=result)
            sources.append(
                WordlistSyncSource(url=url, ok=False, error=f"Unexpected error: {result}")
            )
        else:
            fetched.append(result)
            sources.append(WordlistSyncSource(url=url, ok=True, count=len(result)))

    if not fetched:
        if len(sources) == 1:
            detail = sources[0].error or "Wordlist sync failed"
        else:
            detail = f"All {len(sources)} wordlist sync sources failed: " + "; ".join(
                f"{source.url}: {source.error}" for source in sources
            )
        raise HTTPException(status_code=502, detail=detail)

    words = merge_wordlists(fetched)
    logger.info(
        "Wordlist sync: %d candidate names from %d of %d sources",
        len(words),
        len(fetched),
        len(sources),
    )
    return WordlistSyncResponse(words=words, sources=sources)
