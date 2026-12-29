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
        # An hour old unless a test says otherwise: a live pass leaves young messages be.
        (kind, key, stored, at or int(time.time()) - 3600, outgoing, sender),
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
        body = "join #Ops and #zürich-noord, also #Public, mail a#b, #ops again #x-"
        assert extract_channel_mentions(body) == ["Ops", "zürich-noord", "Public", "ops"]

    def test_channel_mentions_stop_at_a_space_and_at_closing_punctuation(self):
        body = "try #Den Haag! or (#NL-Public). and #TEST?"
        assert extract_channel_mentions(body) == ["Den", "NL-Public", "TEST"]

    def test_channel_mentions_with_symbols_give_the_whole_name_and_the_plain_start(self):
        assert extract_channel_mentions("see #R&D, #foo_bar and #a/#b") == [
            "R&D",
            "R",
            "foo_bar",
            "a",
            "b",
        ]

    def test_a_team_message_mentions_no_channel(self):
        for body in ("#TEL:AAAA", "#T:AAAA", "#WAY:Camp|1|2", "#WRC:a|1/2|x", "#CAP:R:x"):
            assert extract_channel_mentions(body) == []
        assert extract_channel_mentions("#TEL and #team") == ["TEL", "team"]

    def test_channel_mentions_respect_the_radio_name_field(self):
        # 32 UTF-8 bytes with the "#": 31 fit, 32 do not, and "é" takes two.
        fits, too_long, accents = "A" * 31, "B" * 32, "é" * 16
        assert extract_channel_mentions(f"#{fits} #{too_long} #{accents}") == [fits]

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

    @pytest.mark.asyncio
    async def test_a_name_with_capitals_is_its_own_channel(self, test_db, client):
        await _channels(test_db)  # "#ops" is stored, "#Ops" is not
        await _msg(test_db, "go to #Ops, not #ops, and #Zürich")
        await chat_word_learner.learn_once()

        by_name = {r["name"]: r for r in await ChatWordsRepository.mentions()}
        assert set(by_name) == {"Ops", "ops", "Zürich"}
        assert by_name["ops"]["known"] is True
        assert by_name["Ops"]["known"] is False

        # The finder gets each name as typed and in plain lowercase.
        words = (await client.get("/api/chat-words/mentions/words")).json()["words"]
        assert sorted(words) == sorted(["Ops", "ops", "Zürich", "zurich"])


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


OLD = 3600  # seconds ago: long past the settle time


async def _flagged(test_db, text, column):
    await test_db.conn.execute(
        f"INSERT INTO messages (type, conversation_key, text, received_at, outgoing, "
        f"sender_name, {column}) VALUES ('CHAN', ?, ?, ?, 0, 'Mallory', 1)",
        (KEY_OPS, f"Mallory: {text}", int(time.time()) - OLD),
    )
    await test_db.conn.commit()


async def _pending_words() -> set[str]:
    rows, _total = await ChatWordsRepository.pending(100000)
    return {row["word"] for row in rows}


class TestWhatIsRead:
    @pytest.mark.asyncio
    @pytest.mark.parametrize("column", ["spam", "duplicate", "malformed", "name_filtered", "bot"])
    async def test_a_flagged_message_teaches_nothing(self, test_db, column):
        await _channels(test_db)
        chat_word_learner.reset()
        await chat_word_learner.update_config(enabled=True, mode="review")
        await _flagged(test_db, "zzjunkword join #zzjunkchannel", column)
        await _msg(test_db, "realword here", at=int(time.time()) - OLD)

        await chat_word_learner.learn_once()

        assert "zzjunkword" not in await _pending_words()
        assert "realword" in await _pending_words()
        assert "zzjunkchannel" not in await ChatWordsRepository.mention_names()

    @pytest.mark.asyncio
    async def test_a_message_is_read_once_it_has_settled(self, test_db):
        from app.services import chat_words

        await _channels(test_db)
        chat_word_learner.reset()
        await chat_word_learner.update_config(enabled=True, mode="review")
        now = int(time.time())
        await _msg(test_db, "settledword", at=now - chat_words.SETTLE_SECONDS - 5)
        await _msg(test_db, "youngword", at=now - 5)
        await _msg(test_db, "laterword", at=now - chat_words.SETTLE_SECONDS - 5)

        await chat_word_learner.learn_once()
        # Stops at the young message: what comes after it waits too.
        assert await _pending_words() == {"settledword"}

        await test_db.conn.execute(
            "UPDATE messages SET received_at = received_at - ?", (chat_words.SETTLE_SECONDS,)
        )
        await test_db.conn.commit()
        await chat_word_learner.learn_once()
        assert await _pending_words() == {"settledword", "youngword", "laterword"}


class TestLimits:
    @pytest.mark.asyncio
    async def test_new_words_per_hour_keep_the_most_used(self, test_db):
        from app.services import chat_words

        await _channels(test_db)
        chat_word_learner.reset()
        await chat_word_learner.update_config(enabled=True, mode="review")
        at = int(time.time()) - OLD
        limit = chat_words.NEW_WORDS_PER_HOUR
        for start in range(0, limit + 100, 20):
            words = " ".join(f"junk{n:05d}x" for n in range(start, start + 20))
            await _msg(test_db, words, at=at)
        for sender in ("Anna", "Bram", "Cor"):
            await _msg(test_db, "goedemorgen allemaal", at=at, sender=sender)

        await chat_word_learner.learn_once()

        pending = await _pending_words()
        assert len(pending) == limit
        assert {"goedemorgen", "allemaal"} <= pending

        # The hour is used up: the next pass takes no new word, but counts a known one.
        await _msg(test_db, "nogeenwoord goedemorgen", at=at, sender="Dirk")
        await chat_word_learner.learn_once()
        assert "nogeenwoord" not in await _pending_words()
        rows, _ = await ChatWordsRepository.pending(100000)
        assert next(r["mentions"] for r in rows if r["word"] == "goedemorgen") == 4

    @pytest.mark.asyncio
    async def test_auto_mode_has_the_same_hourly_limit(self, test_db):
        from app.services import chat_words

        await _channels(test_db)
        chat_word_learner.reset()
        await chat_word_learner.update_config(enabled=True, mode="auto")
        at = int(time.time()) - OLD
        limit = chat_words.NEW_WORDS_PER_HOUR
        for start in range(0, limit + 100, 20):
            words = " ".join(f"junk{n:05d}x" for n in range(start, start + 20))
            await _msg(test_db, words, at=at)

        assert await chat_word_learner.learn_once() == limit

    @pytest.mark.asyncio
    async def test_review_list_has_a_ceiling(self, test_db, monkeypatch):
        from app.services import chat_words

        monkeypatch.setattr(chat_words, "MAX_PENDING_WORDS", 5)
        await _channels(test_db)
        chat_word_learner.reset()
        await chat_word_learner.update_config(enabled=True, mode="review")
        at = int(time.time()) - OLD
        await _msg(test_db, "een twee drie vier vijf zes zeven", at=at)

        await chat_word_learner.learn_once()

        assert len(await _pending_words()) == 5

    @pytest.mark.asyncio
    async def test_new_channel_names_per_hour(self, test_db):
        from app.services import chat_words

        await _channels(test_db)
        chat_word_learner.reset()
        at = int(time.time()) - OLD
        limit = chat_words.NEW_MENTIONS_PER_HOUR
        for start in range(0, limit + 60, 10):
            names = " ".join(f"#chan{n:05d}" for n in range(start, start + 10))
            await _msg(test_db, names, at=at)
        for sender in ("Anna", "Bram"):
            await _msg(test_db, "kom naar #echtkanaal", at=at, sender=sender)

        await chat_word_learner.learn_once()

        names = await ChatWordsRepository.mention_names()
        assert len(names) == limit
        assert "echtkanaal" in names


class TestReviewRound:
    @pytest.mark.asyncio
    @pytest.mark.parametrize("mode", ["review", "auto"])
    async def test_a_blocked_sender_teaches_nothing(self, test_db, mode):
        from app.repository import AppSettingsRepository

        await _channels(test_db)
        chat_word_learner.reset()
        await AppSettingsRepository.update(blocked_names=["Mallory"])
        await chat_word_learner.update_config(enabled=True, mode=mode)
        at = int(time.time()) - OLD
        await _msg(test_db, "zzblockedword join #zzblockedchannel", sender="Mallory", at=at)
        await _msg(test_db, "realword here", at=at)

        await chat_word_learner.learn_once()

        config = await ChatWordsRepository.get_config()
        learned = await _pending_words()
        if mode == "auto":
            learned = set(await WordlistRepository.read_words(config.wordlist_id))
        assert "realword" in learned
        assert "zzblockedword" not in learned
        assert "zzblockedchannel" not in await ChatWordsRepository.mention_names()

    @pytest.mark.asyncio
    async def test_a_scan_of_stored_chat_leaves_a_blocked_sender_out(self, test_db):
        from app.repository import AppSettingsRepository

        await _channels(test_db)
        chat_word_learner.reset()
        await AppSettingsRepository.update(blocked_names=["Mallory"])
        await _msg(test_db, "zzblockedword", sender="Mallory")
        await _msg(test_db, "realword")

        candidates, _total, _read = await chat_word_learner.scan(None)

        assert {c.word for c in candidates} == {"realword"}

    @pytest.mark.asyncio
    async def test_the_first_count_over_stored_chat_keeps_every_name(self, test_db):
        from app.services import chat_words

        await _channels(test_db)
        chat_word_learner.reset()
        now = int(time.time())
        total = chat_words.NEW_MENTIONS_PER_HOUR + 200
        # Stored chat of the last three weeks: a few names an hour.
        for n in range(total):
            await _msg(test_db, f"kom naar #oud{n:04d}", at=now - 7200 - n * 3600)

        await chat_word_learner.learn_once()

        assert len(await ChatWordsRepository.mention_names()) == total

    @pytest.mark.asyncio
    async def test_a_message_dated_ahead_does_not_stop_learning(self, test_db):
        await _channels(test_db)
        chat_word_learner.reset()
        await chat_word_learner.update_config(enabled=True, mode="review")
        now = int(time.time())
        await _msg(test_db, "aheadword", at=now + 5 * 86400)
        await _msg(test_db, "laterword", at=now - OLD)

        await chat_word_learner.learn_once()

        assert await _pending_words() == {"aheadword", "laterword"}
