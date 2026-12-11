## Update 2026-12-11 (Map node import no longer shows an analyzer address, fix/external-map-default-source)

Migration `_190` (`app_settings.analyzer_url`). No new dependency.

### Map and location

- **The node import has no analyzer address by default.** Since 2026-10-19 the
  nodes already came from map.meshcore.io, but Settings still showed
  `https://meshcore-analyzer.eu/api/nodes` in a URL field next to it, because
  the same field also named the analyzer for route checks and packet lookups.
- **Node source** now reads **MeshCore map (default)** or **Analyzer (custom
  URL)**. The URL field only shows for the second one and is empty until you
  fill it in. The MeshCore map choice says how large the list is.
- **Reset to default** goes back to the MeshCore map.
- The status line says where the cached nodes came from. Nodes cached from an
  analyzer stay until you press **Sync now**.

### Data and storage

- **Analyzer for route checks and packet lookups** is now its own setting under
  External analyzers (default `https://meshcore-analyzer.eu`).

### Upgrading

- Never changed the URL: the node import URL is emptied, route checks and packet
  lookups keep asking meshcore-analyzer.eu.
- Set your own URL: it is kept, and its host is copied to the new analyzer
  setting. Nothing you reach changes.
- API: `external_map_sync_url` no longer picks the analyzer host; use
  `analyzer_url`. `GET /api/external-map/status` has a new `source_url`.
