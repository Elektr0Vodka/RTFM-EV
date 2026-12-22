"""MQTT publishers: a dropped connection is noticed, counted and retried calmly."""

import asyncio
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import aiomqtt
import pytest

from app.fanout.community_mqtt import CommunityMqttPublisher
from app.fanout.mqtt import MqttPublisher
from app.fanout.mqtt_base import _BACKOFF_MIN

PUBKEY = bytes.fromhex("AB" * 32)

_real_sleep = asyncio.sleep


class _Client:
    """aiomqtt.Client stand-in whose ``messages`` raises when the link drops."""

    def __init__(self) -> None:
        self._dropped = asyncio.Event()
        self.refuse = False
        self.publish = AsyncMock()
        self.subscribe = AsyncMock()

    async def __aenter__(self):
        if self.refuse:
            raise OSError("refused")
        return self

    async def __aexit__(self, *_exc):
        return False

    def drop(self) -> None:
        self._dropped.set()

    @property
    def messages(self):
        async def stream():
            await self._dropped.wait()
            raise aiomqtt.MqttError(
                "Disconnected during message iteration"
            ) from aiomqtt.MqttCodeError(141, "Unexpected disconnection")
            yield  # pragma: no cover - makes this an async generator

        return stream()


async def _until(condition, what: str) -> None:
    for _ in range(500):
        if condition():
            return
        await _real_sleep(0.002)
    raise AssertionError(f"timed out waiting until {what}")


@asynccontextmanager
async def _running(publisher, settings, make_client=_Client):
    """Run the publisher's loop; ``env.clients`` are the connections it opened."""
    env = SimpleNamespace(clients=[], sleeps=[])

    def factory(**_kwargs):
        client = make_client()
        env.clients.append(client)
        return client

    async def fast_sleep(seconds):
        env.sleeps.append(seconds)
        await _real_sleep(0)

    with (
        patch("app.fanout.mqtt_base.aiomqtt.Client", side_effect=factory),
        patch("app.fanout.mqtt_base._broadcast_health"),
        patch("app.fanout.mqtt_base.asyncio.sleep", side_effect=fast_sleep),
        patch("app.websocket.broadcast_success") as env.success,
        patch("app.websocket.broadcast_error") as env.error,
    ):
        await publisher.start(settings)
        try:
            await _until(lambda: publisher.connected, "first connect")
            yield env
        finally:
            await publisher.stop()


def _private_settings() -> SimpleNamespace:
    return SimpleNamespace(
        mqtt_broker_host="broker.local",
        mqtt_broker_port=1883,
        mqtt_username="",
        mqtt_password="",
        mqtt_use_tls=False,
        mqtt_tls_insecure=False,
        mqtt_topic_prefix="meshcore",
        mqtt_publish_messages=True,
        mqtt_publish_raw_packets=True,
    )


@pytest.mark.asyncio
async def test_dropped_connection_reconnects_without_waiting_for_a_publish():
    publisher = MqttPublisher()
    async with _running(publisher, _private_settings()) as env:
        env.clients[0].drop()
        await _until(lambda: len(env.clients) == 2 and publisher.connected, "reconnect")
        env.clients[0].publish.assert_not_awaited()


@pytest.mark.asyncio
async def test_dropped_connection_counts_as_one_reconnect():
    publisher = MqttPublisher()
    async with _running(publisher, _private_settings()) as env:
        env.clients[0].drop()
        await _until(lambda: len(env.clients) == 2 and publisher.connected, "reconnect")
        assert publisher.reconnects == 1


@pytest.mark.asyncio
async def test_failed_publish_counts_as_one_reconnect():
    publisher = MqttPublisher()
    async with _running(publisher, _private_settings()) as env:
        env.clients[0].publish.side_effect = aiomqtt.MqttError("not connected")
        await publisher.publish("t", {})
        env.clients[0].drop()
        assert publisher.connected is False
        await _until(lambda: len(env.clients) == 2 and publisher.connected, "reconnect")
        assert publisher.publish_failures == 1
        assert publisher.reconnects == 1


@pytest.mark.asyncio
async def test_drop_that_heals_on_the_first_retry_shows_no_new_toast():
    publisher = MqttPublisher()
    async with _running(publisher, _private_settings()) as env:
        env.clients[0].publish.side_effect = aiomqtt.MqttError("not connected")
        await publisher.publish("t", {})
        await _until(lambda: len(env.clients) == 2 and publisher.connected, "reconnect")
        assert env.success.call_count == 1
        env.error.assert_not_called()


@pytest.mark.asyncio
async def test_drop_followed_by_a_failed_retry_shows_the_error_and_the_recovery():
    publisher = MqttPublisher()
    made = 0

    def make_client():
        nonlocal made
        made += 1
        client = _Client()
        client.refuse = made == 2
        return client

    async with _running(publisher, _private_settings(), make_client) as env:
        env.clients[0].drop()
        await _until(lambda: len(env.clients) == 3 and publisher.connected, "recovery")
        assert env.error.call_count == 1
        assert env.success.call_count == 2


@pytest.mark.asyncio
async def test_broker_that_keeps_dropping_right_away_is_retried_ever_slower():
    publisher = MqttPublisher()

    def make_client():
        client = _Client()
        client.drop()
        return client

    async with _running(publisher, _private_settings(), make_client) as env:
        await _until(lambda: len(env.sleeps) >= 3, "three retries")
        assert env.sleeps[:3] == [_BACKOFF_MIN, _BACKOFF_MIN * 2, _BACKOFF_MIN * 4]


@pytest.mark.asyncio
async def test_drop_after_a_stable_connection_starts_again_at_the_shortest_wait():
    publisher = MqttPublisher()
    with patch("app.fanout.mqtt_base._STABLE_CONNECTION_SECONDS", 0):
        async with _running(publisher, _private_settings()) as env:
            for n in (1, 2, 3):
                env.clients[-1].drop()
                await _until(
                    lambda n=n: len(env.clients) == n + 1 and publisher.connected, "reconnect"
                )
            assert env.sleeps[:3] == [_BACKOFF_MIN] * 3


# -- Community MQTT: a broker that never answers the error topic subscription ------


def _community_settings() -> SimpleNamespace:
    return SimpleNamespace(
        community_mqtt_enabled=True,
        community_mqtt_broker_host="broker.local",
        community_mqtt_broker_port=1883,
        community_mqtt_transport="tcp",
        community_mqtt_use_tls=False,
        community_mqtt_tls_verify=False,
        community_mqtt_auth_mode="none",
        community_mqtt_iata="AMS",
        community_mqtt_publish_status=False,
        community_mqtt_listen_broker_errors=True,
    )


@pytest.fixture
def _radio_key():
    radio = MagicMock()
    radio.meshcore.self_info = {"name": "Node"}
    with (
        patch("app.keystore.get_public_key", return_value=PUBKEY),
        patch("app.keystore.get_private_key", return_value=None),
        patch("app.services.radio_runtime.radio_runtime", radio),
    ):
        yield


def _silent_client() -> _Client:
    client = _Client()
    client.subscribe.side_effect = aiomqtt.MqttError("Operation timed out")
    return client


@pytest.mark.asyncio
async def test_unanswered_error_topic_reconnects_once_and_is_not_asked_again(_radio_key):
    publisher = CommunityMqttPublisher()
    async with _running(publisher, _community_settings(), _silent_client) as env:
        await _until(lambda: len(env.clients) == 2 and publisher.connected, "reconnect")
        for _ in range(20):
            await _real_sleep(0.002)
        env.clients[0].subscribe.assert_awaited_once()
        env.clients[1].subscribe.assert_not_awaited()
        assert len(env.clients) == 2
        assert publisher.connected is True


@pytest.mark.asyncio
async def test_error_topic_is_asked_again_after_the_integration_restarts(_radio_key):
    publisher = CommunityMqttPublisher()
    async with _running(publisher, _community_settings(), _silent_client) as env:
        await _until(lambda: len(env.clients) == 2 and publisher.connected, "reconnect")
    async with _running(publisher, _community_settings()) as env:
        await _until(lambda: env.clients[0].subscribe.await_count == 1, "subscribe")


@pytest.mark.asyncio
async def test_error_topic_is_asked_again_after_an_ordinary_drop(_radio_key):
    publisher = CommunityMqttPublisher()
    async with _running(publisher, _community_settings()) as env:
        await _until(lambda: env.clients[0].subscribe.await_count == 1, "subscribe")
        env.clients[0].drop()
        await _until(
            lambda: len(env.clients) == 2 and env.clients[1].subscribe.await_count == 1,
            "second subscribe",
        )
