"""Calls to an analyzer or sync source send the project's own User-Agent."""

import httpx
import pytest

from app.models import AnalyzerSite
from app.services import analyzer_packet_lookup, analyzer_resolution
from app.version_info import contact_user_agent


@pytest.fixture
def seen(monkeypatch):
    """Answer every outbound request with 404 and record its User-Agent."""
    agents: list[str] = []
    real_client = httpx.AsyncClient

    def handler(request: httpx.Request) -> httpx.Response:
        agents.append(request.headers["user-agent"])
        return httpx.Response(404)

    def client(*args, **kwargs):
        return real_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", client)
    return agents


def test_the_user_agent_names_the_project_and_its_address():
    value = contact_user_agent()
    assert value.startswith("RTFM-EV/")
    assert value.endswith(" (+https://github.com/Elektr0Vodka/RTFM-EV)")


@pytest.mark.asyncio
async def test_packet_lookup(seen):
    await analyzer_packet_lookup.fetch_packet_observations("https://analyzer.example", "ab" * 8)

    assert seen == [contact_user_agent()]


@pytest.mark.asyncio
async def test_name_resolution(seen):
    site = AnalyzerSite.model_validate(
        {
            "name": "X",
            "node_url_template": "https://analyzer.example/{pubkey}",
            "node_api_url_template": "https://analyzer.example/api/nodes/{pubkey}",
            "resolution_enabled": True,
        }
    )

    await analyzer_resolution._fetch_name_from_site(site, "ab" * 32)

    assert seen == [contact_user_agent()]
