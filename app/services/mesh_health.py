"""Advert-frequency health of the mesh, from stored advert events."""

from pydantic import BaseModel

from app.contact_location import shown_latlon
from app.repository import AdvertEventRepository, AppSettingsRepository, ContactRepository

# Flood-advert-count thresholds for mesh-health alerts (flood adverts per window).
# Only flood-routed adverts count toward the warning level: direct adverts happen
# far more often by default and do not carry the same mesh cost as a flooded one.
MESH_HEALTH_HIGH_THRESHOLD = 8
MESH_HEALTH_MEDIUM_THRESHOLD = 2


class MeshHealthContact(BaseModel):
    public_key: str
    name: str | None
    advert_count: int
    direct_count: int = 0
    flood_count: int = 0
    first_seen: int | None
    last_seen: int | None
    lat: float | None
    lon: float | None
    min_path_len: int | None
    hash_mode: int | None = None


class MeshHealthAlert(BaseModel):
    level: str  # "HIGH" | "MEDIUM"
    public_key: str
    name: str | None
    advert_count: int  # flood-routed adverts that triggered the warning
    adverts_per_hour: float  # flood adverts per hour


class MeshHealthResponse(BaseModel):
    start_ts: int
    end_ts: int
    window_hours: float
    total_contacts: int
    high_alert_count: int
    medium_alert_count: int
    high_advert_threshold: int
    medium_advert_threshold: int
    alerts: list[MeshHealthAlert]
    contacts: list[MeshHealthContact]


async def build_mesh_health(start_ts: int, end_ts: int) -> MeshHealthResponse:
    """Advert counts and warnings per contact heard in the window (``GET /packets/mesh-health``)."""
    window_hours = (end_ts - start_ts) / 3600.0

    event_rows = await AdvertEventRepository.mesh_health_rows(start_ts, end_ts)

    contacts: list[MeshHealthContact] = []
    alerts: list[MeshHealthAlert] = []
    high_count = 0
    medium_count = 0

    manual_first = (await AppSettingsRepository.get()).manual_location_first
    for row in event_rows:
        pk = row["public_key"]
        contact = await ContactRepository.get_by_key(pk)
        direct = row["direct_count"]
        flood = row["flood_count"]
        advert_count = direct + flood
        first_seen = row["first_seen"]
        if first_seen is not None and first_seen < start_ts:
            first_seen = start_ts
        # advert_events.hop_width is the byte count per hop (1/2/3); the frontend
        # hash_mode is 0-based (0=1-byte, 1=2-byte, 2=3-byte). Direct-only
        # contacts carry no path, so hop_width is None -> hash_mode stays unknown.
        hop_width = row["hop_width"]
        hash_mode = (hop_width - 1) if hop_width is not None else None
        lat, lon = (
            shown_latlon(
                contact.lat, contact.lon, contact.manual_lat, contact.manual_lon, manual_first
            )
            if contact
            else (None, None)
        )
        contacts.append(
            MeshHealthContact(
                public_key=pk,
                name=contact.name if contact else None,
                advert_count=advert_count,
                direct_count=direct,
                flood_count=flood,
                first_seen=first_seen,
                last_seen=(contact.last_seen if contact else None) or row["last_event"],
                lat=lat,
                lon=lon,
                min_path_len=row["min_path_len"],
                hash_mode=hash_mode,
            )
        )

        # Warnings key off flood-routed adverts only; direct adverts do not count.
        flood_per_hour = flood / max(window_hours, 0.01)
        if flood > MESH_HEALTH_HIGH_THRESHOLD:
            level = "HIGH"
            high_count += 1
        elif flood > MESH_HEALTH_MEDIUM_THRESHOLD:
            level = "MEDIUM"
            medium_count += 1
        else:
            continue

        alerts.append(
            MeshHealthAlert(
                level=level,
                public_key=pk,
                name=contact.name if contact else None,
                advert_count=flood,
                adverts_per_hour=round(flood_per_hour, 2),
            )
        )

    contacts.sort(key=lambda c: c.advert_count, reverse=True)

    return MeshHealthResponse(
        start_ts=start_ts,
        end_ts=end_ts,
        window_hours=round(window_hours, 2),
        total_contacts=len(contacts),
        high_alert_count=high_count,
        medium_alert_count=medium_count,
        high_advert_threshold=MESH_HEALTH_HIGH_THRESHOLD,
        medium_advert_threshold=MESH_HEALTH_MEDIUM_THRESHOLD,
        alerts=alerts,
        contacts=contacts,
    )
