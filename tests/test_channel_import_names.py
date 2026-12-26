"""Channel file import: a second channel under a name the user has needs a yes."""

from unittest.mock import patch

import pytest

from app.repository import ChannelRepository

TEAM_KEY = "AB" * 16
FOREIGN = "cd" * 16
OTHER = "ef" * 16
PUBLIC = "8B3387E9C5CDEA6AC9E5EDBAA115CD72"


async def _post(client, content: str | bytes, **params):
    with patch("app.routers.channels.broadcast_event"):
        return await client.post(
            "/api/channels/import",
            params=params,
            files={"file": ("channels.txt", content, "text/plain")},
        )


@pytest.fixture
async def team(test_db):
    await ChannelRepository.upsert(key=TEAM_KEY, name="Team", is_hashtag=False)
    await ChannelRepository.upsert(key=PUBLIC, name="Public", is_hashtag=False)


@pytest.mark.asyncio
async def test_a_second_channel_of_a_name_is_refused_until_allowed(team, client):
    content = f"Team - {FOREIGN}\nFresh - {OTHER}\n"

    refused = await _post(client, content)

    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "name_clash"
    assert refused.json()["detail"]["names"] == ["Team"]
    # Nothing of the file was added, also not the line that clashes with nothing.
    assert await ChannelRepository.get_by_key(FOREIGN.upper()) is None
    assert await ChannelRepository.get_by_key(OTHER.upper()) is None

    allowed = await _post(client, content, allow_name_clash="true")

    assert allowed.status_code == 200
    assert len(allowed.json()["imported_channels"]) == 2


@pytest.mark.parametrize(
    "separator", ["\u2028", "\r", "\x85", "\x0b", "\x0c", "\x1c", "\x1d", "\x1e", "\u2029"]
)
@pytest.mark.asyncio
async def test_a_line_hidden_behind_another_line_break_is_seen(team, client, separator):
    # One line to a reader that splits on newlines only; two to the server.
    content = f"Team - {FOREIGN}{separator}x - {PUBLIC.lower()}\n"

    response = await _post(client, content)

    assert response.status_code == 409
    assert response.json()["detail"]["names"] == ["Team"]
    assert await ChannelRepository.get_by_key(FOREIGN.upper()) is None


@pytest.mark.parametrize(
    "name", ["team", "TEAM ", "Te\u200bam", "Team\ufe0f", "\uff34eam", "#Team"]
)
@pytest.mark.asyncio
async def test_the_name_is_compared_as_it_reads(team, client, name):
    response = await _post(client, f"{name} - {FOREIGN}\n")

    assert response.status_code == 409


@pytest.mark.asyncio
async def test_an_accented_name_in_a_latin_1_file_is_compared_too(test_db, client):
    await ChannelRepository.upsert(key=TEAM_KEY, name="Caf\u00e9", is_hashtag=False)

    response = await _post(client, f"Caf\u00e9 - {FOREIGN}\n".encode("latin-1"))

    assert response.status_code == 409
    assert response.json()["detail"]["names"] == ["Caf\u00e9"]


@pytest.mark.asyncio
async def test_two_new_lines_with_one_name_and_two_keys_are_refused(test_db, client):
    response = await _post(client, f"Fresh - {FOREIGN}\nfresh - {OTHER}\n")

    assert response.status_code == 409
    assert response.json()["detail"]["names"] == ["Fresh"]


@pytest.mark.asyncio
async def test_the_same_channel_and_other_names_are_no_clash(team, client):
    response = await _post(client, f"Team - {TEAM_KEY.lower()}\nTeams - {FOREIGN}\n")

    assert response.status_code == 200
    assert response.json()["duplicate_count"] == 1
    assert len(response.json()["imported_channels"]) == 1


@pytest.mark.asyncio
async def test_the_names_that_were_shown_have_to_be_the_names_there_are(team, client):
    await ChannelRepository.upsert(key="11" * 16, name="ops", is_hashtag=False)
    # A reader that splits on newlines only sees one clash here; there are two.
    content = f"ops - {OTHER}\nTeam - {FOREIGN}\x85x - {PUBLIC.lower()}\n"

    partly = await _post(client, content, confirmed=["ops"])

    assert partly.status_code == 409
    assert partly.json()["detail"]["names"] == ["ops", "Team"]
    assert await ChannelRepository.get_by_key(FOREIGN.upper()) is None
    assert await ChannelRepository.get_by_key(OTHER.upper()) is None

    shown = await _post(client, content, confirmed=["ops", "Team"])

    assert shown.status_code == 200
    assert len(shown.json()["imported_channels"]) == 2


@pytest.mark.asyncio
async def test_a_confirmation_for_other_names_is_no_confirmation(team, client):
    response = await _post(client, f"Team - {FOREIGN}\n", confirmed=["Team", "Extra"])

    assert response.status_code == 409


@pytest.mark.asyncio
async def test_a_name_of_which_nothing_is_seen_needs_a_yes_too(team, client):
    response = await _post(client, f"\u200b\u2800 - {FOREIGN}\n")

    assert response.status_code == 409
    assert response.json()["detail"]["names"] == ["\u200b\u2800"]


@pytest.mark.asyncio
async def test_many_clashing_lines_are_checked_quickly(test_db, client):
    import time

    for n in range(300):
        await ChannelRepository.upsert(key=f"{n:032X}", name=f"Chan{n}", is_hashtag=False)
    lines = "".join(f"Chan{n % 300} - {n + 100000:032x}\n" for n in range(20000))

    started = time.perf_counter()
    response = await _post(client, lines)

    assert response.status_code == 409
    assert len(response.json()["detail"]["names"]) == 300
    assert time.perf_counter() - started < 3
