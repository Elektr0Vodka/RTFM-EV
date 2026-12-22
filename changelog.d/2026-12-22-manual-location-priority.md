## Update 2026-12-22 (hand-set location can go first)

Branch: `feat/manual-location-priority`

### Map and contacts

- New switch in Settings > Map and location > Hand-set locations: use a contact's
  hand-set location instead of the advertised one. It applies to the map,
  distances, links, reach, Mesh Health, My Node, dashboards and TAK Stream.
- Off (the default) nothing changes: the hand-set location is only used while
  the node advertises none. The advertised location is always kept, so switching
  back restores it at once.
- Your radio, companion apps, wardrive and MCP keep using the advertised location.

### Database

- Migration 193 adds `app_settings.manual_location_first`.
