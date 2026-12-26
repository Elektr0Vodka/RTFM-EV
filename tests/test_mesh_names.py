"""A name as a person reads it: the form that is shown and compared."""

import json
from pathlib import Path

import pytest

from app.mesh_names import name_key, name_keys, name_listed, shown_name, sql_name_key

# The same cases run against the browser's version in meshNames.test.ts.
CASES = json.loads((Path(__file__).parent / "data" / "mesh_name_cases.json").read_text("utf-8"))


@pytest.mark.parametrize("case", CASES, ids=[c["case"] for c in CASES])
def test_name_key(case):
    assert name_key(case["name"]) == case["key"]


@pytest.mark.parametrize("case", CASES, ids=[c["case"] for c in CASES])
def test_shown_name(case):
    assert shown_name(case["name"]) == case["shown"]
    # What is shown compares like what was sent.
    assert name_key(case["shown"]) == case["key"]


def test_nothing_reads_as_nothing():
    assert name_key(None) == "" and name_key("") == ""
    assert sql_name_key(None) is None and sql_name_key(5) is None


def test_a_list_matches_every_way_of_writing_a_name():
    assert name_listed("Al\u200bice", ["Bob", "Alice"])
    assert name_listed("Alice", ["Al\u200bice"])  # an entry saved as it was sent
    assert name_listed("Bot 1", ["Bot  1"])
    assert not name_listed("Alicia", ["Alice"])
    assert not name_listed("\u200b", ["\u200d", ""])
    assert name_keys(["Bot  1", "Bot\u00a01", "\ufeff"]) == {"Bot 1"}


def test_look_alike_letters_stay_different():
    assert name_key("\u0410lice") != name_key("Alice")


def test_the_sql_form_gives_the_same_key_as_the_function():
    import sqlite3

    from app.mesh_names import sql_name_key_expr

    calls: list[str] = []

    def counted(value):
        calls.append(value)
        return sql_name_key(value)

    conn = sqlite3.connect(":memory:")
    conn.create_function("mesh_name_key", 1, counted, deterministic=True)
    names = [c["name"] for c in CASES] + [" Bob", "Bob ", "Bob~1", "A\x7fB", "plain name 42"]
    for name in names:
        (key,) = conn.execute(f"SELECT {sql_name_key_expr('?1')}", (name,)).fetchone()
        assert key == name_key(name), repr(name)
    # A plain name never reaches the function.
    assert not {"Alice", "Bob~1", "plain name 42", "[NL] Bob-1 #2"} & set(calls)
    assert conn.execute(f"SELECT {sql_name_key_expr('NULL')}").fetchone() == (None,)


def _random_names(count: int) -> list[str]:
    import random

    rng = random.Random(623)
    pool = (
        "AbZ 9~+<=>|^`[]#\u00e9e\u0301\u0308\u200b\u200d\ufe0f\ufe0e\u00ad\u00a0\u3000\u2800\u3164"
        "\u2764\u2139\u203c\u3030\u303d\u20e3\U0001f600\U0001f468\U0001f3f4\U000e0067\U000e007f"
        "\U000e0100\ufff9\ufffb\U0001d159\U00016fe4\u034f\u17b4\u180b\u202e\u2066\ufeff\u0410"
    )
    return ["".join(rng.choice(pool) for _ in range(rng.randint(1, 12))) for _ in range(count)]


def test_a_key_is_its_own_key_for_any_name():
    for name in _random_names(20000):
        key = name_key(name)
        assert name_key(key) == key, repr(name)
        shown = shown_name(name)
        assert shown_name(shown) == shown, repr(name)
        # What is shown never compares differently from what was sent.
        assert name_key(shown) == key, repr(name)
