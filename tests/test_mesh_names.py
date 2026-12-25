"""Names from the mesh: what is taken out before they are stored and compared."""

import pytest

from app.mesh_names import clean_mesh_name


@pytest.mark.parametrize(
    ("raw", "cleaned"),
    [
        ("Alice", "Alice"),
        ("Al\u200bice", "Alice"),  # zero-width space
        ("Al\u200cice", "Alice"),  # zero-width non-joiner
        ("Al\u200dice", "Alice"),  # a joiner between letters joins nothing
        ("\u202eecilA", "ecilA"),  # right-to-left override
        ("\u2066Alice\u2069", "Alice"),  # isolates
        ("Ali\u00adce", "Alice"),  # soft hyphen
        ("\ufeffAlice", "Alice"),  # byte order mark
        ("Alice\x7f\x1b[2J", "Alice[2J"),
        ("Alice\u3164", "Alice"),  # Hangul filler
        ("Alice\u2800", "Alice"),  # blank braille cell
        ("Alice\u2028Bob", "AliceBob"),  # line separator
        ("Alice\u00a0\u2003 Bob", "Alice Bob"),  # other spaces become one space
        ("  Alice  ", "Alice"),
        ("\U000e0041lice", "lice"),  # tag characters
        ("\ue000Alice", "Alice"),  # private use
    ],
)
def test_invisible_characters_are_removed(raw, cleaned):
    assert clean_mesh_name(raw) == cleaned


@pytest.mark.parametrize(
    "name",
    [
        "PA3XYZ-1",
        "Jos\u00e9 de Vries",
        "\u0410\u043b\u0438\u0441\u0430",  # Cyrillic
        "\u5c71\u7530",  # CJK
        "Station \U0001f4e1",  # emoji
        "\U0001f468\u200d\U0001f469\u200d\U0001f467",  # family: joiners between emoji stay
        "\u2764\ufe0f Mesh",  # heart with a variation selector
        "e\u0301cole",  # combining accent
    ],
)
def test_ordinary_names_are_kept(name):
    assert clean_mesh_name(name) == name


def test_empty_and_none():
    assert clean_mesh_name(None) == ""
    assert clean_mesh_name("") == ""
    assert clean_mesh_name("\u200b\u200e") == ""


def test_a_joiner_at_the_end_is_dropped():
    assert clean_mesh_name("\U0001f468\u200d") == "\U0001f468"
