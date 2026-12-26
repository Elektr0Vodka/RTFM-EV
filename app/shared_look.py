"""The shared look settings inside the HTML pages.

``index.html`` and ``wardrive.html`` carry an empty placeholder:

    <meta name="rtfm-shared-settings" content="" />

It is filled with ``app_settings.interface_settings`` as the page is served, so
the browser knows the shared theme before it paints anything and needs no
request for it. The wardrive page has no other way to learn it: it runs without
the main login. An empty ``content`` means "not known" (no database yet), and the
page then uses the copy the browser kept.

When the shared theme is one somebody made, the theme itself comes along as
``made_theme`` (``{"id": "made:...", "theme": {...}}``): its id says nothing to a
browser that never saw it.
"""

import html
import json
import logging
import re
from typing import Any

from app.models import MADE_THEME_PREFIX
from app.repository.made_themes import MadeThemeRepository
from app.repository.settings import AppSettingsRepository

logger = logging.getLogger(__name__)

# What the wardrive page draws with; the rest is not its business.
WARDRIVE_FIELDS = {"theme", "crt", "map_tint"}

_META_RE = re.compile(r'(<meta name="rtfm-shared-settings" content=")[^"]*(")')


async def _made_theme(choice: str | None, anonymous: bool) -> dict[str, Any] | None:
    """The made theme ``choice`` names, or None for a built-in one.

    ``anonymous`` leaves out who made it and what it is called: the wardrive page
    is served without a login.
    """
    if not choice or not choice.startswith(MADE_THEME_PREFIX):
        return None
    made = await MadeThemeRepository.get(choice.removeprefix(MADE_THEME_PREFIX))
    if made is None or made.theme is None:
        return None
    theme = made.theme
    if anonymous:
        theme = {k: v for k, v in theme.items() if k not in ("author", "description")}
        theme["name"] = "Theme"
    return {"id": choice, "theme": theme}


async def shared_look_json(fields: set[str] | None = None) -> str:
    """The shared look settings as compact JSON, or "" when they cannot be read."""
    try:
        settings = await AppSettingsRepository.get()
        look: dict[str, Any] = settings.interface_settings.model_dump(include=fields)
        made = await _made_theme(look.get("theme"), anonymous=fields is not None)
    except Exception:
        logger.debug("Shared look lookup failed; the page uses the browser's copy", exc_info=True)
        return ""
    if made:
        look["made_theme"] = made
    return json.dumps(look, separators=(",", ":"))


def read_shared_look(page: str) -> str:
    """What ``page`` carries in its placeholder, or "" for none."""
    match = _META_RE.search(page)
    return html.unescape(match.group(0)[len(match.group(1)) : -1]) if match else ""


def insert_shared_look(page: str, look: str) -> str:
    """``page`` with its placeholder filled; unchanged when it has none."""
    escaped = html.escape(look, quote=True)
    return _META_RE.sub(lambda m: f"{m.group(1)}{escaped}{m.group(2)}", page, count=1)
