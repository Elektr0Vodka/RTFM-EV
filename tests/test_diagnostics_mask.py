"""Masking used by the bug report diagnostics and the debug snapshot."""

import pytest

from app.diagnostics_mask import (
    Masker,
    mask_host,
    mask_name,
    mask_public_key,
)

OWN_KEY = "0d1d00" + "ab" * 28 + "43b8"


def test_mask_name_keeps_first_and_last_character():
    assert mask_name("ElektroNode") == "E*********e"
    assert mask_name("ab") == "a*"
    assert mask_name("") == ""


def test_mask_public_key_keeps_first_and_last_byte():
    assert mask_public_key(OWN_KEY) == "0d••••••••b8"


@pytest.mark.parametrize(
    ("host", "expected"),
    [
        ("192.168.1.50", "192.xxx.xxx.x0"),
        ("homeserver.lan", "h***.lan"),
        ("broker.example.com", "b***.com"),
        ("mqttbox", "m***x"),
        ("localhost", "localhost"),
        ("127.0.0.1", "127.0.0.1"),
        ("", ""),
    ],
)
def test_mask_host(host, expected):
    assert mask_host(host) == expected


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("connect 192.168.1.50:5000 ok", "connect 192.xxx.xxx.x0:5000 ok"),
        ("peer 10.0.0.7.", "peer 10.xxx.xxx.x7."),
        ("BLE 00:11:22:33:44:55 lost", "BLE 00:xx:xx:xx:44:55 lost"),
        ("dev_00_11_22_33_44_55", "dev_00_xx_xx_xx_44_55"),
        ("addr AA-BB-CC-DD-EE-FF", "addr AA-xx-xx-xx-EE-FF"),
        ("from fe80::1a2b:3c4d:5e6f:7a81 port", "from fe80:xxxx::xxx1 port"),
        ("open /home/alice/data/meshcore.db", "open /home/a***e/data/meshcore.db"),
        (r"C:\Users\Jane Doe\app\meshcore.db", r"C:\Users\J******e\app\meshcore.db"),
        ("/Users/bob/x", "/Users/b*b/x"),
    ],
)
def test_addresses_and_paths_are_masked(line, expected):
    assert Masker().text(line) == expected


@pytest.mark.parametrize(
    "line",
    [
        "2026-12-24 10:00:00 - app.radio - INFO - ready",
        "firmware v1.19.0.1-pre10 (11-Dec-2026)",
        "listening on 0.0.0.0:8000 and 127.0.0.1 and ::1",
        "std::runtime_error",
    ],
)
def test_harmless_text_is_left_alone(line):
    assert Masker().text(line) == line


def test_known_host_name_and_radio_identity_are_masked():
    masker = Masker(hosts=["meshpi.local"], names=["ElektroNode"], public_keys=[OWN_KEY])

    out = masker.text(f"elektronode via meshpi.local key {OWN_KEY} prefix {OWN_KEY[:12].upper()}")

    assert "meshpi" not in out.lower()
    assert "elektronode" not in out.lower()
    assert OWN_KEY[:12] not in out.lower()


def test_secrets_never_survive():
    masker = Masker(secrets=["hunter2secret", "discord://123456/sup3rtoken"])

    out = masker.text(
        "auth hunter2secret url discord://123456/sup3rtoken "
        "password=letmein99 token: abcDEF123456 api_key='zzz999' "
        "Authorization: Bearer eyJhbGciOi.payload.sig "
        "mqtt://meshuser:pa55w0rd@broker.example.com:1883/x"
    )

    for secret in (
        "hunter2secret",
        "sup3rtoken",
        "letmein99",
        "abcDEF123456",
        "zzz999",
        "eyJhbGciOi",
        "pa55w0rd",
        "meshuser",
        "broker.example.com",
    ):
        assert secret not in out


def test_positions_are_masked():
    out = Masker().text("adv_lat=52.123456 lon: 4.987654 {'latitude': -33.5, 'adv_lon': 151.2}")

    for value in ("52.123456", "4.987654", "-33.5", "151.2"):
        assert value not in out
