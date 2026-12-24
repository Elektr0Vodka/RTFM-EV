from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.services.url_safety import UnsafeUrlError


@pytest.fixture(autouse=True)
def previews_on(monkeypatch):
    """The route answers only while link previews are on."""
    from app.routers import unfurl as unfurl_router

    state = SimpleNamespace(chat_url_previews=True)

    async def get():
        return state

    monkeypatch.setattr(unfurl_router.AppSettingsRepository, "get", get)
    return state


@pytest.mark.asyncio
async def test_nothing_is_fetched_while_previews_are_off(monkeypatch, previews_on):
    from app.routers import unfurl as unfurl_router

    async def fetch(url):
        raise AssertionError("must not fetch")

    previews_on.chat_url_previews = False
    monkeypatch.setattr(unfurl_router, "fetch_link_preview", fetch)
    with pytest.raises(HTTPException) as exc:
        await unfurl_router.get_unfurl(url="https://example.com/p")
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_rejects_unsafe_url(monkeypatch):
    from app.routers import unfurl as unfurl_router

    async def boom(url):
        raise UnsafeUrlError("blocked")

    monkeypatch.setattr(unfurl_router, "fetch_link_preview", boom)
    with pytest.raises(HTTPException) as exc:
        await unfurl_router.get_unfurl(url="http://127.0.0.1/x")
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_returns_preview(monkeypatch):
    from app.routers import unfurl as unfurl_router
    from app.services.unfurl import LinkPreview

    async def fake(url):
        return LinkPreview(url=url, title="T", description="D", image=None, site_name="S")

    monkeypatch.setattr(unfurl_router, "fetch_link_preview", fake)
    result = await unfurl_router.get_unfurl(url="https://example.com/p")
    assert result.title == "T"
    assert result.site_name == "S"


@pytest.mark.asyncio
async def test_a_fetch_that_ran_out_of_time_is_a_preview_that_is_not_there(monkeypatch):
    from fastapi import HTTPException

    from app.routers import unfurl as unfurl_router

    async def too_slow(url: str):
        raise TimeoutError

    monkeypatch.setattr(unfurl_router, "fetch_link_preview", too_slow)
    with pytest.raises(HTTPException) as caught:
        await unfurl_router.get_unfurl(url="https://example.org/slow")
    assert (caught.value.status_code, caught.value.detail) == (502, "preview unavailable")
