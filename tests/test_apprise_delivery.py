"""Apprise delivery: per-URL retry, refused URLs, redaction and mention-only alerts.

Apprise is faked throughout; no test sends a real notification.
"""

import logging
from types import SimpleNamespace
from unittest.mock import patch

import apprise
import pytest

from app.fanout.apprise_mod import AppriseModule
from app.routers.fanout import _validate_apprise_config

GOOD = "json://good.invalid/SECRET-GOOD"
BAD = "json://bad.invalid/SECRET-BAD"
REFUSED = "nope://SECRET-REFUSED"
RealApprise = apprise.Apprise


class FakeApprise:
    """Stands in for apprise.Apprise: records sends, fails or raises on demand."""

    sent: list[str] = []
    fail: set[str] = set()
    boom: set[str] = set()
    boom_once: set[str] = set()

    def __init__(self) -> None:
        self.urls: list[str] = []

    def add(self, url: str) -> bool:
        if url.startswith("nope:"):
            return False
        self.urls.append(url)
        return True

    def notify(self, **_kwargs) -> bool:
        ok = True
        for url in self.urls:
            FakeApprise.sent.append(url)
            if url in FakeApprise.boom or url in FakeApprise.boom_once:
                FakeApprise.boom_once.discard(url)
                raise RuntimeError(f"cannot reach {url}")
            ok = ok and url not in FakeApprise.fail
        return ok


@pytest.fixture(autouse=True)
def fake_apprise(monkeypatch):
    FakeApprise.sent = []
    FakeApprise.fail = set()
    FakeApprise.boom = set()
    FakeApprise.boom_once = set()
    monkeypatch.setattr(apprise, "Apprise", FakeApprise)
    monkeypatch.setattr("app.fanout.apprise_mod._RETRY_DELAY_S", 0)
    monkeypatch.setattr("app.fanout.base._broadcast_fanout_health", lambda: None)


def _module(*urls: str, **config) -> AppriseModule:
    return AppriseModule("ap", {"urls": "\n".join(urls), **config})


def _dm(text: str = "hello") -> dict:
    return {"type": "PRIV", "text": text, "sender_name": "Alice", "conversation_key": "aa"}


def _chan(text: str) -> dict:
    return {
        "type": "CHAN",
        "text": f"Alice: {text}",
        "sender_name": "Alice",
        "channel_name": "#test",
        "conversation_key": "bb",
    }


def _radio(name: str | None):
    mc = None if name is None else SimpleNamespace(self_info={"name": name})
    return patch("app.services.radio_runtime.radio_runtime", SimpleNamespace(meshcore=mc))


class TestPerUrlRetry:
    @pytest.mark.asyncio
    async def test_only_the_failed_url_is_retried(self):
        FakeApprise.fail = {BAD}
        mod = _module(GOOD, BAD)
        await mod.on_message(_dm())
        assert FakeApprise.sent.count(GOOD) == 1
        assert FakeApprise.sent.count(BAD) == 3
        assert mod.status == "error"

    @pytest.mark.asyncio
    async def test_a_raising_url_does_not_block_or_repeat_the_others(self):
        FakeApprise.boom = {BAD}
        mod = _module(BAD, GOOD)
        await mod.on_message(_dm())
        assert FakeApprise.sent.count(GOOD) == 1
        assert FakeApprise.sent.count(BAD) == 3

    @pytest.mark.asyncio
    async def test_success_clears_the_error(self):
        FakeApprise.fail = {BAD}
        mod = _module(BAD)
        await mod.on_message(_dm())
        assert mod.last_error
        FakeApprise.fail = set()
        await mod.on_message(_dm())
        assert mod.last_error is None
        assert mod.status == "connected"

    @pytest.mark.asyncio
    async def test_status_shows_the_latest_failure_not_an_earlier_exception(self):
        FakeApprise.boom_once = {BAD}
        FakeApprise.fail = {BAD}
        mod = _module(BAD)
        await mod.on_message(_dm())
        assert "RuntimeError" not in mod.last_error
        assert "not delivered" in mod.last_error


class TestRefusedUrl:
    @pytest.mark.asyncio
    async def test_refused_url_is_an_error_even_when_the_others_deliver(self):
        mod = _module(GOOD, REFUSED)
        await mod.on_message(_dm())
        assert FakeApprise.sent == [GOOD]
        assert mod.status == "error"
        assert "URL 2 (nope://)" in mod.last_error

    @pytest.mark.asyncio
    async def test_refused_url_shows_on_start_before_any_message(self):
        mod = _module(GOOD, REFUSED)
        await mod.start()
        assert FakeApprise.sent == []
        assert mod.status == "error"
        assert "URL 2 (nope://)" in mod.last_error


class TestNoUrlLeaks:
    @pytest.mark.asyncio
    async def test_no_url_or_token_in_logs_or_status(self, caplog):
        FakeApprise.boom = {BAD}
        mod = _module(GOOD, BAD, REFUSED, "SECRET-NOSCHEME")
        with caplog.at_level(logging.DEBUG):
            await mod.start()
            await mod.on_message(_dm())
        assert "SECRET" not in caplog.text
        assert "SECRET" not in mod.last_error

    @pytest.mark.asyncio
    async def test_apprise_own_log_lines_are_redacted(self, caplog, monkeypatch):
        """Apprise logs a URL it cannot use in full; only the build step runs here."""
        monkeypatch.setattr(apprise, "Apprise", RealApprise)
        mod = _module("nope://SECRET-A", "SECRET-B", "discord://SECRET-C")
        with caplog.at_level(logging.DEBUG):
            await mod.start()
        assert "SECRET" not in caplog.text
        assert "URL 1 (nope://)" in mod.last_error
        assert "URL 3 (discord://)" in mod.last_error


@pytest.mark.usefixtures("test_db")
class TestMentionOnly:
    @pytest.mark.asyncio
    async def test_old_config_sends_every_channel_message(self):
        with _radio("Bob"):
            await _module(GOOD).on_message(_chan("no mention here"))
        assert FakeApprise.sent == [GOOD]

    @pytest.mark.asyncio
    async def test_on_skips_channel_messages_without_a_mention(self):
        with _radio("Bob"):
            await _module(GOOD, mentions_only=True).on_message(_chan("hi @[Carol], Bob"))
        assert FakeApprise.sent == []

    @pytest.mark.asyncio
    async def test_on_sends_a_mention_in_any_case(self):
        with _radio("Bob"):
            await _module(GOOD, mentions_only=True).on_message(_chan("hi @[bOB]"))
        assert FakeApprise.sent == [GOOD]

    @pytest.mark.asyncio
    async def test_on_follows_a_renamed_radio(self):
        mod = _module(GOOD, mentions_only=True)
        with _radio("Bob"):
            await mod.on_message(_chan("hi @[Robert]"))
        with _radio("Robert"):
            await mod.on_message(_chan("hi @[Robert]"))
        assert FakeApprise.sent == [GOOD]

    @pytest.mark.asyncio
    async def test_on_skips_a_reaction_to_my_message(self):
        with _radio("Bob"):
            await _module(GOOD, mentions_only=True).on_message(_chan("👍@[Bob]\n0123abcd"))
        assert FakeApprise.sent == []

    @pytest.mark.asyncio
    @pytest.mark.parametrize("name", [None, ""])
    async def test_on_without_a_radio_name_sends_no_channel_messages(self, name):
        with _radio(name):
            await _module(GOOD, mentions_only=True).on_message(_chan("hi @[Bob]"))
        assert FakeApprise.sent == []

    @pytest.mark.asyncio
    async def test_on_leaves_direct_messages_alone(self):
        with _radio("Bob"):
            await _module(GOOD, mentions_only=True).on_message(_dm("no mention"))
        assert FakeApprise.sent == [GOOD]


class TestMentionOnlyConfig:
    def test_missing_option_stays_off(self):
        config = {"urls": GOOD}
        _validate_apprise_config(config)
        assert config["mentions_only"] is False

    def test_option_is_kept(self):
        config = {"urls": GOOD, "mentions_only": True}
        _validate_apprise_config(config)
        assert config["mentions_only"] is True
