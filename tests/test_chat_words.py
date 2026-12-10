"""Learn from chat: word extraction, the live learner, scans and #channel mentions."""

import time

import pytest

from app.chat_words import (
    extract_channel_mentions,
    extract_words,
    fold_diacritics,
    message_body,
    normalize_exclude_channels,
)
from app.repository.chat_words import ChatWordsRepository
from app.repository.wordlists import WordlistRepository
from app.services.chat_words import BloomFilter, chat_word_learner

KEY_OPS = "CD" * 16
KEY_WARDRIVE = "EF" * 16


@pytest.fixture(autouse=True)
def _wordlist_dir(tmp_path, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "database_path", str(tmp_path / "meshcore.db"))


async def _channels(test_db):
    await test_db.conn.execute(
        "INSERT INTO channels (key, name, is_hashtag, on_radio) VALUES (?, ?, 1, 0)",
        (KEY_OPS, "#ops"),
    )
    await test_db.conn.execute(
        "INSERT INTO channels (key, name, is_hashtag, on_radio) VALUES (?, ?, 1, 0)",
        (KEY_WARDRIVE, "#WarDrive"),
    )
    await test_db.conn.commit()


async def _msg(test_db, text, *, key=KEY_OPS, sender="Alice", kind="CHAN", outgoing=0, at=None):
    stored = f"{sender}: {text}" if sender else text
    await test_db.conn.execute(
        "INSERT INTO messages (type, conversation_key, text, received_at, outgoing, sender_name) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (kind, key, stored, at or int(time.time()), outgoing, sender),
    )
    await test_db.conn.commit()


class TestExtraction:
    def test_rules_follow_the_room_charset(self):
        words = extract_words("Hello hello, see-you at 1234 x a--b -dash- under_score ok!")
        assert words == ["hello", "see-you", "at", "dash", "under", "score", "ok"]

    def test_long_and_foreign_words_are_dropped(self):
        assert extract_words("a" * 31 + " привет fine") == ["fine"]

    def test_diacritics_are_converted(self):
        assert fold_diacritics("Zürich Café Straße Ørsted") == "zurich cafe strasse orsted"
        assert extract_words("Zürich café") == ["zurich", "cafe"]

    def test_sender_prefix_and_encoded_bodies(self):
        assert message_body("Alice: hi there", "Alice") == "hi there"
        assert message_body("Bob: hi", "Alice") == "Bob: hi"
        assert message_body("Alice: im3:abcdef", "Alice") == ""

    def test_channel_mentions(self):
        body = "join #Ops and #zürich-noord, not #public, mail a#b, #ops again #x-"
        assert extract_channel_mentions(body) == ["ops", "zurich-noord"]

    def test_exclude_channels_normalized(self):
        assert normalize_exclude_channels([" #CoreDrive", "coredrive", "", "#wardrive"]) == [
            "#CoreDrive",
            "#wardrive",
        ]

    def test_bloom_filter(self):
        bloom = BloomFilter(100)
        for word in ("alpha", "beta"):
            bloom.add(word)
        assert "alpha" in bloom and "beta" in bloom
        assert "gamma" not in bloom


class TestLiveLearner:
    @pytest.mark.asyncio
    async def test_disabled_learns_nothing(self, test_db):
        await _channels(test_db)
        await _msg(test_db, "hello world")
        assert await chat_word_learner.learn_once() == 0
        assert await ChatWordsRepository.pending_count() == 0

    @pytest.mark.asyncio
    async def test_idle_pass_writes_nothing_but_reports_last_run(self, test_db, monkeypatch):
        from app.routers.chat_words import get_config

        await _channels(test_db)
        await _msg(test_db, "see #ops")
        # First pass moves the mention cursor: one write.
        saves = []
        real_save = ChatWordsRepository.save_config

        async def counting_save(config):
            saves.append(config.mentions_cursor_id)
            await real_save(config)

        monkeypatch.setattr(ChatWordsRepository, "save_config", staticmethod(counting_save))
        await chat_word_learner.learn_once()
        assert len(saves) == 1
        stored = (await ChatWordsRepository.get_config()).last_run_at
        assert stored is not None

        # Idle passes (learning off, no new chat) write nothing, but the
        # dialog's "last run" still moves on.
        monkeypatch.setattr(time, "time", lambda: stored + 30)
        await chat_word_learner.learn_once()
        await chat_word_learner.learn_once()
        assert len(saves) == 1
        assert (await ChatWordsRepository.get_config()).last_run_at == stored
        assert (await get_config()).last_run_at == stored + 30

        # New chat moves the cursor again: written, with the new time.
        await _msg(test_db, "and #ops again")
        await chat_word_learner.learn_once()
        assert len(saves) == 2
        assert (await ChatWordsRepository.get_config()).last_run_at == stored + 30

    @pytest.mark.asyncio
    async def test_review_mode_holds_only_new_chat(self, test_db):
        await _channels(test_db)
        await _msg(test_db, "old words before switching on")
        await chat_word_learner.update_config(enabled=True)
        await _msg(test_db, "nieuwe woorden nieuwe")
        await _msg(test_db, "woorden again")
        await _msg(test_db, "my own words", outgoing=1)
        await _msg(test_db, "a direct message", kind="PRIV", key="ab" * 32)
        await _msg(test_db, "coordinates gpsfix", key=KEY_WARDRIVE)

        assert await chat_word_learner.learn_once() == 3
        rows, total = await ChatWordsRepository.pending(100)
        assert total == 3
        counts = {r["word"]: r["mentions"] for r in rows}
        assert counts == {"woorden": 2, "nieuwe": 1, "again": 1}
        assert rows[0]["channel"] == "#ops"

        # A second pass reads nothing new.
        assert await chat_word_learner.learn_once() == 0

    @pytest.mark.asyncio
    async def test_auto_mode_appends_to_a_from_chat_list(self, test_db):
        await _channels(test_db)
        existing = await WordlistRepository.create("mine", ["known"])
        await chat_word_learner.update_config(enabled=True, mode="auto")
        await _msg(test_db, "known brandnew")
        assert await chat_word_learner.learn_once() == 1

        config = await ChatWordsRepository.get_config()
        assert config.wordlist_id not in (None, existing["id"])
        assert config.words_added == 1
        assert config.wordlist_id is not None
        assert await WordlistRepository.read_words(config.wordlist_id) == ["brandnew"]
        meta = await WordlistRepository.get(config.wordlist_id)
        assert meta is not None and meta["name"] == "From chat"

        # Known now: the same word again adds nothing.
        await _msg(test_db, "brandnew")
        assert await chat_word_learner.learn_once() == 0

    @pytest.mark.asyncio
    async def test_rejected_words_are_not_held_again(self, test_db):
        await _channels(test_db)
        await chat_word_learner.update_config(enabled=True)
        await chat_word_learner.reject(["spamword"])
        await _msg(test_db, "spamword")
        assert await chat_word_learner.learn_once() == 0
        assert await ChatWordsRepository.pending_count() == 0


class TestMentions:
    @pytest.mark.asyncio
    async def test_mentions_are_counted_from_all_stored_chat(self, test_db):
        await _channels(test_db)
        await _msg(test_db, "go to #ops or #secret", at=1000)
        await _msg(test_db, "#secret is busy", key=KEY_WARDRIVE, at=2000)
        await _msg(test_db, "my own #mine", outgoing=1)
        await chat_word_learner.learn_once()

        rows = await ChatWordsRepository.mentions()
        by_name = {r["name"]: r for r in rows}
        assert set(by_name) == {"ops", "secret"}
        assert by_name["secret"]["mentions"] == 2
        assert by_name["secret"]["source_channel"] == "#WarDrive"
        assert by_name["secret"]["last_message"] == "#secret is busy"
        assert by_name["secret"]["known"] is False
        assert by_name["ops"]["known"] is True

        # Not counted twice.
        await chat_word_learner.learn_once()
        rows = await ChatWordsRepository.mentions()
        assert {r["name"]: r["mentions"] for r in rows} == {"secret": 2, "ops": 1}

    @pytest.mark.asyncio
    async def test_mentions_switch_off(self, test_db):
        await _channels(test_db)
        await chat_word_learner.update_config(mentions_enabled=False)
        await _msg(test_db, "#hidden")
        await chat_word_learner.learn_once()
        assert await ChatWordsRepository.mentions() == []


class TestRouter:
    @pytest.mark.asyncio
    async def test_config_defaults_and_update(self, test_db, client):
        resp = await client.get("/api/chat-words/config")
        assert resp.status_code == 200
        body = resp.json()
        assert body["enabled"] is False
        assert body["mode"] == "review"
        assert body["mentions_enabled"] is True
        assert body["exclude_channels"] == ["#coredrive", "#wardrive"]

        resp = await client.put(
            "/api/chat-words/config",
            json={"enabled": True, "mode": "auto", "exclude_channels": ["#a", "A", " #b "]},
        )
        assert resp.status_code == 200
        assert resp.json()["exclude_channels"] == ["#a", "#b"]
        assert resp.json()["mode"] == "auto"

        resp = await client.put("/api/chat-words/config", json={"wordlist_id": 999})
        assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_scan_add_and_reject(self, test_db, client):
        await _channels(test_db)
        old = int(time.time()) - 10 * 86400
        await _msg(test_db, "ancient history", at=old)
        await _msg(test_db, "fresh words fresh")
        await _msg(test_db, "fresh", sender="Bob")
        await _msg(test_db, "skipped", key=KEY_WARDRIVE)

        resp = await client.post("/api/chat-words/scan", json={"hours": 24})
        assert resp.status_code == 200
        body = resp.json()
        assert body["messages_scanned"] == 3
        assert [w["word"] for w in body["words"]] == ["fresh", "words"]
        assert body["words"][0]["mentions"] == 2

        all_time = (await client.post("/api/chat-words/scan", json={})).json()
        assert {w["word"] for w in all_time["words"]} == {"fresh", "words", "ancient", "history"}

        resp = await client.post(
            "/api/chat-words/add",
            json={"words": ["fresh", "Wörds!"], "new_list_name": "Chat", "remember_list": True},
        )
        assert resp.status_code == 200
        added = resp.json()
        assert added["added"] == 2
        words = (await client.get(f"/api/wordlists/{added['wordlist_id']}/words")).json()
        assert words["words"] == ["fresh", "words"]
        config = (await client.get("/api/chat-words/config")).json()
        assert config["wordlist_id"] == added["wordlist_id"]

        assert (
            await client.post("/api/chat-words/reject", json={"words": ["ancient"]})
        ).status_code == 200
        rescan = (await client.post("/api/chat-words/scan", json={})).json()
        assert [w["word"] for w in rescan["words"]] == ["history"]

        assert (await client.delete("/api/chat-words/rejected")).status_code == 200
        rescan = (await client.post("/api/chat-words/scan", json={})).json()
        assert {w["word"] for w in rescan["words"]} == {"ancient", "history"}

    @pytest.mark.asyncio
    async def test_pending_list_and_mentions_endpoints(self, test_db, client):
        await _channels(test_db)
        await client.put("/api/chat-words/config", json={"enabled": True})
        await _msg(test_db, "meet at #ops and #newroom")
        await chat_word_learner.learn_once()

        pending = (await client.get("/api/chat-words/pending")).json()
        assert pending["total"] == 5
        assert {w["word"] for w in pending["words"]} == {"meet", "at", "ops", "and", "newroom"}

        mentions = (await client.get("/api/chat-words/mentions")).json()
        assert mentions["total_names"] == 2
        assert mentions["known"] == 1
        assert mentions["not_found"] == 1
        words = (await client.get("/api/chat-words/mentions/words")).json()["words"]
        assert sorted(words) == ["newroom", "ops"]


class TestTargetList:
    @pytest.mark.asyncio
    async def test_unnamed_new_list_reuses_from_chat(self, test_db):
        first, _ = await chat_word_learner.add_words(["alpha"], None, None)
        second, added = await chat_word_learner.add_words(["beta"], None, "  ")
        assert second == first
        assert added == ["beta"]
        named, _ = await chat_word_learner.add_words(["gamma"], None, "Other")
        assert named != first
