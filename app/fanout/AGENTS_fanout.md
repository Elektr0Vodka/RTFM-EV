# Fanout Bus Architecture

The fanout bus is a unified system for dispatching mesh radio events to external integrations. It replaces the previous scattered singleton MQTT publishers with a modular, configurable framework.

## Core Concepts

### FanoutModule (base.py)
Base class that all integration modules extend:
- `__init__(config_id, config, *, name="")` - constructor; receives the config UUID, the type-specific config dict, and the user-assigned name
- `start()` / `stop()` - async lifecycle (e.g. open/close connections)
- `on_message(data)` - receive decoded messages (scope-gated)
- `on_raw(data)` - receive raw RF packets (scope-gated)
- `on_contact(data)` - receive contact upserts; dispatched to all modules
- `on_telemetry(data)` - receive repeater telemetry snapshots; dispatched to all modules
- `on_snmp(data)` - receive a good SNMP poll of a contact; dispatched to all modules
- `on_health(data)` - receive periodic radio health snapshots; dispatched to all modules
- `status` property (**must override**) - return `"connected"`, `"disconnected"`, or `"error"`

All five event hooks are no-ops by default; modules override only the ones they care about.

### FanoutManager (manager.py)
Singleton that owns all active modules and dispatches events:
- `load_from_db()` - startup: load enabled configs, instantiate modules
- `reload_config(id)` - CRUD: stop old, start new
- `remove_config(id)` - delete: stop and remove
- `broadcast_message(data)` - scope-check + dispatch `on_message`
- `broadcast_raw(data)` - scope-check + dispatch `on_raw`
- `broadcast_contact(data)` - dispatch `on_contact` to all modules
- `broadcast_telemetry(data)` - dispatch `on_telemetry` to all modules
- `broadcast_snmp(data)` - dispatch `on_snmp` to all modules
- `broadcast_health_fanout(data)` - dispatch `on_health` to all modules
- `stop_all()` - shutdown
- `get_statuses()` - health endpoint data

Dispatching raises `LanDataRefused` for data from a LAN observer, for all modules at once (`app/outbound_guard.py`, see "Outbound guard" in `app/AGENTS.md`). `tests/test_outbound_guard_fanout_walk.py` starts every registered type to prove it, so a new type needs a config in its `CONFIGS`.

All modules are constructed uniformly: `cls(config_id, config_blob, name=cfg.get("name", ""))`.

### Scope Matching
Each config has a `scope` JSON blob controlling what events reach it:
```json
{"messages": "all", "raw_packets": "all"}
{"messages": "none", "raw_packets": "all"}
{"messages": {"channels": ["key1"], "contacts": "all"}, "raw_packets": "none"}
```
Community MQTT always enforces `{"messages": "none", "raw_packets": "all"}`.

A third key, `data_placeholders` (`"all"` | `"none"`, missing = `"none"`), gates the GRP_DATA placeholder rows (`txt_type` 0x40, `TXT_TYPE_GROUP_DATA`: the "Image (not supported)" / "Data (not supported)" rows stored for meshcore-open channel datagrams). `_scope_matches_message` drops them unless the scope says `"all"`; the `messages` filter still applies on top. `_enforce_scope` in `routers/fanout.py` validates the key for webhook, Apprise, HA MQTT, private MQTT and SQS (the "Forward channel data placeholders" checkbox in `ScopeSelector`); community MQTT and the map upload have a fixed scope and never receive them.

Scope only gates `on_message` and `on_raw`. The `on_contact`, `on_telemetry`, and `on_health` hooks are dispatched to all modules unconditionally - modules that care about specific contacts or repeaters filter internally based on their own config.

## Event Flow

```
Radio Event -> packet_processor / event_handler
  -> broadcast_event("message"|"raw_packet"|"contact", data, realtime=True)
    -> WebSocket broadcast (always)
    -> FanoutManager.broadcast_message/raw/contact (only if realtime=True)
      -> scope check per module (message/raw only)
      -> module.on_message / on_raw / on_contact

Telemetry collect (radio_sync.py / routers/repeaters.py)
  -> RepeaterTelemetryRepository.record(...)
  -> FanoutManager.broadcast_telemetry(data)
    -> module.on_telemetry (all modules, unconditional)

Health fanout (radio_stats.py, piggybacks on 60s stats sampling loop)
  -> FanoutManager.broadcast_health_fanout(data)
    -> module.on_health (all modules, unconditional)
```

Setting `realtime=False` (used during historical decryption) skips fanout dispatch entirely.

## Event Payloads

### on_message(data)
`Message.model_dump()` - the full Pydantic message model. Key fields:
- `type` (`"PRIV"` | `"CHAN"`), `conversation_key`, `text`, `sender_name`, `sender_key`
- `outgoing`, `acked`, `paths`, `sender_timestamp`, `received_at`
- `mcoimg` (MCOimg picture): null, or `format` (`mcoimg_v3` | `mcoimg_v4`), `ok`,
  `width`, `height`, `byte_length`, `image_id` and `png_base64` (v3, a small RGBA
  PNG) or `svg_base64` plus `reply_to` (v4, vector). Webhook, private
  MQTT and SQS forward it with the rest of the dict. `app_payload` is never included.

### on_raw(data)
Raw packet dict from `packet_processor.py`. Key fields:
- `id` (storage row ID), `observation_id` (per-arrival), `raw` (hex), `timestamp`
- `decrypted_info` (optional: `channel_key`, `contact_key`, `text`)

### on_contact(data)
`Contact.model_dump()` - the full Pydantic contact model. Key fields:
- `public_key`, `name`, `type` (0=unknown, 1=client, 2=repeater, 3=room, 4=sensor)
- `lat`, `lon`, `last_seen`, `first_seen`, `on_radio`

### on_telemetry(data)
Repeater telemetry snapshot, broadcast after successful `RepeaterTelemetryRepository.record()`.
Identical shape from both auto-collect (`radio_sync.py`) and manual fetch (`routers/repeaters.py`):
- `public_key`, `name`, `timestamp`
- `battery_volts`, `noise_floor_dbm`, `last_rssi_dbm`, `last_snr_db`
- `packets_received`, `packets_sent`, `airtime_seconds`, `rx_airtime_seconds`
- `uptime_seconds`, `sent_flood`, `sent_direct`, `recv_flood`, `recv_direct`
- `flood_dups`, `direct_dups`, `full_events`, `tx_queue_len`

### on_snmp(data)
A good SNMP poll of a contact, broadcast by `services/snmp_poll.poll_contact` after the history row is
stored (scheduled polls and "Poll now"). A failed poll is not broadcast.
- `public_key`, `timestamp`
- `values`: the MeshCore OID table by key (`app/snmp/mib.py`), a value is `None` when the node did not serve it

The event never carries the node's address or SNMP community. The HA MQTT module publishes it for
tracked repeaters on `<prefix>/<node_id>/snmp` (see `_SNMP_SENSORS` in `mqtt_ha.py`; an OID added
after the first firmware release only gets a sensor once the newest stored poll served it, and the
battery / MCU temperature sentinels are left out of the state): discovery
configs are added in `_publish_discovery` for tracked repeaters that have a `contact_snmp` row, with
`expire_after` only when scheduled polling is on.

### on_health(data)
Radio health + stats snapshot, broadcast every 60s by the stats sampling loop in `radio_stats.py`:
- `connected` (bool), `connection_info` (str | None)
- `public_key` (str | None), `name` (str | None)
- `noise_floor_dbm`, `battery_mv`, `uptime_secs` (int | None)
- `last_rssi` (int | None), `last_snr` (float | None)
- `tx_air_secs`, `rx_air_secs` (int | None)
- `packets_recv`, `packets_sent`, `flood_tx`, `direct_tx`, `flood_rx`, `direct_rx` (int | None)

## MQTT connection loss

All MQTT publishers share `BaseMqttPublisher` (`mqtt_base.py`):
- `_watch_connection` is the only reader of `client.messages`. aiomqtt reports a dropped connection only to a reader or a publish, so this is what notices a drop between publishes. Handle incoming messages in `_on_broker_message`; do not read `client.messages` anywhere else.
- `_mark_connection_lost` records a drop once (watcher or failed publish, whichever is first): `connected` is false, `last_error` is set, `reconnects` goes up by one, and the loop reconnects after the backoff wait.
- The wait starts at 5 s again after a connection that lived 60 s (`_STABLE_CONNECTION_SECONDS`); a broker that drops sooner is retried ever slower, up to `_backoff_max`.
- A drop that heals on the first retry shows no toast. A failed retry shows the error toast, and then the "connected" toast on recovery.

## Current Module Types

### mqtt_private (mqtt_private.py)
Wraps `MqttPublisher` from `app/fanout/mqtt.py`. Config blob:
- `broker_host`, `broker_port`, `username`, `password`
- `use_tls`, `tls_insecure`, `topic_prefix`

### mqtt_community (mqtt_community.py)
Wraps `CommunityMqttPublisher` from `app/fanout/community_mqtt.py`. Config blob:
- `broker_host`, `broker_port`, `iata`, `email`
- Only publishes raw packets and status (on_message is a no-op)
- The published `raw` field is always the original packet hex.
- When a direct packet includes a `path` field, it is emitted as comma-separated hop identifiers exactly as the packet reports them. Token width varies with the packet's path hash mode (`1`, `2`, or `3` bytes per hop); there is no legacy flat per-byte companion field.
- Per-topic toggles + cadence (all community presets, incl. the DMC/analyzer broker presets):
  - `publish_status` (bool, default `true`) - gate the retained `meshcore/{IATA}/{PUBKEY}/status` topic
  - `publish_packets` (bool, default `true`) - gate the `meshcore/{IATA}/{PUBKEY}/packets` topic
  - `status_interval_ms` (int, default `300000`, clamped `[1000, 3600000]`; the UI edits minutes, 1-60) - status republish cadence
  - Absent keys default to status on / packets on / 300000 ms (unchanged legacy behavior). No `raw` topic is published (the raw bytes + SNR/RSSI already ride on `/packets`).
  - `publish_config` (bool, default `false`) - opt-in retained `meshcore/{IATA}/{PUBKEY}/config` topic, RTFM-EV's counterpart of the DMC observer firmware `config` topic (type 5, `MQTTMessageBuilder::buildConfigMessage`). Built by `_format_node_config` (pure, tested) and published by `CommunityMqttPublisher._publish_config` right after `status` on connect and on the status cadence. Sections: identity (`origin`, `origin_id`, `node_name`, `model`, `firmware_version`, `uptime_secs`, `client_version`), `radio` (freq/bw/sf/cr/tx_power/max_tx_power/multi_acks from `self_info`), `repeat` (`disable_fwd` = host repeater not armed, `flood_max*`, `loop_detect`), `region_gate` (host repeater `dc_gate_*`), `region` (`home`, `default` = app `flood_scope`, `wildcard_flood` = `unscoped_flood_allow`, `scopes[]` = host repeater region list as `{name, flood, parent}` with `"*"` for top level), `host_repeater.state` (RTFM-EV extra) and `mqtt` (the per-topic toggles, `status_interval`, `iata`). Firmware-only sections (bridge, gps, power, room, timezone, alert, snmp) are omitted. Never includes broker host, credentials or keys. Since the dmc-observer-dev sync it also carries `boot_id` (per process), `radio.rx_delay` / `tx_delay_factor` / `direct_tx_delay_factor` (host repeater timing, only when host repeater settings exist), `mqtt.filter_interval` (ms, 0 while `publish_filter` is off), `mqtt.own_neighbors` and, while the neighbour poll is on, `mqtt.neighbors_interval` (ms).
  - `publish_filter` (bool, default `false`) + `filter_interval_ms` (int, default `60000`, clamped `[60000, 600000]` like the firmware's `mqtt.filter.interval`; the UI edits seconds) - DMC observer `filter` topic (type 4, `MQTTFilterStatsJson::fill`) on `meshcore/{IATA}/{PUBKEY}/filter`, not retained. Built by `_format_filter_stats` from `host_repeater.engine.filter_snapshot()` and `gate_snapshot()`; published by `CommunityMqttPublisher._publish_filter` on connect and whenever the interval has passed at a periodic wake (60 s, 2 s slack). **Only while the host repeater is shadow or armed.** Payload keys follow the firmware (`totals`, `air_ms`, `hops`/`rate` keyed by two-digit type id, `hash.size`/`top_types`, `malformed`, `channels`, `top_sources`, `advert`, `age`, `paths`, `senders`, `texts`, `watch`, `allow`, `snr`, `config`, `region_gate`, and from `_filter_rule_sections` `loop` `{enabled, types}`, `whitelist` `{enabled, channels, limit{per_day, hour, passed, over, checks, blocked}}`, `unscoped` `{hops_max, drops}` and `path_first` `{hops, later}` and `advert.time` `{enabled, skew_mins, replay, future}` (added on a copy of the snapshot's `advert`), `forged` `{listed, run, dm}` (direct messages are counted in `totals.forged_dm`, not in `totals.forged`) and `air_gate` `{enabled, limit, over}` (no hashes), `flow` `{enabled, direct, acl_mult, classes, direct_drops, evicted, table, sweep, dead}` (settings and counts only; of the key rules only the number of drops, `totals.key`; `top_sources` has the first key byte of dropped senders, theirs included). `air_gate.over` and the `tracked`, `machine` and `held` counts need the monotonic clock in `filter_snapshot(wall, now)`; the snapshot's `whitelist.limit.unlisted` (channel hash bytes) and `next_check_secs` are not published); `watch_private` and the names of private watch channels are left out on purpose (an `allow` entry on one has `channel: null`); `dryrun` is `true` when the filter dry-run is on **or** the host repeater is not armed (shadow judges but never forwards), and `host_repeater.state` says which. `uptime_secs` / `boot_id` follow the host repeater session stats (`stats.since`), so a stats reset reads as a new boot to an analyzer.
  - `publish_own_neighbors` (bool, default `false`) - this node's own `meshcore/{IATA}/{PUBKEY}/neighbors` topic (firmware `buildNeighborsMessage` shape: `total_neighbors`, `queried_neighbors`, `truncated`, `self{scopes, default_scope}`, `neighbors[{pubkey, snr, heard_secs_ago, scopes, status}]`). Built by `_format_own_neighbors` from `host_repeater.neighbors`; `CommunityMqttPublisher._publish_own_neighbors` sends it once per completed neighbour poll (`NeighbourTable.version`). Only while the host repeater is shadow or armed. `self.scopes` = `*` (when unscoped floods are allowed) plus the flood-allowed host repeater regions; `default_scope` = app `flood_scope` without `#`, else `*`. Unlike `node_neighbors` there is no `subject_id`.
  - `publish_telemetry` / `publish_neighbors` / `publish_regions` (bool, default `false`, API-only; plan [24]) - forward remote-node reports with `subject_id` attribution on the `node_telemetry` / `node_neighbors` / `node_regions` kinds.
  - `packet_types` (list of ints 0-15, default `[]` = every type) - only raw packets whose MeshCore payload type (header bits 2-5, `mqtt_community._payload_type`) is listed go to `/packets`; status and the other topics are not affected.
  - `offline_queue` (bool, default `true`) + `offline_queue_max` (int, default `500`, `1`-`5000`) - while the publisher is configured but not connected, `on_raw` prepares the packet (`_prepare_community_packet`, so it keeps its receive time: `_format_raw_packet` stamps `timestamp`/`time`/`date` from the broadcast's `timestamp`, not the publish time) and keeps it in a per-module `deque`; past the limit the oldest is dropped (`queue_dropped`). `CommunityMqttPublisher.after_connect` (called at the end of `_on_connected_async`) flushes the queue oldest first; a publish that fails puts the packet back at the front. A packet arriving while packets wait goes after them. Memory only: lost on restart or when the integration is stopped. `mqtt_counters` reports `queued` and `queue_dropped` (statistics `mqtt_brokers`).
  - `listen_broker_errors` (bool, default `false`) - after connecting, subscribe to `meshcore/{IATA}/{PUBKEY}/error` and read refusals published there as JSON `{code, message, ...}` (`CommunityMqttPublisher._on_broker_message`, called by the base class's `_watch_connection`). The last one becomes `broker_error` and the module's `last_error` ("Broker refused: CODE (message)"), which turns the integration status to error. Opt-in because only some brokers publish this topic and another broker may refuse the subscription. A broker that never answers it goes silent for good (seen on two brokers), so after one timeout the connection is replaced and the topic is not subscribed again until the integration restarts (`_error_topic_unanswered`).

### webhook (webhook.py)
HTTP webhook delivery. Config blob:
- `url`, `method` (POST/PUT/PATCH)
- `hmac_secret` (optional) - when set, each request includes an HMAC-SHA256 signature of the JSON body
- `hmac_header` (optional, default `X-Webhook-Signature`) - header name for the signature (value format: `sha256=<hex>`)
- `headers` - arbitrary extra headers (JSON object)

### apprise (apprise_mod.py)
Push notifications via Apprise library. Config blob:
- `urls` - newline-separated Apprise notification service URLs
- `preserve_identity` - suppress Discord webhook name/avatar override
- `include_outgoing` - when true, RemoteTerm-originated manual messages are forwarded to Apprise; missing/false preserves the legacy incoming-only behavior
- `include_path` - include routing path in notification body
- `mentions_only` (bool, default `false`) - channel messages are sent only when they mention the radio's current name (`MessageRepository.text_mentions`, the unread mention match); DMs are not affected, and with no radio name no channel message is sent. Applied on top of the message scope.
- Each URL gets its own Apprise instance and retry loop. Refused URLs and failed deliveries become `last_error` ("URL 2 (json://) ..."): never put a URL or exception text there or in logs. A filter on the `apprise` logger redacts URLs Apprise logs itself.
- Channel notifications normalize stored message text by stripping a leading `"{sender_name}: "` prefix when it matches the payload sender so alerts do not duplicate the name.

### sqs (sqs.py)
Amazon SQS delivery. Config blob:
- `queue_url` - target queue URL
- `region_name` (optional; inferred from standard AWS SQS queue URLs when omitted), `endpoint_url` (optional)
- `access_key_id`, `secret_access_key`, `session_token` (all optional; blank uses the normal AWS credential chain)
- Publishes a JSON envelope of the form `{"event_type":"message"|"raw_packet","data":...}`
- Supports both decoded messages and raw packets via normal scope selection

### map_upload (map_upload.py)
Uploads heard repeater and room-server advertisements to map.meshcore.io. Config blob:
- `api_url` (optional, default `""`) - upload endpoint; empty falls back to the public map.meshcore.io API
- `dry_run` (bool, default `true`) - when true, sends nothing; logs one summary line per upload at INFO and the full signed payload at DEBUG
- `geofence_enabled` (bool, default `false`) - when true, only uploads nodes within `geofence_radius_km` of the radio's own configured lat/lon
- `geofence_radius_km` (float, default `0`) - filter radius in kilometres

Geofence notes:
- The reference center is always the radio's own `adv_lat`/`adv_lon` from `radio_runtime.meshcore.self_info`, read **live at upload time** - no lat/lon is stored in the fanout config itself.
- If the radio's lat/lon is `(0, 0)` or the radio is not connected, the geofence check is silently skipped so uploads continue normally until coordinates are configured.
- Requires the radio to have `ENABLE_PRIVATE_KEY_EXPORT=1` firmware to sign uploads.
- Scope is always `{"messages": "none", "raw_packets": "all"}` - only raw RF packets are processed.

What is sent on:
- Only an advert whose own Ed25519 signature fits (`decoder.verify_advert_signature`) and whose payload holds nothing after what that signature covers (`_MAX_SIGNED_PAYLOAD`; a longer one is skipped). The packet is sent as heard, with its route bytes, which is the link format.
- Per node, by the advert's time: newer than the last one handled, by at least an hour (`_seen`, the `_MAX_SEEN_NODES` most recent; cleared on `start`). Per node, by our own clock: at most one upload in `_REUPLOAD_SECONDS` (`_uploaded_at`), and after one the map refused (4xx, except 408, 425 and 429) a pause of `_RETRY_SECONDS` for that node (`_tried_at`; further copies of that advert are not sent again). After an upload that could not be delivered (no answer, 5xx, 408, 425, 429) every node waits `_RETRY_SECONDS` (`_wait_until`), so at most one request a minute goes out while the map does not answer.
- One upload per node at a time (`_in_flight`), and at most `_MAX_UPLOADS_PER_HOUR` delivered uploads in an hour over all nodes (`_sent_at`; an upload that could not be delivered gives its place back). When that ceiling holds an advert back, `last_error` says so until the next upload goes through. The limits by our own clock count on over a restart of the module.

### observer_poll (observer_poll.py)
Receive-only MQTT subscriber for signed observer poll readings (DMC / agessaman poll
firmware, draft standard CoreScope#2502). It publishes nothing and has its own small
connection loop (it does not use `BaseMqttPublisher`). Config blob:
- `broker_host`, `broker_port`, `username`, `password`, `use_tls`, `tls_insecure`
- `transport` (`tcp` | `websockets`), `websocket_path`
- `topic_prefix` (default `meshcore`), `iata` (blank = `+`)
- `observers` - optional allowlist of observer node keys (lowercase hex); empty = any observer whose signature verifies

Subscribes to `<prefix>/<iata>/+/telemetry` and `<prefix>/<iata>/+/pollkey` (QoS 1) and
passes every payload to `app/services/observer_poll_ingest.ingest_message`; the wire
format and signature checks are in `app/services/observer_poll_format.py`. Outcomes are
counted per module (`counters`). Scope is always `{"messages": "none", "raw_packets": "none"}`.

## Adding a New Integration Type

### Step-by-step checklist

#### 1. Backend module (`app/fanout/my_type.py`)

Create a class extending `FanoutModule`:

```python
from app.fanout.base import FanoutModule


class MyTypeModule(FanoutModule):
    def __init__(self, config_id: str, config: dict, *, name: str = "") -> None:
        super().__init__(config_id, config, name=name)
        # Initialize module-specific state

    async def start(self) -> None:
        """Open connections, create clients, etc."""

    async def stop(self) -> None:
        """Close connections, clean up resources."""

    async def on_message(self, data: dict) -> None:
        """Handle decoded messages. Omit if not needed."""

    async def on_raw(self, data: dict) -> None:
        """Handle raw packets. Omit if not needed."""

    @property
    def status(self) -> str:
        """Required. Return 'connected', 'disconnected', or 'error'."""
        ...
```

Constructor requirements:
- Must accept `config_id: str, config: dict, *, name: str = ""`
- Must forward `name` to super: `super().__init__(config_id, config, name=name)`

#### 2. Register in manager (`app/fanout/manager.py`)

Add import and mapping in `_register_module_types()`:

```python
from app.fanout.my_type import MyTypeModule

_MODULE_TYPES["my_type"] = MyTypeModule
```

#### 3. Router changes (`app/routers/fanout.py`)

Three changes needed:

**a)** Add to `_VALID_TYPES` set:
```python
_VALID_TYPES = {"mqtt_private", "mqtt_community", "webhook", "apprise", "sqs", "my_type"}
```

**b)** Add a validation function:
```python
def _validate_my_type_config(config: dict) -> None:
    """Validate my_type config blob."""
    if not config.get("some_required_field"):
        raise HTTPException(status_code=400, detail="some_required_field is required")
```

**c)** Wire validation into both `create_fanout_config` and `update_fanout_config` - add an `elif` to the validation block in each:
```python
elif body.type == "my_type":
    _validate_my_type_config(body.config)
```
Note: validation only runs when the config will be enabled (disabled configs are treated as drafts).

**d)** Add scope enforcement in `_enforce_scope()` if the type has fixed scope constraints (e.g. raw_packets always none). Otherwise it falls through to the `mqtt_private` default which allows both messages and raw_packets to be configurable.

#### 4. Frontend editor component (`SettingsFanoutSection.tsx`)

Four changes needed in this single file:

**a)** Add to `TYPE_LABELS` and `TYPE_OPTIONS` at the top:
```tsx
const TYPE_LABELS: Record<string, string> = {
  // ... existing entries ...
  my_type: 'My Type',
};

const TYPE_OPTIONS = [
  // ... existing entries ...
  { value: 'my_type', label: 'My Type' },
];
```

**b)** Create an editor component (follows the same pattern as existing editors):
```tsx
function MyTypeConfigEditor({
  config,
  scope,
  onChange,
  onScopeChange,
}: {
  config: Record<string, unknown>;
  scope: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
  onScopeChange: (scope: Record<string, unknown>) => void;
}) {
  return (
    <div className="space-y-3">
      {/* Type-specific config fields */}
      <Separator />
      <ScopeSelector scope={scope} onChange={onScopeChange} />
    </div>
  );
}
```

If your type does NOT have user-configurable scope (like community MQTT), omit the `scope`/`onScopeChange` props and the `ScopeSelector`.

The `ScopeSelector` component is defined within the same file. It accepts an optional `showRawPackets` prop:
- **Without `showRawPackets`** (webhook, apprise): shows message scope only (all/only/except - no "none" option since that would make the integration a no-op). A warning appears when the effective selection matches nothing.
- **With `showRawPackets`** (private MQTT): adds a "Forward raw packets" toggle and includes the "No messages" option (valid when raw packets are enabled). The warning appears only when both raw packets and messages are effectively disabled.

**c)** Add default config and scope in `handleAddCreate`:
```tsx
const defaults: Record<string, Record<string, unknown>> = {
  // ... existing entries ...
  my_type: { some_field: '', other_field: true },
};
const defaultScopes: Record<string, Record<string, unknown>> = {
  // ... existing entries ...
  my_type: { messages: 'all', raw_packets: 'none' },
};
```

**d)** Wire the editor into the detail view's conditional render block:
```tsx
{editingConfig.type === 'my_type' && (
  <MyTypeConfigEditor
    config={editConfig}
    scope={editScope}
    onChange={setEditConfig}
    onScopeChange={setEditScope}
  />
)}
```

#### 5. Tests

**Backend integration tests** (`tests/test_fanout_integration.py`):
- Test that a configured + enabled module receives messages via `FanoutManager.broadcast_message`
- Test scope filtering (all, none, selective)
- Test that a disabled module does not receive messages

**Backend unit tests** (`tests/test_fanout_hitlist.py` or a dedicated file):
- Test config validation (required fields, bad values)
- Test module-specific logic in isolation

**Frontend tests** (`frontend/src/test/fanoutSection.test.tsx`):
- The existing suite covers the list/edit/create flow generically. If your editor has special behavior, add specific test cases.

#### Summary of files to touch

| File | Change |
|------|--------|
| `app/fanout/my_type.py` | New module class |
| `app/fanout/manager.py` | Import + register in `_register_module_types()` |
| `app/routers/fanout.py` | `_VALID_TYPES` + validator function + scope enforcement |
| `frontend/.../SettingsFanoutSection.tsx` | `TYPE_LABELS` + `TYPE_OPTIONS` + editor component + defaults + detail view wiring |
| `tests/test_fanout_integration.py` | Integration tests |

## REST API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/fanout` | List all fanout configs |
| POST | `/api/fanout` | Create new config |
| PATCH | `/api/fanout/{id}` | Update config (triggers module reload) |
| DELETE | `/api/fanout/{id}` | Delete config (stops module) |

## Database

`fanout_configs` table:
- `id` TEXT PRIMARY KEY
- `type`, `name`, `enabled`, `config` (JSON), `scope` (JSON)
- `sort_order`, `created_at`

Migrations:
- **36**: Creates `fanout_configs` table, migrates existing MQTT settings from `app_settings`
- **37**: Migrates bot configs from `app_settings.bots` JSON column into fanout rows
- **38**: Drops legacy `mqtt_*`, `community_mqtt_*`, and `bots` columns from `app_settings`
- **127**: Deletes `type='bot'` rows (the bot fanout type was removed)

## Key Files

- `app/fanout/base.py` - FanoutModule base class
- `app/fanout/manager.py` - FanoutManager singleton
- `app/fanout/mqtt_base.py` - BaseMqttPublisher ABC (shared MQTT connection loop)
- `app/fanout/mqtt.py` - MqttPublisher (private MQTT publishing)
- `app/fanout/community_mqtt.py` - CommunityMqttPublisher (community MQTT with JWT auth)
- `app/fanout/mqtt_private.py` - Private MQTT fanout module
- `app/fanout/mqtt_community.py` - Community MQTT fanout module
- `app/fanout/webhook.py` - Webhook fanout module
- `app/fanout/apprise_mod.py` - Apprise fanout module
- `app/fanout/sqs.py` - Amazon SQS fanout module
- `app/fanout/map_upload.py` - Map Upload fanout module
- `app/repository/fanout.py` - Database CRUD
- `app/routers/fanout.py` - REST API
- `app/websocket.py` - `broadcast_event()` dispatches to fanout
- `frontend/src/components/settings/SettingsFanoutSection.tsx` - UI
