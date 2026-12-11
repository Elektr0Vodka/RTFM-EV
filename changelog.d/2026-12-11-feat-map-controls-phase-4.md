## Update 2026-12-11 (Map controls phase 4: one store for map settings, node popup actions, playback store, feat/map-controls-phase-4)

No migration of the database. No new dependency.

### Node Map

- **Map settings in one place.** Every per-browser map setting (filters,
  layers, styles, screensaver, base map, legend, folded rows, last position)
  is now kept in one browser entry, `remoteterm-map-prefs`, instead of 55
  separate keys in three formats. The first time the map opens, settings saved
  by an older version are taken over, so nothing is lost; the old entries are
  left in place.
- **Node popup actions.** Message (or Open room), Details and Message owner are
  buttons; Line of sight from here, Orbit, Flyover and Triangulate are under a
  **More** menu.
- **Smoother packet replay.** The replay clock no longer re-renders the whole
  map view several times a second; only the playback bar updates.
