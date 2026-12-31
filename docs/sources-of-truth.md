# Sources of Truth

Date: 2026-09-10 (updated 2026-09-22: OpenHop, EU analyzer API endpoints; 2026-09-25: analyzer name resolution, channel naming; 2026-10-15: MeshCore 1.18; 2026-12-03: MeshCore 1.19)

Canonical upstreams for the firmware and tooling RTFM-EV interoperates with. When
a plan or feature depends on a wire format, CLI verb, MQTT payload shape, or URL
scheme, verify it against the repo listed here (code is truth), not against
secondhand summaries.

All GitHub URLs below were verified from the `origin`/`upstream` remotes of local
checkouts on 2026-09-10 (the OpenHop entries on 2026-09-22). Local paths are the
machine this was authored on and may differ elsewhere.

File paths belong to the repository named in their entry. Only paths said to be
RTFM-EV's own (usually `app/`, `frontend/`, `tests/`, `scripts/`) exist here;
for example `docs/companion_receive_filter.md` is a file in meshcomod, not in
this repo.

## Firmware

### Official MeshCore
- Repo: https://github.com/meshcore-dev/MeshCore
- Role: canonical firmware, protocol, and companion `CMD_*` API. Upstream of both
  DMC and meshcomod below.
- Local: `G:\Github\repositories\Meshcore` (no git remote configured locally).
- Adverts: a contact's advert is refused when its timestamp is not newer than the
  one stored for that contact (`src/helpers/BaseChatMesh.cpp` `onAdvertRecv`,
  `timestamp <= from->last_advert_timestamp`), and app data is at most
  `MAX_ADVERT_DATA_SIZE` bytes. RTFM-EV follows both in
  `app/packet_processor.py` `_check_advertisement` and
  `app/decoder.py` `parse_advertisement`.
- 1.18 (2026-10-15, release notes https://blog.meshcore.io/2026/10/15/release-1-18-0):
  companion `FIRMWARE_VER_CODE` 14; `CMD_RUN_CLI_COMMAND` 66 answered by
  `RESP_CODE_CLI_REPLY` 29 (`examples/companion_radio/MyMesh.cpp` `handleCommand`,
  `src/helpers/CommonRadioPrefs.cpp`); `TXT_TYPE_CLI_COMMAND` 3 for commands to another
  companion, run only for a contact with flags bit 0x10 (`ContactInfo::isRemoteCLIAllowed`);
  sensor `REQ_TYPE_SUBSCRIBE` 0x08 / `REQ_TYPE_UNSUBSCRIBE` 0x09 with pushes as
  `PUSH_CODE_BINARY_RESPONSE` (`examples/simple_sensor/SensorMesh.cpp`; thresholds use
  `LPPData::getDataSize`/`getMultiplier` in `src/helpers/sensors/LPPDataHelpers.h`);
  transport code 0 is the wildcard region (`RegionMap::findMatch`). meshcore_py 2.3.25 has
  `run_cli_command` and the sensor requests 0x08 / 0x09 (`telemetry_subscribe`); we
  still build those frames ourselves in `app/services/sensor_push.py`.
- 1.19 (2026-12-03, release notes https://blog.meshcore.io/2026/12/03/release-1-19-0,
  compared as `companion-v1.18.0...companion-v1.19.0`): no companion frame change
  (`FIRMWARE_VER_CODE` unchanged, no new `CMD_*`). Repeaters answer `REQ_TYPE_SUBSCRIBE`
  0x08 / 0x09 like sensors (`examples/simple_repeater/MyMesh.cpp`: role read-only or
  admin, grant capped at 3600 s, no GPS case). Sensors take an `LPP_GPS` threshold as a
  movement distance (`SensorMesh::telemHasChanged`: 4-byte `LPP_DISTANCE` in an
  11-byte entry; refused for shared logins). `ro.password` read-only login on repeaters
  and sensors (`src/helpers/CommonCLI.cpp`, shared logins kept in RAM only,
  `src/helpers/ClientACL.cpp`). GPS CLI moved to `src/helpers/CommonGpsPrefs.cpp`;
  `get/set advert.loc` next to `gps advert`. GroupData types 0150 Road Events, 0160
  Knit, 0170 MeshTrax (`docs/number_allocations.md`). Scope 0 is unscoped for
  `flood.max.unscoped` and the wildcard deny flag (`RoutingPolicy.h`, `RegionMap.cpp`),
  which the host repeater engine already did.

### DMC-MeshCore (two flavours - this distinction matters for the Repeater Manager)
- Repo: https://github.com/Dutch-MeshCore/MeshCore (upstream: `meshcore-dev/MeshCore`).
- Local: `G:\Github\repositories\Dutch-MeshCore\MeshCore`.
- **DMC Repeater** - branch `dmc-dev`. Stock repeater firmware plus DMC
  configuration and packet-filter management exposed over **Serial / RF CLI**. No
  on-device MQTT. Target for remote repeater-management panel extensions.
- **DMC-MQTT-Repeater / Observer** - branch `dmc-observer-dev`
  (`dmc-observer-poll-dev` adds the `poll.*` settings on top).
  Everything in DMC Repeater plus **on-device MQTT** (`WITH_MQTT_BRIDGE`), webconfig,
  and wifi. Six MQTT topic types: `status`(0) / `packets`(1) / `raw`(2) /
  `neighbors`(3) / `filter`(4) / `config`(5). Payload builders:
  `src/helpers/MQTTPayloadBuilder.cpp`, `src/helpers/MQTTMessageBuilder.cpp`.
  Topic layout `meshcore/{iata}/{device}/{type}`.
- Note: MQTT is **repeater/room-server only**; the companion firmware has no MQTT.
  RTFM-EV bridges companion data host-side (see `docs/parity-audit.md` §6).
- Console type-ahead (`frontend/src/utils/cliCommands.ts`): the "(DMC)" entries
  follow `dmc-dev` `0ecf6d4c`, the packet filter ones `bd30f19b` (`docs/cli_commands.md`,
  `examples/simple_repeater/{MyMesh,Filter,Fleet}.cpp`, `src/helpers/Radio2.h`,
  `src/helpers/CommonRadioPrefs.cpp`, `examples/companion_radio/CompanionNet.cpp`),
  the "(DMC observer)" ones `dmc-observer-dev` `9805f288`
  (`src/helpers/{ObserverCLI,NodeDiagCLI,CommonCLI}.cpp`).

### meshcomod (a.k.a. the "meshcomod-EV fork")
- Repo: https://github.com/Elektr0Vodka/meshcomod (upstream:
  https://github.com/ALLFATHER-BV/meshcomod).
- Local: `G:\Github\repositories\Elektr0Vodka\meshcomod`.
- Role: multi-transport **companion** firmware (USB + BLE + TCP simultaneously) for
  Heltec / Seeed. Source of CAD and phone-GPS support that RTFM-EV features build on.
- Version: reports `FIRMWARE_VER_CODE` 27 on every release, so the version string
  decides features; `v1.18.0.1` (MeshCore 1.18 merge) has the companion command line.
- Companion receive filter (`filter` CLI): `examples/companion_radio/CompanionFilter.{h,cpp}`
  and `filter/FilterStats.h` are the reply formats `app/services/companion_filter.py`
  parses; `docs/companion_receive_filter.md` is the user documentation.
- Meshcomod command contact: `examples/companion_radio/MyMesh.cpp`
  (`MESHCOMOD_PUB_KEY_PREFIX` "MESHCM", `getMeshcomodContact`, the
  `CMD_SEND_TXT_MSG` local branch with its immediate `PUSH_CODE_SEND_CONFIRMED`,
  `pushMeshcomodReply`, `handleMeshcomodCommand` and `kMeshcomodHelpMsg`) is what
  `app/meshcomod_contact.py` and `frontend/src/utils/meshcomodContact.ts` follow.
- Related: standalone touch UI moved to https://github.com/ALLFATHER-BV/wadamesh.

### OpenHop
- Repos: https://github.com/openhop-dev/openhop_repeater (daemon) on
  https://github.com/openhop-dev/openhop_core.
- Local: `G:\Github\repositories\openhop-dev\openhop_repeater`,
  `G:\Github\repositories\openhop-dev\openhop_core`.
- Role: MeshCore-compatible repeater / room-server daemon (Python). Speaks the
  companion protocol over TCP, so RTFM-EV can use it as the radio; detected by
  device model prefix (`app/services/openhop.py`). Its REST API
  (`repeater/web/api_endpoints.py`) backs the OpenHop management panes
  (`app/services/openhop_api.py`) and the My Node TX/RX airtime chart via
  `/api/airtime_chart_data`, because OpenHop's companion stats frame reports RX
  airtime as 0.
- Policy patterns: `matches_regex` is only in `repeater/policy_engine.py` on `dev`
  (read at `56b130a`, 2026-12-29), not in `main` or releases 1.1.2 to 1.1.5, where
  an unknown operator never matches and `policy_validate` accepts any rule.
  `policy_preview` (`repeater/web/policy_preview.py`, dev only, read at `c7bc48c`,
  2026-12-30) refuses a broken pattern without a log line.
- Host repeater (plan 29): `repeater/engine.py` (gate order, delay formula and 5 s cap,
  seen table), `repeater/airtime.py` (60 s duty-cycle window, `max_airtime_per_minute`
  3600 ms) and `repeater/policy_engine.py` (rule format and operators) are the model
  for `app/services/host_repeater_*.py`. Forwarding rules themselves come from
  MeshCore `src/Mesh.cpp`, repeater gates from `examples/simple_repeater/MyMesh.cpp`
  and `src/helpers/RoutingPolicy.h`, the packet filter from DMC `dmc-dev`
  (`bd30f19b`, 2026-12-23) `examples/simple_repeater/Filter.{h,cpp}`, `Limiter.h`,
  `AdvertLimiter.h`, `AdvertTimes.h`, `ChannelBudget.h`, `PathBlock.h`, `SenderRules.h`, `MessageAge.h`, `MessageContent.h`,
  `ChannelKey.h` and `docs/packet_filter_reference.md`, checked against its
  `test/test_filter_*`; the MQTT `filter` topic from `dmc-observer-dev`
  `src/helpers/MQTTFilterStatsJson.h`, the `config` extras from
  `src/helpers/MQTTMessageBuilder.cpp` `buildConfigMessage`, and the neighbours table,
  poll and `neighbors` topic from `examples/simple_repeater/MyMesh.cpp`
  (`putNeighbour`, `onAdvertRecv`, `sendNodeDiscoverReq`, `startNeighborDiscover`,
  `sendAnonRegionsReq`, `finishNeighborDiscover`) and `src/helpers/MQTTPayloadBuilder.cpp`
  `buildNeighborsMessage`. The EU sub-band table
  from DMC `src/helpers/DutyCycleLimits.cpp`. The region map and duty-cycle region
  gating follow DMC `dmc-dev` `src/helpers/RegionMap.{h,cpp}` (`findMatch`,
  `depthOf`, `getMaxGateLevel`, `applyDutyGate`), `examples/simple_repeater/MyMesh.cpp`
  (`onRecvPacket`, the `dc.gate` loop) and `src/Dispatcher.cpp`
  `getTxDutyCyclePercent` with `src/helpers/TxDutyWindow.h` (share of the last 60 s
  spent transmitting), read at `0ecf6d4c`. Before 2026-12-13 the gate used the older
  budget meaning (70 / 10); the firmware dropped it in `07e7bbb5` and keeps the new
  threshold under another key, as RTFM-EV does.
- Host repeater rule extensions (regex `matches`, per-rule `prob` / `throttle`,
  channel-name / region / path-position fields, per-rule hits and saved airtime)
  follow the jhuebert/MeshCore repeater packet filter: https://github.com/jhuebert/MeshCore
  branch `repeater-filter`, `FILTER.md` (user guide, read 2026-09-25) and
  `examples/simple_repeater/PacketFilter.{h,cpp}`, `RateLimiter.h`, `TinyRegex.{h,cpp}`.
  Semantics kept: first match wins, a rule that steps aside (failed roll, within
  budget) lets later rules decide, `prob` is deterministic per packet, throttle
  state is RAM-only, `hits` counts decisions and `pass` the within-budget slips,
  saved airtime is billed for rule and rate-limiter drops only. Deliberate
  differences: Python `re` instead of TinyRegex, a keyed throttle budget
  (per sender / channel / first hop) the firmware does not have, 100 rules.

### DMC OTA
- Repo: https://github.com/Dutch-MeshCore/DutchMeshCore-OTA
- Local: `G:\Github\repositories\Dutch-MeshCore\DutchMeshCore-OTA`.
- Role: over-the-air update service/manifests for DMC firmware; reference for the
  OTA check/update sub-phase of firmware-aware management.
- Flasher web tool: https://flasher.dutchmeshcore.nl
  (local: `G:\Github\repositories\Elektr0Vodka\flasher.dutchmeshcore.nl`).

## Application / this project
- RTFM-EV: https://github.com/Elektr0Vodka/RTFM-EV (this repo; push to the fork
  `origin`, never upstream).
- Old fork being ported from: https://github.com/Elektr0Vodka/Remote-Terminal-for-MeshCore-EV
  (3.14.0+EV; local `G:\Github\repositories\Elektr0Vodka\Remote-Terminal-for-MeshCore`).

## Tooling & data sources
- DMC Toolbox (channel browser, region/scope data): https://toolbox.dutchmeshcore.nl
  (repo https://github.com/Dutch-MeshCore/Dutch-Meshcore-Toolbox;
  local `G:\Github\repositories\Dutch-MeshCore\Dutch-Meshcore-Toolbox`).
  Its USB config page is also the source of truth for the **device config file
  format** that the fleet config library stores and exports
  (`src/hooks/useSerialDevice.ts` `exportConfig` / `importFromJson`, section
  shapes in `src/lib/config/*.ts`; read at commit `b36c356`). The repo has no
  licence file: match the file format, take no code from it. When the toolbox
  adds a key that holds a secret, add it to `_SECRET_PATHS` in
  `app/services/fleet_config.py`.
  Reading a device over a USB cable (plan 32 Phase 3,
  `app/services/fleet_device_cli.py`) writes that same file, so the toolbox's
  list of variables (`DeviceVars`, `VAR_MIN_VERSION` in `src/types.ts`) and
  section shapes are the source for `VAR_KEYS` and the section readers there.
  The **commands and reply formats** of the text command line are taken from
  the firmware source, not from the toolbox: stock
  `src/helpers/CommonCLI.cpp` and `examples/simple_repeater/main.cpp`
  (meshcore-dev), DMC `examples/simple_repeater/Filter.cpp` and
  `src/helpers/CommonCLI_Observer.cpp` (branch `dmc-observer-dev`, read at
  `923fc428`). When the firmware changes a reply, the parser or a read-back
  check there changes with it.
  The observer's **web config** (plan 32 Phase 4, `app/services/fleet_webconfig.py`)
  follows DMC `src/helpers/esp32/WebConfigServer.cpp` (routes, login, the
  save/result contract, the masked answers) and `src/helpers/WebConfigKeys.h`
  (the keys a save takes), read on `dmc-observer-dev` at `923fc428`. The newer
  `dmc-observer-dev-1171-regiongating` branch was not read for it. When the
  allow-list there changes, `ALLOWED_SET_KEYS` changes with it.
- MCCL (MeshCore channel lists / wordlist source): https://github.com/Elektr0Vodka/MCCL
  (local `G:\Github\repositories\Elektr0Vodka\mccl`). The channel finder's bundled
  "Known channels (MCCL)" list, `frontend/public/wordlists/known-channels.txt`, is
  a snapshot of `list_nl/channel-rainbow.json`. Rebuild it with
  `python scripts/build_mccl_wordlist.py <channel-rainbow.json> frontend/public/wordlists/known-channels.txt`.
  The same file, fetched live, is the **MCCL masterlist** source of Channel
  Registry > **From catalog** (`GET /api/catalog/mccl` in `app/routers/catalog.py`,
  URL overridable with `MESHCORE_CATALOG_MCCL_URL`).
- meshcore-channels (community channel catalog, CC0-1.0):
  https://github.com/marcelverdult/meshcore-channels. Channel Registry >
  **From catalog** reads `channels-by-country.json` from its `main` branch
  (`app/routers/catalog.py`, base URL overridable with
  `MESHCORE_CATALOG_CHANNELS_BASE_URL`). The validation patterns follow its
  `schema/channel.schema.json` (read 2026-12-04): names
  `^#?[a-z0-9]{1,29}(-[a-z0-9]{1,29})*$`, description 1-200 chars, key
  base64 of 16 bytes, only on non-hashtag channels. When the schema changes,
  the patterns there change with it.
- meshcore-regions (community region catalog, CC0-1.0):
  https://github.com/marcelverdult/meshcore-regions. Settings > Radio > Known
  Regions > **From community catalog** reads the `tree` of `index.json` from its
  `main` branch (`GET /api/catalog/regions*` in `app/routers/catalog.py`, base URL
  overridable with `MESHCORE_CATALOG_REGIONS_BASE_URL`). Codes follow its
  `schema/region.schema.json` (read 2026-12-05): `^[a-z0-9]{1,29}(-[a-z0-9]{1,29})*$`,
  name 1-200 chars. The node's `code` (for example `nl-nh-ams`) is what goes into
  `known_regions`, not the leaf `name`; meshwiki.nl "Lijst van regio's" lists the
  same full codes for repeater configuration. The catalog is synced nightly from
  map.kiekr.app and lists codes that are not used on air.
- EU MeshCore Analyzer (map / mobile layout reference): https://github.com/EU-Meshcore-Analyzer/EU-Meshcore-Analyzer
  (local `G:\Github\repositories\Elektr0Vodka\EU-Meshcore-Analyzer`).
  Its public API is also a runtime data source: `https://meshcore-analyzer.eu` is the
  default `analyzer_url` (route checks and who-heard lookups; not the map's node
  import, which has no analyzer default since migration `_190`), and
  `https://meshcore-analyzer.eu/api/regions/scopes` is the example
  `region_sync_url` (default empty; `app/routers/regions.py`).
  On request only (contact pane, "Check with analyzer"), `GET /api/nodes/{pubkey}/reach`
  and `POST /api/paths/inspect` on the host of `analyzer_url` validate
  suggested DM routes (`app/services/analyzer_path_check.py`).
- MeshCore map: https://map.meshcore.io. Runtime data source for the external node
  overlay ("Analyzer nodes") when `external_map_source` is `meshcore_map`, the default
  since migration `_155`: `GET https://map.meshcore.io/api/v1/nodes`, a bare JSON array
  of every node uploaded to the map (`public_key`, `type`, `adv_name`, `adv_lat`,
  `adv_lon`, `updated_date` = last seen, ...; ~67k nodes / ~50 MB uncompressed, ~17 MB gzip on
  2026-10-19; 77k located nodes, ~60 MB uncompressed, ~20 MB gzip on 2026-12-11). Fetched server-side by `app/services/external_map.py`.
- Model provider APIs for unread summaries and Translate (`app/services/llm_client.py`),
  read on 2026-12-22, called only when the operator sets one up:
  - OpenAI chat completions:
    https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
    (`max_tokens` deprecated for `max_completion_tokens`; `finish_reason`, `message.refusal`)
    and https://developers.openai.com/api/docs/guides/error-codes.
  - LM Studio lists only `max_tokens`:
    https://lmstudio.ai/docs/developer/openai-compat/chat-completions. OpenRouter can put
    an `error` on a choice: https://openrouter.ai/docs/api-reference/overview.
  - Anthropic Messages API: https://platform.claude.com/docs/en/api/overview (headers),
    https://platform.claude.com/docs/en/api/versioning (`anthropic-version`),
    https://platform.claude.com/docs/en/api/errors and
    https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons.
- Dutch Antenneregister (Antennebureau, part of the RDI): https://antenneregister.nl.
  Runtime data source for the map's antenna layer: the public WFS
  `https://antenneregister.nl/mapserver/wfs/` (feature types `Antennes` and
  `Antennes_Groepen`, EPSG:28992 only; capabilities state `Fees: none`,
  `AccessConstraints: none`). Fetched only on a manual sync
  (`app/services/antenna_register.py`). Its viewer's own JS shows the field
  meanings (power is labelled "Vermogen (dBW)"). The register's fields are
  defined in Frequentiebesluit art. 20c lid 1 (Stb. 2009, 560): height from
  ground level to the geometric centre of the antenna, power in dB watt ERP in
  the main beam direction; no beamwidth, gain or tilt, so the map's radiation
  patterns (`frontend/src/map/antennaPatterns.ts`) assume them. Amateur sites
  (`HOOFDSOORT` `ZENDAMATEURS`) have no antenna rows: no band, no power. RD New
  to WGS84 is
  `app/rd_new.py`, checked against PDOK locatieserver `centroide_rd` /
  `centroide_ll` pairs.
- Cornmeister / Argus analyzer (node/packet lookup reference; Go): https://github.com/Elektr0Vodka/Argus-mesh-analyzer
  (local `G:\Github\repositories\Elektr0Vodka\cornmeister-mesh-analyzer`).
  Public site: https://cornmeister.nl (node URL scheme `#node?id=<64-hex>`).
  Runtime use: `https://cornmeister.nl/api/nodes/{pubkey}/detail` is the preset
  `node_api_url_template` for opt-in name resolution of unnamed full-key contacts
  (`app/services/analyzer_resolution.py`, plan [16] case (a), PR #226). The
  meshcore-analyzer.eu software behind cornmeister.nl, meshcore-analyzer.eu,
  analyzer.meshcorenetz.de and analyzer.meshdresden.eu names the default Public
  channel `public` in `/api/channels`; channel links use that (PR #231), while
  on8ar's CoreScope keeps `Public`.
- mc-radar analyzer: https://mc-radar.woodwar.com (node URL scheme `/node/<64-hex>`;
  packet URL scheme `/packet/<16-hex>`, where the 16 hex are the firmware packet
  hash in lower case, the same value `POST /api/packets/who-heard` returns as
  `packet_hash`).
- collector-wardrive (wardrive ingest reference): local
  `G:\Github\repositories\Dutch-MeshCore\collector-wardrive`.
  `docs/observer-feed-contract.md` fixes the topic grammar
  (`meshcore/{label}/{PUBKEY}/wardriver/obs|track`, labels `hunter` and
  `wardriver`), that the topic key is the authenticated key, and that the
  payload `origin_id` matches it. It does not define the obs/track fields.
- Line of sight elevation sources: AHN from PDOK's WCS `https://service.pdok.nl/rws/ahn/wcs/v1_0` (coverages `dtm_05m` and `dsm_05m`, metres above NAP, CORS open; checked 2026-12-07: subsetting and output in EPSG:4326 and `SCALESIZE` work, the answer is a Deflate float32 GeoTIFF with predictor 3 and GDAL no-data 3.4028235e38, all no-data outside the Netherlands); 3D BAG from the WFS `https://data.3dbag.nl/api/BAG3D/wfs` (layer `BAG3D:lod12`, native CRS EPSG:28992, `b3_h_max` = highest roof point in m NAP). Built fresh in `frontend/src/los/{ahn,bag3d,geotiff}.ts`.
- Reach forecast, vegetation loss at a site under trees: ITU-R P.833-10 (09/2021), Annex 1, section 2.1 eq. 1 and Table 1 (read from the PDF on 2026-12-11), in `frontend/src/reach/vegetation.ts`. Interpolating Table 1 on logarithmic axes and using the woodland equation for a single tree are choices of this app, noted in the file.
- Wardrive page map functions (phase 3): core-hunter `app/src/{maplayers,hexlabels,rides,trail,terrain,sky,rotation,nodelayer,nodeposmode,coverage}.js` (behaviour, written fresh); terrain from the AWS Open Data terrarium tiles `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` (key-free, z10, attribution "DEM: Mapzen / AWS Open Data").
- Wardrive report cells: CoreScope's server hex grid (`cmd/server/hexgrid.go`,
  the grid of the analyzer coverage maps), as ported in core-hunter
  `app/src/hexgrid.js`; `tests/fixtures/wardrive_hex_vectors.json` was made by
  running that file (core-hunter 3928ebf) and pins `app/wardrive/hexgrid.py`
  and `frontend/src/wardrive/map/hexgrid.ts`. Ride gap (more than 10 minutes):
  core-hunter `app/src/rides.js`.
- Wardrive obs/track fields and companion-signed broker tokens: core-hunter
  (https://github.com/Elektr0Vodka/core-hunter, fork of efiten/core-hunter,
  the mesh-hunter.eu code), `app/src/wardrive.js` (`buildObs`, `buildTrack`,
  `v: 1`) and `app/src/companionsign.js` (`CMD_SIGN_START/DATA/FINISH`
  33/34/35, token `header.payload.signature`, username `v1_{PUBKEY}`). The
  wardrive plugin (`app/wardrive/models.py`) stores exactly those fields.
- Companion protocol the wardrive page uses (`frontend/src/wardrive/radio/`):
  core-hunter `app/src/transport.js` (BLE Nordic UART UUIDs), `selfinfo.js`
  (APP_START 0x01, SELF_INFO 0x05 with the key at bytes 4-35), `frames.js`
  (RX log push 0x88: SNR int8 / 4, RSSI int8, raw), `companionsign.js`
  (sign 33/34/35); USB serial framing from the `meshcore` Python package this
  repo pins (`serial_cx.py`: host 0x3c, radio 0x3e, uint16 LE length, frames
  over 300 bytes are invalid; 115200 baud). The contact table
  (`CMD_GET_CONTACTS` 0x04, `CONTACT_START` 0x02 with the count, `CONTACT`
  0x03, `CONTACT_END` 0x04; contact layout key 32, type, flags,
  out_path_len, out_path 64, name 32, last_advert u32, lat/lon i32 / 1e6)
  from that package's `reader.py` and `commands/contact.py`. Contact
  `lastmod` (u32 at byte 144) is the radio's clock when it last heard the
  contact (MeshCore `src/helpers/BaseChatMesh.cpp`, `getRTCClock()` on
  advert, path and message receipt) or the value another app wrote
  (`examples/companion_radio/MyMesh.cpp` CMD_ADD_UPDATE_CONTACT). The page
  reads the radio's clock first (`CMD_GET_DEVICE_TIME` 0x05 answered by
  `RESP_CODE_CURR_TIME` 9 with a u32, `MyMesh.cpp`, a local read) and puts
  `lastmod` on its own clock; it never sets the radio's clock.
- Wardrive page decoding and naming rules (phase 2): core-hunter
  `upstream/master` 000bb89, `app/src/meshpacket.js` (`classifyReception`),
  `names.js`, `namerules.js`, `attribution.js`, `feed.js`, `targetlist.js`,
  `filters.js`, `arrow.js`, read for behaviour only; the decoder is
  `@michaelhart/meshcore-decoder` (the patched multibyte build the app
  pins).
- Coverage map (Tools > Wardrive Map tab and the page's Map tab): behaviour
  of map.mesh-hunter.eu, core-hunter `upstream/master` 000bb89 `web/` (web
  1.27.0, the version the live site served on 2026-10-20) and
  `server/internal/httpapi`, read for behaviour only. The server's sender
  rules (`app/wardrive/senders.py`) follow the page's
  `frontend/src/wardrive/decode/reception.ts` and meshcore-decoder 0.3.0's
  payload validity checks; `tests/fixtures/wardrive_sender_vectors.json` is
  written by the page's decoder and checks both.
  The client's Locate maths (`frontend/src/wardrive/coverage/locate.ts`),
  attribution by reach, hues, rays and node rows (`attribution.ts`,
  `reach.ts`, `nodePositions.ts`) follow their `web/locate.js`,
  `attribution.js`, `coverage.js` and `nodelayer.js`; `locateVectors.json`
  and `reachVectors.json` in `frontend/src/test/wardrive/coverage/` came from
  running those files (generators in the coverage map ledger). Their zoom
  thresholds (`zoomfade.js`) are kept; the cell size hand-over is drawn for
  our grid (CoreScope sizes 6 to 15), not their 3 to 18 grid.
- Wardrive brokers (`app/wardrive/brokers.py` `BUILTIN_BROKERS`, served
  to the page; `frontend/src/wardrive/forward/brokers.ts` `DEFAULT_BROKERS`
  before the first answer): the DutchMeshCore entries are the `brokers` list
  in rx.mesh-hunter.eu's live `config.json` (read 2026-10-19):
  `wss://collector1.dutchmeshcore.nl:443` label `hunter`,
  `wss://collector2.dutchmeshcore.nl:443` label `wardriver`, both companion
  auth. meshcore-analyzer.eu: `wss://mqtt.meshcore-analyzer.eu:443`, token
  audience `mqtt.meshcore-analyzer.eu`, companion sign-in (owner answer,
  2026-10-20). on8ar was removed (owner answer). Observer packets for a
  `packets` broker follow RTFM-EV's own community MQTT publisher
  (`app/fanout/community_mqtt.py` `_format_raw_packet` and the topic
  builders: `meshcore/{IATA upper}/{KEY}/packets`); not checked against the
  analyzer's ingest.
- Companion stats (`frontend/src/wardrive/radio/protocol.ts`): the meshcore
  Python library `reader.py`, `RESP_CODE_STATS` 24 answering
  `CMD_GET_STATS` 0x38 with a type byte: core (0) `<B B H I H B>` with
  battery mV at bytes 2-3, radio (1) `<B B h b b I I>` with the noise floor
  int16 at bytes 2-3. Battery percent and the low threshold: core-hunter
  3928ebf `app/src/battery.js` (the firmware's 3000/4200 mV and 3500 mV).
- Auto-discover (`frontend/src/wardrive/discover/`): core-hunter
  `upstream/master` 000bb89 (2026-10-02) `app/src/discover.js`,
  `autoping.js`, `airtime.js`, `sweep.js`, `announce.js`, `tracetag.js`,
  `telemetryreq.js`, `anonreq.js`, `contactpath.js`, `feed.js`
  (`selectedRepeaterIds`, `selectedCompanionIds` (RTFM-EV keeps only full
  keys as companion targets, unlike rx), `heardRepeaterIds`) and
  `app.js` (`autoPingTick`, `toggleAutoPing`, `stopAutoPing`), read for
  behaviour; `src/test/wardrive/discoverVectors.json` is their output for
  fixed inputs. Companion replies (MeshCore-dev
  `examples/companion_radio/MyMesh.cpp`): CMD_SEND_CONTROL_DATA and
  CMD_SEND_SELF_ADVERT answer OK or ERR, CMD_SEND_TRACE_PATH,
  CMD_SEND_TELEMETRY_REQ and CMD_SEND_ANON_REQ answer SENT (6) or ERR.
  Battery 0 mV on boards without sensing: MeshCore-dev
  `src/helpers/stm32/STM32Board.h` and the Station G2/G3 variants.
- Float readout: core-hunter 3928ebf `app/src/floatreadout.js` (canvas into
  a video, picture-in-picture, fullscreen first on Android), read for
  behaviour only. RTFM-EV differs on the owner's request (2026-10-20):
  picture-in-picture first on Android too, no orientation lock, an upright
  canvas on an upright phone.
- MGRS conversion: the `mgrs` npm package (proj4js, MIT),
  https://github.com/proj4js/mgrs, v2.2.0. The frontend uses it directly;
  `app/mgrs.py` ports its inverse (`decode` + `UTMtoLL` + `toPoint`), and
  `tests/test_mgrs.py` holds vectors generated with that package. Keep both
  sides on the same version.
- Location-share wire format: meshcore-open `m:<lat>,<lon>|<label>|<flags>`
  (`lib/screens/map_screen.dart` `_formatMarkerMessage` / `parseMarkerText`,
  https://github.com/zjs81/meshcore-open).
- MeshCore TEAM wire formats (`#TEL:`, `#T:`, `#WAY:`, `#WRC:`, `#CAP:`):
  https://github.com/tmacinc/MeshCore-TEAM (`dev` branch), `lib/models/`
  `telemetry_message.dart`, `topology_message.dart`,
  `waypoint_mesh_message.dart`, `route_payload.dart`, `capability_message.dart`,
  `network_topology.dart` (bitmap bit order) and `waypoint.dart` (waypoint
  types). signalk-meshcore's independent `#TEL:` codec: `index.js`
  `decodeTEL` / `encodeTEL` in https://github.com/Banzarykey/signalk-meshcore.
  Ported in `app/team_payloads.py` and `frontend/src/utils/teamPayloads.ts`.
  RTFM-EV sends only `#TEL:` (`encode_telemetry` for the periodic beacon and
  its frontend mirror `buildTeamTelemetryPayload` for the manual one, TEAM's
  form) and single `#WAY:` waypoints (`buildTeamWaypointPayload`); the vessel types are
  RTFM-EV's own list, not part of either format. No real traffic sample was available
  when this was written; the fixtures are built from those encoders.
- TAK-MESHCORE (ATAK plugin) wire format: https://github.com/atakmaps/TAK-MESHCORE
  (`main`, v1.5.10), `app/src/main/java/com/atakmaps/meshcore/plugin/`
  `bluetooth/BtConnectionManager.java` (`ATAK_DATA` channel key, GRP_DATA data
  types `0xFF01` / `0xFF02`, `UVAX1|` envelope), `ax25/Ax25Frame.java`,
  `protocol/MeshCorePacket.java` (TLV types, GPS / chat / ping / ack layouts),
  `protocol/PacketFragmenter.java` (CoT fragments), `crypto/EncryptionManager.java`
  (AES-GCM envelope, recognised only) and `cot/CotBuilder.java` (gzip CoT).
  Decoded in `app/atak_payloads.py`, reassembled in `app/services/atak_reassembly.py`.
  Receive only; nothing is sent. Fixtures in `tests/atak_fixtures.py` are built by
  hand from these layouts; no captured traffic was available.
- MeshCore SAR: https://github.com/dz0ny/meshcore-sar (`main`),
  `lib/utils/sar_message_parser.dart` (`S:` markers, in `app/location_payloads.py`
  and `frontend/src/utils/sarPayloads.ts`) and `lib/utils/fast_gps_packet.dart`
  (16-byte fast-GPS datagram, data type `0xFFFF` = MeshCore `DATA_TYPE_DEV` from
  `src/helpers/TxtDataHelpers.h`, in `app/atak_payloads.py`).
- MeshCoreNG: https://github.com/MichTronics/MeshCoreNG (`main`, read 2026-10-19),
  `docs/payloads.md` (`MCL1` tracker report, big-endian), `src/Packet.h` (payload
  types 0x0C Atlas / 0x0D Location), `src/helpers/Atlas.cpp`, `src/helpers/TxtDataHelpers.h`
  (`DATA_TYPE_MESHCORENG_TRACKER 0x0200`) and `examples/simple_sensor/main.cpp`
  (tracker channel secret, sends only with a valid GPS fix). Decoded in `app/meshcoreng.py`
  and `frontend/src/utils/thirdPartyPackets.ts`. Receive only; no captured traffic.
- GRP_DATA data type owners for the chat placeholder (`frontend/src/utils/groupDataTypes.ts`):
  MeshCore `docs/number_allocations.md` plus the types projects use on their own,
  listed in the 2026-10-19 third-party traffic research report (section 3).
- MCOimg v3 channel pictures (GRP_DATA `0x0120` subtype `0x13`, `im3:` text; issue #391):
  HDDen/meshcore-open at `b04a027397aba45823e8e21725c419a905280f11`,
  `docs/mcoimg_v3_reference.md`, `docs/CHANNEL_APP_DATA.md` and the JS decoder in
  `docs/mcoimg-js/mcoimg-v3-codec.global.js` (MIT, copyright zjs81). Ported to
  `app/mcoimg_v3.py` (decoder only). Palette tables in `app/mcoimg_palettes.py` are
  generated unchanged from `lib/helpers/mcoimg_palette.dart` and
  `lib/helpers/mcoimg_dynamic_palettes.dart`. The upstream decoder fixtures
  (`docs/mcoimg-js/tests/v3-js-decoder-fixtures.json`) are vendored unchanged as
  `tests/fixtures/mcoimg_v3_decoder_fixtures.json`. When upstream bumps the format,
  re-fetch these at the new commit and rerun `tests/test_mcoimg_v3.py`.
- MCOimg v3 picture sending: the browser encoder is vendored unchanged from
  HDDen/meshcore-open `docs/mcoimg-js/` at `1f32893cff2b34bd792ab242a11fd03a00647364`
  (`mcoimg-v3-codec.global.js`, `mcoimg-v3-worker.global.js`, MIT LICENSE) in
  `frontend/src/vendor/mcoimg/` (README there lists the SHA256 values, matching
  upstream `SHA256SUMS`). The frontend palettes (`frontend/src/utils/mcoimgPalettes.ts`)
  are generated from `app/mcoimg_palettes.py`. `tests/fixtures/mcoimg_v3_send_bodies.json`
  was encoded with that commit and decodes pixel-exact with `app/mcoimg_v3.py`.
- MCO Advanced text and vector pictures: HDDen/meshcore-open at
  `c38c1650fe8394835e333b5b4a1ac84ead2d5e5a` (MIT, copyright zjs81).
  `docs/CHANNEL_APP_DATA.md` (datagram envelope, `app/message_codec.py`),
  `docs/MCOTXT_V1_PROTOCOL.md` (`app/mcotxt.py`), `docs/MCMP_V3_PROTOCOL.md` and
  `lib/helpers/mesh_compressor.dart` (`app/mcmp.py`), `docs/mcoimg_v4_reference.md`
  and `lib/widgets/mco_image_v4_view.dart` (`app/mcoimg_v4.py`). Generated by
  `scripts/build_mco_text_models.py`: `app/mcotxt_models.py` (frozen tables, checked
  against their upstream wire hash) and `app/mcmp_model_en_ru.bin` (repacked
  `assets/models/model-en-ru.json`, whose SHA-256 is stored in it). Vendored test
  data: `tests/fixtures/mcotxt_js_reference_v1.json` and
  `tests/fixtures/mcmp_v2_samples.json`. No captured MCO Advanced v4 or MCMP
  traffic was available.
- MCMP v3 signature verification (`app/signed_posts.py`, Verified senders):
  HDDen/meshcore-open at `612357dcb0a488b8d350bae79b43c83d91934832` (MIT,
  copyright zjs81), `docs/MCMP_V3_PROTOCOL.md` "Signatures and verification" and
  `lib/helpers/mcmp_signature_verifier.dart`. Tests (`tests/test_signed_posts.py`)
  follow the three channel cases of `test/helpers/mcmp_signature_verifier_test.dart`;
  upstream signs with a random key per run and publishes no fixed signature bytes,
  so the tests sign the same inputs with a fixed seed. No captured signed traffic
  was available.
- TAK Stream CoT events (`app/tak_stream/events.py`) follow the public Cursor-on-Target
  event schema (`event` / `point` / `detail` with `contact`, `__group`, `track`,
  `remarks`); the type codes per node role are RTFM-EV's choice.
- Community key derivation and QR JSON: meshcore-open `lib/models/community.dart`
  (channel names in `lib/screens/channels_screen.dart` and
  `community_qr_scanner_screen.dart`), ported in `app/communities.py`. meshcore-open
  ships no community test vectors; `tests/test_communities.py` computes them
  independently.

## Maintenance
Keep this file current when a firmware branch is renamed or a tooling repo moves.
It is linked from `AGENTS.md`. If a URL here cannot be confirmed, mark it
`[unverified]` rather than deleting it.
