"""Received packets as DMC companion firmware sends them to an app that asks.

A companion pushes each packet it hears as ``0x88``. DMC firmware can instead send
``0xD3``: the same, with how far the transmitter was beside our own frequency, the
time on the radio's running clock, and long packets in parts. The format is that of
``docs/companion_rx_log_reference.md`` in Dutch-MeshCore/MeshCore.

Pure: no I/O. ``app/services/rx_frequency.py`` wires it to the radio.
"""

from dataclasses import dataclass

PUSH_LOG_RX_DATA = 0x88
PUSH_TIMED = 0xD2  # without the frequency, for a radio that cannot measure it
PUSH_MEASURED = 0xD3
_HEADER = {PUSH_TIMED: 10, PUSH_MEASURED: 14}

# CMD_GET_STATS with a type of its own, so other firmware answers with an error.
_COMMAND, _REPLY, _TYPE, _LAYOUT = 56, 24, 209, 1
_LONG_PACKETS, _WITH_TIME, WITH_FREQUENCY = 1, 2, 4
ASK = bytes([_COMMAND, _TYPE, _LONG_PACKETS | _WITH_TIME | WITH_FREQUENCY])
STOP = bytes([_COMMAND, _TYPE, 0])

_NOT_MEASURED = -(2**31)


@dataclass(frozen=True)
class HeardPacket:
    snr_x4: int
    """The byte as the radio sent it, not signed. So for ``rssi`` too."""
    rssi: int
    data: bytes
    freq_error: int | None
    """Our own frequency minus that of the transmitter, in Hz. None: not measured, which is not 0."""

    def as_rx_log(self) -> bytes:
        """The ``0x88`` frame of firmware that was not asked."""
        return bytes([PUSH_LOG_RX_DATA, self.snr_x4, self.rssi]) + self.data


def granted(frame: bytes) -> int | None:
    """What the radio will send, from its answer to ``ASK`` or ``STOP``; None for other frames."""
    if len(frame) < 4 or frame[0] != _REPLY or frame[1] != _TYPE:
        return None
    return frame[3] if frame[2] == _LAYOUT else 0


class PacketParts:
    """Puts the parts of a packet together. They come in order, one packet at a time."""

    def __init__(self) -> None:
        self._head: bytes | None = None
        self._data = bytearray()

    def feed(self, frame: bytes) -> HeardPacket | None:
        """The packet, once this frame completes it. A packet that misses a part is lost."""
        header = _HEADER[frame[0]]
        size, place, part = (
            (frame[4], frame[5], frame[header:]) if len(frame) > header else (0, 0, b"")
        )
        # All that is the same in each part: kind, SNR, RSSI, number and size.
        head = bytes(frame[:5])
        if place == 0:
            self._head, self._data = head, bytearray()
        if not part or head != self._head or place != len(self._data) or place + len(part) > size:
            self._head = None
            return None
        self._data += part
        if len(self._data) < size:
            return None
        self._head = None
        error = int.from_bytes(frame[10:14], "little", signed=True) if header == 14 else None
        return HeardPacket(
            snr_x4=frame[1],
            rssi=frame[2],
            data=bytes(self._data),
            freq_error=None if error == _NOT_MEASURED else error,
        )
