"""Which of a contact's two positions counts: the advertised or the hand-set one.

Mirrored in the frontend by ``getEffectiveLocation`` and ``withManualLocation``
(``frontend/src/utils/pathUtils.ts``). ``manual_first`` is the app setting
``manual_location_first``.
"""


def is_placed(lat: float | None, lon: float | None) -> bool:
    """True when a coordinate pair is set. (0, 0) is the "unset GPS" sentinel."""
    return lat is not None and lon is not None and not (lat == 0 and lon == 0)


def shown_latlon(
    lat: float | None,
    lon: float | None,
    manual_lat: float | None,
    manual_lon: float | None,
    manual_first: bool,
) -> tuple[float | None, float | None]:
    """The advertised pair as stored, or the hand-set one when that goes first."""
    if manual_first and is_placed(manual_lat, manual_lon):
        return manual_lat, manual_lon
    return lat, lon


def effective_latlon(
    lat: float | None,
    lon: float | None,
    manual_lat: float | None,
    manual_lon: float | None,
    manual_first: bool,
) -> tuple[float, float] | None:
    """The pair that goes first, the other one when it is not set, else None."""
    first = shown_latlon(lat, lon, manual_lat, manual_lon, manual_first)
    for a, b in (first, (manual_lat, manual_lon)):
        if a is not None and b is not None and is_placed(a, b):
            return a, b
    return None
