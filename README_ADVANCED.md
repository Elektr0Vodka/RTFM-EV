# Advanced Setup And Troubleshooting

Once the backend is running, FastAPI serves interactive API docs at `/docs` on the same host and port as the web UI. For a default local launch, that is http://localhost:8000/docs.

## Remediation & Advanced Environment Variables

These are intended for diagnosing or working around radios that behave oddly, or enabling advanced functionality.

| Variable | Default | Description |
|----------|---------|-------------|
| `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK` | false | Run aggressive 10-second `get_msg()` fallback polling to check for messages ([docs](#message-poll-fallback)) |
| `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE` | false | Disable channel-slot reuse and force `set_channel(...)` before every channel send ([docs](#force-channel-slot-reconfigure)) |
| `MESHCORE_MULTI_RADIO` | false | Run one worker process per radio behind a gateway, one workspace per radio ([docs](#multiple-radios-experimental)) |
| `MESHCORE_WARDRIVE` | false | Switch on the wardrive plugin: wardrive accounts, the upload API and the owner admin in Settings ([docs](#wardrive-plugin)) |
| `MESHCORE_LOAD_WITH_AUTOEVICT` | false | Enable autoevict mode for contact loading ([docs](#autoevict-mode)) |
| `__CLOWNTOWN_DO_CLOCK_WRAPAROUND` | false | Highly experimental: if the radio clock is ahead of system time, try forcing the clock to `0xFFFFFFFF`, wait for uint32 wraparound, and then retry normal time sync before falling back to reboot ([docs](#clock-wraparound)) |
| `MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT` | false | Enable `GET /api/radio/private-key` to return the in-memory private key as hex for backup or migration. Only enable on a trusted network. Import via `PUT /api/radio/private-key` is always available. ([docs](#private-key-export)) |
| `MESHCORE_COMPANION_BRIDGE_ENABLED` | false | Let a MeshCore companion app connect to RTFM-EV over TCP ([docs](#companion-bridge-meshcore-apps)) |
| `MESHCORE_COMPANION_BRIDGE_HOST` | 127.0.0.1 | Address the companion bridge listens on (`0.0.0.0` for the LAN) |
| `MESHCORE_COMPANION_BRIDGE_PORT` | 5000 | TCP port of the companion bridge |
| `MESHCORE_COMPANION_BRIDGE_ALLOW_SEND` | true | `false`: apps can read but not send or change anything through the bridge |
| `MESHCORE_COMPANION_BRIDGE_MAX_CONTACTS` | 500 | Most contacts handed to an app (favorites first, then the most recently heard) |
| `MESHCORE_TAK_STREAM_ENABLED` | false | Serve a plaintext CoT feed for ATAK / WinTAK ([docs](#tak-stream-atak--wintak)) |
| `MESHCORE_TAK_STREAM_HOST` | 0.0.0.0 | Address the TAK Stream listens on |
| `MESHCORE_TAK_STREAM_PORT` | 8088 | TCP port of the TAK Stream |
| `MESHCORE_METRICS_ENABLED` | false | Serve `GET /api/metrics` in the Prometheus text format: the radio and its queue, stored counts, the newest telemetry of every tracked node (with LPP sensors) and MQTT counters. See "Metrics endpoint" below. |
| `MESHCORE_CATALOG_CHANNELS_BASE_URL` | (built in) | Base URL of the community channel catalog behind Channel Registry > **From catalog**; `channels-by-country.json` is read from it. Default: `https://raw.githubusercontent.com/marcelverdult/meshcore-channels/main`. Set it to use a fork. |
| `MESHCORE_CATALOG_REGIONS_BASE_URL` | (built in) | Base URL of the community region catalog behind Settings > Radio > Known Regions > **From community catalog**; `index.json` is read from it. Default: `https://raw.githubusercontent.com/marcelverdult/meshcore-regions/main`. Set it to use a fork. |
| `MESHCORE_CATALOG_MCCL_URL` | (built in) | URL of the MCCL masterlist JSON (`{"#name": "<hex key>"}`) behind the **MCCL masterlist** source of Channel Registry > **From catalog**. Default: `https://raw.githubusercontent.com/Elektr0Vodka/MCCL/main/list_nl/channel-rainbow.json`. |
| `MESHCORE_ACCESS_LOG` | all | Per-request access log lines (`uvicorn.access`), most of the log volume with a browser open. `all`: every request (unchanged). `quiet`: leave out successful (below 400) GET and HEAD lines, which are mostly polling; other methods and every 4xx/5xx line stay. `off`: no access lines. Other log lines are not affected; `MESHCORE_LOG_LEVEL=WARNING` also hides access lines, but hides the app's INFO lines too. |
| `MESHCORE_SQLITE_CACHE_KB` | 0 (automatic) | SQLite page cache per database connection in KB (the app opens 4). Automatic: 64 MB each on hosts with 3 GB or more (or when memory cannot be read), smaller on small hosts, e.g. 112 MB in total on a 1 GB Raspberry Pi. Inside a container the container's memory limit counts. Set `64000` to keep 64 MB on every connection. The sizes in use are logged at start. |
| `MESHCORE_FLEET_VAULT_ENABLED` | false | Switch on the fleet key vault: private keys and passwords of fleet assets, stored encrypted under a passphrase you set. See "Fleet key vault" below before you enable it. |

By default the app relies on radio events plus MeshCore auto-fetch for incoming messages, and also runs a low-frequency hourly audit poll. That audit checks both:

- whether messages were left on the radio without reaching the app through event subscription
- whether the app's channel-slot expectations still match the radio's actual channel listing

If the audit finds a mismatch, you'll see an error in the application UI and your logs.

### Message Poll Fallback

If you see that warning, or if messages on the radio never show up in the app, try `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK=true` to switch that task into a more aggressive 10-second safety net.

### Force Channel Slot Reconfigure

If room sends appear to be using the wrong channel slot or another client is changing slots underneath this app, try `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE=true` to force the radio to validate the channel slot is valid before sending (will delay sending by ~500ms).

### Clock Wraparound

`__CLOWNTOWN_DO_CLOCK_WRAPAROUND=true` is a last-resort clock remediation for nodes whose RTC is stuck in the future and where rescue-mode time setting or GPS-based time is not available. It intentionally relies on the clock rolling past the 32-bit epoch boundary, which is board-specific behavior and may not be safe or effective on all MeshCore targets. Treat it as highly experimental.

### Private Key Export

`MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT=true` enables `GET /api/radio/private-key`, which returns the in-memory private key as hex for backup or migration. The key is held in memory only (exported from the radio on connect) and is never persisted to disk. Only enable this on a trusted network when you need to retrieve the key.

Import via `PUT /api/radio/private-key` is always available regardless of this setting - it is write-only and does not expose key material.

### Metrics endpoint

`MESHCORE_METRICS_ENABLED=true` serves `GET /api/metrics` for Prometheus (scrape it with `metrics_path: /api/metrics`). Without it the endpoint answers 404. It reads only what the app already has in memory and in its database; nothing goes over the air.

- `rtfm_radio_*`: whether a radio is connected, whether an operation holds the radio and how many wait, and the radio's own battery, noise floor, uptime, last RSSI/SNR, airtime and packet counters.
- `rtfm_contacts{type}`, `rtfm_channels`, `rtfm_messages{type}`, `rtfm_raw_packets`: what is stored.
- `rtfm_node_*{public_key,name}`: the newest telemetry of every tracked node (battery, noise floor, last RSSI/SNR, uptime, queue, packet and airtime counters, receive errors, age of the reading) and `rtfm_node_sensor{...,channel,sensor}` for each LPP sensor.
- `rtfm_mqtt_*{name,type}`: connected, published, failed and reconnects per MQTT integration.

Node names and public keys are labels. Keep the endpoint on a trusted network, or set `MESHCORE_BASIC_AUTH_USERNAME`/`MESHCORE_BASIC_AUTH_PASSWORD`, which also cover it.

### Fleet key vault

`MESHCORE_FLEET_VAULT_ENABLED=true` switches on the key vault of the fleet register (Tools > Fleet). Without it the vault does not exist in the app: its section is hidden and its API answers 403.

What it does: it stores private keys and passwords of your fleet assets in the database, encrypted. The first time you open it you set a passphrase. Unlocking gives the browser tab a session that ends after 15 minutes without use, when you lock it, and when the server restarts. A value is only sent to the browser when you press **Reveal**, and every reveal, failed unlock, export and key generation is written to the vault's audit log with the address it came from.

Read this before you switch it on:

- **A forgotten passphrase cannot be recovered.** Without it the stored secrets are lost. Keep an export file (below) or the passphrase somewhere safe.
- **Use HTTPS.** Over plain HTTP the passphrase and every revealed secret cross your network unencrypted. The app shows a warning when the page is not served securely; it does not refuse.
- **There are no user accounts.** Anyone who can reach the app and knows the passphrase can open the vault, and the audit log records an address, not a person. With Basic auth on, it also records that user name.
- **While unlocked, the key is in the server's memory.** Someone with access to the host can read it.
- **The database and its backups now hold encrypted private keys.** They are only as safe as the passphrase. Unlocking is made slow and memory-hungry on purpose (256 MiB, about a second on a desktop PC, longer on a small board), which slows down guessing.
- **Without the vault, the radio's own private key is never written to disk.** A key you store in the vault is.

**Export and import.** Under Tools > Fleet > Key vault, **Export** writes a file with every secret, encrypted under a passphrase you choose for that file. **Import** stores those secrets with the assets that have the same public key or organisation serial; entries without such an asset are skipped. An ordinary database backup also carries the vault and opens with the vault's own passphrase.

**Config files.** The Configs block on an asset's page (Tools > Fleet) works without the vault, but then it keeps no secrets. A config file of a device holds some: the private key, the guest password, and on DMC observer firmware the Wi-Fi password, the alert key, the SNMP community and the broker passwords and tokens. On import the app takes those out of the file before it stores it. With the vault unlocked they go into the vault and show up in the asset's secret list with a label such as `config vars/prv.key`. With the vault off or locked they are thrown away and the page tells you how many: unlock the vault and import the file again to keep them. **Export with secrets** needs the vault unlocked, writes a file that holds the secrets in plain text, and is logged as `config_exported` in the audit log. Treat that file like the passphrase itself. An export without secrets leaves those keys out of the file. The toolbox still reads it, but when you save such a file to a device there, the toolbox treats a missing alert key as empty and a missing SNMP community as `public`.

**Key generation.** For an asset without a public key, the vault can make a new keypair. You can give the first hex characters you want and ask that the first one or two bytes are not used by any node you know, which avoids path-hash collisions. The private key goes into the vault and the public key onto the asset. Nothing is sent to a radio: to put the key on a device, reveal it and enter it on the device (for the connected radio, Settings > Radio).

With more than one radio, each radio has its own database and so its own vault and passphrase. NOTE: this follows from the storage layout and was not tested with multi-radio switched on.

The Radio Settings config export/import feature uses these endpoints. When export is disabled, config exports will omit the private key and show a notice.

### Fleet configs over a USB cable

An asset's Configs block (Tools > Fleet) can read a repeater or room server that is plugged into the PC you are using, and apply a stored config to it. The browser opens the USB port (Web Serial) and talks to the device's text command line; the server only turns the device's answers into a config file and a stored config into commands. It never opens a port itself, and nothing goes over the radio of this app. Companions are not read or written this way: they do not have that command line.

What it needs:

- **Chrome or Edge** on a desktop. Firefox and Safari have no Web Serial.
- **A secure page.** Open the app as `http://localhost:8000` on the PC the device is plugged into. From another PC the browser only allows it over HTTPS (see [HTTPS](#https)); that way was not tried.
- **A free port.** Close the toolbox, a serial monitor or anything else that has the port open.

**Read** asks the device who it is (`ver`, `board`, role, public key), then every CLI variable its firmware version has, then the packet filter, region, hardware and observer (MQTT) settings where the device answers to them. The result is a file in the toolbox's format. **Store as a snapshot** keeps it with the asset, with the same rules for secrets as an imported file (key vault unlocked: kept there; otherwise left out and counted). It is only stored on the asset whose public key the device has; an asset without a public key can take the device's when you tick that.

**Apply** reads the device again, then shows every setting that differs, the commands in the order they go, and the settings it leaves out with the reason. Nothing is sent until you tick that you checked the commands. It sends one command, reads that setting back, checks both, and goes on to the next; at the first answer that is not as expected it stops and sends nothing more. The outcome is written to the asset's log as "Config applied", with the commands as shown on screen.

Rules that always hold:

- The private key and the radio settings (frequency, bandwidth, SF, CR, one `set radio` command) are only written with their own tick, off every time.
- A device with another public key than the asset's is refused, unless the config holds this asset's own private key and the private key tick is on: then the device takes the asset's identity after its next restart.
- A secret is only written while the key vault is unlocked. On screen and in the log it is `********`. Using vault secrets for an apply is in the audit log as `config_apply_planned`.
- Only `ver`, `board`, `get`, `set` (not `set freq`), `filter` and `region` (`home`, `default`, `save`) are ever sent. Never `erase`, `reboot` or an advert.
- The region tree is not changed (the command line can only do that by removing every region first): use the Regions pane or the toolbox. The home and default region are set when that region is already in the device's tree.
- Some settings (radio, private key, Wi-Fi, SNMP) take effect after a restart. The app does not restart the device, because a node that starts sends an advert; restart it yourself.

**Web config on the LAN (DMC observer).** The Configs block also has **Web config (LAN)**. The server, not the browser, talks to the observer's web config at the LAN address you type. It needs the key vault on and unlocked, with the node's admin password stored in it (kind "admin password"). Before each call it checks the address (only 10/8, 172.16/12, 192.168/16 and fc00::/7; a name must resolve to those only), that the web config is in LAN mode and that the node's public key starts with the node id it reports. **Read** stores only what the web config shows, which is not a full backup. **Apply** sends each command as its own save, waits for the result, reads the setting back and stops at the first unexpected answer; what the web config cannot set (private key, guest password, packet filter, region, hardware, alerts, owner info) is listed and left out, and a password it hides is only set when the node has none. The node is never told to restart. **Start web config** and **Stop web config** each send one command over the radio to the node, only after a second click; log in to the node on its repeater page first. On an observer without Wi-Fi settings, starting opens its setup access point, which has no login, and LAN mode keeps running until you stop it. The web config is plain HTTP: the admin password crosses your LAN unencrypted.

**Onboarding.** Tools > Fleet > **Onboard a device** goes through the same steps in one flow: read the device, find its asset by public key or create one, store a "before" snapshot, make a wanted config from a template, apply it, read back and compare, then set the status and log it. A new device can keep its own key or get a new one made in the key vault (vault unlocked). With a new key the wanted config holds the asset's private key as a vault id; the apply needs the private key tick, and the device only takes the new identity after you restart it. Its old settings are not stored on the asset then, because they belong to the old key.

This was built and tested against recorded device answers, not on a real device yet. Try it on a spare device first, never on the radio this app runs on.

## Database Backup And Restore

All persisted state (contacts, channels, telemetry, raw packet history, settings)
lives in a single SQLite database, `data/meshcore.db` by default
(`MESHCORE_DATABASE_PATH`). The Settings database section can produce a consistent
snapshot of it:

- **Download backup** streams a snapshot to your browser. It is produced with
  SQLite `VACUUM INTO`, which captures a consistent, defragmented single-file copy
  even while the database is in use (a plain file copy of an open WAL-mode database
  can capture a torn write, so it is not used).
- **Save backups to a server path** (toggle) writes the same snapshot to a
  configured absolute directory on the server host, named
  `meshcore-backup-YYYYMMDD-HHMMSS.db`. The directory must exist and be writable; a
  local-network target works when it is an OS-mounted share. Backing endpoints:
  `GET /api/backup/download` and `POST /api/backup/save`.
- **Download for original Remote Terminal** gives a database for switching back to
  the original Remote Terminal for MeshCore (jkingsman), release 3.17.1. The file
  (`remoteterm-upstream-3.17.1-YYYYMMDD-HHMMSS.db`) uses that release's exact schema
  at schema version 63, so its own later updates migrate it normally. Only the tables
  and columns the original app has are copied; data and settings that exist only in
  RTFM-EV are left out. Every row is kept: messages hidden here (malformed, Spam
  Guard, duplicates) show there as normal messages. Like a normal backup it holds
  channel keys and integration credentials. To use it, stop the original app, put
  the file at its database path (`data/meshcore.db` by default) and start it.
  Endpoint: `GET /api/backup/download/upstream`.

- **Back up automatically** (shown once the server path is on) writes a snapshot
  named `meshcore-auto-YYYYMMDD-HHMMSS.db` every N hours (default 24) and keeps the
  newest N automatic snapshots (default 7). Only `meshcore-auto-*` files are ever
  deleted; manual and pre-restore snapshots are left alone. The schedule is checked
  every few minutes and uses the newest automatic file's name as "last run", so a
  server restart does not trigger an extra snapshot.

**Restore** is in the same section. Pick **Restore from file...** to upload a backup,
or press **Restore** next to a file listed under **Backups on the server**. The
server checks the file (it must be a SQLite database with the RemoteTerm tables,
pass `PRAGMA quick_check`, and not come from a newer schema than the running
build) and stages it as `meshcore.db.restore-pending`. Nothing changes until the
server restarts; until then **Cancel restore** discards it. At the next start,
before the database opens, the server:

1. saves the current database as `meshcore-pre-restore-YYYYMMDD-HHMMSS.db` in the
   data directory (next to `meshcore.db`),
2. removes the old `meshcore.db-wal` / `meshcore.db-shm`,
3. moves the staged file into place, and the normal startup migrations upgrade an
   older backup to the current schema.

Settings then shows what was restored and where the previous database was saved.
If the staged file fails its checks at that point, the current database is kept,
the file is moved aside as `meshcore.db.restore-failed`, and the error is shown
instead. To undo a restore, restore the `meshcore-pre-restore-*` file the same way
(copy it into the backup directory, or download and upload it). Backing endpoints:
`GET /api/backup/files`, `GET|DELETE /api/backup/restore`,
`POST /api/backup/restore/upload`, `POST /api/backup/restore/server`.

Raw packets are kept forever by default, so the database (and each backup) can keep
growing. See **Data retention** below to prune older data automatically.

**Restore (manual, without the UI):** stop the server, replace `data/meshcore.db`
with the backup file, delete `data/meshcore.db-wal` and `data/meshcore.db-shm` if
present, then start the server again.

## Data retention

Settings > Data and storage > **Data retention** controls how long each kind of stored
history is kept. Every value is a number of days, and `0` means keep forever.

| Data | Default | Notes |
|---|---|---|
| Raw packets | 0 (forever) | Also bounds how far back Packet History reaches |
| Messages | 0 (forever) | Pruning a message also deletes its stored raw packet, so it cannot be decrypted back |
| Advert events (Mesh Health) | 30 | Bounds the Mesh Health time windows |
| Repeater and contact telemetry, stored SNMP polls | 30 days, 1000 rows per node | Rows per node keeps the newest; `0` = no cap. The row cap does not apply to SNMP polls |
| Link signal history | 30 | |
| Noise floor, battery, airtime (My Node) | 0 (forever) | About one sample per minute each |
| Advert paths | 10 per contact | Most recent unique paths; minimum 1 |

How it runs:

- One prune service applies all settings. It runs about a minute after the server
  starts and then every **Prune every** hours (default 24, range 1-168). A changed
  interval takes effect within a minute.
- **Prune now** runs it immediately. Each row shows the current row count and the
  age of the oldest entry. The counts can be up to a minute old; after a prune
  they are fresh.
- Lowering a value deletes the older data on the next run. Raising it does not bring
  deleted data back.
- Limits are enforced per run, not per insert, so a table can briefly hold up to one
  interval of data beyond its limit.
- Setting a message retention above 0, or lowering it, asks for confirmation and
  shows how many messages the next run will delete.
- The Mesh Health **Packet types** counts (one row per minute and kind of packet)
  are kept a fixed 31 days, the chart's longest window. They do not follow the
  raw packet setting: pruning raw packets leaves the counts in place.
- Bookmarked messages are never pruned by message retention; their raw packets
  are kept too. Deleting a message by hand removes its bookmark.
- **Keep everything (analyzer)** sets every limit to 0. **Restore defaults** puts the
  table above back; that re-enables the 30-day limits and deletes older rows on the
  next run.
- After a run that deleted rows the server returns the freed space to the operating
  system (`PRAGMA incremental_vacuum`).
- The Spam Guard evidence log is pruned in the same run, but its limit is not set
  here: it is **Keep evidence for** on the Spam Guard page (Settings tab, 1 to 30
  days, default 7). It has no row in the table, and **Keep everything (analyzer)**
  and **Restore defaults** leave it alone. Switching the log off stops new records;
  the ones already stored stay until they pass that age. `POST /api/retention/prune`
  reports the deleted records as `spam_evidence`.

The defaults match the behaviour before these settings existed, so upgrading does
not delete anything that was kept before. The manual **Storage Cleanup** tools in
the same section are unchanged. API: `GET /api/retention/stats`,
`POST /api/retention/prune`; settings via `PATCH /api/settings`.

## Contact Loading Issues

RemoteTerm loads favorite and recently active contacts onto the radio so that the radio can automatically acknowledge incoming DMs on your behalf. To do this, it first enumerates the radio's existing contact table, then reconciles it with the desired working set.

On BLE connections with many contacts (or radios with large contact tables from organic advertisements), the initial contact enumeration may time out. If this happens, the app will still attempt to load your favorites and recent contacts onto the radio on a best-effort basis, but without a full snapshot of what's already on the radio, some adds may be redundant or fail.

If the radio's contact table is already full (from contacts added by advertisements or another client), the app may not be able to load all desired contacts. In this case you'll see a warning that auto-DM acking may not work for all contacts. To resolve this:

- **Clear the radio's contact table** using another MeshCore client (e.g., the official companion app), then restart RemoteTerm
- **Lower the contact fill target** in Radio Settings to reduce how many contacts the app tries to load
- **Enable autoevict mode** (see below) to let the radio automatically make room
- If you don't need auto-DM acking, you can safely ignore these warnings - **sending and receiving messages is never affected**

### Autoevict Mode

Setting `MESHCORE_LOAD_WITH_AUTOEVICT=true` enables an alternative contact loading strategy that avoids TABLE_FULL errors entirely. On connect, the app enables the radio's `AUTO_ADD_OVERWRITE_OLDEST` preference, which makes the radio automatically evict the oldest non-favorite contact when the contact table is full. This means:

- Contact adds never fail - the radio always makes room by evicting stale contacts
- The app can load contacts even when it can't enumerate the radio's existing contact table (e.g., on slow BLE connections)
- No contact removal step is needed during reconciliation
- When the radio evicts a contact it reports it, and the app forgets that contact was loaded, so the next sync or send loads it again

**Trade-off:** Contacts loaded by the app are not marked as radio-side favorites, so they are eviction candidates if the radio receives a new advertisement while full. In practice, freshly-loaded contacts have a recent `lastmod` timestamp and will be among the last to be evicted. If you disconnect the radio from RemoteTerm and use it standalone, your contacts will not be protected from eviction by newer advertisements.

## Sub-Path Reverse Proxy

RemoteTerm works behind a reverse proxy that serves it under a sub-path (e.g. `/meshcore/` or Home Assistant ingress). All frontend asset and API paths are relative, so they resolve correctly under any prefix.

**Requirements:**

- The proxy must ensure the sub-path URL has a **trailing slash**. If a user visits `/meshcore` (no slash), relative paths break. Most proxies handle this automatically; for Nginx, a `location /meshcore/ { ... }` block (note the trailing slash) does the right thing.
- For correct PWA install behavior, the proxy should forward `X-Forwarded-Prefix` (set to the sub-path, e.g. `/meshcore`) so the web manifest generates correct `start_url` and `scope` values. `X-Forwarded-Proto` and `X-Forwarded-Host` are also respected for origin resolution.
- Home Assistant Ingress sends no prefix header. The RTFM-EV add-on asks the HA Supervisor for its Ingress path at startup and uses that when no `X-Forwarded-Prefix` arrives. Running RTFM-EV behind Ingress some other way (not as the add-on) gets no prefix: the app works, but the PWA manifest and the wardrive cookie use `/`.

## Sign-In Behind a Reverse Proxy

RemoteTerm has no sign-in page of its own. When a reverse proxy in front of it handles sign-in (Authelia, oauth2-proxy and the like) and that session runs out, the proxy answers the app's requests with `401` or `403` instead of the backend. The app then goes to the address set under **Settings > Connection > Sign-in Redirect**, or reloads the page when that field is empty, so the proxy can show its own sign-in page.

- A `401` always counts. A `403` counts only when its body is not a backend answer (the backend's own refusals are JSON with a `detail` field and are left alone).
- The WebSocket cannot show the status of a refused handshake, so after three failed connections in a row the app asks `/api/health` over HTTP and acts on that answer.
- At most one automatic redirect or reload per minute, so a reload that does not bring the session back cannot loop.
- The address is stored in the browser (`localStorage`), per device. Only a path on the same site or an `http(s)` address is accepted, and that is checked again each time the address is used; anything else in storage leads to a plain reload.

## Multiple Radios (experimental)

RTFM-EV can run several companion radios at once, for example one on 433 MHz and one on 868 MHz, or one on SF7 and one on SF8. Radios on different frequencies or spreading factors cannot hear each other, so each one sees a different mesh. Each radio therefore gets its own **workspace**: its own contacts, messages, packets, map, Mesh Health, settings, integrations and database.

This mode is off by default. With the switch off, the app starts exactly as before.

### Turning it on

Set `MESHCORE_MULTI_RADIO=true`.

In Docker, map every radio into the container and set the switch:

```yaml
    devices:
      - /dev/serial/by-id/your-868-radio:/dev/meshcore-radio
      - /dev/serial/by-id/your-433-radio:/dev/meshcore-radio-2
    environment:
      MESHCORE_SERIAL_PORT: /dev/meshcore-radio
      MESHCORE_MULTI_RADIO: "true"
```

Outside Docker, also start `app.asgi:app` instead of `app.main:app`:

```bash
MESHCORE_MULTI_RADIO=true uv run uvicorn app.asgi:app --host 0.0.0.0 --port 8000
```

On the first start the radio you already have configured becomes radio 1. It keeps its existing database, so nothing is lost and nothing has to be imported.

### Adding and managing radios

Open `/gateway/` (the app sends you there while no radio has connected yet). The radios page lists every radio with its state and lets you add, edit, start, stop, restart and remove radios and read each radio's log.

A radio connects over serial, TCP or Bluetooth LE, like a single radio does. With more than one radio, every serial radio needs an explicit port: auto-detection only works with a single radio. Editing a Bluetooth radio asks for the PIN again.

Inside a workspace, the radio name in the top bar opens the **radio switcher**: the other radios, how many unread messages wait on each, and a link back to the radios page.

### Workspace addresses

Each workspace lives at `/r/<key>/`, where `<key>` is the first 12 characters of the radio's public key, for example `/r/0d1d00147f96/`. `/` opens the workspace you used last.

- A radio gets its address after it has connected once. Until then it is only on the radios page.
- The full public key, an upper-case key, or a key the radio had before all redirect to the current address.
- If you swap the radio or import another private key, the address changes with the key. Bookmarks keep working through the redirect, but push notifications must be switched on again for the new address, and an installed app (PWA) still points at the old one.
- Two radios that carry the same key get `-2`, `-3` after the key, in the order they were added.
- Installing the app (PWA): install it from the radios page (`/gateway/`) to get one app for all radios. It opens on the radios page, and going to a radio stays inside the app. Installing from inside a workspace gives an app for that one radio only, at that radio's address.

### What is shared and what is per radio

| Shared by all radios | Per radio |
|---|---|
| Channel list: name and key | Messages, also in shared channels |
| Unread badges in the radio switcher | Contacts, packets, map, Mesh Health, My Node |
| Mention/DM sound for another radio (see below) | App settings, integrations (MQTT, Home Assistant, webhooks, Apprise), Spam Guard |
| Browser preferences: theme, language, map look, sidebar order | Favourite, mute and read state of a channel |
| | Last opened conversation, local label, per-conversation notification and sound choices |
| | Push notifications (switched on per radio), backups, database |

**Channels.** A channel added or removed in one workspace is added or removed in all of them within a few seconds. A radio that was stopped at the time catches up when it starts. Decrypting older packets for a new channel only runs in the workspace where you ask for it.

**Unread and sound.** The switcher badge counts unread messages on the other radios and is highlighted when a direct message or a mention is among them. The mention/DM sound also plays for another radio when the sound is switched on in that radio's own settings, the conversation is not sound-muted there, and that radio has no tab of its own open (that tab plays it instead). A channel sounds once, on its first unread mention.

**Push notifications.** Each workspace has its own subscription, so a push from any radio arrives whichever radio is on screen. With more than one radio the notification title starts with the radio's name.

### Things to set up per radio

- **Backups.** Each radio has its own database and its own backup settings. Give every radio its own backup folder: automatic backups from two radios use the same file names, and each radio's rotation would delete the other's files in a shared folder. A restore is applied when that radio restarts; use **Restart** on the radios page.
- **Integrations.** MQTT, Home Assistant, webhooks and Apprise are configured in each workspace. See `README_HA.md` for how Home Assistant ids are built.
- **Basic auth** is set once (`MESHCORE_BASIC_AUTH_USERNAME` / `MESHCORE_BASIC_AUTH_PASSWORD`) and protects the radios page and every workspace.
- **Other `MESHCORE_*` variables** apply to every radio, except `MESHCORE_TAK_STREAM_*` ([TAK Stream](#tak-stream-atak--wintak)) and `MESHCORE_COMPANION_BRIDGE_ENABLED` / `_HOST` / `_PORT` ([Companion bridge](#companion-bridge-meshcore-apps)). A radio can override one through `env` in `data/radios.json` (the transport, database path, Basic auth and the switch itself cannot be overridden there).

### Where the data lives

- `data/radios.json`: the radio list. It can hold a Bluetooth PIN.
- `data/meshcore.db`: radio 1 (your existing database).
- `data/radios/<id>/meshcore.db`: every other radio, by its number on the radios page.

Removing a radio keeps its data unless you tick the box to delete its database.

### Going back to one radio

Set `MESHCORE_MULTI_RADIO=false` (or remove it). The app runs as a single radio again with the radio and database from your environment, which is radio 1. The other radios' data stays in `data/radios/` and is used again when you turn the mode back on.

### Limits

- One Python process per radio. About 145 MB each was measured with no radio connected and an empty database; expect more in use.
- The SNMP agent binds one UDP port, so it can run on one radio only.
- Map tiles are cached once per radio.
- No combined view, no search across radios, and no bridging of messages between meshes.
- A crashed radio process is restarted automatically; the others keep running.

Not tested yet: a real radio behind the gateway (all checks so far ran without one), the gateway behind a sub-path reverse proxy, phones, and Home Assistant with two radios on one broker.

### Gateway API

Everything on the radios page is also available under `/gateway/api`:

```bash
curl http://localhost:8000/gateway/api/radios
curl -X POST http://localhost:8000/gateway/api/radios \
  -H "Content-Type: application/json" \
  -d '{"name": "433 MHz", "transport": {"type": "serial", "port": "/dev/meshcore-radio-2"}}'
curl -X POST http://localhost:8000/gateway/api/radios/2/restart
```

`transport` is `{"type": "serial", "port": ..., "baudrate": 115200}`, `{"type": "tcp", "host": ..., "port": 5000}` or `{"type": "ble", "address": ..., "pin": ...}`. Also: `PATCH` and `DELETE /gateway/api/radios/{id}` (`?delete_data=true` removes that radio's database folder), `POST .../start` and `.../stop`, `GET .../log`, and `GET /gateway/api/unreads`.

## HTTPS

WebGPU channel-finding requires a secure context when you are not on `localhost`.

Generate a local cert and start the backend with TLS:

```bash
openssl req -x509 -newkey rsa:4096 -keyout key.pem -out cert.pem -days 365 -nodes -subj '/CN=localhost'
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --ssl-keyfile=key.pem --ssl-certfile=cert.pem
```

For Docker Compose, generate the cert, mount it into the container, and override the launch command:

```yaml
services:
  remoteterm:
    volumes:
      - ./data:/app/data
      - ./cert.pem:/app/cert.pem:ro
      - ./key.pem:/app/key.pem:ro
    command: uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --ssl-keyfile=/app/key.pem --ssl-certfile=/app/cert.pem
```

Accept the browser warning, or use [mkcert](https://github.com/FiloSottile/mkcert) for locally-trusted certs.

## Wardrive plugin

Opt-in, off by default. Set `MESHCORE_WARDRIVE=true` and restart. It lets people you allow onto your network or tailnet wardrive with **their own** companion radio, paired in their browser; your own radio and its connection are never used.

**The wardrive page** is at `/wardrive/` (Settings > Wardrive shows the full address). It is built for a phone in a holder, laid out like the mesh-hunter.eu RX app and in your RTFM-EV theme (theme, colourblind mode and reading font as picked in RTFM-EV on that browser):

- **The screen**: a full-screen map (your basemap, 3D buildings) with your trail and this session's receptions coloured by signal; a top bar with status dots (radio, forwarding, upload to RTFM-EV), **Full screen** (hides the browser's bars; not on an iPhone, which has no full screen for pages) and the menu; notes under it (no radio, no or rough position, paused in the background, offline, errors); the **live log** of what the radio hears, a block of its own under the top bar that scrolls inside without moving the buttons (fold it to three lanes, one lane or away; drag its handle to put it elsewhere, double-tap the handle to put it back; tap a row to see that reception in the HUD and on the map); the **HUD** at the bottom with the signal (dBm, in its colour), SNR, age, **speed** (in your RTFM-EV distance unit), the upload backlog, Start/Stop and the counters; and round buttons on the right (rx's rail): **View**, **Compass**, **Sound** (one cue per reception, your RTFM-EV sound theme) and **Node positions**.
- **View** cycles rx's five map views: 2D points, 2D hexes and points, 3D hexes, 3D points, 3D hexes and points. Hexes are the CoreScope cells (the analyzer maps' grid, finer as you zoom in), coloured by the strongest signal heard in them, labelled from zoom 16 with the first four characters of the ids heard there (newest three; never a 1-byte hash or a channel name). In 3D a cell or a reception's pillar stands taller the stronger its signal (-80 dBm is 200 m), and the map raises the terrain (elevation tiles from AWS Open Data, fetched straight from the browser; offline the map stays flat) with hillshade and a sky that follows the time of day. **Settings** sets how much the terrain is raised: 1x (true to life), 2x, 4x, 7x (default, so the flat Netherlands shows something) or 10x.
- **Rides**: a gap of more than 10 minutes between receptions ends a ride. Receptions of earlier rides are faint outlines from zoom 12 and only their hexes below it, so what you hear now stands out.
- **Compass** cycles off (the map stays where you put it), follow north up (start) and follow heading: the map turns with the phone's compass when slow and with the GPS course from 2 m/s, and your position sits two thirds down the screen so the road ahead gets the room. Your position (and a picked reception) always lands in the part of the map between the top bar and the HUD, never under them. The map credits start folded (the (i) button opens them). Dragging the map or picking a reception elsewhere turns following off.
- **Node positions** cycles off, advertised positions (the nodes RTFM-EV and your radio know, coloured per node), and positions and reach (a line from each node to every reception tied to it: its own advert, or a relay placed on it by reach). A node heard often enough on this page also gets our own estimate (hollow circle), a dashed drift line to its advertised position and a drift circle when they are more than 100 m apart; drift means the two disagree, not that either is wrong.
- View, compass, node positions and the terrain setting stay in that browser.
- **First time**: a start screen shows the radio and GPS state with one big Connect button, then the position choice; it goes away with the first usable position or when closed.
- **The menu** holds the account, radio, position, forwarding and upload details (Status), the theme and accessibility settings (Settings), your stored drives and the button that opens the coverage map (Drives), reports (Reports) and About.
- **What it hears, read out**: every reception is decoded on the phone: packet type, hops, who sent it (an advert's own key and name, a channel message's sender, the last relay of a flooded packet, a source hash), the channel and the channel text. An advert with a bad signature keeps its signal but not its name or key. The log shows the age, signal, sender and what it carried (`#channel: text`, the channel, or the packet type); the HUD's sender line reads like "via ~Toren" for a relay. Tap a row to look at it; **Back to live** returns to the newest.
- **Names** come from the nodes your RTFM-EV knows (your contacts with their advertised position, and imported map nodes around the driver; public advert data only, never your notes, manual positions or paths) and from the contacts on the driver's own radio, the newest of the two winning. A short id gets a name only when every known node with it has the same name, or when exactly one such node is within radio reach of where it was heard; such a name is a guess and shows `~`. RTFM-EV's nodes are fetched in a box of about 110 by 110 km around the driver (again after leaving its middle half, at most every 10 minutes) and kept in the browser for offline use. Reading the radio's contacts is a local exchange with the radio, nothing goes over the air.
- **Channels**: the page decodes the Public channel and the hashtag channels the owner lists in Settings > Wardrive (by default the hashtag channels of your radio). Only the names are shared; a hashtag channel's key follows from its name. Your private channels are never shared. A driver can add their own hashtag channels in the filter sheet; those stay in that browser.
- **Targets, filters, ignore**: the chip in the top bar opens the **target sheet** (search by name or id, a Top list by signal and age, every sender heard); with targets picked, the map, the log and the HUD show only them. The **Filters** pill opens the filter sheet: time window (5 minutes to 7 days, or all time; default 30 minutes), packet types, sender id kind (none, 1/2/3 bytes, key, channel name), "No path" (heard straight from the sender), the ignored senders and the channels; the pill counts the filters that are on. The HUD's tools (on a phone narrower than 380 px, Add, Ignore and Float show only their icon so the tools keep one row) add the shown sender to the targets, ignore it (in both views), or switch between **Filtered** and **All** (everything in the time window, with what the filters leave out greyed). Filters, the view, targets and the ignore list stay in that browser. The log and map also show what this browser stored in earlier drives (last 7 days) for the account's radios.
- **Direction arrow**: points from you to the shown sender's advertised position (filled) or to a position estimated from where you heard it (outlined). It turns with the phone's compass when slow and with the GPS course from 2 m/s; on an iPhone the compass is asked for on Start driving. No arrow without a heading, a fresh position or a place to point at.
- **Warmer / colder**: next to the HUD's dBm, an up arrow with the dB gained (`+5`), a down arrow with the dB lost (`-4`) or a flat arrow for steady, for the shown sender. It compares the median of that sender's last 3 readings with the median of the 3 before, so one strong or weak packet does not flip it; less than 3 dB is steady. It needs 6 readings, and a silence of more than 10 minutes between two readings starts the count again, so an earlier walk is not compared with this one. Tap an older row in the log to see the trend as it was then. Handy on foot when hunting a node: with Auto-discover tracing a picked repeater every 10 s, it compares about the last 30 s with the 30 s before.

- Log in, or create an account once your radio is connected. A radio that is not on your account yet can be **added to this account** or start a **separate account**.
- Connect the radio over **Bluetooth** (Android Chrome, desktop Chrome or Edge, and on an iPhone the Bluefy browser) or **USB** (desktop Chrome or Edge).
- Choose the **position**: this device's location on a phone or tablet, or a **USB GPS** (NMEA, 9600 baud). A laptop only offers the USB GPS: its own location comes from Wi-Fi and is not accurate enough.
- **Start driving.** A reception is kept only with a usable position (better than 100 m, at most 10 s old); the page counts what it heard, kept and dropped for lack of a position. Every 10 s or 25 m a listening interval (track) is recorded too, in the same shape the DutchMeshCore collectors receive.
- Everything is written to the browser first and uploaded to RTFM-EV in batches. Without a connection (RTFM-EV out of reach mid-drive) the page keeps working, also after a reload, and uploads when RTFM-EV can be reached again. Rows stay in the browser for 7 days after they are uploaded. Only radios on the logged-in account are uploaded: when two drivers share a browser, the other account's receptions wait there for that account to log in, and go after 7 days (the page shows how many wait). The same goes for a radio the owner removed from your account.
- **Forward to** (shown with a radio connected): switch on, per radio, the brokers the owner offers in Settings > Wardrive: built in are the DutchMeshCore collectors (`hunter` stream for hunts, `wardriver` for coverage drives) and meshcore-analyzer.eu (`wss://mqtt.meshcore-analyzer.eu:443`), and the owner can add others. All are off until the driver switches them on. The page signs in with a token your radio signs for the broker (its private key never leaves it), or with the account the owner entered for that broker. The DutchMeshCore collectors get the same messages the mesh-hunter.eu RX page sends; meshcore-analyzer.eu and other observer brokers get the receptions as observer packets, the shape RTFM-EV's own community MQTT sends (topic `meshcore/<REGION>/<KEY>/packets`, region `NL` unless the owner changes it), without tracks. A switch starts with what is heard from then on, not the backlog. Forwarding runs from the phone, so it keeps going when RTFM-EV is out of reach; the page keeps the last broker list it got for that. Switches and tokens stay in that browser and are never sent to RTFM-EV. The page asks RTFM-EV for the list on log-in and every 10 minutes after: a broker the owner removes stops within that time, and its switch goes, so if it is served again (or a new broker gets the same name) it starts off. on8ar is no longer offered; an account an older page kept for it is deleted from the browser. Whether meshcore-analyzer.eu lists the radio as an observer without the status message a fixed observer sends has not been checked.
- **Radio battery and noise floor**: the page asks the radio for its battery every minute and its noise floor every 10 s or 50 m (a local question, nothing goes over the air). The Status tab shows the battery ("3.69 V, 58 %"; a pack above 5 V shows volts only); below 3.5 V it says low and the radio dot in the top bar turns amber. Until the radio has answered (or with firmware that does not answer) it says "Battery -"; a radio that cannot measure its battery (it reports 0 V) shows no battery line. The readings are cleared when the radio disconnects. The HUD shows the noise floor; **Noise floor on the map** in the Settings tab (off by default) draws a ring where each reading was taken, green (blue in colour-blind mode) for quiet to red (orange) for noisy. A radio that does not answer is not asked again for 5 minutes.
- **Attenuator** (Settings tab): with an attenuator between radio and antenna, pick 10, 20 or 30 dB. Colours, hexes, pillars and their heights add the loss back (as does the owner's RSSI calibration); the numbers shown, stored, reported and forwarded stay as measured, and the HUD shows the offset (for example `+20`).
- **Float**: a HUD tool that puts the reading (signal, SNR, age, sender) in a floating window, so it stays in view next to a navigation app. Picture-in-picture wherever the browser has it, Android included: a small window over your navigation app. It takes the phone's shape (upright or on its side) and turns with it. Where there is no picture-in-picture, Android gets a fullscreen view instead. Not shown where neither works. On Android, whether the position keeps updating while only the floating window shows depends on the browser; this has NOT been tested on a phone.
- **If the radio disconnects** (Bluetooth drop, cable pulled) the drive pauses: what was captured is kept and the last interval is closed as not listening. Connect the radio again and press Start driving to go on.
- **Coverage map** (logged in; **Open the coverage map** in the Drives tab): the same coverage map the owner has in Tools > Wardrive (described below), full screen over the drive screen, over what your visibility shows. Driving, uploading and forwarding go on underneath; **Close the map** goes back.
- **Drives** (logged in): every drive is stored in RTFM-EV with its own id. A drive starts with **Start driving** and ends with **Stop driving** (or when the radio is lost or the page closes); a pause of more than 10 minutes without anything written starts a new drive, and a drive is always one radio. Drives stored before this existed were split the same way (a gap of more than 10 minutes). The Drives tab lists the drives you may see (your visibility); your own you can **rename**, give **notes**, **split** at a time, **merge** (two or more of one radio) or **delete** (removes it from RTFM-EV; the collectors keep what they received). A deleted drive does not come back when a phone sends rows of it again later (they are dropped; driving on after the delete makes a new drive), and late rows of a merged or split drive land in the drive their time belongs to. Split starts at the middle of the drive. Merged notes may be at most 1000 characters together; shorten them first. Picked drives are cleared when another driver logs in. The drive id is RTFM-EV's own: it is never sent to the collectors, whose messages stay exactly as before.
- **Reports** (logged in): over the drives you picked in the Drives tab, or the drives of the last 7, 30 or 365 days you may see, optionally of one of your groups (the Group choice shows when you are in a group). At most 1000 drives per report. Four parts, each answering one question: **What was driven** (drives, drivers, radios, period, time on the road, distance, receptions, nodes heard, best, median and weakest signal, receptions per band), **How well the area is covered** (hexagon cells of 720 to 40 m, the grid the analyzer maps use: cells driven, cells with a reception, the covered share, cells per band, strongest and weakest cells), **Where coverage is weak or missing** (cells driven with nothing heard and cells heard only below -110 dBm, with the time spent there and the nodes heard next door: the evidence for a new node), and **Which nodes are heard where, and how well** (per node: receptions, best and median signal, cells, and the farthest reception from its advertised position). Bands: strong is -90 dBm and up, fair -110 to -90, weak below -110. A reception counts for a node when it came through that node as the last relay of a flood, or is a zero-hop advert with a valid signature. **Share cards** (PNG, and an animated GIF for two): Drive (your track and receptions, replayed in the GIF; distance, time, receptions, nodes heard, best signal), Coverage (cells by best signal, filling in time order; cells driven, covered share, strong and weak cells) and Weak spots (gaps and weak cells marked; gaps, weak cells, the time spent in all of them and the best node nearby); with **Hide my position** a card has no basemap and no names (the shapes stay). **Frame the map** opens a map in the card's shape: pan and zoom it, and **Use this view** draws the card (and its GIF) on that view; **Fit to the data** goes back. **Exports**: receptions (CSV), cells (CSV), map data (GeoJSON: receptions, tracks, cells) and the track (GPX, one track per drive; each point carries the time of its position fix). A file from a report that was cut short says so: `-truncated` in its name, a `truncated` flag in the GeoJSON and a note in the GPX. Control characters are taken out of drive names and notes. A report reads at most 200,000 receptions and 200,000 track rows and says so when it was cut short; it then covers only the time both reach back to, so no cell reads as a gap for lack of receptions. The signal next to a node in a cell list is that node's own best there, and guessed names keep their `~` (in the exports a `yes`/`no` guess column).
- **While driving** the page keeps the screen on (where the browser supports a screen wake lock), so the phone does not lock and stop listening. On Start driving it also asks the browser to keep its stored drive data, so a browser short on space does not clear receptions that are not uploaded yet.
- **Log out** also forgets the radio-signed broker tokens and the accounts of the owner's brokers in that browser (also when RTFM-EV says nobody is logged in there); the forwarding switches stay. While the radio stays connected, a DutchMeshCore stream that is switched on signs a new token with it (the radio is what proves who publishes).
- The page opens in the language you picked in RTFM-EV on that browser (English, Dutch or German); a language is only downloaded when it is used. After an update the page drops the files of the previous version from its offline cache. On a slow or stalled connection the page opens from that cache after 4 seconds, and also when the server answers with an error (for example a proxy while RTFM-EV is down). The cache always holds a complete version: a new version replaces it only once all its files are in.
- The page listens: it reads what the radio hears, asks for the radio's own key and name, its contact list and its stats, and asks the radio to sign. It transmits only while **Auto-discover** is on (below).
- **Auto-discover** (the radar button on the rail, second from the top): the page's one transmitting function, as rx.mesh-hunter.eu has it. It is off every time the page starts and every time a radio connects, the switch is never stored, it works only with a radio connected and goes off when the radio does. While on, a cycle runs every 10 s, or sooner after 50 m of movement, but never before the airtime the last cycle used has been bought back at a 10% duty cycle (for example 12.9 s after a Discover and four trace pings at SF8; the spreading factor comes from your radio), and never while the last cycle's trace pings or frames are still waiting to go (a cycle held up in the radio's queue counts its airtime from when its first frame went out). Each cycle sends: a **Discover** request, zero-hop (nearby nodes answer directly); a **trace ping** to each repeater you picked as target, 1.5 s apart, or, with no target picked, to up to four repeaters heard in the current time window, in rotation, a node that did not answer waiting 30 s, 2 min and then 10 min before it is asked again; with **Introduce my node to targets** on (Settings tab, off by default) and a companion picked, your radio's own **advert**, zero-hop (it carries a position only if your radio is set to share one); and at most one directed ask: a **telemetry request** to a picked companion (a target counts as a companion only with its full key; a channel or a short id gets no ask and brings no advert), or an **anonymous request** (its regions or its owner, at most once a minute per repeater) to a picked repeater. A directed ask goes zero-hop: when your radio has a stored route for that contact, it is set to zero-hop for the one ask and put back exactly as it was afterwards (if the page or the link dies in between, the next connection of the same radio puts it back). Nothing is asked over a flood, and while an earlier answer from the radio may still be on its way, a contact write is not taken as acknowledged (no ask that time). A frame still waiting in line when you switch Auto-discover off is dropped, and switching it off and on does not skip the airtime floor. The Status tab shows "Auto-discover: on, every 10 s"; the button pulses on every frame sent, and with sound on each frame gets a short tone. A trace or response that answers one of these asks is named after the node asked in the log and on the map; for a trace the log row also says how well that node heard you ("heard us at 6.5 dB"). Telemetry, regions and owner answers are read but not shown yet. What is stored and forwarded does not change. The frames, timings and airtime rules are core-hunter's (`upstream/master` 000bb89); this has NOT been tested with a real radio.

On the server side:

- **Wardrive accounts**, separate from the main login. An account is created with a paired radio: the radio signs a one-time challenge with its own key, so nobody can claim someone else's radio by typing its key. A challenge only works in the browser that asked for it. A user can add more radios to the account. Logins are throttled after 5 failures in 15 minutes.
- **A local copy** of what drivers' radios hear (receptions and listening intervals, in the same shape the DutchMeshCore collectors receive), uploaded by the page. Re-sent uploads are not stored twice.
- **Settings > Wardrive** (shown only with the module on): the page address, **the channels drivers can read** (add or remove hashtag channel names, or go back to your radio's hashtag channels), **the brokers drivers can forward to** (the three built in, the region code for meshcore-analyzer.eu, and brokers you add: a name, a `wss://` address, the format (observer packets with a region code, or wardrive messages with a stream label) and the sign-in (a token the driver's radio signs, or a username and password); at most 20; the id `rtfm` is reserved), **the RSSI calibration** (-30 to 30 dB, added to every RSSI the page colours, for radios that read high or low). Drivers, their radios and the groups are managed in Tools > Wardrive, Drivers tab. Removing a broker asks first; region codes are taken in lower case, and an address with a bad port or an account in it is refused (put the account in the username and password fields). A broker password reaches every logged-in driver's browser, because the page connects to the broker itself: use an account meant for that.
- **Tools > Wardrive** (shown only with the module on) is one page with three tabs, Map, Reports and Drivers; the address names the tab (`#wardrive`, `#wardrive/reports`, `#wardrive/drivers`), and the old `#wardrive-map` and `#wardrive-reports` links open their tab. A customised sidebar order keeps the tool where the first of the two old entries was.
- **Map** tab: the **coverage map**, built after map.mesh-hunter.eu (its web 1.27.0) over RTFM-EV's own stored receptions. Drivers get the same map on their page for what their visibility shows.
  - **Layers**: **Hex** (default: hexagon cells of the CoreScope grid, coloured by the strongest signal in them; two cell sizes are on the map at a time and hand over as you zoom, so the grid never jumps), **Points** (one dot per reception, coloured by signal) and **Auto** (cells far out, points fading in from zoom 13 to 18). The rail on the right has zoom, a compass needle (tap: north up), **2D/3D** (cells stand as bars, receptions as pillars, buildings, terrain with hillshade and a sky; Map settings sets the terrain exaggeration) and **Node positions**. The line at the bottom says how many points or cells are drawn, how far back the answer reaches when it was cut short (at most 25,000 points per view, cells from the newest 50,000 receptions), and how many senders you ignore.
  - **Who and when**: the **driver picker** (all drivers, or some; with one picked the map fits to their receptions and a pin marks their newest position, which is the driver's own position, not a node), the **target picker** (search by name or id, every sender heard in view with its count and best signal, or every id starting with what you typed), the **time range** (quick ranges from 5 minutes to 30 days and Today, default Last 30 days, or an absolute From/To; **Copy absolute link** copies a link with the range frozen to fixed times) and **Filters** (packet types, sender id kind, No path, the ignored senders, the layer mode, **Filtered/All**, Locate, Clear filters). **All** lifts the sender, type, id and path filters; drivers, time and ignored senders stay. A range that ends now refreshes every 10 seconds. The state is in the address (`?mode=..&from=..`) and in the browser, so a link opens the same map for whoever may see it.
  - **A tap** on a reception opens a card with every stored field (when it was heard, driver, radio, drive, signal, channel or packet type, route and size, hops and the path, position in your coordinate format with accuracy and source, hash, published and uploaded) and two buttons: **Locate this sender** and **Ignore this ID** (ignored senders leave the points, cells, lists and pickers; per browser). A tap on a cell shows its best signal, receptions and drivers.
  - **Receptions** (bar button): the newest 200 receptions of the range under the filters, wherever they were heard, two-way with the map: a row opens its reception (the map flies there when it is off screen), a reception or cell tapped on the map marks its row. Fold it to three rows or one, move it on a phone; it refreshes every 5 seconds while the range ends now.
  - **Node positions** (the pin on the rail) cycles off, **positions** and **every repeater's reach**. Positions: every node RTFM-EV knows in view at its advertised position (with its name), and where it was heard often enough (three points at least, near-duplicates within 10 m counted once) the estimate from those receptions, a drift line and a circle: a search circle when the receptions surround it well enough, else the drift itself. Colour says the rule: within 100 m, outside the search circle, or not verified; it is no verdict on which position is right. Reach: a ray from each repeater to every place it was heard, in a colour of its own (neighbours apart), thicker and brighter the stronger the signal, fainter when it was heard one way only; a short id counts for a node only when that node is the one with that prefix within the signal's reach. Tap a repeater (or **Show reach** on its card) to keep its reach and dim the rest; tap again or an empty spot to clear. The estimates use every reception of the range, not only those in view. A view too large for the node list (more than about 4 by 6 degrees with the reach margin) says to zoom in.
  - **Locate** (Filters, or **Locate this sender**): a focus view of one sender (or, with no single sender picked, of whatever the filters leave), over every matching reception of the range: the points it used, the ones left out as outliers (greyed), a heatmap of where it was heard well, the estimate (blue) and the loudest reception (yellow), and a box with the points used, the search radius, how well the points encircle it, and a **?** legend. One-sided means drive around it; a 1-byte id is taken as one node. It refreshes every 5 seconds while the range ends now. The maths is map.mesh-hunter.eu's (path-loss fit with a weighted-centroid fallback), checked against their own code.
  - **Export**: the **Repeaters heard** share card of the view: every repeater in view with a line to each place it was heard, over the drivers' routes and the cells they drove, with the range, the figures (repeaters, receptions, farthest, drivers) and the repeaters left off for being heard only farther than 30 km from their position. Through the usual share dialog (preview, share, copy, download, hide my position, frame the map).
  - **Map settings** (the gear): terrain exaggeration, clear the ignore list, and **How the map works** (the short walkthrough shown the first time).
  - **On the road now** lists the drivers whose page uploaded in the last 10 minutes (with radio, drive, last signal, how long ago their newest position was taken and how many receptions came in), refreshed every 30 seconds, and puts each on the map with their name; the target button flies the map there. This follows uploads, so it lags by the page's upload interval; it is not a live position feed. The group and radio selects narrow the map further.
  - **View as** (owner only): pick a driver, or a group, and the map shows exactly what that driver (or the group's members together) would see on their page, with a line saying so and **Back to everything**. What lives only in their browser (their ignore list, targets and stored view) is not imitated.
- **Reports** tab: every driver's drives, with the same rename, notes, split, merge and delete as a driver has for their own, and the same reports, share cards and exports over the picked drives or a filter (user, group, radio, window). Changing a filter clears the picked drives. A refused export shows the server's message. The owner always sees and manages everything.
- **Drivers** tab: the drivers (visibility per user: **own data only** (default), **my groups**, or **all drivers**; you always see everything), Disabled, Delete, their radios (Remove), the groups and who is in them, when each driver last logged in, **Set password** (RTFM-EV sends no mail, so this is the reset: at least 10 characters, and the driver's sessions end), **View the map as** a driver or a group, and the **audit log**: the newest 100 entries of who did what (logins and refused logins by the username typed, logouts, registrations, radios added and removed, user and group changes, password sets, drive edits). No password, token or packet goes in the log; it keeps its newest 10,000 entries.
- **Retention**: Settings > Data and storage > Data retention gets a "Wardrive receptions and tracks" row (default 0 = keep forever).

Access:

- `/wardrive/` and `/api/wardrive/` are reachable **without** the main Basic login (they use wardrive accounts). Everything else, including the owner admin under `/api/wardrive-admin/`, stays behind it.
- **Set the main login** (`MESHCORE_BASIC_AUTH_USERNAME` / `MESHCORE_BASIC_AUTH_PASSWORD`). Without it, anyone who can open the wardrive page can also open this app and your home radio. RTFM-EV still starts, but logs a warning at startup and shows one in Settings > Wardrive.
- The page needs **HTTPS** for Bluetooth and GPS (see [HTTPS](#https)). Over Tailscale, `tailscale serve --bg 8000` gives the app an HTTPS address on your tailnet (`https://<machine>.<tailnet>.ts.net/`).
- Not available in multi-radio mode (`MESHCORE_MULTI_RADIO=true`); startup logs a warning if both are set.

## Systemd Service

On Linux systems, this is the recommended installation method if you want RemoteTerm set up as a persistent systemd service that starts automatically on boot and restarts automatically if it crashes. Run the installer script from the repo root. It runs as your current user, installs from wherever you cloned the repo, and prints a quick-reference cheatsheet when done - no separate service account or path juggling required.

```bash
bash scripts/setup/install_service.sh
```

You can also rerun the script later to change transport or auth settings. If the service is already running, the installer stops it, rewrites the unit file, reloads systemd, and starts it again with the new configuration.

## SNMP agent

RTFM-EV can answer SNMP requests so a monitoring system can poll it like an observer firmware node. It is off by default. Turn it on in **Settings > Integrations > SNMP agent**, where you also set the UDP port (default 161) and the community (default `public`).

- Protocol: SNMPv2c, read-only (GET, GETNEXT, GETBULK). SNMPv1 and SNMPv3 are not spoken.
- OIDs: the same 22 scalars as the firmware, under `1.3.6.1.4.1.99999` (a temporary, unregistered enterprise number that the firmware uses too).
- Docker: publish the UDP port next to the web port:

  ```yaml
  ports:
    - "8000:8000"
    - "161:161/udp"
  ```

- Without Docker: a port below 1024 needs root. Pick a higher port, for example 1161, or grant the capability yourself. The settings card shows the bind error when the port cannot be opened.
- Test it from another machine:

  ```bash
  snmpwalk -v2c -c public <host> 1.3.6.1.4.1.99999
  ```

What differs from a firmware node:

| Group | On this host |
|-------|--------------|
| System, radio | From the connected radio and its 60 second stats sample. `0` or empty before the first sample or with no radio |
| MQTT | Connected slots = connected MQTT integrations. Queue depth and skipped publishes are always `0` |
| Memory | The host's available memory, capped at 2147483647 because the OIDs are 32-bit. `0` where `/proc/meminfo` does not exist. PSRAM is `0` |
| Network | WiFi RSSI is always `-127` |

SNMPv2c is not encrypted and the community is the only check. Anyone who can reach the port and knows the community can read these values, so set your own community and do not expose the port to the internet.

## Observer poll readings

Observer repeaters running the DMC / agessaman poll firmware (testing channel only)
log in to nearby repeaters as a guest, read their battery, temperature and status,
and publish each reading over MQTT, signed with the observer's own key. RTFM-EV can
read those messages and add them to the repeater telemetry history, so a repeater's
charts fill in even when your own radio never polls it. It never transmits for this.

Add it under **Settings > Integrations > Add Integration > Observer poll readings**:

| Field | Meaning |
|-------|---------|
| Broker host, port, transport, user, password, TLS | The broker the observers publish to (often your own broker in the firmware's Local mode) |
| Topic prefix | Default `meshcore` |
| Region (IATA) | Three letters, or blank for every region |
| Only these observers | Optional observer public keys, one per line. Blank accepts any observer whose signature verifies |

Topics: `<prefix>/<IATA or +>/+/telemetry` (readings) and `<prefix>/<IATA or +>/+/pollkey`
(the retained polling-key binding).

A reading is stored only when all of these hold:

- the JSON is strict (no duplicate keys, `NaN` or `Infinity`) and every signed field has
  its exact shape, with temperature and SNR at one decimal at most;
- the Ed25519 signature by the observer's key over `corescope-reading/v2|...` verifies
  (readings from the two days of builds that signed `corescope-reading/v1` are refused);
- `sampled_at` is at most an hour old and at most 300 s ahead of this host's clock;
- it is newer than the last stored reading from that observer for that repeater;
- the repeater is a repeater or room server in your contacts.

Each stored point is marked as an observer poll in the telemetry chart tooltip, with
the observer's name, its SNR / RSSI to the repeater, the login access the repeater
granted, and whether the polling key in the reading matched a binding that verified
with both the observer key and the polling key. The integration editor lists every
observer seen, its reading count and its binding state.

What a valid signature proves: the observer holding that key published these values.
It does not prove the repeater measured them. The standard is a draft
([CoreScope#2502](https://github.com/Kpa-clawbot/CoreScope/issues/2502)); RTFM-EV
reads only its core (readings and bindings), not claims or the HTTP extension.

## Companion bridge (MeshCore apps)

With `MESHCORE_COMPANION_BRIDGE_ENABLED=true` RTFM-EV acts as a WiFi companion radio for the MeshCore app (or any other client of the companion protocol). The app connects to RTFM-EV over TCP instead of to the radio, so the radio keeps a single owner and you can chat from your phone while RTFM-EV stays connected.

What the app gets:

- Your radio's name, key, location and radio settings, as if it were connected to the radio.
- RTFM-EV's contacts (favorites first, then the most recently heard, up to `MESHCORE_COMPANION_BRIDGE_MAX_CONTACTS`) and channels (Public first, then favorites, then by name, up to 40). The channel numbers are fixed while the app stays connected.
- The direct and channel messages RTFM-EV receives while the app is connected (up to 256 waiting per app).
- Sending: direct and channel messages go out through RTFM-EV's normal send path, so they show in RTFM-EV too; a delivered DM is confirmed back to the app.
- The radio's real protocol version (in `DEVICE_INFO`), so an app enables the same features it would on a direct connection.
- The radio's pushes as the radio sends them: adverts, path updates, login results, status, telemetry and binary responses, path discovery, trace data, RX log, control data and raw data.
- Every other companion command, carried out by RTFM-EV itself (RTFM-EV stays the only program that talks to the radio, one command at a time):
  - Reads: statistics, battery and storage, device time, tuning, custom vars, auto-add config, advert paths, allowed repeat frequencies, default flood scope, contact export and lookup.
  - Mesh actions: self advert (zero hop or flood), login and logout, status and telemetry requests (remote and own), binary and anonymous requests (neighbours, ACL, owner info, regions, sensor min/max/avg), remote CLI and the radio's own CLI, trace and path discovery, share contact, channel data (flood only), control data, raw data and raw packets, signing.
  - Contact and channel changes: add, update, remove and import a contact, reset its path, set or clear a channel. These change RTFM-EV's own lists, so RTFM-EV and the app show the same contacts and channels. Clearing or overwriting a channel slot deletes that channel from RTFM-EV; the Public channel cannot be deleted. A `#channel` must use the key RTFM-EV derives from its name.
  - Radio settings: name, position, frequency/bandwidth/SF/CR, TX power, path hash mode, other params, tuning, custom vars, auto-add config, default flood scope. They go through the same code as RTFM-EV's own radio settings page. An app cannot switch client repeat on or off. A flood scope an app sets applies to that app's own requests only; RTFM-EV's own scope is put back right after.
  - **Dangerous commands: private key export and import, reboot and factory reset.** Anyone who can reach the bridge port can run them, with no password: a factory reset wipes the radio (contacts, channels, identity), a key import replaces the radio's identity, and a key export hands out the key that signs everything your node sends. Key export also needs `MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT=true` (the same switch as the web API); without it the app gets a "disabled" answer.

Not handled: the BLE PIN (`SET_DEVICE_PIN`). Setting the device time is accepted and ignored, because RTFM-EV keeps the radio clock itself.

Set `MESHCORE_COMPANION_BRIDGE_ALLOW_SEND=false` to make the bridge read-only: every command that changes or transmits anything is refused (the app gets an "unsupported" answer), and so are key export and signing. Apps can still read, receive messages and see pushes.

The bridge listens on `127.0.0.1:5000` by default, so only the same machine can connect. For a phone on your network, set `MESHCORE_COMPANION_BRIDGE_HOST=0.0.0.0` and publish the port:

```yaml
ports:
  - "8000:8000"
  - "5000:5000"
environment:
  MESHCORE_COMPANION_BRIDGE_ENABLED: "true"
  MESHCORE_COMPANION_BRIDGE_HOST: "0.0.0.0"
```

Then, in the MeshCore app, connect over TCP / WiFi to the RTFM-EV host and port 5000. **Settings > Integrations > Companion bridge** shows whether it runs and which apps are connected.

Like the firmware's own TCP interface, the bridge has no password and no encryption, and whoever connects can send through your radio, change its settings, export or replace its key, reboot it or factory reset it. Keep it on a trusted local network or a closed virtual network (VPN or tailnet) and never expose the port to the internet. Use `MESHCORE_COMPANION_BRIDGE_ALLOW_SEND=false` when apps only need to read. At most 4 apps can connect at once. With `MESHCORE_MULTI_RADIO`, `MESHCORE_COMPANION_BRIDGE_ENABLED`, `_HOST` and `_PORT` are not passed on to the radios; set them in a radio's `env` in `data/radios.json`, with its own port.

## TAK Stream (ATAK / WinTAK)

### Seeing ATAK users in RTFM-EV

The ATAK plugin for MeshCore ([TAK-MESHCORE](https://github.com/atakmaps/TAK-MESHCORE)) talks on a private channel named `ATAK_DATA`. Its key is published in the plugin's source. Add it as a private channel:

- Name: `ATAK_DATA`
- Key: `A3741E6A529CCF31D04B89FE1763B82D`

RTFM-EV then decodes what the ATAK users send: positions go to the map's **Trackers** overlay, GeoChat lines appear in the channel, and shared map objects show as pins. If the ATAK users set an encryption passphrase in the plugin, their traffic cannot be read; it is only counted, and the Trackers overlay says how many messages could not be read. MeshCore SAR fast-GPS beacons are decoded on any channel you have added.

MeshCoreNG GPS trackers send their position reports on a channel with a fixed key and no name. To see them, add a private channel with any name and this key:

- Key: `5F303AC5075F800F0F47113199D51053`

Their reports then show on the **Trackers** overlay with the node's name. The older MeshCoreNG Location packets (payload type 0x0D) are not encrypted and show there without a channel. These decoders were written from the source of the projects and have not been checked against captured traffic yet.

### Feeding ATAK / WinTAK from RTFM-EV

Set `MESHCORE_TAK_STREAM_ENABLED=true` and restart. RTFM-EV then listens on TCP port 8088 (`MESHCORE_TAK_STREAM_PORT`) and streams Cursor-on-Target events: your positioned nodes (heard in the last hour), ATAK, SAR and MeshCoreNG trackers and MeshCore TEAM beacons (last 15 minutes) and ATAK map objects. A client gets everything on connect and again every 30 seconds, plus new trackers as they are decoded. Whatever a client sends is ignored; nothing reaches the mesh.

- Docker: publish the port next to the web port:

  ```yaml
  ports:
    - "8000:8000"
    - "8088:8088"
  environment:
    MESHCORE_TAK_STREAM_ENABLED: "true"
  ```

- In ATAK or WinTAK, add a network input (streaming input) with protocol **TCP**, the RTFM-EV host as address and port 8088. The menu path differs between versions; look for the inputs list in the network settings.
- **Settings > Integrations > TAK Stream** shows whether it runs and how many clients are connected.

The stream has no password and no encryption, and it carries node and tracker positions. Keep the port on a trusted network and never expose it to the internet. At most 16 clients can connect; a client that stops reading is disconnected.

With `MESHCORE_MULTI_RADIO`, the gateway does not pass `MESHCORE_TAK_STREAM_*` on to the radios, because they would all try to open the same port. To stream a radio, set `MESHCORE_TAK_STREAM_ENABLED=true` and its own `MESHCORE_TAK_STREAM_PORT` in that radio's `env` in `data/radios.json`, and publish each port.

## Debug Logging And Bug Reports

If you're experiencing issues or opening a bug report, please start the backend with debug logging enabled. Debug mode provides a much more detailed breakdown of radio communication, packet processing, and other internal operations, which makes it significantly easier to diagnose problems.

```bash
MESHCORE_LOG_LEVEL=DEBUG uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

You can also navigate to `/api/debug` (or go to Settings -> About and links -> "Open debug support snapshot" at the bottom). This debug block contains information about the operating environment, expectations around keys and channels, and radio status. It also includes the most recent logs. **Non-log information reveals no keys, channel names, or other privilege information beyond the names of your integrations. The logs, however, may contain channel names or keys (but never your private key).** If you do not wish to include this information, copy up to the `STOP COPYING HERE` marker in the debug body.

## Customisation And Branding

The appearance controls live in Settings -> Appearance and accessibility, under the
Customisation heading and the branding block below it.

- **Themes**: the swatch grid selects the colour theme (per-device). Four CRT
  phosphor themes sit in the grid alongside the rest: **CRT Green**, **CRT
  Amber**, **CRT White**, and **CRT Blue** (C64), each applying a monochrome
  phosphor palette. **MCEU Light** and **MCEU Dark** follow the look of the EU
  MeshCore Analyzer (its "Atlas" design): warm paper or near-black ground,
  raised cards, a blue accent, large rounded corners and the analyzer's fonts
  (Bricolage Grotesque, Figtree, JetBrains Mono, served by the app itself). On
  desktop they also use the analyzer's shell: the app name, a "Search anything"
  button (the command palette, Ctrl+K / Cmd+K) and the Settings, chat window,
  language and theme controls sit in a full-height sidebar, and the top bar
  shrinks to a radio-status bar above the page. On phones a bottom tab bar
  replaces the menu button: **Chats** opens the conversation list, **Map** and
  **My Node** go to their page, and **More** opens the tools together with
  Settings, chat window, language and theme. Chat messages are cards under
  these themes: sender and time on top, the text, then hop count, region and
  delivery mark as a row of chips. Pages open with a larger title without a
  rule under it, and bordered panels and stat tiles are raised cards.
- **Accessibility**: two per-browser settings that work on top of every theme.
  **Colourblind mode** (Off, protan, deutan, tritan) swaps the status colours,
  the map's SNR ramp, node recency and role colours, hop and route colours and
  the colours that tell chart series apart for a palette that type of colour
  vision can tell apart; role colours you picked yourself are kept, and Off
  looks exactly as before. **Reading font** (Theme default, OpenDyslexic,
  Atkinson Hyperlegible, Lexend) replaces the theme's text font; code and
  packet data keep their fixed-width font.
- **CRT screen effects**: scanline, phosphor-glow, screen-curvature, and flicker
  toggles that sit beneath the theme grid. They are a universal overlay: they
  work on top of any theme, not only the CRT ones. They default on when a CRT
  theme is selected and off otherwise, and any explicit toggle then persists
  across themes. Flicker is disabled automatically when the browser requests
  reduced motion. A "tint the map to the CRT colour" option recolours the Nova
  Dark map basemap to match the active phosphor (applies only while a CRT theme
  is selected and Nova Dark is the chosen map layer). CRT choices are per-device
  (stored in the browser), like the theme selection.
- **Branding**: rename the top-bar "RTFM-EV" wordmark, hide it, or upload a
  custom icon (PNG/SVG/ICO/JPEG, up to 128 KB). Branding is stored server-side,
  so it is shared across every device that connects to the instance. Leaving the
  name empty restores "RTFM-EV"; removing the icon restores the built-in logo.
  The browser tab title and favicon follow the same name and icon (the unread
  badge is drawn over a custom icon too); hiding the navbar name does not hide
  it from the tab title. The name is also used for the installed-app (PWA)
  name and the iOS home-screen title; the installed-app icon stays the
  built-in logo. Already-installed apps may keep the old name until the
  browser refreshes the manifest or the app is reinstalled.

## Development Notes

For day-to-day development, see [CONTRIBUTING.md](CONTRIBUTING.md).

Windows note: I've seen an intermittent startup issue like `"Received empty packet: index out of range"` with failed contact sync. I can't figure out why this happens. The issue typically resolves on restart. If you can figure out why this happens, I will buy you a virtual or iRL six pack if you're in the PNW. As a former always-windows-girlie before embracing WSL2, I despise second-classing M$FT users, but I'm just stuck with this one.
