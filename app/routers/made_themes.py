"""Themes made in the theme editor or imported, stored per install.

A theme is a small file of typed values; ``app/theme_documents.py`` rebuilds it
before it is stored, so nothing else can be in here. Local only: nothing is sent
over RF, and no field can hold an address.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.models import MADE_THEME_PREFIX, InterfaceSettings, MadeTheme
from app.repository import AppSettingsRepository
from app.repository.made_themes import REVISION_MAX, MadeThemeRepository
from app.routers.settings import broadcast_shared_settings
from app.theme_documents import THEME_BYTES_MAX, ThemeError, parse_theme
from app.websocket import broadcast_event

MADE_THEME_MAX = 40

router = APIRouter(prefix="/themes/made", tags=["themes"])

_BODY = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": {"type": "object"}}},
        "description": f"The theme file, at most {THEME_BYTES_MAX} bytes",
    }
}


async def _theme_in_body(request: Request) -> dict[str, Any]:
    """The checked theme file in the body. Reading stops at the size limit.

    JSON only: a page of another site can send any other kind without asking first.
    """
    kind = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if kind != "application/json":
        raise HTTPException(status_code=415, detail="The theme file is sent as application/json")
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > THEME_BYTES_MAX:
            raise HTTPException(status_code=413, detail="The theme file is too large")
    try:
        return parse_theme(bytes(raw))
    except ThemeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


ThemeBody = Annotated[dict[str, Any], Depends(_theme_in_body)]
Revision = Annotated[int, Query(ge=1, le=REVISION_MAX)]


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Theme not found")


def _changed() -> None:
    """Tell open browsers to read the themes again."""
    broadcast_event("made_themes", {})


def _theme_after(theme: dict[str, Any] | None) -> str | None:
    """The shared theme when this one is deleted: the built-in one it builds on.

    One with a light and a dark version followed the system, so what comes after
    it does so too; there is no built-in pair for every two bases.
    """
    bases = {version["base"] for version in (theme or {}).get("variants", {}).values()}
    if len(bases) > 1:
        return "mceu-follow-os" if all(b.startswith("mceu-") for b in bases) else "follow-os"
    return next(iter(bases), None)


@router.get("", response_model=list[MadeTheme])
async def list_made_themes() -> list[MadeTheme]:
    """Every made theme, oldest first. One that does not read as a theme has ``theme`` null."""
    return await MadeThemeRepository.list()


@router.post("", response_model=MadeTheme, openapi_extra=_BODY)
async def create_made_theme(theme: ThemeBody) -> MadeTheme:
    """Store a theme file.

    409 at the limit, 413 too large, 415 not sent as JSON, 422 not a usable theme.
    """
    made = await MadeThemeRepository.create(theme, MADE_THEME_MAX)
    if made is None:
        raise HTTPException(status_code=409, detail=f"At most {MADE_THEME_MAX} themes")
    _changed()
    return made


@router.put("/{theme_id}", response_model=MadeTheme, openapi_extra=_BODY)
async def update_made_theme(theme_id: str, theme: ThemeBody, revision: Revision) -> MadeTheme:
    """Replace a theme. ``revision`` is the one that was changed; 409 when it is not the last."""
    made = await MadeThemeRepository.update(theme_id, theme, revision)
    if made is None:
        if await MadeThemeRepository.get(theme_id) is None:
            raise _not_found()
        raise HTTPException(status_code=409, detail="The theme was changed somewhere else")
    _changed()
    return made


@router.delete("/{theme_id}")
async def delete_made_theme(theme_id: str) -> dict[str, bool]:
    """Delete a theme. Where it is the shared theme, the one it builds on takes over."""
    made = await MadeThemeRepository.get(theme_id)
    if not await MadeThemeRepository.delete(theme_id):
        raise _not_found()
    settings = await AppSettingsRepository.get()
    if settings.interface_settings.theme == f"{MADE_THEME_PREFIX}{theme_id}":
        broadcast_shared_settings(
            await AppSettingsRepository.update(
                interface_settings=InterfaceSettings(theme=_theme_after(made and made.theme))
            )
        )
    _changed()
    return {"deleted": True}
