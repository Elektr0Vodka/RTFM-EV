# Backup, restore, data retention and upgrades

Everything RTFM-EV stores (contacts, channels, messages, packets, telemetry, settings) is in one SQLite database, `data/meshcore.db` by default (`MESHCORE_DATABASE_PATH`). Browser-only preferences such as the theme stay in each browser. One thing is outside the database: files attached to events of the [Event log](features/event-log.md#attachments), in the folder `data/meshcore.db.attachments` (the name of the database file with `.attachments` behind it).

All of this is under **Settings > Data and storage**.

## Backup

- **Download backup** streams a snapshot to your browser. It is made with SQLite `VACUUM INTO`, which gives a consistent single-file copy even while the database is in use. (A plain file copy of the open database can catch a half-written change, so the app never uses one.)
- **Room for a download.** The server writes the whole copy before it sends it: in the system temporary folder when it fits there, otherwise in a temporary folder next to the database (`meshcore.db.backup-tmp-*`), which is removed after the download. It needs about the size of the database (and its `-wal` file), and about twice that for **Download for original Remote Terminal**. If neither place has room, nothing is copied and the app says how much is needed and how much is free.
- **Save backups to a server path** writes the same snapshot to a folder on the server, named `meshcore-backup-YYYYMMDD-HHMMSS.db`. The folder must exist and be writable; a network share works when the operating system has mounted it. A backup that fails or is cancelled removes its unfinished file; only a server process that is killed mid-copy can leave one, which you delete by hand.
- **Back up automatically** (shown once the server path is on) writes `meshcore-auto-YYYYMMDD-HHMMSS.db` every N hours (default 24) and keeps the newest N automatic snapshots (default 7). Only `meshcore-auto-*` files are ever deleted. The newest automatic file counts as the last run, so a restart does not trigger an extra snapshot.
- **Download for original Remote Terminal** makes a database for going back to the upstream [Remote Terminal for MeshCore](https://github.com/jkingsman/Remote-Terminal-for-MeshCore), release 3.17.1 (`remoteterm-upstream-3.17.1-YYYYMMDD-HHMMSS.db`, schema version 63). Only the tables and columns that release has are copied; RTFM-EV-only data is left out. Every message row is kept, so messages hidden here (malformed, Spam Guard, duplicates) show there as normal messages. To use it, stop the original app, put the file at its database path (`data/meshcore.db` by default) and start it.

**Files of the Event log are not in a backup.** Copy the folder `meshcore.db.attachments` next to the database yourself, and put it back next to the database after a restore on another machine. Without it the events are complete and their files show as missing.

**Other programs on the database in use.** You can read `meshcore.db` with a SQLite program while the server runs. Use one that opens the file through SQLite on the same machine (inside the container for Docker), and do not write with it. For a copy, use a backup from above: `meshcore.db` alone misses the newest changes, which are still in `meshcore.db-wal`. Versions from before 24 December 2026 had a fault on Linux and macOS: from the first start on a new database until the next restart, another program that opened and closed the database could make the server lose what it stored afterwards. On such a version, restart the server once after its first start.

A backup holds your channel keys and integration credentials. With the fleet key vault on, it also holds the vault's encrypted secrets. Keep backups as safe as the server itself.

API: `GET /api/backup/download`, `GET /api/backup/download/upstream`, `GET /api/backup/download/check`, `POST /api/backup/save`, `GET /api/backup/files`.

## Restore

Pick **Restore from file...** to upload a backup, or press **Restore** next to a file under **Backups on the server**. The server checks the file (a SQLite database with the expected tables, passing `PRAGMA quick_check`, and not from a newer schema than the running build) and stages it as `meshcore.db.restore-pending`. Nothing changes until the server restarts; until then **Cancel restore** discards it.

At the next start, before the database opens, the server:

1. saves the current database as `meshcore-pre-restore-YYYYMMDD-HHMMSS.db` next to `meshcore.db`;
2. removes the old `meshcore.db-wal` and `meshcore.db-shm`;
3. moves the staged file into place. The normal startup migrations then upgrade an older backup to the current schema.

Settings then shows what was restored and where the previous database went. If the staged file fails its checks at that point, the current database is kept, the file is moved aside as `meshcore.db.restore-failed`, and the error is shown. To undo a restore, restore the `meshcore-pre-restore-*` file the same way.

**Without the app:** stop the server, replace `data/meshcore.db` with the backup, delete `data/meshcore.db-wal` and `data/meshcore.db-shm` if present, and start the server.

API: `GET|DELETE /api/backup/restore`, `POST /api/backup/restore/upload`, `POST /api/backup/restore/server`.

With [several radios](multiple-radios.md), every radio has its own database and backup settings. Give each radio its own backup folder: automatic backups use the same file names, and in a shared folder each radio's rotation would delete the other's files.

## Data retention

Raw packets and messages are kept forever by default, so the database keeps growing. **Data retention** sets how long each kind of history is kept. Every value is a number of days; `0` keeps it forever.

| Data | Default | Notes |
|---|---|---|
| Raw packets | 0 (forever) | Also limits how far back Packets > History reaches |
| Messages | 0 (forever) | Pruning a message also deletes its raw packet, so it cannot be decrypted again. Bookmarked messages are never pruned. |
| Advert events (Mesh Health) | 30 | Limits the Mesh Health time windows |
| Repeater and contact telemetry | 30 days, 1000 rows per node | Also covers stored SNMP polls. The row cap keeps the newest rows (`0` = no cap) and does not apply to SNMP polls. |
| Link signal history | 30 | |
| Link traffic history (map) | 365 | |
| Relay receptions (Mesh Health) | 2 | |
| Relay history, hourly (Mesh Health) | 365 | |
| Device history (pane snapshots, positions) | 0 (forever) | |
| Noise floor (My Node) | 0 (forever) | About one sample per minute |
| Battery (My Node) | 0 (forever) | About one sample per minute |
| Airtime and receive filter counters | 0 (forever) | |
| Wardrive receptions and tracks | 0 (forever) | Only with the wardrive plugin on |
| Advert paths | 10 per contact | Most recent unique paths; at least 1 |

How it runs:

- One prune job applies all of these. It runs about a minute after the server starts and then every **Prune every** hours (default 24, range 1 to 168).
- **Prune now** runs it at once. Each row shows its row count and the age of its oldest entry.
- Lowering a value deletes the older data on the next run. Raising it does not bring deleted data back. Limits are applied per run, so a table can briefly hold up to one interval beyond its limit.
- Setting a message limit above 0, or lowering it, asks for confirmation and shows how many messages the next run will delete.
- **Keep everything (analyzer)** sets every day limit to 0; the advert path count and the prune interval stay as they are. **Restore defaults** puts the table above back, which deletes older rows on the next run.
- After a run that deleted rows, the server gives the freed space back to the operating system.
- The Mesh Health **Packet types** counts are kept a fixed 31 days, whatever the raw packet setting.
- **Remove unused contacts that were not heard for 30 days** (Settings > Data and storage > **New contacts**, off by default) is a step of the same run. A contact only goes when it was not heard for 30 days and nothing shows it was used: it is no favourite, has no message in either direction, no nickname, notes, owner, hand-set location or battery, power or vessel details, no routing override or kept route, no scope override, is not on the radio or pinned, has no permissions, has no fetched telemetry, device settings or delivery history, and is not named in a bot list, node watch, fleet register, sensor subscription, SNMP setting, saved radio settings, the outbox, a dashboard, a watched route, an integration scope or another setting. What was observed about the node (adverts, paths, positions, links) goes with it, so a later advert adds it as a new contact. Messages are never removed.
- The Spam Guard evidence log has its own limit, **Keep evidence for** on the Spam Guard page (1 to 30 days, default 7), and is pruned in the same run.

The manual **Storage cleanup** tools are in the same section. API: `GET /api/retention/stats`, `POST /api/retention/prune`.

## Upgrades

Database migrations run by themselves when the server starts. There is no step that takes a database back to an older version, so make a backup before you upgrade if you want a way back. A restore refuses a backup from a newer schema than the running build.

**Host repeater settings when you go back.** Settings saved on a newer version can hold options an older one does not know. The older version then ignores all of them and runs with the defaults, so the host repeater is off and has no filter, regions or rules. This applies when you go back to a version from before 24 December 2026 after saving the host repeater settings on a newer one. The saved settings stay in the database and are used again after you upgrade, unless you save the host repeater settings on the older version. The log says `Stored host repeater settings are invalid; using defaults`.

- **Source install:** see [Upgrade](install/source.md#upgrade). Pull, `uv sync`, rebuild the web interface, restart.
- **Docker:** `sudo docker compose pull` then `sudo docker compose up -d`. See [Docker](install/docker.md#start-update-stop).
- **Home Assistant add-on:** update it from Home Assistant like any add-on.

The app checks GitHub for a newer build and shows a dot on the Settings button when there is one (switch this off with `MESHCORE_UPDATE_CHECK_ENABLED=false`). An installed app (PWA) that stayed open while the server was updated offers a reload.

### An update with a database migration

A migration changes the database file when the new version starts. Most take a fraction of a second. A few have to read or rebuild a whole table, and then the start takes minutes.

- **The browser shows an update page.** While migrations run, the server answers with a page that says the database is being updated and which step is running (for example "Step 2 of 3"). It opens the app by itself when the update is done. An app that was already open shows the same message under the top bar. The app itself cannot be used until then.
- **`GET /api/health` answers 200 with `"status": "migrating"`** and a `migration` object (`current_version`, `target_version`, `running`, `step`, `total`). It is 200 on purpose: the server is alive, and a health check that restarts on an error would throw the running step away. Every other API route and the WebSocket answer 503 with `Retry-After` and `"code": "database_migrating"`. If you need to know when the app can be used, wait until `status` is no longer `migrating`.
- **If a migration fails**, the server logs the error (`Database update or startup failed. Exiting.`) and stops with exit code 3. The update page then says that the server does not answer. With `restart: unless-stopped` Docker starts it again and it tries the same migration again, so the error repeats in the log. Report it with the log, or go back to your backup with the previous version.
- **See the progress in the log.** `sudo docker compose logs -f` (or `docker logs -f <container name>`) shows `Applying migration <number>: <name>` when a migration starts and `Applied <N> migration(s), schema now at version <number>` when all are done. A migration that is still working prints nothing between those two lines. On a source install the same lines are in the terminal or service log.
- **Do not restart or stop the container while a migration runs.** The unfinished step is discarded and the migration starts again from the beginning at the next start, so a restart only adds the time already spent. Wait for the `Applied` line, or for the page to open the app.
- **Make a backup first** if you want a way back (see above): there is no step to older versions.

The migrations after number 180 that scale with the size of a table:

| Migration | What it does | Table | Expect |
|---|---|---|---|
| 191 | Replaces the index on the link history with one that also holds RSSI and SNR (the old index is dropped, the new one built) | `link_edge_events` | About 4 minutes 14 seconds on a 1 GB database on a desktop PC (measured by the owner on their instance). Longer on a Raspberry Pi or an SD card: not measured |
| 181 | Fills the Mesh Health "Packet types" rollup from the last 31 days of stored packets, once (only when upgrading from a version before 181) | `raw_packets` | Grows with the number of packets in the last 31 days. Not measured |

All other migrations from 182 to 190 add a column or a small table, or change one settings row, and finish at once whatever the size of the database.

## Moving to another machine

Stop the server, copy the database (or download a backup), install RTFM-EV on the new machine, put the file at its database path, and start it. The radio's private key is not in the database unless you stored it in the fleet key vault; it stays on the radio.
