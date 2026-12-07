## Update 2026-12-07 (Node watch)

Branch `feat/node-watch` (plan 35). Migration `_184`. Passive: nothing goes
over the air (no pings, traces, status or telemetry requests).

### Contact page
- New **Node watch** card: **Watch this node** switches watching on for any
  contact. Nothing is watched by default (favourites neither). Rules per node,
  each with its own switch: **Not heard for** N hours (default 24 for repeaters
  and room servers, 72 for other types), **Battery at or under** 20% or 3.5 V
  (either field can be left empty), **SNR drop** of 6 dB with at least 20
  receptions. The card shows last heard, the newest battery reading, the SNR
  medians with their sample counts, and open alerts.

### Settings > Local Configuration
- **Node watch**: Web Push on or off for these alerts, the watched nodes with
  their state (click a name to open its contact page) and the last 10 alerts.
- Desktop buddy: new **Watched nodes** group under **Tell me about**, with
  lines for silent, back, low battery and weaker signal.

### Backend
- `node_watches` and `node_watch_events` (migration `_184`) plus
  `app_settings.node_watch`. A check every 5 minutes, also with no browser
  open: last heard from `contacts.last_seen` (this server's receive time; not
  `last_advert`, which can carry a node clock that runs ahead) and the relay
  history, battery from the stored telemetry (readings over 7 days old are
  skipped), SNR as the weighted median of hourly last-hop receptions, last 24 h
  against the 7 days before. SNR only for repeaters and room servers whose
  prefix no other known repeater shares.
- Re-alert guard: an open alert blocks a new one for the same node and kind; a
  condition raised again within 6 hours is stored without push or buddy line.
  Battery and SNR alerts end with a margin (5 points and 0.1 V, 2 dB). A silent
  node that is heard again sends a "back" note. Silence only counts while the
  radio is connected, so a restart or an outage does not raise every watch.
- API: `GET /api/node-watch`, `GET|PUT|DELETE /api/node-watch/{key}`,
  `GET /api/node-watch/events`, `GET|PUT /api/node-watch/settings`. WS event
  `node_watch`.
- Push through `PushManager.dispatch_alert(kind="node_watch")`, which takes an
  optional `i18n` block (locale keys and parameters). The page stores the
  `push_*` strings of its language in Cache Storage and the service worker shows
  the push in that language; without them the English text is used.
