"""Plain text of chat markup (app.chat_markup), same rules as the frontend parser."""

import json

import pytest

from app.chat_markup import plain_chat_text, strip_chat_markup
from app.push.manager import _build_payload


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("**bold** __it__ _u_ ~~s~~ ```m``` [r]red[/r]", "bold it u s m red"),
        ("[b]blue[/b] [bk]black[/bk]", "blue black"),
        ("**one\ntwo**", "one\ntwo"),
        ("```**not** _x_```", "**not** _x_"),
        ("**a __b** c__", "**a b** c"),
        ("**a ```x**```", "**a x**"),
        # Unclosed markers stay.
        ("**unclosed _x ~~y [r]z", "**unclosed _x ~~y [r]z"),
        # False-positive guards.
        ("use snake_case_name here", "use snake_case_name here"),
        ("def __init__(self): and __init__.py", "def __init__(self): and __init__.py"),
        ("self.__init__ obj.__dict__", "self.__init__ obj.__dict__"),
        ("привет_мир_тест", "привет_мир_тест"),
        (" ___\n|___|", " ___\n|___|"),
        ("~~~~~~~~ ******** ________", "~~~~~~~~ ******** ________"),
        ("a ** b ** c", "a ** b ** c"),
        # Entities are never split.
        ("**see https://x.nl/a__b__c**", "see https://x.nl/a__b__c"),
        ("@[Bob_x_y] _hi_", "@[Bob_x_y] hi"),
    ],
)
def test_strip_chat_markup(text: str, expected: str) -> None:
    assert strip_chat_markup(text) == expected


def test_plain_chat_text_reduces_quote_reply() -> None:
    assert plain_chat_text("@[Alice] >Hello...\n**thanks**") == "thanks"
    assert plain_chat_text("@[Alice] hello") == "@[Alice] hello"
    # The form RTFM-EV sent before plan 42 phase 3: newline after the mention.
    assert plain_chat_text("@[Alice]\n>instelling..\nja") == "ja"


def test_push_body_strips_markup_and_keeps_channel_sender() -> None:
    chan = json.loads(
        _build_payload(
            {
                "type": "CHAN",
                "conversation_key": "AB",
                "text": "Bob: @[Alice] >Hi...\n**yes** [g]ok[/g]",
                "channel_name": "#test",
            }
        )
    )
    assert chan["body"] == "Bob: yes ok"
    dm = json.loads(
        _build_payload({"type": "PRIV", "conversation_key": "CD", "text": "__really__ snake_case"})
    )
    assert dm["body"] == "really snake_case"
