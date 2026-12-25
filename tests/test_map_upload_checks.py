"""Map upload: which adverts are sent on, and how many."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from nacl.signing import SigningKey

from app.fanout import map_upload
from app.fanout.map_upload import MapUploadModule

ADVERT_FLOOD = 0x11  # version 0, type ADVERT, route FLOOD


def _advert(
    key: SigningKey | None = None,
    *,
    timestamp: int = 1_800_000_000,
    role: int = 2,
    name: bytes = b"Rpt",
    break_signature: bool = False,
) -> tuple[str, dict]:
    """A signed repeater advert with a position, as a raw packet event."""
    key = key or SigningKey.generate()
    public = bytes(key.verify_key)
    stamp = timestamp.to_bytes(4, "little")
    app_data = (
        bytes([0x80 | 0x10 | role])
        + (52_370_000).to_bytes(4, "little", signed=True)
        + (4_890_000).to_bytes(4, "little", signed=True)
        + name
    )
    signature = bytearray(key.sign(public + stamp + app_data).signature)
    if break_signature:
        signature[0] ^= 0x01
    raw = bytes([ADVERT_FLOOD, 0x00]) + public + stamp + bytes(signature) + app_data
    event = {"payload_type": "ADVERT", "data": raw.hex(), "timestamp": 1, "id": 1}
    return public.hex(), event


@pytest.fixture
async def module():
    mod = MapUploadModule("test-id", {"dry_run": False, "api_url": ""}, name="Map")
    await mod.start()
    yield mod
    await mod.stop()


def _post(mod: MapUploadModule, status: int = 200) -> AsyncMock:
    response = MagicMock()
    response.status_code = status
    response.text = "no"
    if status >= 400:
        response.raise_for_status = MagicMock(
            side_effect=httpx.HTTPStatusError("refused", request=MagicMock(), response=response)
        )
    post = AsyncMock(return_value=response)
    mod._client.post = post  # type: ignore[union-attr,method-assign]
    return post


@pytest.fixture(autouse=True)
def _keys():
    with (
        patch("app.fanout.map_upload.get_private_key", return_value=bytes(range(64))),
        patch("app.fanout.map_upload.get_public_key", return_value=bytes(range(32))),
        patch(
            "app.fanout.map_upload._get_radio_params",
            return_value={"freq": 869.618, "cr": 8, "sf": 8, "bw": 62.5},
        ),
    ):
        yield


@pytest.mark.asyncio
async def test_a_signed_advert_is_uploaded(module):
    post = _post(module)
    _key, event = _advert()

    await module.on_raw(event)

    post.assert_awaited_once()


@pytest.mark.asyncio
async def test_an_advert_whose_signature_does_not_fit_is_not_uploaded(module):
    post = _post(module)
    _key, event = _advert(break_signature=True)

    await module.on_raw(event)

    post.assert_not_awaited()


@pytest.mark.asyncio
async def test_a_refused_advert_is_not_sent_again(module):
    post = _post(module, status=400)
    key = SigningKey.generate()
    _pub, event = _advert(key)

    await module.on_raw(event)
    await module.on_raw(event)  # a further copy of the same advert

    post.assert_awaited_once()


@pytest.mark.asyncio
async def test_an_advert_that_could_not_be_sent_is_tried_again(module):
    key = SigningKey.generate()
    _pub, event = _advert(key)
    module._client.post = AsyncMock(  # type: ignore[union-attr,method-assign]
        side_effect=httpx.ConnectError("down")
    )
    await module.on_raw(event)

    post = _post(module)
    await module.on_raw(event)

    post.assert_awaited_once()


@pytest.mark.asyncio
async def test_copies_that_arrive_during_an_upload_start_no_second_one(module):
    import asyncio

    key = SigningKey.generate()
    _pub, event = _advert(key)
    release = asyncio.Event()
    response = MagicMock()
    response.status_code = 200
    response.raise_for_status = MagicMock()

    async def slow_post(*_args, **_kwargs):
        await release.wait()
        return response

    post = AsyncMock(side_effect=slow_post)
    module._client.post = post  # type: ignore[union-attr,method-assign]

    copies = [asyncio.create_task(module.on_raw(event)) for _ in range(3)]
    await asyncio.sleep(0.05)
    release.set()
    await asyncio.wait_for(asyncio.gather(*copies), 5)

    post.assert_awaited_once()


@pytest.mark.asyncio
async def test_uploads_per_hour_have_a_ceiling(module, monkeypatch):
    monkeypatch.setattr(map_upload, "_MAX_UPLOADS_PER_HOUR", 5)
    post = _post(module)

    for _ in range(12):
        _pub, event = _advert()
        await module.on_raw(event)

    assert post.await_count == 5


@pytest.mark.asyncio
async def test_the_table_of_seen_nodes_has_a_ceiling(module, monkeypatch):
    monkeypatch.setattr(map_upload, "_MAX_SEEN_NODES", 10)
    _post(module)

    for _ in range(25):
        _pub, event = _advert()
        await module.on_raw(event)

    assert len(module._seen) == 10
