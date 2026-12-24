"""Mask private details in anything a user pastes into a bug report.

Used by the diagnostics summary and the debug support snapshot. Every mask keeps
a small recognisable part, so two reports from one setup can still be compared.
"""

import ipaddress
import re
from collections.abc import Iterable

_BULLETS = "•" * 8
_HIDDEN = "***"

# Loopback and "any" addresses say nothing about the user.
_PUBLIC_HOSTS = {"localhost", "0.0.0.0", "127.0.0.1", "::1", "::"}

_MAC_RE = re.compile(
    r"(?<![0-9A-Fa-f:])([0-9A-Fa-f]{2})([:\-_])(?:[0-9A-Fa-f]{2}\2){3}"
    r"([0-9A-Fa-f]{2}\2[0-9A-Fa-f]{2})(?![0-9A-Fa-f:])"
)
# Candidates only: ipaddress decides, so clock times and "a::b" code stay.
_IPV6_RE = re.compile(r"(?<![\w:.])[0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,7}(?:%\w+)?(?![\w:])")
# A leading letter ("v1.19.0.1") means a version string, not an address.
_IPV4_RE = re.compile(r"(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?!\w|\.\d)")
_ACCOUNT_PATH_RE = re.compile(r"((?:[\\/]+(?:Users|home)[\\/]+))([^\\/\r\n\"':,;()\[\]]+)")
_URL_RE = re.compile(r"(?<=://)([^/\s\"'@]+@)?(\[[^\]\s]+\]|[^/:\s\"'?#,)\]]+)")
_BEARER_RE = re.compile(r"(?i)\b(bearer\s+)[^\s\"',]+")
_CREDENTIAL_RE = re.compile(
    r"(?i)((?:password|passwd|pwd|secret|token|api[_-]?key|ble_pin|pin)[\"']?"
    r"\s*[=:]\s*[\"']?)(?!bearer\b)([^\s\"',&}]+)"
)
_POSITION_RE = re.compile(
    r"(?i)((?:adv_)?(?:latitude|longitude|lat|lon|lng)[\"']?\s*[=:]\s*)(-?\d{1,3}\.\d+)"
)


def mask_name(name: str) -> str:
    if len(name) <= 2:
        return name[:1] + "*" * max(len(name) - 1, 0)
    return name[0] + "*" * (len(name) - 2) + name[-1]


def mask_public_key(public_key: str) -> str:
    if not public_key:
        return ""
    return f"{public_key[:2]}{_BULLETS}{public_key[-2:]}"


def _mask_ip(value: str) -> str:
    """Mask an IP address; anything that is not one comes back unchanged."""
    try:
        ip = ipaddress.ip_address(value.split("%")[0])
    except ValueError:
        return value
    if ip.is_loopback or ip.is_unspecified:
        return value
    if ip.version == 4:
        octets = value.split(".")
        return f"{octets[0]}.xxx.xxx.x{octets[-1][-1]}"
    first = value.split(":")[0]
    return f"{first}:xxxx::xxx{value.split('%')[0][-1]}"


def mask_host(host: str) -> str:
    """Mask an IP address or a host name."""
    host = host.strip()
    bare = host.strip("[]")
    if not bare or bare.lower() in _PUBLIC_HOSTS:
        return host
    try:
        ipaddress.ip_address(bare.split("%")[0])
    except ValueError:
        pass
    else:
        return _mask_ip(bare)
    if "." in bare:
        return f"{bare[0]}***.{bare.rsplit('.', 1)[1]}"
    return f"{bare[0]}***{bare[-1]}"


def _literal_re(value: str) -> re.Pattern[str]:
    """Match ``value`` as a whole word, ignoring case."""
    return re.compile(rf"(?<![\w-]){re.escape(value)}(?![\w-])", re.IGNORECASE)


def _longest_first(values: Iterable[str | None]) -> list[str]:
    return sorted({v.strip() for v in values if v and v.strip()}, key=len, reverse=True)


class Masker:
    """Masks free text, helped by the private values this install knows about.

    Patterns catch addresses, account paths, credentials and positions; host
    names, node names, keys and secrets are only recognisable when passed in.
    """

    def __init__(
        self,
        *,
        hosts: Iterable[str | None] = (),
        names: Iterable[str | None] = (),
        public_keys: Iterable[str | None] = (),
        secrets: Iterable[str | None] = (),
    ) -> None:
        # Very short values would blank out ordinary words.
        self._secrets = [s for s in _longest_first(secrets) if len(s) >= 4]
        self._hosts = [
            (_literal_re(h), mask_host(h)) for h in _longest_first(hosts) if mask_host(h) != h
        ]
        self._names = [(_literal_re(n), mask_name(n)) for n in _longest_first(names) if len(n) >= 2]
        # Logs often show only the first bytes of a key.
        self._keys = [
            (
                re.compile(rf"(?<![0-9a-f]){key[:12]}[0-9a-f]{{0,{len(key) - 12}}}", re.IGNORECASE),
                mask_public_key(key),
            )
            for key in _longest_first(public_keys)
            if len(key) >= 12 and re.fullmatch(r"[0-9a-fA-F]+", key)
        ]

    def text(self, value: str) -> str:
        for secret in self._secrets:
            value = value.replace(secret, _HIDDEN)
        value = _BEARER_RE.sub(rf"\g<1>{_HIDDEN}", value)
        value = _CREDENTIAL_RE.sub(rf"\g<1>{_HIDDEN}", value)
        value = _URL_RE.sub(
            lambda m: (f"{_HIDDEN}@" if m.group(1) else "") + mask_host(m.group(2)), value
        )
        value = _MAC_RE.sub(lambda m: self._mac(m), value)
        value = _IPV4_RE.sub(lambda m: _mask_ip(m.group(0)), value)
        value = _IPV6_RE.sub(lambda m: _mask_ip(m.group(0)), value)
        for pattern, masked in self._keys:
            value = pattern.sub(masked, value)
        for pattern, masked in [*self._hosts, *self._names]:
            value = pattern.sub(lambda _m, masked=masked: masked, value)
        value = _ACCOUNT_PATH_RE.sub(lambda m: m.group(1) + mask_name(m.group(2)), value)
        return _POSITION_RE.sub(r"\g<1>x.x", value)

    @staticmethod
    def _mac(match: re.Match[str]) -> str:
        sep = match.group(2)
        return sep.join([match.group(1), "xx", "xx", "xx", match.group(3)])
