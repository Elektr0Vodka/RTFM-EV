## Update 2026-12-27 (newer filter rules on the MQTT filter topic)

Branch: `feat/mqtt-filter-counters`. No migration.

### Community MQTT

- The `filter` topic of the host repeater now has the sections `loop`, `whitelist` (with `limit`), `unscoped` and `path_first`, and `advert.time`, with the names the DMC observer firmware uses. They hold settings and counts only.
- Nothing else changes: same switch (off by default), same interval, same topic, and the existing fields are as they were.

### Development

- `.gitignore` covers `node_modules/` anywhere in the repository, not only under `frontend/`.
