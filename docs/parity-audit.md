# RTFM-EV Parity & Gap Audit

Date: 2026-09-10
Status: MeshCore firmware 1.18 parity added 2026-10-15 (branch `feat/meshcore-1-18-parity`, see §11). §7 backlog shipped; the last open item, the L4 auto contact-discovery confirmation, was closed 2026-09-25 by inspection (RTFM-EV behavior documented in §5, no code change). Reconciled 2026-09-26 against `main` at `c0985781` (PR #242). No §7 item changed after PR #220: the later merges are plan work outside this audit's reference sets, namely the My Node noise-floor overlay (PR #221, plan [21] S4), GRP_DATA placeholder rows kept out of fanout unless opted in (PR #224, plan [28] 1.17 follow-up), the "Owned" sidebar section (PR #225, plan [17] Phase 3), analyzer name resolution for unnamed full-key contacts (PR #226, plan [16] case (a), migration `_117`), per-relay reception comparison in Mesh Health (PR #227, plan [21] S1, migration `_118`) with live refresh (PR #233), contact location and repeater config history (PR #228, plan [14], migration `_119`) with a read-only History / Positions view (PR #234), fixes from the live check of those (PR #230), lowercase `public` channel links for meshcore-analyzer.eu sites (PR #231) host repeater filter rules (PR #232, plan [29]), room ACL history and a device history age limit (PR #238, plan [14], migration `_120`), soft links in the packet visualizer and path modal (PR #240, plan [16]), relay signal rings on the map (PR #241, plan [21] S2) and tester fixes including a server-side chat hop-size filter (PR #239, migration `_121`); PRs #222, #223, #236, #237 and #242 were docs and fixes. The overnight run of 2026-09-25 closed the §7 "Later" items: L1 default flood scope read-out (PR #217), L2 receive-error graph (PR #215, migration `_116`), L3 MQTT `config`-topic publish (PR #216, opt-in `publish_config`), L4 inline contact sharing (PR #218); the same run shipped GRP_DATA placeholder rows (PR #214, plan [28] 1.17) and the triangulation link-out (PR #219, plan [13]), bundled through PR #220. Before that: PR #210 (host repeater armed mode, plan [29] Phase 3) and PR #212 (Phase 4) merged; the meshcore-open parity work in plan [28] (PRs #178, #182, #184, #185, #189-#204) covers ground outside this audit's official-app + DMC reference sets. SHIPPED: N1 (PR #12), N2 (PR #24), X1 (PR #41; later folded into community MQTT topic toggles, PR #60), X2 core, X2b per-link signal history (PR #47). L1 DONE for the companion-reachable part (region pills + sync PR #94, radio default scope PR #217; the live `region_gate{}` state of *other* repeaters stays out of scope, §7). L2 DONE (noise-floor viewer + Direct/Flood advert metrics PR #94, rx-error graph PR #215). L3 DONE (neighbor/region publish PR #90, config-topic publish PR #216). L4 DONE (channel mute, inline contact sharing PR #218, auto contact discovery confirmed present). See §7 for per-item status.
Author: Elektr0Vodka (with agent research)

This is a living document. It compares the current RTFM-EV against two reference
sets, records what is Present / Partial / Absent, classifies each gap by
applicability to a web-terminal product, and ranks the gaps into a single
backlog. It supersedes ad-hoc feature lists and reconciles with the
`rtfm-ev-fork-port-plan` working backlog.

Every capability claim about RTFM-EV, the official app, and the DMC firmware in
this document comes from source inspection on 2026-09-10 (file:line citations
where a specific fact is load-bearing). Claims sourced only from secondhand web
summaries are marked **[web]** and treated as lower-confidence.

---

## 1. Purpose and scope

Goal: decide, on evidence, which features RTFM-EV should build and in what order,
so that i18n, MQTT export, and neighbor/region work land as one coherent roadmap
rather than four disconnected efforts.

Non-goal: literal "100% mirror" of the official app. RTFM-EV is a server + browser
terminal that connects to a companion radio; the official app is a BLE/USB mobile
client. Some official features are category-mismatched and are documented here as
N/A rather than pretended into the backlog.

## 2. Reference sets

**A. Official MeshCore companion app** (Liam Cottle). Closed source.
- Play Store `com.liamcottle.meshcore.android`; iOS `id6742354151`.
- Readable web build mirror: https://github.com/liamcottle/meshcore-web
- MQTT is **not** an official-app feature. It is a firmware/server concern.
  RTFM-EV MQTT export is therefore a differentiator, not parity.
- Feature facts below marked **[web]** were aggregated from meshcore.co.uk,
  mesh-sn.de, and store/changelog summaries; they were not read from a canonical
  changelog and should be confirmed against the `meshcore-web` source or the
  installed app before being treated as firm.

**B. DMC observer firmware** - branch `dmc-observer-dev-1171-regiongating`
(local checkout: `G:\Github\repositories\Dutch-MeshCore\MeshCore`, HEAD
`c55f3905`). First-class parity target for MQTT / neighbor / region features.

Crediting reference for the i18n work (separate sub-project): Marcel Verdult's
`kiekr-i18n` (https://github.com/marcelverdult/kiekr-i18n), CC-BY 4.0. See §9.

## 3. Method and legend

Each feature is one matrix row. Columns:

- **Status in RTFM-EV**
  - `Present` - exists and is usable
  - `Partial` - exists in some form, needs extension to reach parity
  - `Absent` - not present
  - `Unverified` - not inspected in the RTFM-EV codebase yet; confirm before scoping
- **Applicability** (does it make sense for a server + browser terminal?)
  - `App` - applicable, build it
  - `Adapt` - applicable but must be adapted from the mobile/firmware form
  - `N/A` - hardware- or mobile-only; documented, not backlogged
- **Ref** - which reference set the feature comes from (Off = official app,
  DMC = DMC firmware, both, or RTFM = RTFM-EV-native differentiator).

Effort/risk are captured in §7, not the matrix, to keep the matrix scannable.

## 4. RTFM-EV baseline (what exists today)

Backend (`app/`, FastAPI + aiosqlite, custom per-version migrations; `_063`
message region scope, `_064` Mention Ticker landed since - confirm current max
before adding one; it is `_104` as of 2026-09-22):
- Connects to a companion radio via the `meshcore` Python lib (BLE / serial / TCP).
- Multi-broker fanout via `fanout_configs` table; MQTT module types
  `mqtt_private`, `mqtt_community`, `mqtt_ha` (`app/fanout/*`, `app/routers/fanout.py`).
- Community MQTT already publishes a retained `/status` topic (hardcoded 5-min
  heartbeat, LWT offline) and raw-packet topics with SNR/RSSI/route/path
  (`app/fanout/community_mqtt.py`).
- `raw_packets` table stores `id/timestamp/data/message_id/payload_hash` only -
  **no `rssi`, `snr`, or `payload_type`** persisted (`app/database.py:70-77`).
  Signal values flow only through live events, never to the DB.
- Telemetry history exists (`_061`, `_062`); message region scope exists
  (`_063`: `messages.region`, `messages.transport_code`, `app_settings.known_regions`).

Frontend (`frontend/`, React 18 + TS + Vite, ~111 `.tsx`):
- DM + channel messaging, contact/channel info panes, repeater console,
  path discovery / direct trace, raw packet feed, Leaflet (Esri raster) map,
  network-graph + Three.js visualizer, settings (theme/fanout/database/radio/
  statistics/meshcomod).
- **Zero i18n infrastructure**: no library, no locale setting, all strings
  hardcoded English, hand-rolled pluralization.

## 5. Feature matrix

The matrix (like §4) is largely the 2026-09-10 snapshot; only the neighbor
discovery rows were re-marked afterwards. §7 holds the current per-item status.

### Connectivity
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| BLE / USB-serial / TCP to node | Off | Present | Adapt | RTFM-EV connects server-side via `meshcore` lib, not phone BLE. |
| On-device pairing UX | Off | Absent | N/A | Mobile-only interaction model. |

### Messaging & contacts
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| Direct messages | Off | Present | App | |
| Channels | Off | Present | App | |
| Room-server connectivity | Off | Unverified | App | RTFM-EV depth not inspected; verify before scoping. **[web]** |
| Auto contact discovery | Off | Present | App | Verified 2026-09-25: every advert heard creates a contact (`packet_processor._process_advertisement`, plus the radio's own auto-add via `event_handlers.on_new_contact`); Settings > Contacts and channels > "Block Discovery of New Node Types" skips new contacts per type (`discovery_blocked_types`, both entry points; existing contacts still update); opt-in new-node notifications per type (plan [28] 1.5). No pending "discovered" list to confirm first: RTFM-EV stores every node server-side, and the radio working set is managed separately (plan [25]). Official-app side still **[web]**. |
| Mute channel | Off | Present | App | Shipped (per-channel mute; see §7 L4). |
| Inline `<pubkey:1:Name>` contact sharing | Off | Present | App | Receive: contact chip + "Add contact" (known contact opens info). Send: "Copy share tag" in contact info / Settings > Radio. Upstream issue #347. |

### Repeater / admin
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| Repeater/room pairing + remote admin | Off | Present | App | Repeater console exists. Structured repeater settings editor (allow-listed `set` + `get` read-back, per-change confirm, typed-name confirm for radio f/bw/sf/cr; no `prv.key`) added in plan 28 item 1.2. Observer firmware `snmp` on/off added as a separately read group (no `snmp.community`). |
| Run CLI on node | DMC | Partial | App | Companion `CMD_RUN_CLI_COMMAND 66` (v14+) available to host. |
| Channel spam detection and blocking (Spam Guard) | N/A | Present | App | Not an official-app or DMC firmware feature: modelled on the separate openhop-spamguard add-on for OpenHop nodes and written from scratch. Detects spam behaviour on the protected channels, marks it in chat (with Hide spam) and, in Protect mode, has the host repeater drop what a block catches or writes the blocks into a connected OpenHop node's policy as `rtfm-spam:` rules. Off by default and starts in Monitor. The OpenHop sync is not tested against a real node. Migration `_137`. |

### Adverts / path / map
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| Advert / message path viewer | Off | Present | App | Path discovery + network graph. |
| Slippy-tile map | Off | Present | App | Leaflet + Esri raster. |
| Antenna coverage tool | Off | Absent | Adapt | Heavy; mobile-oriented. **[web]** |
| Line-of-sight analysis | Off | Absent | Adapt | Heavy; mobile-oriented. **[web]** |
| Phone GPS location sharing | Off | Absent | N/A | No device GPS in a server context. |
| Shared-location markers on map | Off | Present | App | Map Overlays > Shared locations: meshcore-open `m:` markers and `lat, lon` pairs from DMs + channels, newest per sender or all (`GET /api/messages/locations`). RTFM-EV extra: MGRS references and a Decimal/DMS/MGRS display setting (no other client sends MGRS). |
| MeshCore TEAM beacons, waypoints and capability adverts | N/A | Present | App | Not a meshcore-open feature: payloads of the separate MeshCore TEAM app and signalk-meshcore. Chat cards, Map Overlays > Beacons and a per-contact beacon history (`GET /api/messages/beacons`). Sending: TEAM waypoints from the location picker, a manual `#TEL:` beacon from the Share location menu of a private channel (composer text, sent by the user) and an optional periodic `#TEL:` beacon (Settings, off by default). |

### Telemetry
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| Telemetry history (battery etc.) | Off | Present | App | `_061`/`_062`. |
| Noise-floor viewer | Off | Absent | App | Needs signal-storage foundation (see §6). **[web]** |
| Receive-error graphs | Off | Present | App | My Node "Receive errors" card from the companion `STATS_PACKETS` `recv_errors` counter (firmware v1.12+), sampled with airtime (`_116`). OpenHop nodes: from the OpenHop API radio CRC error history (API must be configured). |
| Direct/Flood packet metrics | Off | Partial | App | Needs signal-storage foundation. **[web]** |

### Neighbor discovery
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| Query a repeater's neighbors | both | Present | Adapt | `POST /contacts/{key}/repeater/neighbors` → `fetch_all_neighbours` (`REQ_TYPE_GET_NEIGHBOURS 0x06` via companion `CMD_SEND_BINARY_REQ 50`). Repeater-only opcode; room servers return "unknown command". |
| Neighbors on map + per-link signal | Off | Present | App | `RepeaterNeighborsPane` + `NeighborsMiniMap` (SNR/distance/last-heard + map). `scopes`/`status` are companion-unreachable (firmware `NeighborDiscoverEntry`/MQTT-only → L3), NOT in the binary response. |
| Per-link signal history (X2b) | Off | Present | App | `link_signal` table + inline sparkline / detail chart; repeater-query + passive 0-hop traffic perspectives. |

### Regions / scopes
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| Message region scope | both | Partial | App | `_063` exists; not yet surfaced/complete. |
| RegionMap scope tree display | DMC | Present | Adapt | Repeater tree via the RF regions request (`RepeaterRegionsPane`); own tree in Settings > Host repeater (published on the `config` topic). Companion `CMD_GET_DEFAULT_FLOOD_SCOPE 64` shown read-only in Settings > Radio (`GET /radio/default-flood-scope`). |
| Region-gating (duty-cycle) state | DMC | Partial | Adapt | Own host repeater gate state is in Settings > Host repeater stats, on the `config` topic and (live) on the opt-in `filter` topic; other repeaters' `region_gate{}` only exists on the DMC MQTT `filter`/`config` topics (needs an MQTT subscriber; not built). |
| IATA routing code | DMC | Partial | App | Community MQTT has `iata`. |

### MQTT export (RTFM-EV as the companion bridge)
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| `status` topic | DMC | Present | App | Community MQTT only; interval hardcoded 5 min. |
| `packets` topic | DMC | Present | App | Community MQTT raw-ish format. |
| `raw` topic | DMC | Partial | App | Private MQTT has `.../raw/...`; no per-broker toggle. |
| Per-broker per-topic toggles | DMC | Absent | App | DMC: `mqtt_status_enabled=1`, `mqtt_raw_enabled=0` default off. |
| Configurable status interval | DMC | Absent | App | DMC limits: 1-60 min (CLI) / 1000ms-3600000ms (bridge), default 5 min. |
| `neighbors` topic publish | DMC | Present | Adapt | Opt-in `publish_own_neighbors`: own table from the host repeater (zero-hop repeater adverts + the opt-in neighbour poll: zero-hop discover, zero-hop anon regions request per neighbour), sent once per completed poll while the host repeater is shadow or armed. Remote repeaters' tables ride on `node_neighbors` (plan [24]). |
| `filter` stats topic | DMC | Present | Adapt | Opt-in `publish_filter` (60-600 s): the host repeater's DMC filter counters, config and `region_gate` in the observer shape; only while the host repeater is shadow or armed, `dryrun: true` unless armed. |
| `config` topic (NEW this branch) | DMC | Present | Adapt | Opt-in `publish_config`: own config snapshot (identity, radio, host repeater `repeat` / `region_gate` / `region.scopes[]`, mqtt toggles); firmware-only sections omitted. |
| Wire-compatible DMC payload schemas | DMC | Absent | App | Mirror `MQTTPayloadBuilder`/`MQTTMessageBuilder` JSON shapes. |

### Internationalization
| Feature | Ref | RTFM-EV | Appl. | Notes |
|---|---|---|---|---|
| UI language selection (EN/NL/DE) | RTFM | Absent | App | Whole sub-project; see §9 and separate spec. |

## 6. Key findings and corrections

1. **Companion firmware exposes no MQTT.** The DMC observer (all six topics) is
   repeater/room-server-only; no `platformio.ini` env combines `companion_radio`
   with `WITH_MQTT_BRIDGE`. RTFM-EV is the correct bridge: it reconstructs the
   payloads host-side and publishes them itself.

2. **Host-side reconstruction path** (companion `CMD_*` API, protocol v14 /
   `FIRMWARE_VER_CODE 14`):
   - `CMD_GET_STATS 56` (core/radio/packets counters) → `status`-equivalent payload.
   - `CMD_SEND_BINARY_REQ 50` relaying `REQ_TYPE_GET_NEIGHBOURS 0x06` to repeaters
     → `neighbors` data.
   - `CMD_GET_DEFAULT_FLOOD_SCOPE 64` → companion's own scope/region.
   - `CMD_RUN_CLI_COMMAND 66` → arbitrary node CLI.
   - Raw packets RTFM-EV already receives → `raw`/`packets`.

3. **MQTT is a differentiator, not parity.** It is absent from the official app,
   so it will not appear in any "official app" comparison; it is justified by the
   DMC ecosystem instead.

4. **DMC payload schemas are the interop contract.** To be wire-compatible,
   RTFM-EV should mirror the JSON field sets of `MQTTPayloadBuilder.cpp` (status,
   packets, raw, neighbors) and `MQTTMessageBuilder.cpp` (filter, config), and the
   `meshcore/{iata}/{device}/{type}` topic layout.

5. **Official status-interval limits** (answering the explicit request):
   **1-60 minutes** at the CLI (`set mqtt.interval`), bridge-clamped
   1000ms-3600000ms, **default 5 minutes**. Neighbors publish 12-336 h (default
   24 h); filter stats 60-600 s (default 60 s, 0=off); packets are event-driven
   (toggle only, no interval).

6. **Signal-storage foundation is a prerequisite**, not a feature. Noise-floor
   viewer, receive-error graphs, Direct/Flood metrics, and per-link neighbor
   signal all depend on persisting `rssi/snr/payload_type` (see
   `raw-packets-no-signal-columns` memory). It should land before the telemetry
   and neighbor-signal parity items.

7. **`config` topic (type 5) is new in this branch** and carries a full node
   config snapshot including `region_gate`, `region.scopes[]`, `repeat{}`. It is
   the richest single source for region/scope surfacing.

## 7. Prioritized backlog

Ranking axes: value, effort, protocol/firmware risk, differentiator-vs-parity.
Each "Now/Next" item gets its own brainstorm → spec → plan cycle.

### Now
- **N1. Signal-storage foundation** - ✅ SHIPPED (PR #12, migrations `_065`/`_066`;
  `rssi/snr/payload_type` on `raw_packets`, `/api/packets/recent|timeseries`).
  Unblocked Phase-3 (packet-feed history, My Node, MeshHealth - all merged).
- **N2. i18n (EN/NL/DE)** - ✅ SHIPPED, PR #24 merged (custom runtime
  in `frontend/src/i18n/`, EN/NL/DE catalogs, `no-literal-string` guard at error).
  NL/DE machine-drafted, native review still outstanding. Credit Marcel (§9).

### Next
- **X1. MQTT export parity** - ✅ SHIPPED, PR #41 merged
  (`feat/mqtt-dmc-observer-export`). It added a `mqtt_dmc_observer` fanout type: per-topic
  toggles (`status`/`packets` on, `raw` off), configurable status interval
  (1-60 min, clamp 1000-3600000 ms), faithful DMC firmware wire schema
  (`meshcore/{IATA}/{DEVICE}/{status|packets|raw}`, string SNR/RSSI, array path,
  `+00:00` timestamps, no LWT). Spec + plan under `docs/superpowers/`.
  Superseded by PR #60: the standalone `mqtt_dmc_observer` type was removed and
  the community MQTT module (`app/fanout/mqtt_community.py`) now carries per-topic
  toggles (`publish_status`, `publish_packets`, `publish_telemetry`,
  `publish_neighbors`, `publish_regions`) and `status_interval_ms`.
- **X2. Neighbor discovery** - DONE. The core (query a repeater's neighbors via
  `REQ_TYPE_GET_NEIGHBOURS 0x06` / `CMD_SEND_BINARY_REQ 50`; neighbor list +
  per-link signal + neighbors-on-map) was already shipped upstream and predates
  this audit; the rows above were mis-marked Absent. Verified out of reach:
  `scopes`/`status` are not in the binary response (firmware `NeighborDiscoverEntry`
  overlay, MQTT-only → L3); room servers do not answer `0x06` (repeater-only
  opcode). The buildable increment **X2b (per-link signal history)** shipped:
  `link_signal` table, opportunistic + tracked-cycle + passive 0-hop-traffic
  capture, history endpoint, sparkline + detail chart. Spec + plan under
  `docs/superpowers/`.

### Later
- **L1. Region / scope surfacing** - DONE (companion-reachable part): region
  pills + list sync shipped (plan [05]); a repeater's `region.scopes[]` tree is
  shown from the RF regions request (`RepeaterRegionsPane`, depth / flood /
  home) and RTFM-EV's own tree is edited in Settings > Host repeater and
  published on the `config` topic (L3); `CMD_GET_DEFAULT_FLOOD_SCOPE` surfaced
  2026-09-25 (`feat/radio-default-flood-scope`: `GET /radio/default-flood-scope`,
  read-only line under Settings > Radio > Flood Scope). Not built:
  `region_gate{}` live state of *other* repeaters, which only exists on the
  DMC MQTT `filter`/`config` topics (needs an MQTT subscriber, not a companion
  command).
- **L2. Telemetry graph parity** - DONE: noise-floor viewer and Direct/Flood
  advert metrics shipped (PR #94); receive-error graph shipped 2026-09-25
  (`feat/rx-error-graph`: `airtime_history.recv_errors`, migration `_116`,
  My Node "Receive errors" card); noise-floor overlay on the My Node RSSI
  chart (plan [21] S4: polled floor as a dashed line, `RSSI - SNR` estimate
  shaded) shipped 2026-09-25 (`feat/mynode-noise-floor-overlay`).
- **L3. MQTT `neighbors` / `config` topic publishing** - DONE: neighbor /
  region publish shipped with `subject_id` attribution (PR #90, plan [24]);
  `config`-topic publishing shipped 2026-09-25 (`feat/mqtt-config-topic`:
  opt-in `publish_config` on the community MQTT integration, retained
  `meshcore/{IATA}/{PUBKEY}/config` mirroring the DMC field set for the
  sections a host can fill).
- **L4. Small messaging parity** - DONE: mute channel shipped; inline
  contact sharing (#347) shipped 2026-09-25 (`feat/inline-contact-share`:
  `<pubkey:type:Name>` chips with "Add contact", "Copy share tag" next to the
  contact link). Auto contact discovery confirmed present 2026-09-25 (§5
  Messaging & contacts): automatic by default, with a per-type block and
  per-type new-node notifications; no approval queue, by design (every node
  is stored server-side).

### Won't / N/A
- On-device pairing UX, phone GPS location sharing - mobile-only.
- `filter` stats topic - repeater packet-filter concept with no companion analog.
- Antenna coverage / line-of-sight tools - deferred as heavy/optional; revisit
  only if there is user demand.

## 8. Reconciliation with `rtfm-ev-fork-port-plan`

- The fork-port plan's "signal-storage foundation FIRST" == **N1**. Consistent.
- Fork-port Phase 3 (packet-feed history, My Node, MeshHealth) sits behind N1 and
  overlaps **L2**.
- Independent wins issue #347 (inline contact sharing) maps to **L4**;
  issue #354 (reaction format) is unaffected by this audit.
- i18n (**N2**) and MQTT export (**X1**) are new here and should be added to the
  fork-port plan backlog. Neighbor/region (**X2**/**L1**) are new DMC-parity items.

## 9. Crediting Marcel Verdult (i18n sub-project)

`kiekr-i18n` is CC-BY 4.0. When RTFM-EV adopts its semantics or any of its NL/DE
strings, attribution is required:

> Internationalization approach and translation strings adapted from
> kiekr-i18n by Marcel Verdult (@marcelverdult),
> https://github.com/marcelverdult/kiekr-i18n, licensed CC-BY 4.0.

Note: kiekr-i18n keys map to the KiekR app's UI, not RTFM-EV's React components,
so the *approach* (flat JSON, `%1$s` placeholders, ICU plural objects, `_meta`
blocks, English fallback) ports cleanly, but the key set must be authored against
RTFM-EV's own components. NL/DE string reuse is opportunistic where UI text
matches. This is detailed in the i18n sub-project spec, not here.

## 10. Next steps

1. You review this audit and the ranking.
2. On approval, reconcile the `rtfm-ev-fork-port-plan` memory with §7/§8.
3. Brainstorm the first "Now" item into its own spec (recommend **N2 i18n**, since
   you named it first and it has the least protocol risk; **N1** if you prefer to
   unblock telemetry/neighbor parity first).

## 11. MeshCore firmware 1.18 (2026-10-15)

Source: release notes https://blog.meshcore.io/2026/10/15/release-1-18-0 and the
`companion-v1.17.1...companion-v1.18.0` / `repeater-v1.17.1...repeater-v1.18.0` diffs in
`meshcore-dev/MeshCore`, plus meshcore_py 2.3.16. Built on branch
`feat/meshcore-1-18-parity` (migrations `_150`, `_151`).

| 1.18 change | RTFM-EV |
|---|---|
| Companion CLI, `CMD_RUN_CLI_COMMAND` 66 / `RESP_CODE_CLI_REPLY` 29 (#3298, #3329, #3357, #3442, #3458) | Present: `POST /api/radio/cli`, console in Settings > Radio and My Node |
| Remote CLI to companions, txt_type 3 | Present: contact console and DM header toggle via `POST /contacts/{key}/command` |
| Remote CLI permission, contact flags 0x10 | Present: per-contact switch, re-applied on sync |
| Incoming txt_type 3 queued to the app | Present: stored as a marked DM line, silenced |
| Sensor telemetry push, REQ 0x08 / 0x09 (#3402, #3497) | Present: sensor dashboard and live push with renewal |
| Transport code 0 un-scoped (#3568) | Present: `path_utils.is_scoped`; the host repeater engine applies the `*` rules and `flood.max.unscoped` to it (Dutch-MeshCore/MeshCore#22) |
| Repeater `power`, `gps diag` (#3200, #3202) | Present: node-info power row, console suggestions |
| Repeater `radio.fem.*` moved to board level | Present: unsupported reply already read as unsupported |
| Configurable companion CAD, int.thresh, tx delays, agc (now prefs) | Present through the companion command line |
| On-device Node Discover screen (#3279) | N/A: device UI |
| BLE+WiFi multi-interface builds | N/A: transport; a WiFi companion is a TCP radio |
| `CMD_SEND_CHANNEL_DATA` 165-byte limit, `CMD_SEND_RAW_DATA` path fix (#3235) | N/A: RTFM-EV sends neither |
| Hidden repeater not discoverable with adverts off (#3538) | Note: Mesh Discovery will not list such repeaters |

Open: none of this was tried on a real 1.18 companion or sensor yet. Everything that
transmits (remote commands, sensor subscribe and renew) is covered by tests only.

