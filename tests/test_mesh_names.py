"""A name as a person reads it: the form that is shown and compared."""

import json
from pathlib import Path

import pytest

from app.mesh_names import name_key, name_keys, name_listed, sql_name_key

# The same cases run against the browser's version in meshNames.test.ts.
CASES = json.loads((Path(__file__).parent / "data" / "mesh_name_cases.json").read_text("utf-8"))


@pytest.mark.parametrize("case", CASES, ids=[c["case"] for c in CASES])
def test_name_key(case):
    assert name_key(case["name"]) == case["key"]


@pytest.mark.parametrize("case", CASES, ids=[c["case"] for c in CASES])
def test_a_key_is_its_own_key(case):
    assert name_key(case["key"]) == case["key"]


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
