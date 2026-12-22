"""Cleaning of mesh text before an AI client sees it."""

import pytest

from app.communities import format_qr_payload
from app.mcp_server import views
from app.mcp_server.views import channel_ref, clean_text, iso

KEY = "8b3387e9c5cdea6ac9e5edbaa115cd72"


def test_channel_keys_are_removed():
    assert KEY not in clean_text(f"meshcore://channel/add?name=x&secret={KEY}").lower()
    assert clean_text(f"key {KEY.upper()} ok") == "key [key removed] ok"
    assert clean_text(f"({KEY})") == "([key removed])"
    assert clean_text("izOH6cXN6mrJ5e26oRXNcg==") == "[key removed]"
    assert clean_text(f"?secret={'ab' * 32}&x=1") == "?secret=[key removed]&x=1"


def test_community_code_loses_its_key():
    payload = format_qr_payload("Club", bytes(range(32)))
    cleaned = clean_text(payload)
    assert "[key removed]" in cleaned and "AAECAwQ" not in cleaned
    assert "AAECAwQ" not in clean_text(
        "https://x.example/?k=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
    )


def test_a_key_split_by_invisible_characters_is_still_removed():
    assert clean_text(KEY[:9] + "\u200b" + KEY[9:20] + "\u200d" + KEY[20:]) == "[key removed]"


def test_public_keys_and_plain_words_stay():
    assert clean_text("ab" * 32) == "ab" * 32
    for text in ("the key = under the mat", "ok=yes", "73 de PA0XYZ"):
        assert clean_text(text) == text


def test_control_and_bidi_characters_go_and_emoji_stay():
    assert clean_text("a\x1b[31m\u202eb") == "a[31mb"
    assert clean_text("\U0001f468\u200d\U0001f469 ok") == "\U0001f468\u200d\U0001f469 ok"


def test_long_text_is_cut():
    assert clean_text("x" * 600).endswith("...") and len(clean_text("x" * 600)) == 500


def test_channel_ref():
    assert channel_ref(KEY) not in KEY and len(channel_ref(KEY)) == 8
    assert channel_ref(KEY) == channel_ref(KEY.upper())


def test_iso():
    assert iso(1_800_000_000) == "2027-01-15T08:00:00Z"
    assert iso(None) is None
    assert iso(10**15) is None


@pytest.mark.parametrize(
    "name", [n for n in dir(views) if n.endswith(("View", "List", "Detail", "Node", "Point"))]
)
def test_views_have_no_secret_fields(name):
    banned = {"key", "conversation_key", "sender_key", "owner_key", "notes", "connection_info"}
    assert not banned & set(getattr(views, name).model_fields)


@pytest.mark.parametrize(
    "text",
    [
        f"meshcore%3A%2F%2Fchannel%2Fadd%3Fname%3Dx%26secret%3D{KEY}",
        f"x%3D{KEY}",
        "secret%3DizOH6cXN6mrJ5e26oRXNcg%3D%3D",
        "izOH6cXN6mrJ5e26oRXNcg%3D%3D",
        "key izOH6cXN6mrJ5e26oRXNcg",
        "psk: izOH6cXN6mrJ5e26oRXNcg",
        f"%22k%22%3A%22{'A1b2' * 10}xyz%22",
    ],
)
def test_encoded_and_unpadded_keys_are_removed(text):
    cleaned = clean_text(text)
    assert "[key removed]" in cleaned
    assert KEY not in cleaned and "izOH6" not in cleaned and "A1b2" not in cleaned


def test_public_key_after_the_word_key_stays():
    assert clean_text("public key " + "ab" * 32) == "public key " + "ab" * 32
