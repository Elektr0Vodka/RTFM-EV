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
async def test_an_advert_that_could_not_be_sent_is_tried_again(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    key = SigningKey.generate()
    _pub, event = _advert(key)
    module._client.post = AsyncMock(  # type: ignore[union-attr,method-assign]
        side_effect=httpx.ConnectError("down")
    )
    await module.on_raw(event)

    clock[0] += map_upload._RETRY_SECONDS + 1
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


def _long_advert(key: SigningKey, tail: bytes) -> dict:
    """A signed advert with 32 bytes of app data and more bytes after them."""
    public = bytes(key.verify_key)
    stamp = (1_800_000_000).to_bytes(4, "little")
    app_data = (
        bytes([0x80 | 0x10 | 2])
        + (52_370_000).to_bytes(4, "little", signed=True)
        + (4_890_000).to_bytes(4, "little", signed=True)
        + b"R" * 23
    )
    assert len(app_data) == 32
    signature = key.sign(public + stamp + app_data).signature
    raw = bytes([ADVERT_FLOOD, 0x00]) + public + stamp + signature + app_data + tail
    return {"payload_type": "ADVERT", "data": raw.hex(), "timestamp": 1, "id": 1}


@pytest.mark.asyncio
async def test_only_signed_bytes_are_sent_on(module):
    post = _post(module)
    key = SigningKey.generate()

    await module.on_raw(_long_advert(key, b"tail that nobody signed"))

    assert post.await_count == 0

    await module.on_raw(_long_advert(key, b""))
    assert post.await_count == 1


@pytest.mark.asyncio
async def test_one_node_is_uploaded_once_an_hour_by_our_own_clock(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    post = _post(module)
    key = SigningKey.generate()

    # The advert's own time moves an hour each time; ours a second.
    for step in range(5):
        clock[0] += 1
        await module.on_raw(_advert(key, timestamp=1_800_000_000 + step * 3600)[1])
    assert post.await_count == 1

    clock[0] += 3600
    await module.on_raw(_advert(key, timestamp=1_800_000_000 + 6 * 3600)[1])
    assert post.await_count == 2


@pytest.mark.parametrize("status", [408, 429])
@pytest.mark.asyncio
async def test_a_please_wait_answer_is_tried_again(module, monkeypatch, status):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    key = SigningKey.generate()
    _pubkey, event = _advert(key)

    refused = _post(module, status)
    await module.on_raw(event)
    assert refused.await_count == 1

    clock[0] += map_upload._RETRY_SECONDS + 1
    accepted = _post(module, 200)
    await module.on_raw(event)
    assert accepted.await_count == 1


@pytest.mark.asyncio
async def test_failed_attempts_do_not_use_up_the_hour(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(map_upload, "_MAX_UPLOADS_PER_HOUR", 3)
    failing = _post(module, 503)
    for _ in range(5):
        clock[0] += map_upload._RETRY_SECONDS + 1
        await module.on_raw(_advert()[1])
    assert failing.await_count == 5

    clock[0] += map_upload._RETRY_SECONDS + 1
    working = _post(module, 200)
    for _ in range(5):
        await module.on_raw(_advert()[1])
    assert working.await_count == 3


@pytest.mark.asyncio
async def test_a_failing_node_is_not_tried_with_every_copy(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    failing = _post(module, 503)
    _pubkey, event = _advert()

    for _ in range(10):
        clock[0] += 1
        await module.on_raw(event)

    assert failing.await_count == 1


@pytest.mark.asyncio
async def test_a_restart_of_the_module_keeps_the_count_of_the_hour(module, monkeypatch):
    monkeypatch.setattr(map_upload, "_MAX_UPLOADS_PER_HOUR", 3)
    post = _post(module)
    for _ in range(3):
        await module.on_raw(_advert()[1])

    await module.stop()
    await module.start()
    post = _post(module)
    await module.on_raw(_advert()[1])

    assert post.await_count == 0


@pytest.mark.asyncio
async def test_the_ceiling_shows_in_the_status_and_ends_after_an_hour(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(map_upload, "_MAX_UPLOADS_PER_HOUR", 2)
    post = _post(module)
    for _ in range(3):
        clock[0] += 1
        await module.on_raw(_advert()[1])

    assert post.await_count == 2
    assert module.last_error is not None and "hour" in module.last_error

    clock[0] += 3600
    await module.on_raw(_advert()[1])
    assert post.await_count == 3
    assert module.last_error is None


@pytest.mark.asyncio
async def test_a_refused_advert_does_not_hold_the_nodes_next_one_for_an_hour(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    key = SigningKey.generate()
    refused = _post(module, 400)
    await module.on_raw(_advert(key, timestamp=1_700_000_000)[1])
    assert refused.await_count == 1

    # The module starts again (its table of advert times is empty), and the
    # node's current advert comes in a few minutes later.
    await module.stop()
    await module.start()
    clock[0] += 300
    accepted = _post(module, 200)
    await module.on_raw(_advert(key, timestamp=1_800_000_000)[1])

    assert accepted.await_count == 1


@pytest.mark.asyncio
async def test_while_the_map_does_not_answer_few_requests_go_out(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    failing = _post(module, 503)

    # 1500 adverts from new keys in 750 seconds.
    for _ in range(1500):
        clock[0] += 0.5
        await module.on_raw(_advert()[1])

    assert failing.await_count <= 750 / map_upload._RETRY_SECONDS + 1


@pytest.mark.asyncio
async def test_an_answer_that_asks_to_wait_pauses_all_nodes(module, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(map_upload.time, "monotonic", lambda: clock[0])
    waiting = _post(module, 429)
    await module.on_raw(_advert()[1])
    await module.on_raw(_advert()[1])
    assert waiting.await_count == 1

    clock[0] += map_upload._RETRY_SECONDS + 1
    working = _post(module, 200)
    await module.on_raw(_advert()[1])
    assert working.await_count == 1
