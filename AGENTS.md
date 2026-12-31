# RemoteTerm for MeshCore

## Important Rules

**NEVER make git commits.** A human must make all commits. You may stage files and prepare commit messages, but do not run `git commit`.

If instructed to "run all tests" or "get ready for a commit" or other summative, work ending directives, run:

```bash
./scripts/quality/all_quality.sh
```

This is the repo's end-to-end quality gate. It runs backend/frontend autofixers first, then type checking, tests, and the standard frontend build. All checks must pass green, and the script may leave formatting/lint edits behind.

## Overview

A web interface for MeshCore mesh radio networks. The backend connects to a MeshCore-compatible radio over Serial, TCP, or BLE and exposes REST/WebSocket APIs. The React frontend provides real-time messaging and radio configuration.

**For detailed component documentation, see these primary AGENTS.md files:**
- `app/AGENTS.md` - Backend (FastAPI, database, radio connection, packet decryption)
- `frontend/AGENTS.md` - Frontend (React, state management, WebSocket, components)

**Interop references:**
- `docs/sources-of-truth.md` - Canonical upstream repos for the firmware (official MeshCore, DMC Repeater / DMC-MQTT-Repeater, meshcomod, OpenHop) and tooling RTFM-EV interoperates with. Verify wire formats, CLI verbs, MQTT payloads, and URL schemes here.
- `docs/parity-audit.md` - Parity/gap audit against the official app and DMC firmware, with the prioritized backlog status (§7).
- User documentation: `README.md` is the short front page; the rest is in `docs/` (index `docs/README.md`: install, configuration, security, backup, troubleshooting, multiple radios, `docs/features/`, `docs/integrations/`). `README_ADVANCED.md` and `README_HA.md` are pointer pages that keep old links and anchors working; do not add content there. `python3 scripts/build/check_doc_links.py` checks every relative link, image and heading anchor in the docs (also run by `tests/test_check_doc_links.py`).
- Public docs site (GitHub Pages): `.github/workflows/pages.yml` publishes `README*.md`, the user docs in `docs/` and the User Guide (`frontend/src/content/manual/*.md`) on every push to `main` that touches them. The contributor material in `docs/` (`agents/`, `design/`, `parity-audit.md`, `sources-of-truth.md`; list `DOCS_NOT_PUBLISHED`) is not published; links to other repo files point at GitHub. Details in `scripts/build/stage_pages_site.py`.
- Images and releases: `.github/workflows/publish-docker.yml` builds amd64 + arm64 to `ghcr.io/elektr0vodka/rtfm-ev`. Versions come from `scripts/addon_version.py`. Every push to `main` tags `latest`, `sha-<short>`, `edge` and the numeric add-on version `<base>.<a>.<b>.<run>` (`3.18.0-EV.0.2` -> `3.18.0.0.2.412`); a tag `v<version>` (must equal `pyproject` version + `FORK_VERSION_SUFFIX` in `app/version_info.py`) tags `<version>`, the numeric `<base>.<a>.<b>` and `stable`. Any other ref fails (no publishing from feature branches). Add-on versions are numbers only: HA Core offers an update only when AwesomeVersion orders latest > installed, and it does not order `-EV.x` strings. Its `bump-ha-addon` job then sets the version in the Home Assistant add-on repo `Elektr0Vodka/RTFM-EV-hassio` (`rtfm-ev-edge/` or `rtfm-ev/` `config.yaml`, via `scripts/set_addon_version.py`; secret `HA_ADDON_REPO_TOKEN`). To release: bump `FORK_VERSION_SUFFIX`, commit, tag `v<version>`, push the tag. Add-on mode itself: `app/AGENTS.md` "Home Assistant add-on mode".
- `docs/agents/` - Agent workflow notes: pre-push CI checks (`ci-checks.md`), issue tracker, triage labels, and domain-doc conventions.
- `docs/plans/` and `docs/superpowers/` - Local-only planning backlog and per-feature spec/plan notes. These are git-ignored (kept on disk, not tracked), so they are present only in local checkouts that have them.

Ancillary AGENTS.md files which should generally not be reviewed unless specific work is being performed on those features include:
- `app/fanout/AGENTS_fanout.md` - Fanout bus architecture (MQTT, webhooks, Apprise, SQS)
- `frontend/src/components/visualizer/AGENTS_packet_visualizer.md` - Packet visualizer (force-directed graph, advert-path identity, layout engine)

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend (React)                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐ │
│  │ StatusBar│  │ Sidebar  │  │MessageList│  │  MessageInput   │ │
│  └──────────┘  └──────────┘  └──────────┘  └──────────────────┘ │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │      CrackerPanel (global collapsible, WebGPU cracking)    │ │
│  └────────────────────────────────────────────────────────────┘ │
│                           │                                     │
│                    useWebSocket ←──── Real-time updates         │
│                           │                                     │
│                      api.ts ←──── REST API calls                │
└───────────────────────────┼─────────────────────────────────────┘
                            │ HTTP + WebSocket (/api/*)
┌───────────────────────────┼──────────────────────────────────────┐
│                      Backend (FastAPI)                           │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐  ┌────────────┐    │
│  │ Routers  │→ │ Services │→ │ Repositories │→ │  SQLite DB │    │
│  └──────────┘  └──────────┘  └──────────────┘  └────────────┘    │
│        ↓                         │                ┌───────────┐  │
│  ┌──────────────────────────┐    └──────────────→ │ WebSocket │  │
│  │ Radio runtime seam +     │                     │  Manager  │  │
│  │ RadioManager lifecycle   │                     └───────────┘  │
│  │ / event adapters         │                                    │
│  └──────────────────────────┘                                    │
└───────────────────────────┼──────────────────────────────────────┘
                            │ Serial / TCP / BLE
                     ┌──────┴──────┐
                     │ MeshCore    │
                     │   Radio     │
                     └─────────────┘
```

### Multi-radio mode (opt-in)

With `MESHCORE_MULTI_RADIO=true`, `app.asgi:app` serves a gateway (`app/gateway/`) instead of the app. The gateway runs this same single-radio app once per radio as a subprocess, each with its own database and transport, and forwards `/r/<key>/...` to the right one. Nothing in the core app knows about other radios; everything that spans radios (radio list, shared channel list, unread totals) lives in the gateway, and the frontend side in `frontend/src/gateway/`. See the "Multi-radio gateway" section in `app/AGENTS.md` and "Multi-radio mode" in `frontend/AGENTS.md`.

## Feature Priority

**Primary (must work correctly):**
- Sending and receiving direct messages and channel messages
- Accurate message display: correct ordering, deduplication, pagination/history loading, and real-time updates without data loss or duplicates
- Accurate ACK tracking, repeat/echo counting, and path display
- Historical packet decryption (recovering incoming messages using newly-added keys)
- Outgoing DMs are stored as plaintext by the send endpoint - no decryption needed

**Secondary:**
- Channel key cracker (WebGPU brute-force)
- Repeater management (telemetry, CLI commands, ACL)

**Tertiary (best-effort, quality-of-life):**
- Raw packet feed - a debug/observation tool ("radio aquarium"); interesting to watch or copy packets from, but not critical infrastructure
- Map view - visual display of node locations from advertisements
- Network visualizer - force-directed graph of mesh topology
- Fanout integrations (MQTT, webhooks, Apprise, SQS) - see `app/fanout/AGENTS_fanout.md`
- Read state tracking / mark-all-read - convenience feature for unread badges; no need for transactional atomicity or race-condition hardening

## Error Handling Philosophy

**Background tasks** (WebSocket broadcasts, periodic sync, contact auto-loading, etc.) are fire-and-forget. Start them with `run_in_background()` (`app/background_tasks.py`), never with a bare `asyncio.create_task(...)` whose result is discarded: the event loop keeps only a weak reference, so such a task can be garbage-collected halfway (`tests/test_background_tasks.py` checks this). The helper also logs exceptions to the backend logs, which is sufficient for debugging. If there's a convenient way to bubble an error to the frontend (e.g., via `broadcast_error` for user-actionable problems), do so, but this is minor and best-effort.

Radio startup/setup is one place where that frontend bubbling is intentional: if post-connect setup hangs past its timeout, the backend both logs the failure and pushes a toast instructing the operator to reboot the radio and restart the server.

## Key Design Principles

1. **Store-and-serve**: Backend stores all packets even when no client is connected
2. **Parallel storage**: Messages stored both decrypted (when possible) and as raw packets
3. **Extended capacity**: Server stores contacts/channels beyond radio limits (~350 contacts, ~40 channels)
4. **Real-time updates**: WebSocket pushes events; REST for actions; optional MQTT forwarding
5. **Offline-capable**: Radio operates independently; server syncs when connected
6. **Auto-reconnect**: Background monitor detects disconnection and attempts reconnection

## Code Ethos

- Prefer fewer, stronger modules over many tiny wrapper files.
- Split code only when the new module owns a real invariant, workflow, or contract.
- Avoid "enterprise" indirection layers whose main job is forwarding, renaming, or prop bundling.
- For this repo, "locally dense but semantically obvious" is better than context scattered across many files.
- Use typed contracts at important boundaries such as API payloads, WebSocket events, and repository writes.
- Refactors should be behavior-preserving slices with tests around the moved seam, not aesthetic reshuffles.

## Intentional Security Design Decisions

The following are **deliberate design choices**, not bugs. They are documented in the README with appropriate warnings. Do not "fix" these or flag them as vulnerabilities.

1. **No CORS restrictions**: The backend allows all origins (`allow_origins=["*"]`). This lets users access their radio from any device/origin on their network without configuration hassle.
2. **Minimal optional access control only**: The app has no user accounts, sessions, authorization model, or per-feature permissions. Operators may optionally set `MESHCORE_BASIC_AUTH_USERNAME` and `MESHCORE_BASIC_AUTH_PASSWORD` for app-wide HTTP Basic auth, but this is only a coarse gate and still requires HTTPS plus a trusted network posture.

The upstream Python bot system (user code run via `exec()`) was removed from this fork; there is no server-side code-execution feature.

## Intentional Packet Handling Decision

Raw packet handling uses two identities by design:
- **`id` (DB packet row ID)**: storage identity from payload-hash deduplication (path bytes are excluded), so repeated payloads share one stored raw-packet row.
- **`observation_id` (WebSocket only)**: realtime observation identity, unique per RF arrival, so path-diverse repeats are still visible in-session.

Frontend packet-feed consumers should treat `observation_id` as the dedup/render key, while `id` remains the storage reference.

Channel metadata updates may also fan out as `channel` WebSocket events (full `Channel` payload) so clients can reflect local-only channel state such as regional flood-scope overrides without a full refetch.

## Contact Advert Path Memory

To improve repeater disambiguation in the network visualizer, the backend stores recent unique advertisement paths per contact in a dedicated table (`contact_advert_paths`).

- This is independent of raw-packet payload deduplication.
- Paths are keyed per contact + path + hop count, with `heard_count`, `first_seen`, and `last_seen`.
- Only the N most recent unique paths are retained per contact (currently 10).
- See `frontend/src/components/visualizer/AGENTS_packet_visualizer.md` § "Advert-Path Identity Hints" for how the visualizer consumes this data.

## Path Hash Modes

MeshCore firmware can encode path hops as 1-byte, 2-byte, or 3-byte identifiers.

- `path_hash_mode` values are `0` = 1-byte, `1` = 2-byte, `2` = 3-byte.
- `GET /api/radio/config` exposes both the current `path_hash_mode` and `path_hash_mode_supported`.
- `PATCH /api/radio/config` may update `path_hash_mode` only when the connected firmware supports it.
- Contact routing now uses canonical route fields: `direct_path`, `direct_path_len`, `direct_path_hash_mode`, plus optional `route_override_*`.
- The contact/API surface also exposes backend-computed `effective_route`, `effective_route_source`, `direct_route`, and `route_override` so send logic and UI do not reimplement precedence rules independently.
- Legacy `last_path`, `last_path_len`, and `out_path_hash_mode` are no longer part of the contact model or API contract.
- Route precedence for direct-message sends is: explicit override, then learned direct route, then flood.
- The learned direct route is sourced from radio contact sync (`out_path`) and PATH/path-discovery updates, matching how firmware updates `ContactInfo.out_path`.
- Advertisement paths are informational only. They are retained in `contact_advert_paths` for the contact pane and visualizer, but they are not used as DM send routes.
- Route suggestions (`GET /api/contacts/{public_key}/route-suggestions`) reverse heard advert and incoming-DM paths into candidate DM routes and rank them. They are suggest only: a suggestion becomes a send route only when the user sets it as the routing override.
- `path_len` in API payloads is always hop count, not byte count. The actual path byte length is `hop_count * hash_size`.

## Data Flow

### Incoming Messages

1. Radio receives raw bytes → `packet_processor.py` parses, decrypts, deduplicates, and stores in database (primary path via `RX_LOG_DATA` event)
2. `event_handlers.py` handles higher-level events (`CONTACT_MSG_RECV`, `ACK`) as a fallback/supplement
3. `broadcast_event()` in `websocket.py` fans out to both WebSocket clients and MQTT
4. Frontend `useWebSocket` receives → updates React state

### Outgoing Messages

1. User types message → clicks send
2. `api.sendChannelMessage()` → POST to backend
3. Backend route delegates to service-layer send orchestration, which acquires the radio lock and calls MeshCore commands
4. Message stored in database with `outgoing=true`
5. For direct messages: ACK tracked; for channel: repeat detection

Direct-message send behavior intentionally mirrors the firmware/library `send_msg_with_retry(...)` flow:
- We push the contact's effective route to the radio via `add_contact(...)` before sending.
- If the initial `MSG_SENT` result includes an expected ACK code, background retries are armed.
- Non-final retry attempts use the effective route (`override > direct > flood`).
- Retry timing follows the radio's `suggested_timeout`.
- The final retry is sent as flood by resetting the path on the radio first, even if an override or direct route exists.
- Path math is always hop-count based; hop bytes are interpreted using the stored `path_hash_mode`.

### ACK and Repeat Detection

**Direct messages**: Expected ACK code is tracked. When ACK event arrives, message marked as acked.

Outgoing DMs send once immediately, then may retry up to 2 more times in the background only when the initial `MSG_SENT` result includes an expected ACK code and the message remains unacked. Retry timing follows the radio's `suggested_timeout` from `PACKET_MSG_SENT`, and the final retry is sent as flood even when a routing override is configured. DM ACK state is terminal on first ACK: sibling retry ACK codes are cleared so one DM should not accumulate multiple delivery confirmations from different retry attempts.

ACKs are not a contact-route source. They drive message delivery state and may appear in analytics/detail surfaces, but they do not update `direct_path*` or otherwise influence route selection for future sends.

**Channel messages**: Flood messages echo back through repeaters. Repeats are identified by the database UNIQUE constraint `idx_messages_dedup_null_safe` on `(type, conversation_key, text, COALESCE(sender_timestamp, 0))` where `type = 'CHAN'` - when an INSERT hits a duplicate, `_handle_duplicate_message()` in `packet_processor.py` adds the new path and, for outgoing messages only, increments the ack count. Incoming repeats add path data but do not change the ack count. There is no timestamp-windowed matching; deduplication is exact-match only.

**Incoming direct messages**: A separate unique index `idx_messages_incoming_priv_dedup` on `(type, conversation_key, text, COALESCE(sender_timestamp, 0), COALESCE(sender_key, ''))` where `type = 'PRIV' AND outgoing = 0` deduplicates incoming DMs. The additional `sender_key` term (added in migration 056) distinguishes room-server posts from different senders that arrive in the same second with identical text.

This message-layer echo/path handling is independent of raw-packet storage deduplication.

## Directory Structure

```
.
├── app/                    # FastAPI backend
│   ├── AGENTS.md           # Backend documentation
│   ├── main.py             # App entry, lifespan
│   ├── routers/            # API endpoints
│   ├── services/           # Shared backend orchestration/domain services, including radio_runtime access seam
│   ├── packet_processor.py # Raw packet pipeline, dedup, path handling
│   ├── repository/         # Database CRUD (contacts, channels, messages, raw_packets, settings, fanout)
│   ├── event_handlers.py   # Radio events
│   ├── decoder.py          # Packet decryption
│   ├── websocket.py        # Real-time broadcasts
│   ├── push/               # Web Push notification subsystem (VAPID keys, dispatch, send)
│   └── fanout/             # Fanout bus: MQTT, webhooks, Apprise, SQS (see fanout/AGENTS_fanout.md)
├── frontend/               # React frontend
│   ├── AGENTS.md           # Frontend documentation
│   ├── src/
│   │   ├── App.tsx         # Frontend composition entry (hooks → AppShell)
│   │   ├── api.ts          # REST client
│   │   ├── useWebSocket.ts # WebSocket hook
│   │   └── components/
│   │       ├── CrackerPanel.tsx  # WebGPU key cracking
│   │       ├── MapView.tsx       # MapLibre GL map showing node locations (engine/layers in src/map/)
│   │       └── ...
│   └── vite.config.ts
├── pages/                  # GitHub Pages docs site shell (Jekyll layout, CSS, JS, _config.yml); pages are staged from README*.md + the User Guide
├── pkg/aur/                # AUR package files (PKGBUILD, systemd service, env, install hooks)
├── scripts/                # Quality / release helpers (listing below is representative, not exhaustive)
│   ├── build/
│   │   ├── collect_licenses.sh # Gather third-party license attributions
│   │   ├── publish.sh          # Version bump, changelog, docker build & push
│   │   └── stage_pages_site.py # Stage the GitHub Pages docs site (used by .github/workflows/pages.yml)
│   ├── fold_changelog.py   # Fold changelog.d/ fragments into CHANGELOG-DMC-EV.md (see changelog.d/README.md)
│   ├── quality/
│   │   ├── all_quality.sh      # Repo-standard autofix + validate gate
│   │   ├── e2e.sh              # End-to-end test runner
│   │   ├── extended_quality.sh # Quality gate plus e2e and Docker matrix
│   │   └── test_aur_package.sh # Build + install AUR package in Arch Docker containers
│   └── setup/
│       ├── fetch_prebuilt_frontend.py # Download release frontend fallback
│       └── install_service.sh         # Install/configure Linux systemd service
├── docs/                   # User documentation (index docs/README.md) and contributor notes
├── README_ADVANCED.md      # Pointer page: old advanced-setup links to docs/
├── CONTRIBUTING.md         # Contributor workflow and testing guidance
├── tests/                  # Backend tests (pytest)
├── data/                   # SQLite database (runtime)
└── pyproject.toml          # Python dependencies
```

## Development Setup

### Backend

```bash
# Install dependencies
uv sync

# Run server (auto-detects radio)
uv run uvicorn app.main:app --reload

# Or specify port
MESHCORE_SERIAL_PORT=/dev/cu.usbserial-0001 uv run uvicorn app.main:app --reload
```

### Frontend

```bash
cd frontend
npm install
npm run dev    # http://localhost:5173, proxies /api to :8000
```

### Both Together (Development)

Terminal 1: `uv run uvicorn app.main:app --reload`
Terminal 2: `cd frontend && npm run dev`

### Production

In production, the FastAPI backend serves the compiled frontend. Build the frontend first:

```bash
cd frontend && npm install && npm run build && cd ..
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Access at `http://localhost:8000`. All API routes are prefixed with `/api`.

If `frontend/dist` is missing, the backend falls back to `frontend/prebuilt` when present (for example from the release zip artifact). If neither build directory is available, startup logs an explicit error and continues serving API routes without frontend static routes mounted.

## Testing

### Backend (pytest)

```bash
PYTHONPATH=. uv run pytest tests/ -v
```

Key test files:
- `tests/test_api.py` - Broad API integration coverage across routers and read-state flows
- `tests/test_packet_pipeline.py` - End-to-end packet processing, decrypt, dedup, and message creation
- `tests/test_event_handlers.py` - ACK tracking, fallback DM handling, and event subscription cleanup
- `tests/test_send_messages.py` - Outgoing DM/channel send workflows and retries
- `tests/test_packets_router.py` - Historical decrypt, maintenance, and raw-packet detail endpoints
- `tests/test_repeater_routes.py` - Repeater command/telemetry/trace pane endpoints
- `tests/test_room_routes.py` - Room-server login/status/ACL/telemetry endpoints
- `tests/test_radio_router.py` - Radio config, advert, discovery, trace, and reconnect endpoints
- `tests/test_radio_sync.py` - Radio sync, periodic tasks, contact offload/reload, and pending-message flushes
- `tests/test_fanout.py` - Fanout config CRUD, scope matching, and manager dispatch
- `tests/test_fanout_integration.py` - Integration-module lifecycle and delivery behavior
- `tests/test_statistics.py` - Aggregated mesh/network statistics and noise-floor snapshots
- `tests/test_version_info.py` - Version/build metadata resolution
- `tests/test_websocket.py` - WS manager broadcast and cleanup behavior
- `tests/test_frontend_static.py` - Frontend static route registration and fallback behavior

For the fuller backend inventory, see `app/AGENTS.md`. For frontend-specific suites, see `frontend/AGENTS.md`.

### Frontend (Vitest)

```bash
cd frontend
npm run test:run
```

### Before Completing Major Changes

**Run `./scripts/quality/all_quality.sh` before finishing major changes that have modified code or tests.** It is the standard repo gate: autofix first, then type checks, tests, and the standard frontend build. This is not necessary for docs-only changes. For minor changes (like wording, color, spacing, etc.), wait until prompted to run the quality gate.

## API Summary

All endpoints are prefixed with `/api` (e.g., `/api/health`).

This table is a representative subset, not the full route list (for example the backup, OpenHop, external-map, and most `/packets/*` analytics routes are omitted). See `app/AGENTS.md` for the fuller backend endpoint reference, and the live OpenAPI docs at `/docs` for every mounted route.

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Connection status, fanout statuses |
| GET | `/api/debug/summary` | Short privacy-safe diagnostics block for bug reports (`anonymize`, default true); cached state and database only, no radio command |
| GET | `/api/debug` | Support snapshot (`anonymize`, default true, masked by `app/diagnostics_mask.py`): recent logs, live radio probe, contact/channel drift audit, and running version/git info |
| GET | `/api/radio/config` | Radio configuration, including `path_hash_mode`, `path_hash_mode_supported`, advert-location on/off, and `multi_acks_enabled` |
| PATCH | `/api/radio/config` | Update name, location, advert-location on/off, `multi_acks_enabled`, radio params, and `path_hash_mode` when supported |
| GET | `/api/radio/private-key` | Export in-memory private key as hex (requires `MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT=true`) |
| PUT | `/api/radio/private-key` | Import private key to radio |
| POST | `/api/radio/advertise` | Send advertisement (`mode`: `flood` or `zero_hop`, default `flood`) |
| POST | `/api/radio/discover` | Run a short mesh discovery sweep for nearby repeaters/sensors |
| POST | `/api/radio/discover-regions` | Sweep nearby repeaters (anon regions request) for flood-allowed region names to merge into `known_regions` |
| GET | `/api/regions/sync` | Fetch the configured `region_sync_url` (analyzer regions endpoint) and return normalised region names to merge into `known_regions` |
| GET | `/api/registry/wordlist-sync` | Fetch every configured `wordlist_sync_urls` entry (JSON string-arrays), merge the names (exact duplicates left out) and return them with a per-URL status for the channel finder wordlist |
| POST | `/api/radio/trace` | Send a multi-hop trace loop through known repeaters and back to the local radio |
| POST | `/api/radio/reboot` | Reboot radio or reconnect if disconnected |
| POST | `/api/radio/disconnect` | Disconnect from radio and pause automatic reconnect attempts |
| POST | `/api/radio/reconnect` | Manual radio reconnection |
| GET | `/api/contacts` | List contacts |
| GET | `/api/contacts/analytics` | Unified keyed-or-name contact analytics payload |
| GET | `/api/contacts/repeaters/advert-paths` | List recent unique advert paths for all contacts |
| POST | `/api/contacts` | Create contact (optionally trigger historical DM decrypt) |
| POST | `/api/contacts/bulk-delete` | Delete multiple contacts |
| DELETE | `/api/contacts/{public_key}` | Delete contact |
| POST | `/api/contacts/{public_key}/mark-read` | Mark contact conversation as read |
| POST | `/api/contacts/{public_key}/command` | Send CLI command to repeater |
| POST | `/api/contacts/{public_key}/routing-override` | Set or clear a forced routing override |
| POST | `/api/contacts/{public_key}/keep-route` | Keep the routing override: write it back when the radio replaced it (`{keep}`) |
| POST | `/api/contacts/{public_key}/forget-route` | Clear the route on the radio, the override and the learned route, so the next send floods once |
| POST | `/api/contacts/{public_key}/flood-scope-override` | Set or clear a per-contact regional flood-scope override for flood-routed DMs |
| GET | `/api/contacts/{public_key}/route-suggestions` | Ranked DM route suggestions from paths the contact was heard on; `validate=true` also checks them against the analyzer (suggest only) |
| POST | `/api/contacts/{public_key}/trace` | Trace route to contact |
| POST | `/api/contacts/{public_key}/path-discovery` | Discover forward/return paths and persist the learned direct route |
| POST | `/api/contacts/{public_key}/repeater/login` | Log in to a repeater (escalates to one flood retry if the first attempt draws no reply) |
| POST | `/api/contacts/{public_key}/repeater/status` | Fetch repeater status telemetry |
| POST | `/api/contacts/{public_key}/repeater/lpp-telemetry` | Fetch CayenneLPP sensor data |
| POST | `/api/contacts/{public_key}/repeater/neighbors` | Fetch repeater neighbors |
| POST | `/api/contacts/{public_key}/repeater/acl` | Fetch repeater ACL |
| POST | `/api/contacts/{public_key}/repeater/node-info` | Fetch repeater name, location, and clock via CLI |
| POST | `/api/contacts/{public_key}/repeater/radio-settings` | Fetch repeater radio config via CLI |
| POST | `/api/contacts/{public_key}/repeater/regions` | Fetch repeater region hierarchy via CLI, falling back to the guest anon flood-allowed region names (`source`: `cli` or `anon`) |
| POST | `/api/contacts/{public_key}/repeater/advert-intervals` | Fetch advert intervals |
| POST | `/api/contacts/{public_key}/repeater/settings/read` | Read allow-listed editor settings via CLI `get` (no key list = every non-observer key; observer keys such as `snmp` only when named) |
| POST | `/api/contacts/{public_key}/repeater/settings/set` | Send one allow-listed CLI `set` over RF, then read it back (400 for anything off the allow-list) |
| POST | `/api/contacts/{public_key}/repeater/owner-info` | Fetch owner info |
| GET | `/api/snmp-agent` | Settings and live state of RTFM-EV's own SNMP agent |
| PUT | `/api/snmp-agent` | Save the agent settings (`enabled`, `port`, `community`) and start, restart or stop the listener |
| GET | `/api/contacts/{public_key}/snmp/config` | Stored SNMP polling settings of a repeater or room server, or null (the community is never returned) |
| PUT | `/api/contacts/{public_key}/snmp/config` | Save SNMP host, port and community (null community keeps the stored one) |
| DELETE | `/api/contacts/{public_key}/snmp/config` | Remove the SNMP settings |
| POST | `/api/contacts/{public_key}/snmp/poll` | Poll the node's SNMP agent once over UDP (no radio access); a failed poll is `ok: false` |
| GET | `/api/contacts/{public_key}/snmp/history` | Stored SNMP polls of the last `hours` (default 24), or from `start` to `end` (Unix seconds, `end` defaults to now), oldest first, thinned to 1500 rows |
| POST | `/api/contacts/{public_key}/snmp/discover-address` | Ask the node for its WiFi IP with one CLI `get wifi.status` over RF; saves nothing |
| GET | `/api/snmp/nodes` | Every contact with SNMP set up: name, type, address, schedule, last poll outcome and the newest stored poll (database only, no poll, no radio access; the community is never returned) |
| GET | `/api/fleet/assets` | Fleet asset register: every asset with the contact of the same public key (name, type, last seen, position), or only the asset of `?public_key=` (database only, no radio access) |
| POST | `/api/fleet/assets` | Add an asset; needs a public key, a label or an organisation serial; 409 when another asset has the public key |
| POST | `/api/fleet/assets/from-contacts` | Add one `deployed` asset per given contact key that has none yet; changes no contact |
| GET | `/api/fleet/assets/{id}` | One asset |
| PATCH | `/api/fleet/assets/{id}` | Change the fields present in the body; null clears a field |
| DELETE | `/api/fleet/assets/{id}` | Remove the asset, its log and its stored configs; the contact is not touched; 409 while the asset has secrets in the vault |
| GET | `/api/fleet/assets/{id}/events` | The asset's log, newest first |
| POST | `/api/fleet/assets/{id}/events` | Add a log entry (`placement`, `maintenance`, `failure`, `custody`, `firmware`, `note`); status and holder changes are logged by the server |
| DELETE | `/api/fleet/assets/{id}/events/{event_id}` | Remove one log entry |
| GET | `/api/fleet/settings` | Thresholds of the "needs attention" filter (`silent_hours`, `low_battery_volts`) |
| PUT | `/api/fleet/settings` | Save the thresholds |
| GET | `/api/fleet/vault` | Key vault state: `enabled` (needs `MESHCORE_FLEET_VAULT_ENABLED=true`), `initialised`, `unlocked` |
| POST | `/api/fleet/vault/init` | Set the vault passphrase for the first time; answers a session token |
| POST | `/api/fleet/vault/unlock` | Unlock with the passphrase; the token goes in `X-Fleet-Vault-Token` on every vault call |
| POST | `/api/fleet/vault/lock` | End this session |
| POST | `/api/fleet/vault/passphrase` | Change the passphrase; ends every session |
| GET | `/api/fleet/vault/audit` | Vault audit log, newest first (never holds a value) |
| POST | `/api/fleet/vault/export` | Every secret, encrypted under a passphrase given for this export |
| POST | `/api/fleet/vault/import` | Store the secrets of an export file with the assets of the same public key or organisation serial |
| GET | `/api/fleet/assets/{id}/secrets` | Kind, label and dates of an asset's secrets, never a value |
| POST | `/api/fleet/assets/{id}/secrets` | Store an encrypted secret (private key, password, Wi-Fi, other) |
| POST | `/api/fleet/secrets/{id}/reveal` | Return one secret's value; every call is audited |
| DELETE | `/api/fleet/secrets/{id}` | Delete one secret |
| POST | `/api/fleet/assets/{id}/generate-key` | New keypair for an asset without a public key: private key into the vault, public key onto the asset; nothing is sent to a radio |
| GET | `/api/fleet/assets/{id}/configs` | Stored config files of an asset, newest first, without the documents |
| POST | `/api/fleet/assets/{id}/configs/import` | Store a toolbox config file or a companion version 1 file; its secrets go to the vault when unlocked, else they are left out and counted |
| POST | `/api/fleet/assets/{id}/configs/from-template` | Fill a template's variables for this asset and store the result as a `desired` config; `include_private_key` adds the asset's own vault private key (vault id only), and without `template_id` the config holds only that key |
| GET | `/api/fleet/configs/{id}` | One stored config with its document; each secret is `{"$secret": vault id or null}`, never a value |
| PATCH | `/api/fleet/configs/{id}` | Correct profile, role, firmware version or label; the document cannot be changed |
| DELETE | `/api/fleet/configs/{id}` | Remove one stored config; its secrets stay in the vault |
| POST | `/api/fleet/configs/{id}/export` | The config as a file again; `include_secrets` needs the vault unlocked and is audited, otherwise the secret keys are left out |
| GET | `/api/fleet/configs/{id}/reported` | Where a stored config differs from the newest stored pane snapshots and SNMP poll of its node (read-only, no radio access) |
| POST | `/api/fleet/configs/{id}/template` | Save a stored config as a template (identity and secrets left out) |
| GET | `/api/fleet/config-templates` | Config templates |
| POST | `/api/fleet/config-templates` | Add a template (a document with `{{name}}` variables and no secret value) |
| GET | `/api/fleet/config-templates/{id}` | One template |
| PATCH | `/api/fleet/config-templates/{id}` | Change a template; the result is checked as a whole |
| DELETE | `/api/fleet/config-templates/{id}` | Remove a template; configs made from it stay |
| POST | `/api/fleet/device/read-step` | Reading a device on a USB cable in the browser: the next commands to send for the replies so far, or the file they make (secrets as placeholders). Opens no port |
| POST | `/api/fleet/assets/{id}/configs/read` | Store a completed device read as a `snapshot` (source `usb_browser`); only for the asset with the device's public key |
| POST | `/api/fleet/configs/{id}/apply-plan` | The `set` commands that make the device of the replies match this config, with read-backs; vault secrets only when unlocked (audited); `Cache-Control: no-store` |
| POST | `/api/fleet/device/check` | Whether one sent command's reply and read-back are as its step expects |
| POST | `/api/fleet/configs/{id}/apply-log` | Write an apply's outcome to the asset's log (`config_applied`); transport `usb_browser` or `webconfig` |
| POST | `/api/fleet/assets/{id}/webconfig/read` | Read a DMC observer's settings over its web config on the LAN (admin password from the vault); `store` keeps them as a `snapshot` (source `webconfig`) |
| POST | `/api/fleet/configs/{id}/webconfig/plan` | The `set` commands over the web config that make the node match this config; `Cache-Control: no-store` |
| POST | `/api/fleet/configs/{id}/webconfig/step` | Send ONE planned command as a one-key save, wait for its result, read the config back |
| POST | `/api/fleet/assets/{id}/webconfig/start` | Send `start webconfig` to the asset's node over the mesh; needs `{confirm: true}` |
| POST | `/api/fleet/assets/{id}/webconfig/stop` | Send `stop webconfig` to the asset's node over the mesh; needs `{confirm: true}` |
| GET | `/api/contacts/{public_key}/repeater/telemetry-history` | Stored telemetry history for a repeater (read-only, no radio access) |
| POST | `/api/contacts/{public_key}/telemetry` | Fetch CayenneLPP telemetry from any contact (single attempt, 10s timeout) |
| GET | `/api/contacts/{public_key}/telemetry-history` | Stored LPP telemetry history for a contact (read-only, no radio access) |
| GET | `/api/contacts/{public_key}/room/clock` | Whether the room server's clock went back behind its own posts (stored data only, nothing is sent) |
| POST | `/api/contacts/{public_key}/room/login` | Log in to a room server (escalates to one flood retry if the first attempt draws no reply); `resync_history` makes the room send every post it still holds again |
| POST | `/api/contacts/{public_key}/room/status` | Fetch room-server status telemetry |
| POST | `/api/contacts/{public_key}/room/lpp-telemetry` | Fetch room-server CayenneLPP sensor data |
| POST | `/api/contacts/{public_key}/room/acl` | Fetch room-server ACL entries |
| GET | `/api/channels` | List channels |
| GET | `/api/channels/{key}/detail` | Comprehensive channel profile (message stats, top senders) |
| POST | `/api/channels` | Create channel |
| POST | `/api/channels/bulk-hashtag` | Create multiple hashtag channels |
| DELETE | `/api/channels/{key}` | Delete channel |
| POST | `/api/channels/{key}/flood-scope-override` | Set or clear a per-channel regional flood-scope override |
| POST | `/api/channels/{key}/summarize-unread` | Summarize a channel's unread messages through the configured model provider: Ollama, an OpenAI-compatible API or Anthropic (off unless enabled) |
| POST | `/api/channels/{key}/path-hash-mode-override` | Set or clear a per-channel path hash mode override |
| POST | `/api/channels/{key}/mark-read` | Mark channel as read |
| GET | `/api/messages` | List with filters (`q`, `after`/`after_id` for forward pagination) |
| GET | `/api/messages/around/{id}` | Get messages around a specific message (for jump-to-message) |
| GET/PUT | `/api/meshdeck` | MeshDeck column set (`{columns: [...]}`, `app_settings.meshdeck_columns`); local only |
| GET/POST | `/api/event-marks` | Events of the Event log by time range, category, subject and source (by start time, latest first or `order=asc`, paged) / add one; local only |
| GET | `/api/event-marks/sources` | The automatic event sources with switch, level, event count and last error |
| POST | `/api/event-marks/sources/spam_site/import` | Add the spam waves of a spam site `data.json` (the body) chosen from disk; nothing is fetched |
| POST | `/api/event-marks/sources/spam_site/fetch` | Download from the stored address now; 409 while off, 429 within a minute |
| DELETE | `/api/event-marks/sources/{id}/events` | Remove every event a source added and switch it off |
| PUT | `/api/event-marks/sources/{id}` | Switch a source on or off or change its level (`enabled`, `look_back`, `lang`, `multiple`, `minimum`) |
| POST | `/api/event-marks/sources/{id}/preview` | What switching it on would add; stores nothing |
| GET/PATCH/DELETE | `/api/event-marks/{id}` | One event / change or hide it / delete it |
| GET | `/api/event-marks/days` | Events per local day of their start (`tz` and the list's filters), for the Event log's jump rail |
| GET | `/api/event-marks/timeline` | Every event that touches a time range, hidden ones included, without notes, for the Event log's overview chart |
| GET | `/api/event-marks/export` | Events as a JSON, CSV or Markdown download (`format`, `tz`, `order` and the list's filters) |
| POST | `/api/event-marks/import` | Add the events of such a file (`{format, content}`); ones already there are left out |
| GET | `/api/event-marks/imports` | The imports that still have events in the log |
| DELETE | `/api/event-marks/imports/{id}` | Delete every event one import added |
| GET/POST | `/api/event-marks/categories` | Event categories with their number of events / add one |
| PATCH/DELETE | `/api/event-marks/categories/{id}` | Change a category (a built-in one keeps its name) / delete an own one, its events move to Note (409 for a built-in one) |
| GET/POST | `/api/dashboards` | List dashboards (summaries, sidebar order) / create one (empty or from an imported document, 409 at 50); local only |
| GET/PUT/DELETE | `/api/dashboards/{id}` | One dashboard with its document / replace name and document / delete (409 for the built-in `my-node`) |
| PUT | `/api/dashboards/order` | Reorder: `{ids}` must list every dashboard id exactly once (else 422) |
| POST | `/api/dashboards/{id}/reset` | Built-in dashboard only: clear its document back to the frontend default layout (409 otherwise) |
| POST | `/api/messages/{id}/translate` | Translate: one message into a UI language through the same model provider (off unless enabled), cached per message, language and model |
| POST | `/api/messages/direct` | Send direct message |
| POST | `/api/messages/channel` | Send channel message |
| POST | `/api/messages/direct/{message_id}/resend` | Retry a failed DM: sends a new copy (new timestamp/ACK code) and removes the failed row; only for DMs marked failed without an ACK |
| POST | `/api/messages/channel/{message_id}/resend` | Resend channel message (default: byte-perfect within 30s; `?new_timestamp=true`: fresh timestamp, no time limit, creates new message row) |
| GET | `/api/packets/undecrypted/count` | Count of undecrypted packets |
| GET | `/api/packets/history` | Packet History browser: pages backward through persisted raw packets (`before_id` cursor, type/hop-width/hex/message-text filters); reach bounded by `raw_packet_retention_days` |
| GET | `/api/packets/prefix-collisions` | Public-key prefix collisions among full-key contacts at 1/2/3-byte widths (Mesh Health "Prefix Collisions" tab) |
| GET | `/api/analysis/loops` | Loop finder (Mesh Health "Loops" tab): stored paths that pass the same relay id twice, as Loop / Probable / Possible, paged packets + per-node counts |
| GET | `/api/analysis/loops/node/{public_key}` | Loop finder counts and recent looped packets for one node (contact page) |
| GET | `/api/analysis/scope-audit` | Scope audit (Mesh Health "Scope audit" tab): each repeater's stored declared regions versus regions of transport-flood copies heard from it (last hop, 2+ byte id, one known node), with flags; relays heard without a list as `unknown` |
| GET | `/api/analysis/scope-audit/node/{public_key}` | Scope audit of one repeater (contact page); `unknown` when no region answer is stored |
| GET | `/api/packets/{packet_id}` | Fetch one stored raw packet by row ID for on-demand inspection |
| POST | `/api/packets/known` | Which of at most 200 packet hashes our own radio received (`{hashes}` to `{known: {hash: id}}`) |
| POST | `/api/packets/who-heard` | Hash a raw packet (`{data, lookup}`); with `lookup` true also ask the external analyzer which observers heard it |
| POST | `/api/packets/region-backfill` | Re-resolve region scope for stored channel messages with retained raw packets |
| POST | `/api/packets/decrypt/historical` | Decrypt stored packets |
| POST | `/api/packets/maintenance` | Delete old packets and vacuum |
| GET | `/api/partial-resolutions/preview` | Propose matches for partial (prefix-only) nodes from the external-map cache (read-only) |
| POST | `/api/partial-resolutions/apply` | Store the selected soft resolution links and promote resolved nodes to full contacts |
| GET/DELETE | `/api/partial-resolutions`, `/api/partial-resolutions/{prefix_hex}` | List soft resolution links / clear one |
| GET | `/api/read-state/unreads` | Server-computed unread counts, mentions, last message times, `last_read_ats` boundaries, and `first_unread_ids` (unread-divider anchor) |
| POST | `/api/read-state/mark-all-read` | Mark all conversations as read |
| GET | `/api/settings` | Get app settings |
| PATCH | `/api/settings` | Update app settings |
| POST | `/api/settings/favorites/toggle` | Toggle favorite status |
| POST | `/api/settings/blocked-keys/toggle` | Toggle blocked key |
| POST | `/api/settings/blocked-names/toggle` | Toggle blocked name |
| POST | `/api/settings/tracked-telemetry/toggle` | Toggle tracked telemetry repeater |
| POST | `/api/settings/clock-sync-repeaters/toggle` | Toggle clock sync for a tracked repeater (sets its clock in a telemetry cycle when its adverts show it running behind) |
| GET | `/api/settings/tracked-telemetry/schedule` | Current telemetry scheduling derivation and next-run-at timestamp |
| POST | `/api/settings/tracked-telemetry-contacts/toggle` | Toggle tracked LPP telemetry for any contact |
| GET | `/api/settings/tracked-telemetry-contacts/schedule` | Contact telemetry scheduling derivation (shared ceiling with repeaters) |
| POST | `/api/settings/muted-channels/toggle` | Toggle muted status for a channel |
| GET | `/api/retention/stats` | Per-class row count and oldest entry, prune-service status; `messages_days` previews message deletions |
| POST | `/api/retention/prune` | Run the retention prune now; returns rows deleted per class |
| GET | `/api/fanout` | List all fanout configs |
| POST | `/api/fanout` | Create new fanout config |
| PATCH | `/api/fanout/{id}` | Update fanout config (triggers module reload) |
| DELETE | `/api/fanout/{id}` | Delete fanout config (stops module) |
| GET | `/api/statistics` | Aggregated mesh network statistics, including `region_scope_24h` regional flood-scope adoption |
| GET | `/api/push/vapid-public-key` | VAPID public key for browser push subscription |
| POST | `/api/push/subscribe` | Register/upsert a push subscription |
| GET | `/api/push/subscriptions` | List all push subscriptions |
| PATCH | `/api/push/subscriptions/{id}` | Update subscription label or filter preferences |
| DELETE | `/api/push/subscriptions/{id}` | Delete a push subscription |
| POST | `/api/push/subscriptions/{id}/test` | Send a test push notification |
| GET | `/api/push/conversations` | Global list of push-enabled conversation state keys |
| POST | `/api/push/conversations/toggle` | Add or remove a conversation from the global push list |
| WS | `/api/ws` | Real-time updates |

## Key Concepts

### Contact Public Keys

- Full key: 64-character hex string
- Prefix: 12-character hex (used for matching)
- Lookups use `LIKE 'prefix%'` for matching

### Contact Types

- `0` - Unknown
- `1` - Client (regular node)
- `2` - Repeater
- `3` - Room
- `4` - Sensor

### Channel Keys

- Stored as 32-character hex string (TEXT PRIMARY KEY)
- Hashtag channels: `SHA256("#name")[:16]` converted to hex
- Hashtag channel names are hashed **verbatim** (any character - `&`, capitals, spaces, accents - is valid), matching `meshcore_py` / meshcore-cli / meshcore.js, which impose no character restriction (firmware never validates or even sees the name; it only receives the precomputed secret). The New-Conversation UI defaults to normalizing names to lowercase `[a-z0-9-]`, but a "Permit capitals, whitespace, and extended characters" toggle hashes the name exactly as typed for cross-client interop. The only server-side limit is non-empty and ≤32 UTF-8 bytes including the leading `#` (the on-radio name field size).
- Custom channels: User-provided or generated
- Channels may also persist `flood_scope_override`; when set, channel sends temporarily switch the radio flood scope to that value for the duration of the send, then restore the global app setting. This also happens when the override equals the global app setting: the radio's live scope cannot be read back and can drift from that setting, so an explicit override is never assumed to be in effect already. Channels without an override send no scope command.
- Channels may persist `path_hash_mode_override` (0/1/2); when set, channel sends temporarily switch the radio path hash mode for the duration of the send, then restore the radio default.

### Message Types

- `PRIV` - Direct messages
- `CHAN` - Channel messages
- Both use `conversation_key` (user pubkey for PRIV, channel key for CHAN)

### Read State Tracking

Read state (`last_read_at`) is tracked **server-side** for consistency across devices:
- Stored as Unix timestamp in `contacts.last_read_at` and `channels.last_read_at`, with `last_read_message_id` (migration `_133`) as tie-breaker inside that second: a message is unread when it is newer than `last_read_at`, or from that same second with a higher id
- Updated via `POST /api/contacts/{public_key}/mark-read` and `POST /api/channels/{key}/mark-read`; with `?message_id=` the read state advances through that message only and never backwards
- Bulk update via `POST /api/read-state/mark-all-read`
- Every successful mark-read, mark-unread and mark-all-read broadcasts a `read_state` WebSocket event, so other open browsers update their badges without a reload
- Aggregated counts via `GET /api/read-state/unreads` (server-side computation of counts, mention flags, `last_message_times`, `last_read_ats`, and `first_unread_ids`)

**State Tracking Keys (Frontend)**: Generated by `getStateKey()` for message times (sidebar sorting):
- Channels: `channel-{channel_key}`
- Contacts: `contact-{full-public-key}`

**Note:** These are NOT the same as `Message.conversation_key` (the database field).

### Fanout Bus (MQTT, Webhooks, Apprise, SQS)

All external integrations are managed through the fanout bus (`app/fanout/`). Each integration is a `FanoutModule` with scope-based event filtering, stored in the `fanout_configs` table and managed via `GET/POST/PATCH/DELETE /api/fanout`.

`broadcast_event()` in `websocket.py` dispatches `message` and `raw_packet` events to the fanout manager. See `app/fanout/AGENTS_fanout.md` for full architecture details.

Community MQTT forwards raw packets only. Its derived `path` field, when present on direct packets, is a comma-separated list of hop identifiers as reported by the packet format. Token width therefore varies with the packet's path hash mode; it is intentionally not a flat per-byte rendering.

### Web Push Notifications

Web Push is a standalone subsystem (`app/push/`) that sends browser push notifications for incoming messages even when the browser tab is closed. It is **not** a fanout module - it manages its own per-browser subscriptions, while the set of push-enabled conversations is stored once per server instance.

- **Requires HTTPS** (self-signed certificates work) and outbound internet from the server to reach browser push services (Google FCM, Mozilla autopush).
- VAPID key pair is auto-generated on first startup and stored in `app_settings`.
- Each browser subscription is stored in `push_subscriptions` with device identity and delivery state. The set of push-enabled conversations is stored globally in `app_settings.push_conversations`, so all subscribed browsers receive the same configured rooms/DMs.
- `broadcast_event()` in `websocket.py` dispatches to `push_manager.dispatch_message()` alongside fanout for `message` events.
- Expired subscriptions (HTTP 404/410 from push service) are auto-deleted.
- Frontend: service worker (`sw.js`) handles push display and notification click navigation. The `BellRing` icon in `ChatHeader` toggles per-conversation push. Device management lives in Settings > Notifications and sound.

### Server-Side Decryption

The server can decrypt packets using stored keys, both in real-time and for historical packets.

**Channel messages**: Decrypted automatically when a matching channel key is available.

**Direct messages**: Decrypted server-side using the private key exported from the radio on startup. This enables DM decryption even when the contact isn't loaded on the radio. The private key is stored in memory only (see `keystore.py`).

## MeshCore Library

The `meshcore_py` library provides radio communication. Key patterns:

```python
# Connection
mc = await MeshCore.create_serial(port="/dev/ttyUSB0")

# Commands
await mc.commands.send_msg(dst, msg)
await mc.commands.send_chan_msg(channel_idx, msg)
await mc.commands.get_contacts()
await mc.commands.set_channel(idx, name, key)

# Events
mc.subscribe(EventType.CONTACT_MSG_RECV, handler)
mc.subscribe(EventType.CHANNEL_MSG_RECV, handler)
mc.subscribe(EventType.ACK, handler)
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `MESHCORE_SERIAL_PORT` | auto-detect | Serial port for radio |
| `MESHCORE_TCP_HOST` | *(none)* | TCP host for radio (mutually exclusive with serial/BLE) |
| `MESHCORE_TCP_PORT` | `5000` | TCP port (used with `MESHCORE_TCP_HOST`) |
| `MESHCORE_BLE_ADDRESS` | *(none)* | BLE device address (mutually exclusive with serial/TCP) |
| `MESHCORE_BLE_PIN` | *(required with BLE)* | BLE PIN code |
| `MESHCORE_SERIAL_BAUDRATE` | `115200` | Serial baud rate |
| `MESHCORE_LOG_LEVEL` | `INFO` | Logging level (`DEBUG`/`INFO`/`WARNING`/`ERROR`) |
| `MESHCORE_DATABASE_PATH` | `data/meshcore.db` | SQLite database location |
| `MESHCORE_BASIC_AUTH_USERNAME` | *(none)* | Optional app-wide HTTP Basic auth username; must be set together with `MESHCORE_BASIC_AUTH_PASSWORD` |
| `MESHCORE_BASIC_AUTH_PASSWORD` | *(none)* | Optional app-wide HTTP Basic auth password; must be set together with `MESHCORE_BASIC_AUTH_USERNAME` |
| `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK` | `false` | Switch the always-on radio audit task from hourly checks to aggressive 10-second polling; the audit checks both missed message drift and channel-slot cache drift |
| `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE` | `false` | Disable channel-slot reuse and force `set_channel(...)` before every channel send, even on serial/BLE |
| `MESHCORE_LOAD_WITH_AUTOEVICT` | `false` | Enable autoevict contact loading: sets `AUTO_ADD_OVERWRITE_OLDEST` on the radio so adds never fail with TABLE_FULL, skips the removal phase during reconcile, and allows blind loading when `get_contacts` fails. Loaded contacts are not radio-favorited and may be evicted by new adverts when the table is full. |
| `MESHCORE_SKIP_POST_CONNECT_SYNC` | `false` | Debug/diagnostic escape hatch: skip the contact/channel sync-and-offload, startup advertisement, and pending-message drain during post-connect setup, and do not start the periodic sync/advert/message-poll/telemetry background loops. Handler registration, key export, time sync, flood-scope apply, and auto message fetching still run. Useful when the radio's contact/channel state must be left untouched; not for normal operation. |
| `MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT` | `false` | Enable `GET /api/radio/private-key` to return the in-memory private key as hex. Disabled by default; only enable on a trusted network where you need to retrieve the key (e.g. for backup or migration). |
| `MESHCORE_METRICS_ENABLED` | `false` | Serve `GET /api/metrics` (Prometheus text format 0.0.4: radio and radio queue, stored counts, tracked node telemetry with LPP sensors, MQTT counters). Off: 404 |
| `MESHCORE_MCP_ENABLED` | `false` | Read-only MCP server for AI clients at `/mcp` (`app/mcp_server/`), outside Basic auth. Needs `MESHCORE_MCP_TOKEN` (32 characters or more); `MESHCORE_MCP_PRIVATE_CHANNELS` (`false`) adds private channels. Off: 404. See `docs/integrations/mcp.md` |
| `MESHCORE_FLEET_VAULT_ENABLED` | `false` | Switch on the fleet key vault (Tools > Fleet): private keys and passwords of fleet assets, stored encrypted under a passphrase. Off by default; use it only over HTTPS on a trusted network. A forgotten passphrase cannot be recovered |
| `MESHCORE_WARDRIVE` | `false` | Switch on the wardrive plugin: the `/wardrive/` page for drivers (wardrive accounts, outside the Basic login), Settings > Wardrive and Tools > Wardrive. Keep the Basic login on with it. See `docs/features/wardrive.md` and the wardrive section in `app/AGENTS.md` |
| `MESHCORE_UPDATE_CHECK_ENABLED` | `true` | Check GitHub for a newer fork build and show the in-app update indicator (Settings > About and links also has a manual re-check). Set `false` to disable the outbound request. |
| `MESHCORE_COMPANION_BRIDGE_ENABLED` | `false` | Companion bridge: MeshCore companion apps connect over TCP (`app/companion_bridge/`). `_HOST` (`127.0.0.1`), `_PORT` (`5000`), `_ALLOW_SEND` (`true`), `_MAX_CONTACTS` (`500`) |
| `MESHCORE_MULTI_RADIO` | `false` | Run one worker process per radio behind a gateway (experimental); start `app.asgi:app`. See `docs/multiple-radios.md` |
| `MESHCORE_VAPID_SUBJECT` | `mailto:noreply@meshcore.local` | Subject (`sub`) claim for Web Push VAPID tokens; must be a `mailto:` or `https:` contact. Apple's push service (APNs) rejects the default `.local` domain with `403 BadJwtToken`, so iOS/Safari operators must set this to a real address. Google FCM (Chrome/Android) accepts the default. |

**Note:** Runtime app settings are stored in the database (`app_settings` table), not environment variables. These include `max_radio_contacts`, `auto_decrypt_dm_on_advert`, `advert_new_contacts_per_hour`, `contact_cleanup_enabled`, `advert_interval`, `last_advert_time`, `last_message_times`, `flood_scope`, `known_regions`, `blocked_keys`, `blocked_names`, `discovery_blocked_types`, `tracked_telemetry_repeaters`, `tracked_telemetry_contacts`, `auto_resend_channel`, `send_gap_seconds`, and `telemetry_interval_hours`, `telemetry_schedule_minute`, plus the retention, sidebar, packet-view, map-home, date/time-format, chat-parsing, branding, backup, and OpenHop settings (full list in `app/AGENTS.md`). `max_radio_contacts` is the configured radio contact capacity baseline used by background maintenance: favorites reload first, non-favorite fill targets about 80% of that value, and full offload/reload triggers around 95% occupancy. They are configured via `GET/PATCH /api/settings`. MQTT, webhook, Apprise, and SQS configs are stored in the `fanout_configs` table, managed via `/api/fanout`. If the radio's channel slots appear unstable or another client is mutating them underneath this app, operators can force the old always-reconfigure send path with `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE=true`.

Byte-perfect channel retries are user-triggered via `POST /api/messages/channel/{message_id}/resend` and are allowed for 30 seconds after the original send.

**Transport mutual exclusivity:** Only one of `MESHCORE_SERIAL_PORT`, `MESHCORE_TCP_HOST`, or `MESHCORE_BLE_ADDRESS` may be set. If none are set, serial auto-detection is used.

## Errata & Known Non-Issues

### `meshcore_py` advert parsing can crash on malformed/truncated RF log packets

The vendored MeshCore Python reader's `LOG_DATA` advert path assumes the decoded advert payload always contains at least 101 bytes of advert body and reads the flags byte with `pk_buf.read(1)[0]` without a length guard. If a malformed or truncated RF log frame slips through, `MessageReader.handle_rx()` can fail with `IndexError: index out of range` from `meshcore/reader.py` while parsing payload type `0x04` (advert).

This does not indicate database corruption or a message-store bug. It is a parser-hardening gap in `meshcore_py`: the reader does not fully mirror firmware-side packet/path validation before attempting advert decode. The practical effect is usually a one-off asyncio task failure for that packet while later packets continue processing normally.

### Channel-message dedup intentionally treats same-name/same-text/same-second channel sends as indistinguishable because they are

Channel message storage deduplicates on `(type, conversation_key, text, sender_timestamp)`. Reviewers often flag this as "missing sender identity," but for channel messages the stored `text` already includes the displayed sender label (for example `Alice: hello`). That means two different users only collide when they produce the same rendered sender name, the same body text, and the same sender timestamp.

In that case, RemoteTerm usually does not have enough information to distinguish "two independent same-name sends" from "one message observed again as an echo/repeat." Without a reliable sender identity at ingest, treating those packets as the same message is an accepted limitation of the observable data model, not an obvious correctness bug.
