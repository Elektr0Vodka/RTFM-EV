## Update 2026-12-12 (Network scan errors in your language, migration downtime notes)

Branch `fix/leftovers-scan-errors-migration`.

### Network scan
- The refusals of **Network scan** (a scan already running, an empty or invalid address, a public address, IPv6, a network that is too large, no check chosen) are now shown in English, Dutch or German. The server sends a stable `code` and `params` next to the English `detail`, which is unchanged; an unknown code or an older server still shows the English text.

### Upgrades
- Heads up for this release: migration 191 (faster link history, with RSSI and SNR) rebuilds an index on the link history table. On a 1 GB database on a desktop PC it took about 4 minutes 14 seconds. During a migration the app does not answer at all (the browser cannot connect), because the server opens its port only after the database is ready. Do not restart the container while it runs; follow it with `docker compose logs -f` (`Applying migration 191` until `Applied N migration(s)`). On a Raspberry Pi expect longer (not measured).
- `docs/backup-and-upgrade.md` has a new section, "An update with a database migration": what to expect, how to follow it in the log, and the migrations after 180 that scale with table size (191 on `link_edge_events`, 181 on `raw_packets`).
