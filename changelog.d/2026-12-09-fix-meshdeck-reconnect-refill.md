## Update 2026-12-09 (MeshDeck: refill after reconnect)

Branch `fix/meshdeck-reconnect-refill`. No migration, no new dependency.

### MeshDeck
- Columns fetch their newest page again after the WebSocket reconnects and
  merge it in, so messages sent while it was down show up. Older pages stay
  loaded; a column scrolled away from its live edge holds the new ones behind
  the **N new** pill. Uses the `reconnected` live message event added for the
  dashboard Channel feed card.

### Docs
- Manual (EN/NL/DE), MeshDeck: columns refill after a reconnect.
