"""
MeshCore packet decoder for historical packet decryption.
Based on https://github.com/michaelhart/meshcore-decoder
"""

import hashlib
import hmac
import logging
from collections import OrderedDict
from dataclasses import dataclass
from enum import IntEnum

import nacl.bindings
from Crypto.Cipher import AES
from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey

from app.log_throttle import ThrottledLog
from app.mesh_names import clean_mesh_name

logger = logging.getLogger(__name__)

# One line per packet would grow the log with the traffic on air.
_location_warning = ThrottledLog(logger)
_signature_error_warning = ThrottledLog(logger)


class PayloadType(IntEnum):
    REQUEST = 0x00
    RESPONSE = 0x01
    TEXT_MESSAGE = 0x02
    ACK = 0x03
    ADVERT = 0x04
    GROUP_TEXT = 0x05
    GROUP_DATA = 0x06
    ANON_REQUEST = 0x07
    PATH = 0x08
    TRACE = 0x09
    MULTIPART = 0x0A
    CONTROL = 0x0B
    RAW_CUSTOM = 0x0F


class RouteType(IntEnum):
    TRANSPORT_FLOOD = 0x00
    FLOOD = 0x01
    DIRECT = 0x02
    TRANSPORT_DIRECT = 0x03


@dataclass
class DecryptedGroupText:
    """Result of decrypting a GroupText (channel) message."""

    timestamp: int
    flags: int
    sender: str | None
    message: str
    channel_hash: str


# meshcore-open's chunked image transport tags its GRP_DATA blobs with this
# data type (``lib/services/image_chunk_transport.dart``: ``dataTypeAeicImage``).
GROUP_DATA_TYPE_AEIC_IMAGE = 0xAE1C

# Sentinel ``txt_type`` for stored GRP_DATA placeholder rows. Firmware group
# text types occupy 0..3 (two bits), so this value can never collide.
TXT_TYPE_GROUP_DATA = 0x40

# Stored payload type for packets whose header version bits (6-7) are 1-3.
# MeshCore 1.18.0 knows only PAYLOAD_VER_1 (0x00) and drops the rest in
# Dispatcher::tryParsePacket ("unsupported packet version"), after logRxRaw has
# already pushed them to us. Trail Mate sends version 1 by default.
OTHER_VERSION_PAYLOAD_TYPE = "OTHER_VERSION"

# Companion firmware 1.18 txt_type for an explicit CLI command sent to a
# companion (TxtDataHelpers.h TXT_TYPE_CLI_COMMAND). Our radio runs it only
# when the sender has Remote CLI permission (contact flags 0x10); either way
# it is not chat.
TXT_TYPE_CLI_COMMAND = 3


@dataclass
class GroupDataImageChunk:
    """Header of one meshcore-open image chunk carried in a GRP_DATA blob.

    Layout (``image_chunk_transport.dart``): ``sender_prefix(2) | img_id(1) |
    idx<<4 | total (1) | body``. ``idx == total`` marks the XOR parity chunk.
    The image body is NOT decoded (it needs meshcore-open's neural codec).
    """

    sender_prefix: str  # first two bytes of the sender's public key, hex
    img_id: int
    index: int
    total: int
    body_len: int

    @property
    def is_parity(self) -> bool:
        return self.index == self.total


@dataclass
class DecryptedGroupData:
    """Result of decrypting a GRP_DATA (channel datagram) packet.

    Plaintext layout (firmware ``BaseChatMesh::sendGroupData``):
    ``data_type(uint16 LE) | data_len(uint8) | blob``.
    """

    data_type: int
    data: bytes
    channel_hash: str
    image_chunk: GroupDataImageChunk | None = None


@dataclass
class DecryptedDirectMessage:
    """Result of decrypting a TEXT_MESSAGE (direct message)."""

    timestamp: int
    flags: int
    message: str
    dest_hash: str  # First byte of destination pubkey as hex
    src_hash: str  # First byte of sender pubkey as hex
    signed_sender_prefix: str | None = None

    @property
    def txt_type(self) -> int:
        return self.flags >> 2

    @property
    def attempt(self) -> int:
        return self.flags & 0x03


@dataclass
class DecryptedPathPayload:
    """Result of decrypting a PATH payload."""

    dest_hash: str
    src_hash: str
    returned_path: bytes
    returned_path_len: int
    returned_path_hash_mode: int
    extra_type: int
    extra: bytes


@dataclass
class ParsedAdvertisement:
    """Result of parsing an advertisement packet."""

    public_key: str  # 64-char hex
    timestamp: int  # Unix timestamp from the advertisement
    name: str | None
    lat: float | None
    lon: float | None
    device_role: int  # 1=Chat, 2=Repeater, 3=Room, 4=Sensor


@dataclass
class PacketInfo:
    """Basic packet header info."""

    route_type: RouteType
    payload_type: PayloadType
    payload_version: int
    path_length: int  # Decoded hop count (not the raw wire byte)
    path: bytes  # The routing path bytes (empty if path_length is 0)
    payload: bytes
    path_hash_size: int = 1  # Bytes per hop: 1, 2, or 3
    transport_codes: tuple[int, int] | None = None  # (code_1, code_2) for TRANSPORT_* routes


def _is_valid_advert_location(lat: float, lon: float) -> bool:
    return -90 <= lat <= 90 and -180 <= lon <= 180


def extract_payload(raw_packet: bytes) -> bytes | None:
    """
    Extract just the payload from a raw packet, skipping header and path.

    Packet structure:
    - Byte 0: header (route_type, payload_type, version)
    - For TRANSPORT routes: bytes 1-4 are transport codes
    - Next byte: path byte (packed as [hash_mode:2][hop_count:6])
    - Next hop_count * hash_size bytes: path data
    - Remaining: payload

    Returns the payload bytes, or None if packet is malformed.
    """
    from app.path_utils import parse_packet_envelope

    envelope = parse_packet_envelope(raw_packet)
    return envelope.payload if envelope is not None else None


def parse_packet(raw_packet: bytes, *, any_version: bool = False) -> PacketInfo | None:
    """Parse a raw packet and extract basic info.

    Returns None for header versions 1-3 unless ``any_version`` is set, the way
    firmware drops them (see OTHER_VERSION_PAYLOAD_TYPE), so no caller handles
    them as their inner payload type.
    """
    from app.path_utils import parse_packet_envelope

    envelope = parse_packet_envelope(raw_packet)
    if envelope is None:
        return None
    if envelope.payload_version != 0 and not any_version:
        return None
    try:
        return PacketInfo(
            route_type=RouteType(envelope.route_type),
            payload_type=PayloadType(envelope.payload_type),
            payload_version=envelope.payload_version,
            path_length=envelope.hop_count,
            path_hash_size=envelope.hash_size,
            path=envelope.path,
            payload=envelope.payload,
            transport_codes=envelope.transport_codes,
        )
    except ValueError:
        return None


def _mac_then_decrypt_group_payload(payload: bytes, channel_key: bytes) -> tuple[str, bytes] | None:
    """Verify the MAC and decrypt a group (GRP_TXT / GRP_DATA) payload.

    Shared layout: ``channel_hash(1) | cipher_mac(2) | ciphertext``. Returns the
    channel hash (hex) and the raw decrypted bytes, or None on any failure.
    """
    if len(payload) < 3:
        return None

    channel_hash = format(payload[0], "02x")
    cipher_mac = payload[1:3]
    ciphertext = payload[3:]

    if len(ciphertext) == 0 or len(ciphertext) % 16 != 0:
        # AES requires 16-byte blocks
        return None

    # Create the 32-byte channel secret (key + 16 zero bytes)
    channel_secret = channel_key + bytes(16)

    # Verify MAC: HMAC-SHA256 of ciphertext using full 32-byte secret
    calculated_mac = hmac.new(channel_secret, ciphertext, hashlib.sha256).digest()
    if calculated_mac[:2] != cipher_mac:
        return None

    # Decrypt using AES-128 ECB with the 16-byte key
    try:
        cipher = AES.new(channel_key, AES.MODE_ECB)
        decrypted = cipher.decrypt(ciphertext)
    except Exception as e:
        logger.debug("AES decryption failed: %s", e)
        return None

    return channel_hash, decrypted


def decrypt_group_text(payload: bytes, channel_key: bytes) -> DecryptedGroupText | None:
    """
    Decrypt a GroupText payload using the channel key.

    GroupText structure:
    - channel_hash (1 byte): First byte of SHA256 of channel key
    - cipher_mac (2 bytes): First 2 bytes of HMAC-SHA256
    - ciphertext (rest): AES-128 ECB encrypted content

    Decrypted content structure:
    - timestamp (4 bytes, little-endian)
    - flags (1 byte)
    - message text (null-terminated string, format: "sender: message")
    """
    opened = _mac_then_decrypt_group_payload(payload, channel_key)
    if opened is None:
        return None
    channel_hash, decrypted = opened

    if len(decrypted) < 5:
        return None

    # Parse decrypted content
    timestamp = int.from_bytes(decrypted[0:4], "little")
    flags = decrypted[4]

    # Extract message text (UTF-8, null-terminated)
    message_bytes = decrypted[5:]
    try:
        message_text = message_bytes.decode("utf-8")
        # Remove null terminator and any padding
        null_idx = message_text.find("\x00")
        if null_idx >= 0:
            message_text = message_text[:null_idx]
    except UnicodeDecodeError:
        return None

    # Parse "sender: message" format
    sender = None
    content = message_text
    colon_idx = message_text.find(": ")
    if 0 < colon_idx < 50:
        potential_sender = message_text[:colon_idx]
        # Check for invalid characters in sender name
        if not any(c in potential_sender for c in ":[]\x00"):
            sender = potential_sender
            content = message_text[colon_idx + 2 :]

    return DecryptedGroupText(
        timestamp=timestamp,
        flags=flags,
        sender=sender,
        message=content,
        channel_hash=channel_hash,
    )


def parse_group_data_image_chunk(blob: bytes) -> GroupDataImageChunk | None:
    """Parse the 4-byte meshcore-open image chunk header from a GRP_DATA blob."""
    if len(blob) < 4:
        return None
    idx_total = blob[3]
    index = idx_total >> 4
    total = idx_total & 0x0F
    # total is 1..15 data chunks; idx runs 0..total (idx == total is parity).
    if total < 1 or index > total:
        return None
    return GroupDataImageChunk(
        sender_prefix=blob[0:2].hex(),
        img_id=blob[2],
        index=index,
        total=total,
        body_len=len(blob) - 4,
    )


def decrypt_group_data(payload: bytes, channel_key: bytes) -> DecryptedGroupData | None:
    """
    Decrypt a GRP_DATA payload using the channel key.

    Same envelope as GroupText (channel_hash, 2-byte MAC, AES-128 ECB). The
    plaintext is ``data_type(uint16 LE) | data_len(uint8) | blob``; ``data_len``
    is authoritative (the ciphertext is zero-padded to the block size). Mirrors
    the firmware checks in ``BaseChatMesh::onGroupDataRecv``.
    """
    opened = _mac_then_decrypt_group_payload(payload, channel_key)
    if opened is None:
        return None
    channel_hash, decrypted = opened

    if len(decrypted) < 3:
        return None
    data_type = int.from_bytes(decrypted[0:2], "little")
    data_len = decrypted[2]
    if data_len > len(decrypted) - 3:
        return None
    blob = bytes(decrypted[3 : 3 + data_len])

    image_chunk = None
    if data_type == GROUP_DATA_TYPE_AEIC_IMAGE:
        image_chunk = parse_group_data_image_chunk(blob)

    return DecryptedGroupData(
        data_type=data_type,
        data=blob,
        channel_hash=channel_hash,
        image_chunk=image_chunk,
    )


def _channel_hash_matches(payload: bytes, channel_key: bytes) -> bool:
    """True when the group payload's leading channel-hash byte matches the key."""
    if len(payload) < 1:
        return False
    return payload[0] == hashlib.sha256(channel_key).digest()[0]


def try_decrypt_group_data_with_channel_key(
    raw_packet: bytes, channel_key: bytes
) -> DecryptedGroupData | None:
    """Try to decrypt a raw GRP_DATA packet with a channel key; None if it does not apply."""
    packet_info = parse_packet(raw_packet)
    if packet_info is None or packet_info.payload_type != PayloadType.GROUP_DATA:
        return None
    if not _channel_hash_matches(packet_info.payload, channel_key):
        return None
    return decrypt_group_data(packet_info.payload, channel_key)


def try_decrypt_packet_with_channel_key(
    raw_packet: bytes, channel_key: bytes
) -> DecryptedGroupText | None:
    """
    Try to decrypt a raw packet using a channel key.
    Returns decrypted content if successful, None otherwise.
    """
    packet_info = parse_packet(raw_packet)
    if packet_info is None:
        return None

    # Only GroupText packets can be decrypted with channel keys
    if packet_info.payload_type != PayloadType.GROUP_TEXT:
        return None

    # Check if channel hash matches
    if len(packet_info.payload) < 1:
        return None

    packet_channel_hash = format(packet_info.payload[0], "02x")
    expected_hash = format(hashlib.sha256(channel_key).digest()[0], "02x")

    if packet_channel_hash != expected_hash:
        return None

    return decrypt_group_text(packet_info.payload, channel_key)


def get_packet_payload_type(raw_packet: bytes) -> PayloadType | None:
    """Get the payload type of a raw packet without full parsing."""
    if len(raw_packet) < 1:
        return None
    header = raw_packet[0]
    try:
        return PayloadType((header >> 2) & 0x0F)
    except ValueError:
        return None


def parse_advertisement(
    payload: bytes, raw_packet: bytes | None = None, *, warn: bool = True
) -> ParsedAdvertisement | None:
    """
    Parse an advertisement payload.

    Advertisement payload structure (101+ bytes):
    - Bytes 0-31 (32 bytes): Public Key (Ed25519)
    - Bytes 32-35 (4 bytes): Timestamp (Unix timestamp, little-endian)
    - Bytes 36-99 (64 bytes): Signature (Ed25519)
    - Byte 100 (1 byte): App Flags
      - Bits 0-3: Device Role (1=Chat, 2=Repeater, 3=Room, 4=Sensor)
      - Bit 4 (0x10): HasLocation
      - Bit 5 (0x20): HasFeature1
      - Bit 6 (0x40): HasFeature2
      - Bit 7 (0x80): HasName
    - If HasLocation: 8 bytes (4 lat + 4 lon as signed int32 LE / 1e6)
    - If HasFeature1: 2 bytes (skipped)
    - If HasFeature2: 2 bytes (skipped)
    - If HasName: remaining bytes = name (UTF-8)

    ``warn=False`` writes nothing to the log: for an advert that is not our own to log.
    """
    # Minimum: pubkey(32) + timestamp(4) + sig(64) + flags(1) = 101 bytes
    if len(payload) < 101:
        return None

    # App data is at most MAX_ADVERT_DATA_SIZE bytes, and the signature covers
    # exactly that part (see verify_advert_signature). Firmware cuts the payload
    # the same way before it reads flags, position and name.
    payload = payload[: _ADVERT_HEADER_SIZE + _ADVERT_MAX_APP_DATA_SIZE]

    # Parse fixed-position fields
    public_key = payload[0:32].hex()
    timestamp = int.from_bytes(payload[32:36], byteorder="little")
    flags = payload[100]

    # Parse flags - clamp device_role to valid range (0-4); corrupted
    # advertisements can have junk in the lower nibble.
    device_role = flags & 0x0F
    if device_role > 4:
        device_role = 0
    has_location = bool(flags & 0x10)
    has_feature1 = bool(flags & 0x20)
    has_feature2 = bool(flags & 0x40)
    has_name = bool(flags & 0x80)

    # Start parsing variable-length app data after flags
    offset = 101
    lat = None
    lon = None
    name = None

    # Parse location if present (8 bytes: 4 lat + 4 lon)
    if has_location:
        if len(payload) < offset + 8:
            return ParsedAdvertisement(
                public_key=public_key,
                timestamp=timestamp,
                name=None,
                lat=None,
                lon=None,
                device_role=device_role,
            )
        lat_raw = int.from_bytes(payload[offset : offset + 4], byteorder="little", signed=True)
        lon_raw = int.from_bytes(payload[offset + 4 : offset + 8], byteorder="little", signed=True)
        lat = lat_raw / 1_000_000
        lon = lon_raw / 1_000_000
        if not _is_valid_advert_location(lat, lon):
            if warn:
                _location_warning.log(
                    "Dropping location data for nonsensical packet -- advert from %s (%d bytes) "
                    "implies lat/lon %s/%s. Outta this world!",
                    public_key[:12],
                    len(raw_packet if raw_packet is not None else payload),
                    lat,
                    lon,
                )
            lat = None
            lon = None
        offset += 8

    # Skip feature fields if present
    if has_feature1:
        offset += 2
    if has_feature2:
        offset += 2

    # Parse name if present (remaining bytes)
    if has_name and len(payload) > offset:
        name_bytes = payload[offset:]
        try:
            # Decode name, strip null bytes and control characters
            name = name_bytes.decode("utf-8", errors="ignore")
            # Remove null terminator and anything after
            null_idx = name.find("\x00")
            if null_idx >= 0:
                name = name[:null_idx]
            # Without control, direction and zero-width characters: the name
            # that is stored is the name a person reads.
            name = clean_mesh_name(name)
            if not name or not any(c.isalnum() for c in name):
                name = None
        except Exception:
            name = None

    return ParsedAdvertisement(
        public_key=public_key,
        timestamp=timestamp,
        name=name,
        lat=lat,
        lon=lon,
        device_role=device_role,
    )


# Advertisement layout constants, mirroring firmware MeshCore.h / Mesh.cpp.
# pub_key(32) || timestamp(4) || signature(64) || app_data(<= MAX_ADVERT_DATA_SIZE)
_ADVERT_PUB_KEY_SIZE = 32
_ADVERT_TIMESTAMP_SIZE = 4
_ADVERT_SIGNATURE_SIZE = 64
_ADVERT_MAX_APP_DATA_SIZE = 32  # firmware MAX_ADVERT_DATA_SIZE
_ADVERT_HEADER_SIZE = _ADVERT_PUB_KEY_SIZE + _ADVERT_TIMESTAMP_SIZE + _ADVERT_SIGNATURE_SIZE  # 100


def verify_advert_signature(payload: bytes) -> bool:
    """Verify a MeshCore advertisement's Ed25519 signature.

    Mirrors the firmware check in ``Mesh.cpp`` ``onRecvPacket()`` for
    ``PAYLOAD_TYPE_ADVERT``: the signed message is
    ``pub_key(32) || timestamp(4) || app_data``, where ``app_data`` is
    everything following the 64-byte signature, clamped to
    ``MAX_ADVERT_DATA_SIZE`` (32) bytes. The signature is verified against the
    public key embedded in the advert itself, so a bit-flip in the key, the
    signed body, or the signature all cause rejection.

    ``payload`` must be the advert payload starting at the public key (i.e.
    ``PacketInfo.payload`` for an ADVERT packet). Returns ``True`` only when the
    signature is valid; any malformed input or verification failure returns
    ``False`` so callers fail closed and never ingest a forged advert.
    """
    if len(payload) < _ADVERT_HEADER_SIZE:
        return False

    public_key = payload[0:_ADVERT_PUB_KEY_SIZE]
    signature = payload[_ADVERT_PUB_KEY_SIZE + _ADVERT_TIMESTAMP_SIZE : _ADVERT_HEADER_SIZE]
    app_data_len = min(len(payload) - _ADVERT_HEADER_SIZE, _ADVERT_MAX_APP_DATA_SIZE)

    # pub_key || timestamp is the contiguous slice payload[0:36]; append app_data.
    message = (
        payload[0 : _ADVERT_PUB_KEY_SIZE + _ADVERT_TIMESTAMP_SIZE]
        + payload[_ADVERT_HEADER_SIZE : _ADVERT_HEADER_SIZE + app_data_len]
    )

    try:
        VerifyKey(public_key).verify(message, signature)
        return True
    except BadSignatureError:
        return False
    except Exception:
        # Malformed/non-canonical public key or other unexpected failure - treat
        # as invalid rather than propagating into the packet pipeline.
        _signature_error_warning.log("Advert signature verification errored; treating as invalid")
        return False


# =============================================================================
# Direct Message (TEXT_MESSAGE) Decryption
# =============================================================================


def _clamp_scalar(k: bytes) -> bytes:
    """
    Clamp a 32-byte scalar for X25519.

    This applies the standard X25519 clamping to ensure the scalar
    is in the correct form for elliptic curve operations.

    Note: MeshCore private keys are already clamped (they store the post-SHA-512
    scalar directly rather than a seed). Clamping is idempotent, so this is safe.
    """
    clamped = bytearray(k[:32])
    clamped[0] &= 248
    clamped[31] &= 63
    clamped[31] |= 64
    return bytes(clamped)


def derive_public_key(private_key: bytes) -> bytes:
    """
    Derive the Ed25519 public key from a MeshCore private key.

    **MeshCore Key Format:**
    MeshCore stores a non-standard Ed25519 private key format:
    - First 32 bytes: The scalar (already post-SHA-512 and clamped)
    - Last 32 bytes: The signing prefix (used during signature generation)

    Standard Ed25519 libraries expect a 32-byte seed and derive the scalar via
    SHA-512. Using `SigningKey(private_bytes)` will produce the WRONG public key.

    To derive the correct public key, we use direct scalar × basepoint multiplication
    with the noclamp variant (since the scalar is already clamped).

    Args:
        private_key: 64-byte MeshCore private key (or just the first 32 bytes)

    Returns:
        32-byte Ed25519 public key
    """
    scalar = private_key[:32]
    # Use noclamp because MeshCore stores already-clamped scalars
    return nacl.bindings.crypto_scalarmult_ed25519_base_noclamp(scalar)


def derive_shared_secret(our_private_key: bytes, their_public_key: bytes) -> bytes:
    """
    Derive ECDH shared secret from Ed25519 keys.

    MeshCore uses Ed25519 keys, but ECDH requires X25519. This function:
    1. Clamps our private key scalar for X25519 (idempotent since already clamped)
    2. Converts their Ed25519 public key to X25519
    3. Performs X25519 scalar multiplication to get the shared secret

    **MeshCore Key Format:**
    MeshCore private keys store the scalar directly (not a seed), so the first
    32 bytes are already the post-SHA-512 clamped scalar. See `derive_public_key`
    for details.

    Args:
        our_private_key: 64-byte MeshCore private key (only first 32 bytes used)
        their_public_key: Their 32-byte Ed25519 public key

    Returns:
        32-byte shared secret
    """
    # Clamp the first 32 bytes of our private key (idempotent for MeshCore keys)
    clamped = _clamp_scalar(our_private_key[:32])

    # Convert their Ed25519 public key to X25519
    x25519_pub = nacl.bindings.crypto_sign_ed25519_pk_to_curve25519(their_public_key)

    # Perform X25519 ECDH
    return nacl.bindings.crypto_scalarmult(clamped, x25519_pub)


# Shared secrets already derived, newest last. A key agreement costs far more
# than the MAC check and the decryption that follow it, and the secret of a key
# pair never changes, so each pair is derived once. Bounded: the oldest entry
# goes when the cache is full. A key that cannot be used is remembered as None.
SHARED_SECRET_CACHE_SIZE = 8192
_shared_secret_cache: OrderedDict[tuple[bytes, bytes], bytes | None] = OrderedDict()
_key_agreements = 0


def key_agreement_count() -> int:
    """How many key agreements ran since start (or the last reset)."""
    return _key_agreements


def reset_shared_secret_cache() -> None:
    """Forget every cached shared secret and the counter (tests, key change)."""
    global _key_agreements
    _shared_secret_cache.clear()
    _key_agreements = 0


def cached_shared_secret(our_private_key: bytes, their_public_key: bytes) -> bytes | None:
    """The shared secret of a key pair, derived on first use and then kept.

    None when the key agreement fails (a key that is no curve point).
    """
    global _key_agreements
    cache_key = (bytes(our_private_key[:32]), bytes(their_public_key))
    if cache_key in _shared_secret_cache:
        _shared_secret_cache.move_to_end(cache_key)
        return _shared_secret_cache[cache_key]
    _key_agreements += 1
    secret: bytes | None
    try:
        secret = derive_shared_secret(our_private_key, their_public_key)
    except Exception as e:
        logger.debug("Failed to derive shared secret: %s", e)
        secret = None
    _shared_secret_cache[cache_key] = secret
    while len(_shared_secret_cache) > SHARED_SECRET_CACHE_SIZE:
        _shared_secret_cache.popitem(last=False)
    return secret


def missing_shared_secrets(our_private_key: bytes, their_public_keys: list[bytes]) -> list[bytes]:
    """The keys of ``their_public_keys`` whose shared secret is not cached yet."""
    ours = bytes(our_private_key[:32])
    return [key for key in their_public_keys if (ours, bytes(key)) not in _shared_secret_cache]


def compute_shared_secrets(
    our_private_key: bytes, their_public_keys: list[bytes]
) -> list[tuple[bytes, bytes | None]]:
    """Derive shared secrets without touching the cache (safe in a worker thread)."""
    derived: list[tuple[bytes, bytes | None]] = []
    for key in their_public_keys:
        try:
            derived.append((bytes(key), derive_shared_secret(our_private_key, key)))
        except Exception:
            derived.append((bytes(key), None))
    return derived


def store_shared_secrets(our_private_key: bytes, derived: list[tuple[bytes, bytes | None]]) -> None:
    """Put secrets from ``compute_shared_secrets`` into the cache."""
    global _key_agreements
    ours = bytes(our_private_key[:32])
    for key, secret in derived:
        if (ours, key) in _shared_secret_cache:
            continue
        _key_agreements += 1
        _shared_secret_cache[(ours, key)] = secret
    while len(_shared_secret_cache) > SHARED_SECRET_CACHE_SIZE:
        _shared_secret_cache.popitem(last=False)


def get_dm_hashes(raw_packet: bytes) -> tuple[int, int] | None:
    """``(dest_hash, src_hash)`` of a TEXT_MESSAGE packet, None for anything else."""
    packet_info = parse_packet(raw_packet)
    if packet_info is None or packet_info.payload_type != PayloadType.TEXT_MESSAGE:
        return None
    if len(packet_info.payload) < 4:
        return None
    return packet_info.payload[0], packet_info.payload[1]


def payload_mac_matches(payload: bytes, shared_secret: bytes) -> bool:
    """True when the 2-byte MAC of a TEXT_MESSAGE or PATH payload fits this secret.

    The cheap test that decides whether a payload belongs to a contact at all,
    run before anything is decrypted.
    """
    if len(payload) < 4:
        return False
    ciphertext = payload[4:]
    if len(ciphertext) == 0 or len(ciphertext) % 16 != 0:
        return False
    calculated_mac = hmac.new(shared_secret, ciphertext, hashlib.sha256).digest()[:2]
    return hmac.compare_digest(calculated_mac, payload[2:4])


def decrypt_direct_message(payload: bytes, shared_secret: bytes) -> DecryptedDirectMessage | None:
    """
    Decrypt a TEXT_MESSAGE payload using the ECDH shared secret.

    TEXT_MESSAGE payload structure:
    - dest_hash (1 byte): First byte of destination public key
    - src_hash (1 byte): First byte of sender public key
    - mac (2 bytes): First 2 bytes of HMAC-SHA256(shared_secret, ciphertext)
    - ciphertext (rest): AES-128-ECB encrypted content

    Decrypted content structure:
    - timestamp (4 bytes, little-endian)
    - flags (1 byte)
    - message text (null-padded)

    Args:
        payload: The TEXT_MESSAGE payload bytes
        shared_secret: 32-byte ECDH shared secret

    Returns:
        DecryptedDirectMessage if successful, None otherwise
    """
    if len(payload) < 4:
        return None

    dest_hash = format(payload[0], "02x")
    src_hash = format(payload[1], "02x")
    ciphertext = payload[4:]

    # MAC first: HMAC-SHA256(shared_secret, ciphertext)[:2]. It also refuses a
    # ciphertext that is empty or not a whole number of 16-byte AES blocks.
    if not payload_mac_matches(payload, shared_secret):
        return None

    # Decrypt using AES-128-ECB with shared_secret[:16]
    try:
        cipher = AES.new(shared_secret[:16], AES.MODE_ECB)
        decrypted = cipher.decrypt(ciphertext)
    except Exception as e:
        logger.debug("AES decryption failed for DM: %s", e)
        return None

    if len(decrypted) < 5:
        return None

    # Parse decrypted content
    timestamp = int.from_bytes(decrypted[0:4], "little")
    flags = decrypted[4]

    # Extract message text (UTF-8, null-padded)
    message_bytes = decrypted[5:]
    signed_sender_prefix: str | None = None
    txt_type = flags >> 2
    if txt_type == 2:
        if len(message_bytes) < 4:
            return None
        signed_sender_prefix = message_bytes[:4].hex()
        message_bytes = message_bytes[4:]
    try:
        message_text = message_bytes.decode("utf-8")
        # Truncate at first null terminator (consistent with channel message handling)
        null_idx = message_text.find("\x00")
        if null_idx >= 0:
            message_text = message_text[:null_idx]
    except UnicodeDecodeError:
        return None

    return DecryptedDirectMessage(
        timestamp=timestamp,
        flags=flags,
        message=message_text,
        dest_hash=dest_hash,
        src_hash=src_hash,
        signed_sender_prefix=signed_sender_prefix,
    )


def try_decrypt_dm(
    raw_packet: bytes,
    our_private_key: bytes,
    their_public_key: bytes,
    our_public_key: bytes | None = None,
) -> DecryptedDirectMessage | None:
    """
    Try to decrypt a raw packet as a direct message.

    This performs several checks before attempting expensive ECDH:
    1. Packet must be TEXT_MESSAGE type
    2. dest_hash must match first byte of our public key (or their key for outbound)
    3. src_hash must match first byte of their public key (or our key for outbound)

    Args:
        raw_packet: The complete raw packet bytes
        our_private_key: Our 64-byte Ed25519 private key
        their_public_key: Their 32-byte Ed25519 public key
        our_public_key: Our 32-byte Ed25519 public key (optional, for bidirectional check)

    Returns:
        DecryptedDirectMessage if successful, None otherwise
    """
    packet_info = parse_packet(raw_packet)
    if packet_info is None:
        return None

    # Only TEXT_MESSAGE packets can be decrypted as DMs
    if packet_info.payload_type != PayloadType.TEXT_MESSAGE:
        return None

    if len(packet_info.payload) < 4:
        return None

    # Extract dest/src hashes from payload
    dest_hash = packet_info.payload[0]
    src_hash = packet_info.payload[1]

    # Check if this packet is for us (inbound: them -> us)
    their_first_byte = their_public_key[0]
    is_inbound = src_hash == their_first_byte

    # Check if this packet is from us (outbound: us -> them)
    is_outbound = False
    if our_public_key is not None:
        our_first_byte = our_public_key[0]
        is_outbound = src_hash == our_first_byte and dest_hash == their_first_byte

    if not is_inbound and not is_outbound:
        # Packet doesn't match this contact conversation
        return None

    # The shared secret is derived once per key pair and then reused.
    shared_secret = cached_shared_secret(our_private_key, their_public_key)
    if shared_secret is None:
        return None

    return decrypt_direct_message(packet_info.payload, shared_secret)


def decrypt_path_payload(payload: bytes, shared_secret: bytes) -> DecryptedPathPayload | None:
    """Decrypt a PATH payload using the ECDH shared secret."""
    if len(payload) < 4:
        return None

    dest_hash = format(payload[0], "02x")
    src_hash = format(payload[1], "02x")
    ciphertext = payload[4:]

    if not payload_mac_matches(payload, shared_secret):
        return None

    try:
        cipher = AES.new(shared_secret[:16], AES.MODE_ECB)
        decrypted = cipher.decrypt(ciphertext)
    except Exception as e:
        logger.debug("AES decryption failed for PATH payload: %s", e)
        return None

    if len(decrypted) < 2:
        return None

    from app.path_utils import decode_path_byte

    packed_len = decrypted[0]
    try:
        returned_path_len, hash_size = decode_path_byte(packed_len)
    except ValueError:
        return None

    path_byte_len = returned_path_len * hash_size
    if len(decrypted) < 1 + path_byte_len + 1:
        return None

    offset = 1
    returned_path = decrypted[offset : offset + path_byte_len]
    offset += path_byte_len
    extra_type = decrypted[offset] & 0x0F
    offset += 1
    extra = decrypted[offset:]

    return DecryptedPathPayload(
        dest_hash=dest_hash,
        src_hash=src_hash,
        returned_path=returned_path,
        returned_path_len=returned_path_len,
        returned_path_hash_mode=hash_size - 1,
        extra_type=extra_type,
        extra=extra,
    )


def try_decrypt_path(
    raw_packet: bytes,
    our_private_key: bytes,
    their_public_key: bytes,
    our_public_key: bytes,
) -> DecryptedPathPayload | None:
    """Try to decrypt a raw packet as a PATH packet."""
    packet_info = parse_packet(raw_packet)
    if packet_info is None or packet_info.payload_type != PayloadType.PATH:
        return None

    if len(packet_info.payload) < 4:
        return None

    dest_hash = packet_info.payload[0]
    src_hash = packet_info.payload[1]
    if dest_hash != our_public_key[0] or src_hash != their_public_key[0]:
        return None

    shared_secret = cached_shared_secret(our_private_key, their_public_key)
    if shared_secret is None:
        return None

    return decrypt_path_payload(packet_info.payload, shared_secret)
