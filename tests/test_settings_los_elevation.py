"""app_settings round-trips the Line of sight elevation source (migration _186)."""

import pytest
from fastapi import HTTPException

from app.repository import AppSettingsRepository
from app.routers.settings import AppSettingsUpdate, update_settings


@pytest.mark.asyncio
async def test_los_elevation_defaults(test_db):
    s = await AppSettingsRepository.get()
    assert s.los_elevation_source == "global"
    assert s.los_custom_tiles_url == ""
    assert s.los_custom_tiles_encoding == "terrarium"
    assert s.los_custom_tiles_max_zoom == 14


@pytest.mark.asyncio
async def test_router_persists_source_and_custom_tiles(test_db):
    result = await update_settings(
        AppSettingsUpdate(
            los_elevation_source="custom",
            los_custom_tiles_url="  https://tiles.example.org/dem/{z}/{x}/{y}.png ",
            los_custom_tiles_encoding="mapbox",
            los_custom_tiles_max_zoom=16,
        )
    )
    assert result.los_elevation_source == "custom"
    assert result.los_custom_tiles_url == "https://tiles.example.org/dem/{z}/{x}/{y}.png"
    assert result.los_custom_tiles_encoding == "mapbox"
    assert result.los_custom_tiles_max_zoom == 16
    again = await AppSettingsRepository.get()
    assert again.los_elevation_source == "custom"


@pytest.mark.asyncio
async def test_router_accepts_every_built_in_source(test_db):
    for source in ("ahn_dtm", "ahn_dsm", "ahn_dtm_3dbag", "global"):
        result = await update_settings(AppSettingsUpdate(los_elevation_source=source))
        assert result.los_elevation_source == source


@pytest.mark.asyncio
async def test_router_clears_custom_url_with_empty_string(test_db):
    await update_settings(
        AppSettingsUpdate(los_custom_tiles_url="https://t.example.org/{z}/{x}/{y}.png")
    )
    result = await update_settings(AppSettingsUpdate(los_custom_tiles_url=""))
    assert result.los_custom_tiles_url == ""


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)//{z}/{x}/{y}",
        "ftp://tiles.example.org/{z}/{x}/{y}.png",
        "https://tiles.example.org/{z}/{x}.png",
    ],
)
async def test_router_rejects_bad_tile_urls(test_db, url):
    with pytest.raises(HTTPException) as exc:
        await update_settings(AppSettingsUpdate(los_custom_tiles_url=url))
    assert exc.value.status_code == 400
    assert (await AppSettingsRepository.get()).los_custom_tiles_url == ""


@pytest.mark.asyncio
async def test_model_rejects_unknown_values():
    with pytest.raises(ValueError):
        AppSettingsUpdate(los_elevation_source="lidar")
    with pytest.raises(ValueError):
        AppSettingsUpdate(los_custom_tiles_encoding="png")
    with pytest.raises(ValueError):
        AppSettingsUpdate(los_custom_tiles_max_zoom=25)


@pytest.mark.asyncio
async def test_repository_coerces_unknown_stored_values(test_db):
    await AppSettingsRepository.update(
        los_elevation_source="nonsense", los_custom_tiles_encoding="nonsense"
    )
    s = await AppSettingsRepository.get()
    assert s.los_elevation_source == "global"
    assert s.los_custom_tiles_encoding == "terrarium"
