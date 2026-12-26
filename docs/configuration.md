# Configuration

RTFM-EV has two kinds of settings:

- **Server settings** are environment variables with the `MESHCORE_` prefix, read once when the server starts. They choose the radio connection, the database, the login and a few features that open network ports or change how the server talks to the radio. This page lists all of them.
- **App settings** are everything under **Settings** in the app. They are stored in the database, in the radio or in your browser, and each settings group shows which with a badge (This browser, Server or Radio). See [Interface and settings](features/interface-and-settings.md#settings).

How to set environment variables depends on how you run it: on the command line or in the systemd unit for a [source install](install/source.md), under `environment:` in [`docker-compose.yml`](install/docker.md), or not at all for the [Home Assistant add-on](install/home-assistant-addon.md), which has its own options.

The source of truth for this list is `app/config.py`.

## Radio connection

Set exactly one transport. With none set, the server looks for a serial radio by itself. With more than one set, the server refuses to start.

| Variable | Default | Effect |
|---|---|---|
| `MESHCORE_SERIAL_PORT` | (auto-detect) | Serial port of the radio, for example `/dev/ttyUSB0` or `COM8` |
| `MESHCORE_SERIAL_BAUDRATE` | `115200` | Serial baud rate |
| `MESHCORE_TCP_HOST` | (empty) | Address of a TCP (WiFi) companion radio |
| `MESHCORE_TCP_PORT` | `5000` | TCP port of the radio |
| `MESHCORE_BLE_ADDRESS` | (empty) | Bluetooth LE address of the radio |
| `MESHCORE_BLE_PIN` | (empty) | Bluetooth PIN, 1 to 6 digits. Required when `MESHCORE_BLE_ADDRESS` is set; the server refuses to start with another value. In Docker, put it in quotes so a leading zero is kept |

## Server, storage and logging

| Variable | Default | Effect |
|---|---|---|
| `MESHCORE_DATABASE_PATH` | `data/meshcore.db` | Path of the SQLite database |
| `MESHCORE_SQLITE_CACHE_KB` | `0` (automatic) | SQLite page cache per database connection in KB. The app opens 4 connections. Automatic gives 64 MB each on hosts with 3 GB of memory or more (or when memory cannot be read) and less on small hosts, for example 112 MB in total on a 1 GB Raspberry Pi. Inside a container the container's memory limit counts. Set `64000` to keep 64 MB per connection everywhere. The sizes in use are logged at start. |
| `MESHCORE_LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING` or `ERROR` |
| `MESHCORE_ACCESS_LOG` | `all` | Per-request access log lines, most of the log volume while a browser is open. `all`: every request. `quiet`: leave out successful (below 400) GET and HEAD lines, which are mostly polling; other methods and every error line stay. `off`: no access lines. `MESHCORE_LOG_LEVEL=WARNING` also hides access lines, but hides the app's INFO lines too. In a request line a key is cut to its first eight characters, and the values of `url` and `q` (a previewed link, search words) show as `***`. |
| `MESHCORE_UPDATE_CHECK_ENABLED` | `true` | Check GitHub (the answer is kept for 6 hours) whether a newer build of this fork exists and show a dot on the Settings button. `false` stops the outbound request. |

## Login and security

See [Security](security.md) before you open the app to more than your own machine.

| Variable | Default | Effect |
|---|---|---|
| `MESHCORE_BASIC_AUTH_USERNAME` | (empty) | HTTP Basic auth user name for the whole app. Set together with the password, or the server refuses to start. |
| `MESHCORE_BASIC_AUTH_PASSWORD` | (empty) | HTTP Basic auth password. Set together with the user name. |
| `MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT` | `false` | Let `GET /api/radio/private-key` return the radio's private key as hex, for backup or migration. See [Private key export](#private-key-export). |
| `MESHCORE_FLEET_VAULT_ENABLED` | `false` | Switch on the fleet key vault, which stores private keys and passwords encrypted under a passphrase. Read [Fleet key vault](features/network-and-assets.md#fleet-key-vault) first. |
| `MESHCORE_VAPID_SUBJECT` | `mailto:noreply@meshcore.local` | Contact claim sent with Web Push (`mailto:` or `https:`). Apple rejects the default `.local` address, so set a real one for push on iOS and Safari. |

## Features with their own switch

| Variable | Default | Effect |
|---|---|---|
| `MESHCORE_HOST_REPEATER_ENABLED` | `false` | Server half of the switch that lets the [host repeater](features/protection.md#host-repeater) forward packets for real. Shadow mode does not need it. |
| `MESHCORE_MULTI_RADIO` | `false` | Run several radios at once, one workspace per radio (experimental). Start `app.asgi:app`. See [Multiple radios](multiple-radios.md). |
| `MESHCORE_WARDRIVE` | `false` | Switch on the [wardrive plugin](features/wardrive.md): the `/wardrive/` page, wardrive accounts, Settings > Wardrive and the Wardrive tool. Keep Basic auth on with it. |
| `MESHCORE_METRICS_ENABLED` | `false` | Serve `GET /api/metrics` for Prometheus. Off: the endpoint answers 404. See [Metrics and API](integrations/metrics-and-api.md). |
| `MESHCORE_MCP_ENABLED` | `false` | Serve a read-only MCP endpoint at `/mcp` for AI clients. Off: it answers 404. Not with multiple radios. See [AI clients (MCP)](integrations/mcp.md). |
| `MESHCORE_MCP_TOKEN` | *(none)* | Token those clients send, at least 32 characters. Required when the endpoint is on. |
| `MESHCORE_MCP_PRIVATE_CHANNELS` | `false` | Let AI clients read private channels too |
| `MESHCORE_TAK_STREAM_ENABLED` | `false` | Serve a plaintext Cursor-on-Target feed for ATAK and WinTAK. See [TAK](integrations/tak.md). |
| `MESHCORE_TAK_STREAM_HOST` | `0.0.0.0` | Address the TAK Stream listens on |
| `MESHCORE_TAK_STREAM_PORT` | `8088` | TCP port of the TAK Stream |
| `MESHCORE_COMPANION_BRIDGE_ENABLED` | `false` | Let a MeshCore companion app connect to RTFM-EV over TCP as if it were the radio. See [Companion bridge](integrations/companion-bridge.md). |
| `MESHCORE_COMPANION_BRIDGE_HOST` | `127.0.0.1` | Address the bridge listens on. `0.0.0.0` for the LAN. |
| `MESHCORE_COMPANION_BRIDGE_PORT` | `5000` | TCP port of the bridge |
| `MESHCORE_COMPANION_BRIDGE_ALLOW_SEND` | `true` | `false`: apps can read but not send or change anything through the bridge |
| `MESHCORE_COMPANION_BRIDGE_MAX_CONTACTS` | `500` | Most contacts handed to an app (favorites first, then the most recently heard) |

## Catalog sources

The community catalogs behind the pick lists. Leave them empty to use the built-in defaults; set them to use a fork of a catalog.

| Variable | Default | Effect |
|---|---|---|
| `MESHCORE_CATALOG_CHANNELS_BASE_URL` | `https://raw.githubusercontent.com/marcelverdult/meshcore-channels/main` | Base URL of the community channel catalog behind Channel Registry > **From catalog**. `channels-by-country.json` is read from it. |
| `MESHCORE_CATALOG_REGIONS_BASE_URL` | `https://raw.githubusercontent.com/marcelverdult/meshcore-regions/main` | Base URL of the community region catalog behind Settings > Radio > Known regions > **From community catalog**. `index.json` is read from it. |
| `MESHCORE_CATALOG_MCCL_URL` | `https://raw.githubusercontent.com/Elektr0Vodka/MCCL/main/list_nl/channel-rainbow.json` | The MCCL masterlist JSON (`{"#name": "<hex key>"}`) behind the **MCCL masterlist** source of Channel Registry > **From catalog** |

## Radio workarounds

For radios that behave oddly. Leave them off unless you see the problem they address; [Troubleshooting](troubleshooting.md) says when.

| Variable | Default | Effect |
|---|---|---|
| `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK` | `false` | Poll the radio for messages every 10 seconds, on top of radio events. See [Messages missing](troubleshooting.md#messages-on-the-radio-never-show-up). |
| `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE` | `false` | Write the channel to the radio before every channel send instead of reusing slots. Adds about 500 ms per send. See [Wrong channel slot](troubleshooting.md#channel-messages-go-out-on-the-wrong-channel). |
| `MESHCORE_LOAD_WITH_AUTOEVICT` | `false` | Let the radio evict its oldest contact when its contact table is full. See [Contact loading issues](troubleshooting.md#contact-loading-issues). |
| `MESHCORE_SKIP_POST_CONNECT_SYNC` | `false` | After connecting, skip the contact and channel sync, the advert, draining queued messages and the periodic background tasks (sync, adverts, TEAM beacon, message polling, telemetry collection). Meant for diagnosis. |
| `__CLOWNTOWN_DO_CLOCK_WRAPAROUND` | `false` | Highly experimental. Note: no `MESHCORE_` prefix. See [Clock stuck in the future](troubleshooting.md#radio-clock-stuck-in-the-future). |

## Set by the add-on or the gateway

Do not set these by hand.

| Variable | Set by |
|---|---|
| `MESHCORE_HA_ADDON` | The Home Assistant add-on. Makes the app read `/data/options.json` and store the database in `/data`. |
| `MESHCORE_HA_ALLOW_DIRECT` | The add-on option `allow_direct_access` |
| `MESHCORE_WORKER_TOKEN` | The multi-radio gateway, for each radio process it starts |
| `MESHCORE_ADDED_RADIO` | The multi-radio gateway, for every radio after the first. A database that process creates does not get the theme of a new install. |

## Private key export

`MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT=true` enables `GET /api/radio/private-key`, which returns the radio's private key as hex. The key is read from the radio on connect and kept in memory only; it is never written to disk. Only switch this on, on a trusted network, when you need the key. Without it, a config export under Settings > Radio leaves the private key out and says so.

Importing a key with `PUT /api/radio/private-key` always works, whatever this setting: it is write-only and does not reveal key material.
