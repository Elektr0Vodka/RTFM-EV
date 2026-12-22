"""The filter templates that ship with the app against the host repeater's settings model.

The browser turns a template into settings (``frontend/src/filterTemplates``); here the
server side: what the files hold has to be accepted, and the sender rules have to catch
the persona names and nobody named just Robin or Adriaan.
"""

import json
from pathlib import Path

import pytest

from app.name_filter import clean_patterns, name_matches
from app.services.host_repeater_patterns import match_name
from app.services.host_repeater_settings import PAYLOAD_TYPE_NAMES, HostRepeaterSettings

FOLDER = Path(__file__).parents[1] / "frontend" / "src" / "filterTemplates"
FILES = sorted(FOLDER.glob("*.json"))
PERSONAS = ("DeBaron12", "VluggeJapie", "ClownBassie7", "Robin12", "Adriaan3", "B2-1")
OTHERS = ("Robin", "Adriaan", "Robin PA1", "B2-", "MyRobin12")


def _settings(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))["settings"]


def test_all_templates_are_found():
    assert len(FILES) == 7


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_template_fits_the_settings_model(path: Path):
    template = _settings(path)
    limits = HostRepeaterSettings().model_dump()["filter_types"]
    for code, own in enumerate(template["perType"]):
        for key, field in (
            ("hops", "hops_max"),
            ("rateLimit", "rate_limit"),
            ("rateSecs", "rate_secs"),
            ("soft", "soft"),
        ):
            if own and key in own:
                limits[PAYLOAD_TYPE_NAMES[code]][field] = own[key]
    settings = HostRepeaterSettings.model_validate(
        {
            "filter_enabled": template["enabled"],
            "filter_malformed": template.get("malformed", False),
            "filter_min_hash_bytes": template.get("minHashBytes", 1),
            "filter_types": limits,
            "filter_sender_rules": template.get("senders", []),
        }
    )
    # The default of 8 hops would stop a large part of the ordinary Dutch floods.
    assert all(t.hops_max > 8 for t in settings.filter_types.values())


def test_persona_rules_and_name_patterns():
    rules = [r["pattern"] for r in _settings(FOLDER / "spam-persona-names.json")["senders"]]
    # What the browser offers for "Hide by name pattern".
    patterns = clean_patterns(r.removesuffix("*") + ".*" for r in rules)
    for name in PERSONAS:
        assert any(match_name(r, name.encode()) for r in rules), name
        assert name_matches(name, patterns), name
    for name in OTHERS:
        assert not any(match_name(r, name.encode()) for r in rules), name
        assert not name_matches(name, patterns), name
