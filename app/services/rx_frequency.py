"""The frequency error of each packet our own radio hears (DMC companion firmware).

After a connect the radio is asked to send every packet with it (``app/rx_log_frames.py``).
Other firmware answers with an error, and then nothing changes. When the radio agrees, a
wrapper on the reader's ``handle_rx`` turns each packet back into the ordinary ``0x88``
frame, so everything after it works as before, and keeps the frequency error until
``on_rx_log_data`` takes it.

The firmware forgets the question at every ``CMD_APP_START``, which RTFM-EV also sends to
read the settings of the radio back. So every place that sends it asks again.

Nothing here transmits on RF: it is a question to the companion only.
"""

from collections import deque

from meshcore import EventType

from app.rx_log_frames import (
    ASK,
    PUSH_MEASURED,
    PUSH_TIMED,
    STOP,
    WITH_FREQUENCY,
    PacketParts,
    granted,
)

RESP_CODE_OK = 0x00
HOOK_ATTR = "_rtfm_rx_frequency"
ASK_TIMEOUT_S = 3.0
# Between the reader and the event handler. Never this many, unless handling stopped.
_WAITING_MAX = 256

# The start of a public key, as MeshCore uses it to name a node.
_KEY_CHARS = 12

_waiting: deque[tuple[bytes, int]] = deque(maxlen=_WAITING_MAX)


def take(raw: bytes) -> int | None:
    """The frequency error of a packet that just came in, once. None: not measured."""
    for entry in _waiting:
        if entry[0] == raw:
            _waiting.remove(entry)
            return entry[1]
    return None


def receiver() -> str | None:
    """Our own radio, that measured it. Two radios give one transmitter different values."""
    from app.services.radio_runtime import radio_runtime

    info = getattr(radio_runtime.meshcore, "self_info", None)
    key = info.get("public_key") if isinstance(info, dict) else None
    return str(key).lower()[:_KEY_CHARS] if key else None


class _Hook:
    def __init__(self, reader) -> None:
        self.bits = 0  # what the radio said it sends
        self.asking = False
        self.parts = PacketParts()
        self.original = reader.handle_rx

    async def handle_frame(self, data):
        frame = bytes(data)
        if self.bits and frame and frame[0] in (PUSH_TIMED, PUSH_MEASURED):
            packet = self.parts.feed(frame)
            if packet is None:
                return None
            if packet.freq_error is not None:
                _waiting.append((packet.data, packet.freq_error))
            return await self.original(bytearray(packet.as_rx_log()))
        bits = granted(frame)
        if bits is not None:
            self.bits = bits
            # meshcore_py does not know this answer. An OK ends the wait of `_put_question`;
            # an answer that comes too late goes no further.
            return await self.original(bytearray([RESP_CODE_OK])) if self.asking else None
        return await self.original(data)


async def _put_question(mc, hook: _Hook, question: bytes) -> None:
    hook.asking = True
    try:
        await mc.commands.send(question, [EventType.OK, EventType.ERROR], timeout=ASK_TIMEOUT_S)
    finally:
        hook.asking = False


async def ask_on_connect(mc) -> bool:
    """Ask the radio for the frequency error of each packet; whether it will send it.

    Call it with the operation lock held, and after the companion bridge is attached: the
    phone apps then see the ordinary frames too.
    """
    reader = mc._reader
    hook: _Hook | None = getattr(reader, HOOK_ATTR, None)
    if hook is None:
        hook = _Hook(reader)
        reader.handle_rx = hook.handle_frame
        setattr(reader, HOOK_ATTR, hook)
    hook.bits = 0
    await _put_question(mc, hook, ASK)
    if hook.bits and not hook.bits & WITH_FREQUENCY:
        # This radio cannot measure it, so the ordinary frames will do.
        await _put_question(mc, hook, STOP)
    return bool(hook.bits & WITH_FREQUENCY)


async def ask_after_app_start(mc) -> None:
    """The firmware forgot the question. Call it after ``send_appstart``, with the lock held."""
    hook: _Hook | None = getattr(getattr(mc, "_reader", None), HOOK_ATTR, None)
    if isinstance(hook, _Hook) and hook.bits & WITH_FREQUENCY:
        await _put_question(mc, hook, ASK)
