"""Model providers for summaries and Translate: requests, errors and the API key."""

import logging
import sqlite3
import time

import pytest

from app.config import get_recent_log_lines
from app.repository import AppSettingsRepository, ChannelRepository, MessageRepository
from app.services import llm_client
from app.services.llm_client import LlmConfig, LlmConfigError, LlmError, llm_chat, llm_config
from app.services.ollama_summary import summary_cache

KEY = "sk-Test_KEY-do-not-leak-1234567890"
CHAN = "AB" * 16


@pytest.fixture(autouse=True)
def _empty_summary_cache():
    summary_cache.clear()
    yield
    summary_cache.clear()


def _openai_reply(content="Hi there.", finish="stop", **message):
    return {
        "choices": [
            {
                "finish_reason": finish,
                "message": {"role": "assistant", "content": content} | message,
            }
        ]
    }


def _anthropic_reply(content, stop="end_turn"):
    return {"type": "message", "role": "assistant", "content": content, "stop_reason": stop}


def _config(provider, server, key=KEY):
    base = server.url + ("/v1" if provider == "openai" else "")
    return LlmConfig(provider, base, "some-model", key)


async def _ask(config):
    return await llm_chat(config, system="be brief", user="untrusted text")


# --- Request and response shapes -------------------------------------------


@pytest.mark.asyncio
async def test_openai_compatible_request_and_reply(llm_server):
    llm_server.reply(200, _openai_reply("  Hi there. "))
    assert await _ask(_config("openai", llm_server)) == "Hi there."
    [request] = llm_server.requests
    assert request.path == "/v1/chat/completions"
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert request.body == {
        "model": "some-model",
        "stream": False,
        "max_tokens": llm_client.MAX_OUTPUT_TOKENS,
        "messages": [
            {"role": "system", "content": "be brief"},
            {"role": "user", "content": "untrusted text"},
        ],
    }


@pytest.mark.asyncio
async def test_openai_compatible_without_a_key_sends_no_authorization(llm_server):
    llm_server.reply(200, _openai_reply())
    await _ask(_config("openai", llm_server, key=""))
    assert "authorization" not in llm_server.requests[0].headers


@pytest.mark.asyncio
async def test_openai_retries_once_with_the_other_token_limit_field(llm_server):
    llm_server.reply(400, {"error": {"param": "max_tokens", "code": "unsupported_parameter"}})
    llm_server.reply(200, _openai_reply())
    assert await _ask(_config("openai", llm_server)) == "Hi there."
    first, second = llm_server.requests
    assert "max_tokens" in first.body and "max_completion_tokens" not in first.body
    assert "max_completion_tokens" in second.body and "max_tokens" not in second.body


@pytest.mark.asyncio
async def test_openai_itself_gets_max_completion_tokens(monkeypatch):
    seen = {}

    async def _fake_post(url, headers, payload):
        seen.update(payload, url=url)
        return 200, _openai_reply()

    monkeypatch.setattr(llm_client, "_post", _fake_post)
    await _ask(LlmConfig("openai", "https://api.openai.com/v1", "m", KEY))
    assert seen["url"] == "https://api.openai.com/v1/chat/completions"
    assert "max_completion_tokens" in seen and "max_tokens" not in seen


@pytest.mark.asyncio
async def test_anthropic_request_and_reply(llm_server):
    llm_server.reply(
        200,
        _anthropic_reply(
            [
                {"type": "thinking", "thinking": "", "signature": "x"},
                {"type": "text", "text": "Hi "},
                {"type": "text", "text": "there."},
            ]
        ),
    )
    assert await _ask(_config("anthropic", llm_server)) == "Hi there."
    [request] = llm_server.requests
    assert request.path == "/v1/messages"
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert request.headers["anthropic-version"] == "2026-10-21"
    assert request.body == {
        "model": "some-model",
        "max_tokens": llm_client.MAX_OUTPUT_TOKENS,
        "system": "be brief",
        "messages": [{"role": "user", "content": "untrusted text"}],
    }


# --- Errors ----------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["openai", "anthropic"])
@pytest.mark.parametrize(
    ("status", "error", "code"),
    [
        (401, {"type": "authentication_error", "message": f"bad key {KEY}"}, "bad_key"),
        (403, {"type": "permission_error"}, "bad_key"),
        (404, {"type": "not_found_error"}, "not_found"),
        (400, {"code": "model_not_found"}, "not_found"),
        (402, {"type": "billing_error"}, "quota"),
        (429, {"type": "insufficient_quota"}, "quota"),
        (429, {"details": {"error_code": "enforced_spend_limit_reached"}}, "quota"),
        (429, {"type": "rate_limit_error"}, "rate_limit"),
        (504, {"type": "timeout_error"}, "timeout"),
        (529, {"type": "overloaded_error"}, "server_error"),
        (400, {"type": "invalid_request_error"}, "rejected"),
    ],
)
async def test_http_errors_become_codes_without_api_text(llm_server, provider, status, error, code):
    llm_server.reply(status, {"error": error})
    with pytest.raises(LlmError) as excinfo:
        await _ask(_config(provider, llm_server))
    assert excinfo.value.code == code
    assert KEY not in repr(excinfo.value) + str(excinfo.value)
    assert len(llm_server.requests) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("provider", "body", "code"),
    [
        ("openai", _openai_reply(None, refusal="I can't help with that"), "refused"),
        ("openai", _openai_reply("", finish="content_filter"), "refused"),
        ("openai", _openai_reply("half a sent", finish="length"), "too_long"),
        ("openai", _openai_reply(None), "empty"),
        ("openai", {"choices": []}, "empty"),
        ("openai", {"error": {"code": 429, "message": "slow down"}}, "rate_limit"),
        ("openai", {"choices": [{"error": {"code": 502}}]}, "server_error"),
        ("openai", _openai_reply("x" * 20_000), "too_long"),
        ("openai", b"<html>not json</html>", "empty"),
        ("openai", b"[" + b" " * (llm_client.MAX_RESPONSE_BYTES + 1), "too_long"),
        ("anthropic", _anthropic_reply([], "refusal"), "refused"),
        (
            "anthropic",
            _anthropic_reply([{"type": "text", "text": "half"}], "max_tokens"),
            "too_long",
        ),
        ("anthropic", _anthropic_reply([{"type": "thinking", "thinking": ""}]), "empty"),
        ("anthropic", {"content": "text"}, "empty"),
    ],
)
async def test_unusable_answers_become_codes(llm_server, provider, body, code):
    llm_server.reply(200, body)
    with pytest.raises(LlmError) as excinfo:
        await _ask(_config(provider, llm_server))
    assert excinfo.value.code == code


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["ollama", "openai", "anthropic"])
async def test_a_slow_provider_times_out(llm_server, monkeypatch, provider):
    monkeypatch.setattr(llm_client, "LLM_TIMEOUT_SECONDS", 1.0)
    llm_server.delay = 30.0
    llm_server.reply(200, {})
    started = time.monotonic()
    with pytest.raises(LlmError) as excinfo:
        await _ask(_config(provider, llm_server))
    assert excinfo.value.code == "timeout"
    assert time.monotonic() - started < 20


@pytest.mark.asyncio
async def test_nothing_listening_is_unreachable(llm_server):
    config = _config("openai", llm_server)
    llm_server.close()
    with pytest.raises(LlmError) as excinfo:
        await _ask(config)
    assert excinfo.value.code == "unreachable"


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["openai", "anthropic"])
@pytest.mark.parametrize("status", [301, 302, 307, 308])
async def test_redirects_are_not_followed(llm_server, provider, status):
    llm_server.reply(status, {}, {"location": f"{llm_server.url}/elsewhere"})
    with pytest.raises(LlmError) as excinfo:
        await _ask(_config(provider, llm_server))
    assert excinfo.value.code == "rejected"
    assert len(llm_server.requests) == 1


# --- Settings and the key --------------------------------------------------


async def _patch(client, status=200, **fields):
    response = await client.patch("/api/settings", json=fields)
    assert response.status_code == status, response.text
    assert KEY not in response.text
    return response.json()


async def _use_openai(client, url="https://one.example/v1", **extra):
    return await _patch(
        client,
        llm_provider="openai",
        llm_base_url=url,
        llm_model="m1",
        llm_api_key=KEY,
        ollama_enabled=True,
        **extra,
    )


@pytest.mark.asyncio
async def test_the_key_is_write_only(test_db, client, caplog):
    caplog.set_level(logging.DEBUG)
    body = await _use_openai(client)
    assert body["llm_api_key"] is None
    assert body["llm_api_key_set"] is True

    settings = await AppSettingsRepository.get()
    assert settings.llm_api_key == KEY
    assert KEY not in settings.model_dump_json()
    assert KEY not in repr(settings)
    assert KEY not in repr(llm_config(settings))
    assert KEY not in (await client.get("/api/settings")).text
    assert KEY not in (await client.get("/api/debug")).text
    assert KEY not in caplog.text
    assert not any(KEY in line for line in get_recent_log_lines(limit=1000))


@pytest.mark.asyncio
async def test_a_rejected_key_is_not_echoed(test_db, client):
    await _use_openai(client)
    for bad in (f"{KEY}\nX-Evil: 1", f"{KEY} x", f"{KEY}é", KEY * 100):
        response = await client.patch("/api/settings", json={"llm_api_key": bad})
        assert response.status_code == 400
        assert KEY not in response.text
    assert (await AppSettingsRepository.get()).llm_api_key == KEY


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "new_url",
    [
        "https://two.example/v1",
        "http://one.example/v1",
        "https://one.example:8443/v1",
        "https://one.example.evil.example/v1",
        "",
    ],
)
async def test_another_origin_drops_the_key(test_db, client, new_url):
    await _use_openai(client)
    body = await _patch(client, llm_base_url=new_url)
    assert body["llm_api_key_set"] is False
    assert (await AppSettingsRepository.get()).llm_api_key == ""


@pytest.mark.asyncio
async def test_the_key_survives_changes_on_the_same_origin(test_db, client):
    await _use_openai(client)
    for change in (
        {"llm_base_url": "https://ONE.example:443/api/v1/"},
        {"llm_model": " m2 "},
        {"llm_provider": "openai"},
        {"ollama_enabled": False},
        {"max_radio_contacts": 150},
    ):
        assert (await _patch(client, **change))["llm_api_key_set"] is True
    settings = await AppSettingsRepository.get()
    assert (settings.llm_model, settings.llm_api_key) == ("m2", KEY)


@pytest.mark.asyncio
async def test_a_new_address_and_key_can_be_saved_together(test_db, client):
    await _use_openai(client)
    await _patch(client, llm_base_url="https://two.example/v1", llm_api_key="sk-two")
    settings = await AppSettingsRepository.get()
    assert (settings.llm_base_url, settings.llm_api_key) == ("https://two.example/v1", "sk-two")


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["anthropic", "ollama"])
async def test_a_new_provider_starts_clean_and_off(test_db, client, provider):
    await _use_openai(client)
    body = await _patch(client, llm_provider=provider)
    assert body["llm_api_key_set"] is False
    assert body["llm_model"] == ""
    assert body["ollama_enabled"] is False
    assert body["llm_base_url"] == ("https://api.anthropic.com" if provider == "anthropic" else "")
    # Coming back does not bring the key back.
    assert (await _patch(client, llm_provider="openai"))["llm_api_key_set"] is False


@pytest.mark.asyncio
async def test_the_key_can_be_removed(test_db, client):
    await _use_openai(client)
    assert (await _patch(client, llm_api_key=""))["llm_api_key_set"] is False


@pytest.mark.asyncio
async def test_a_key_needs_an_address(test_db, client):
    await _patch(client, status=400, llm_api_key=KEY)
    await _patch(client, status=400, llm_provider="openai", llm_api_key=KEY)
    assert (await AppSettingsRepository.get()).llm_provider == "ollama"


@pytest.mark.asyncio
async def test_switching_provider_keeps_the_ollama_settings(test_db, client):
    await _patch(client, ollama_base_url="http://ollama.lan:11434", ollama_model="phi3:mini")
    await _use_openai(client)
    body = await _patch(client, llm_provider="ollama")
    assert body["ollama_base_url"] == "http://ollama.lan:11434"
    assert body["ollama_model"] == "phi3:mini"


@pytest.mark.parametrize(
    "bad",
    [
        "ftp://host",
        "one.example/v1",
        "https://",
        "https://user:pass@one.example",
        "https://one.example/v1?key=x",
        "https://one.example/v1#x",
        "https://one.example\\@evil.example",
        "https://one.example/a b",
        "https://one.example:99999999",
    ],
)
def test_bad_api_addresses_are_refused(bad):
    with pytest.raises(LlmConfigError):
        llm_client.normalize_llm_base_url(bad, "openai")


def test_a_pasted_endpoint_is_cut_back_to_the_base_url():
    normalize = llm_client.normalize_llm_base_url
    assert normalize("https://a.example/v1/chat/completions", "openai") == "https://a.example/v1"
    assert normalize("https://api.anthropic.com/v1/messages", "anthropic") == (
        "https://api.anthropic.com"
    )
    assert normalize("https://api.anthropic.com/v1/", "anthropic") == "https://api.anthropic.com"


@pytest.mark.asyncio
async def test_config_needs_the_switch_a_model_and_an_address(test_db, client):
    assert llm_config(await AppSettingsRepository.get()) is None
    await _patch(client, llm_provider="openai", ollama_enabled=True, llm_model="m")
    assert llm_config(await AppSettingsRepository.get()) is None
    await _patch(client, llm_base_url="https://one.example/v1")
    assert llm_config(await AppSettingsRepository.get()) is not None
    await _patch(client, ollama_enabled=False)
    assert llm_config(await AppSettingsRepository.get()) is None


@pytest.mark.asyncio
async def test_the_upstream_export_leaves_the_key_out(test_db, client, tmp_path):
    await _use_openai(client)
    # A normal backup is a full copy, credentials included, as documented.
    assert KEY.encode() in (await client.get("/api/backup/download")).content
    target = tmp_path / "upstream.db"
    target.write_bytes((await client.get("/api/backup/download/upstream")).content)
    out = sqlite3.connect(target)
    columns = {row[1] for row in out.execute("PRAGMA table_info(app_settings)")}
    out.close()
    assert not any(name.startswith("llm_") for name in columns)
    assert KEY.encode() not in target.read_bytes()


# --- Endpoints -------------------------------------------------------------


async def _message() -> int:
    await ChannelRepository.upsert(key=CHAN, name="#mesh")
    message_id = await MessageRepository.create(
        msg_type="CHAN",
        text="Alice: goedemorgen",
        received_at=int(time.time()),
        conversation_key=CHAN,
        sender_name="Alice",
    )
    assert message_id is not None
    return message_id


@pytest.mark.asyncio
async def test_summary_and_translate_use_the_same_provider(test_db, client, llm_server):
    await _use_openai(client, url=f"{llm_server.url}/v1")
    message_id = await _message()
    llm_server.reply(200, _openai_reply("Good morning"))

    summary = (await client.post(f"/api/channels/{CHAN}/summarize-unread?after=0")).json()
    translated = await client.post(f"/api/messages/{message_id}/translate", json={"target": "en"})

    assert summary["summary"] == "Good morning"
    assert summary["error_code"] is None
    assert translated.json()["text"] == "Good morning"
    assert translated.json()["model"] == "m1"
    assert [r.path for r in llm_server.requests] == ["/v1/chat/completions"] * 2


@pytest.mark.asyncio
async def test_failures_reach_the_client_as_a_code(test_db, client, llm_server, caplog):
    caplog.set_level(logging.DEBUG)
    await _use_openai(client, url=f"{llm_server.url}/v1")
    message_id = await _message()
    llm_server.reply(401, {"error": {"message": f"Incorrect API key provided: {KEY}"}})

    summary = await client.post(f"/api/channels/{CHAN}/summarize-unread?after=0")
    translated = await client.post(f"/api/messages/{message_id}/translate", json={"target": "en"})

    assert summary.json()["summary"] is None
    assert summary.json()["error_code"] == "bad_key"
    assert translated.status_code == 502
    assert translated.json()["code"] == "bad_key"
    assert KEY not in summary.text + translated.text + caplog.text


@pytest.mark.asyncio
async def test_ollama_failures_stay_as_they_were(test_db, client, llm_server):
    await _patch(
        client, ollama_enabled=True, ollama_base_url=llm_server.url, ollama_model="phi3:mini"
    )
    message_id = await _message()
    llm_server.reply(500, {"error": "boom"})

    summary = (await client.post(f"/api/channels/{CHAN}/summarize-unread?after=0")).json()
    translated = await client.post(f"/api/messages/{message_id}/translate", json={"target": "en"})

    assert summary["reason"] == "Could not reach the Ollama server"
    assert summary["error_code"] is None
    assert translated.status_code == 502
    assert translated.json() == {"detail": "Could not reach the Ollama server"}
