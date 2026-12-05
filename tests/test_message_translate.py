"""Translate: reply parsing, the endpoint's guards, the cache and its cascade."""

import time
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from app.models import MessageTranslateRequest
from app.repository import AppSettingsRepository, MessageRepository
from app.repository.message_translations import MessageTranslationRepository
from app.repository.retention import RetentionRepository
from app.routers.message_translations import translate_message
from app.services import message_translate, ollama_client
from app.services.message_translate import (
    SAME_LANGUAGE_MARKER,
    TranslationResult,
    interpret_reply,
)

CHAN_KEY = "AB" * 16
DM_KEY = "CD" * 32
PATCH_TARGET = "app.routers.message_translations.translate_text"


async def _chan(text: str = "Alice: goedemorgen allemaal", **kwargs) -> int:
    msg_id = await MessageRepository.create(
        msg_type="CHAN",
        text=text,
        received_at=kwargs.pop("received_at", int(time.time())),
        conversation_key=CHAN_KEY,
        sender_name=kwargs.pop("sender_name", "Alice"),
        **kwargs,
    )
    assert msg_id is not None
    return msg_id


async def _enable(model: str = "llama3.2") -> None:
    await AppSettingsRepository.update(ollama_enabled=True, ollama_model=model)


def _req(target: str = "en") -> MessageTranslateRequest:
    return MessageTranslateRequest.model_validate({"target": target})


class TestInterpretReply:
    def test_plain_translation(self):
        assert interpret_reply("goedemorgen", "  Good morning  ") == TranslationResult(
            text="Good morning", same_language=False
        )

    @pytest.mark.parametrize(
        "reply", [SAME_LANGUAGE_MARKER, f" {SAME_LANGUAGE_MARKER}\n", f'"{SAME_LANGUAGE_MARKER}"']
    )
    def test_marker_means_same_language(self, reply: str):
        assert interpret_reply("good morning", reply).same_language is True

    def test_echo_of_the_original_means_same_language(self):
        result = interpret_reply("Good  morning all", "good morning ALL")
        assert result == TranslationResult(text="", same_language=True)

    def test_marker_inside_a_long_reply_is_kept_as_text(self):
        reply = f"The text says {SAME_LANGUAGE_MARKER} which means nothing to me"
        assert interpret_reply("x", reply).same_language is False


def test_target_must_be_a_ui_language():
    with pytest.raises(ValueError):
        MessageTranslateRequest.model_validate({"target": "fr"})


@pytest.mark.asyncio
async def test_translate_text_sends_one_chat_turn_with_the_language_name():
    seen = {}

    class _Response:
        def raise_for_status(self):
            return None

        def json(self):
            return {"message": {"content": "Good morning everyone"}}

    class _Client:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, json):
            seen["url"] = url
            seen["payload"] = json
            return _Response()

    with patch.object(ollama_client.httpx, "AsyncClient", _Client):
        result = await message_translate.translate_text(
            base_url="http://ollama.lan:11434/",
            model="llama3.2",
            text="goedemorgen allemaal",
            target="en",
        )

    assert result == TranslationResult(text="Good morning everyone", same_language=False)
    assert seen["url"] == "http://ollama.lan:11434/api/chat"
    assert seen["payload"]["model"] == "llama3.2"
    system, user = seen["payload"]["messages"]
    assert "English" in system["content"]
    assert "untrusted" in system["content"]
    assert user["content"].endswith("goedemorgen allemaal")


@pytest.mark.asyncio
@pytest.mark.parametrize(("enabled", "model"), [(False, "llama3.2"), (True, ""), (True, "  ")])
async def test_unconfigured_is_409_and_sends_nothing(test_db, enabled: bool, model: str):
    msg_id = await _chan()
    await AppSettingsRepository.update(ollama_enabled=enabled, ollama_model=model)
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock_translate:
        with pytest.raises(HTTPException) as excinfo:
            await translate_message(msg_id, _req())
    assert excinfo.value.status_code == 409
    mock_translate.assert_not_awaited()


@pytest.mark.asyncio
async def test_unknown_message_is_404(test_db):
    await _enable()
    with pytest.raises(HTTPException) as excinfo:
        await translate_message(999_999, _req())
    assert excinfo.value.status_code == 404


@pytest.mark.asyncio
async def test_translates_the_body_without_the_sender_prefix_and_caches_it(test_db):
    await _enable()
    msg_id = await _chan()
    with patch(
        PATCH_TARGET,
        new_callable=AsyncMock,
        return_value=TranslationResult(text="Good morning everyone", same_language=False),
    ) as mock_translate:
        first = await translate_message(msg_id, _req("en"))
        again = await translate_message(msg_id, _req("en"))

    assert mock_translate.await_count == 1
    kwargs = mock_translate.await_args.kwargs
    assert kwargs["text"] == "goedemorgen allemaal"
    assert kwargs["target"] == "en"
    assert kwargs["model"] == "llama3.2"
    assert first.text == again.text == "Good morning everyone"
    assert first.model == "llama3.2"
    assert first.cached is False
    assert again.cached is True


@pytest.mark.asyncio
async def test_cache_is_per_target_and_per_model(test_db):
    await _enable("llama3.2")
    msg_id = await _chan()
    with patch(
        PATCH_TARGET,
        new_callable=AsyncMock,
        side_effect=[
            TranslationResult(text="Good morning", same_language=False),
            TranslationResult(text="Guten Morgen", same_language=False),
            TranslationResult(text="Good morning (qwen)", same_language=False),
        ],
    ) as mock_translate:
        en = await translate_message(msg_id, _req("en"))
        de = await translate_message(msg_id, _req("de"))
        await AppSettingsRepository.update(ollama_model="qwen2.5")
        en_qwen = await translate_message(msg_id, _req("en"))

    assert mock_translate.await_count == 3
    assert (en.text, de.text, en_qwen.text) == (
        "Good morning",
        "Guten Morgen",
        "Good morning (qwen)",
    )
    assert en_qwen.model == "qwen2.5"


@pytest.mark.asyncio
async def test_direct_message_text_is_sent_whole(test_db):
    await _enable()
    msg_id = await MessageRepository.create(
        msg_type="PRIV",
        text="TEST1: TEST2 bis morgen",
        received_at=int(time.time()),
        conversation_key=DM_KEY,
    )
    assert msg_id is not None
    with patch(
        PATCH_TARGET,
        new_callable=AsyncMock,
        return_value=TranslationResult(text="TEST1: TEST2 see you tomorrow", same_language=False),
    ) as mock_translate:
        await translate_message(msg_id, _req("en"))
    assert mock_translate.await_args.kwargs["text"] == "TEST1: TEST2 bis morgen"


@pytest.mark.asyncio
async def test_blocked_sender_is_404(test_db):
    await _enable()
    by_name = await _chan("Mallory: koop nu", sender_name="Mallory")
    by_key = await _chan("Eve: hallo", sender_name="Eve", sender_key="EE" * 32)
    await AppSettingsRepository.update(blocked_names=["Mallory"], blocked_keys=["ee" * 32])
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock_translate:
        for msg_id in (by_name, by_key):
            with pytest.raises(HTTPException) as excinfo:
                await translate_message(msg_id, _req())
            assert excinfo.value.status_code == 404
    mock_translate.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("text", ["Alice:    ", "Alice: \U0001f44d\nABCDEFGH"])
async def test_nothing_to_translate_is_422(test_db, text: str):
    await _enable()
    msg_id = await _chan(text)
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock_translate:
        with pytest.raises(HTTPException) as excinfo:
            await translate_message(msg_id, _req())
    assert excinfo.value.status_code == 422
    mock_translate.assert_not_awaited()


@pytest.mark.asyncio
async def test_server_failure_is_502_without_details_and_is_not_cached(test_db):
    await _enable()
    msg_id = await _chan()
    with patch(
        PATCH_TARGET,
        new_callable=AsyncMock,
        side_effect=[
            RuntimeError("connect to http://ollama.invalid:11434 refused"),
            TranslationResult(text="Good morning", same_language=False),
        ],
    ) as mock_translate:
        with pytest.raises(HTTPException) as excinfo:
            await translate_message(msg_id, _req())
        retried = await translate_message(msg_id, _req())

    assert excinfo.value.status_code == 502
    assert "ollama.invalid" not in str(excinfo.value.detail)
    assert retried.text == "Good morning"
    assert mock_translate.await_count == 2


@pytest.mark.asyncio
async def test_same_language_answer_is_cached_too(test_db):
    await _enable()
    msg_id = await _chan("Alice: good morning")
    with patch(
        PATCH_TARGET,
        new_callable=AsyncMock,
        return_value=TranslationResult(text="", same_language=True),
    ) as mock_translate:
        first = await translate_message(msg_id, _req("en"))
        again = await translate_message(msg_id, _req("en"))
    assert mock_translate.await_count == 1
    assert first.same_language is again.same_language is True
    assert again.text == ""


@pytest.mark.asyncio
async def test_deleting_or_pruning_a_message_removes_its_translations(test_db):
    deleted = await _chan()
    old = int(time.time()) - 60 * 86400
    pruned = await _chan("Alice: oud bericht", received_at=old)
    for msg_id in (deleted, pruned):
        assert await MessageTranslationRepository.put(msg_id, "en", "m", "x", False) is not None

    await MessageRepository.delete_with_raw_packets([deleted])
    await RetentionRepository.prune_messages_older_than(int(time.time()) - 30 * 86400)

    assert await MessageTranslationRepository.get(deleted, "en", "m") is None
    assert await MessageTranslationRepository.get(pruned, "en", "m") is None


@pytest.mark.asyncio
async def test_put_on_a_missing_message_returns_none(test_db):
    assert await MessageTranslationRepository.put(999_999, "en", "m", "x", False) is None
