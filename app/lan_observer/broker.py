"""The connection to the user's own MQTT broker, for reading only.

``SubscribeOnlyClient`` is all the rest of the package gets to see: it can
subscribe and hand out messages. The MQTT client itself stays private, is opened
without a last will, and nothing here can write to the broker.
"""

import asyncio
import ssl
from collections.abc import AsyncIterator, Callable
from typing import Any, Self

import aiomqtt

from app.lan_observer.repository import StoredSettings

# Messages that wait while one is handled; more than this are dropped and counted.
MAX_QUEUED_MESSAGES = 1000


class CountingQueue(asyncio.Queue):
    """Drops what does not fit and counts it (the library would log every one)."""

    def __init__(self, maxsize: int = 0) -> None:
        super().__init__(maxsize)
        self.dropped = 0

    def put_nowait(self, item: Any) -> None:
        if self.full():
            self.dropped += 1
            return
        super().put_nowait(item)


class SubscriptionRefused(Exception):
    """The broker let us in, but this login may not read the topic."""

    def __init__(self, topic: str) -> None:
        super().__init__(f"the broker does not allow this login to read {topic}")


class SubscribeOnlyClient:
    def __init__(self, settings: StoredSettings, new_queue: Callable[..., CountingQueue]) -> None:
        options: dict[str, Any] = {}
        if settings.transport == "websockets":
            options = {"transport": "websockets", "websocket_path": settings.websocket_path}
        self.__client = aiomqtt.Client(
            hostname=settings.broker_host,
            port=settings.broker_port,
            username=settings.username or None,
            password=settings.password or None,
            tls_context=_tls_context(settings),
            queue_type=new_queue,  # type: ignore[arg-type]  # only ever called
            max_queued_incoming_messages=MAX_QUEUED_MESSAGES,
            **options,
        )

    async def __aenter__(self) -> Self:
        await self.__client.__aenter__()
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self.__client.__aexit__(*exc)

    async def subscribe(self, topics: list[str]) -> None:
        for topic in topics:
            for code in await self.__client.subscribe(topic, qos=1):
                if (code if isinstance(code, int) else code.value) >= 128:
                    raise SubscriptionRefused(topic)

    async def messages(self) -> AsyncIterator[aiomqtt.Message]:
        async for message in self.__client.messages:
            yield message


def _tls_context(settings: StoredSettings) -> ssl.SSLContext | None:
    if not settings.use_tls:
        return None
    context = ssl.create_default_context()
    if settings.tls_insecure:
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
    return context
