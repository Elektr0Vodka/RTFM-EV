# Custom dashboards, phase 4 (entity cards) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (the user asked for inline work, no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four configurable entity cards (value, gauge, graph, status) that show one stored metric of one node (or of the own radio), read-only.

**Architecture:** Frontend only, all files in `frontend/src/components/dashboards/cards/entity/`. A card config names a node (public key + name hint, or none for the own radio) and a metric (source + key + optional LPP channel). Pure modules turn stored history from existing read-only GET endpoints into `{ts, value}` points; one hook fetches through phase 1's `useSharedQuery`, so cards on the same node share one request per source. Presentations only differ in how they draw the points.

**Tech Stack:** React 19, TypeScript, Recharts (already used by `ZoomableChart`), vitest + Testing Library.

**Spec:** `docs/design/2026-12-08-custom-dashboards-design.md` (in worktree `custom-my-node-page-9a38f9`; sections "Card catalog > Entity cards", "Decisions", "Anti-goals"). Phase 1 plan: `docs/design/2026-12-08-dashboards-phase1.md` (same worktree).

## Decisions for the user to confirm

These follow from what the code offers today; each one differs from a literal reading of the spec or the brief.

1. **No backend endpoint.** The metric list for a node is derived in the frontend from the existing history endpoints (`/contacts/{key}/telemetry-history`, `/contacts/{key}/repeater/telemetry-history`, `/contacts/{key}/snmp/history`), only while the card settings dialog is open. No migration. Cost: the settings dialog downloads up to 30 days of history per source once (a repeater at hourly collection: about 720 rows). If you prefer a small `GET /api/dashboards/entities/{key}/metrics` endpoint instead, say so and Task 2 changes.
2. **RSSI and SNR per node exist only for relays.** Contacts carry `last_seen` but no RSSI or SNR. The only stored per-node signal is the relay reception history (last hop of packets a repeater or room server relayed to us), read through the existing `GET /packets/relay-reception/relay`. So: **signal (SNR, RSSI)** is offered for repeaters and room servers only; **last heard** for every node. Companions and sensors get no signal metric.
3. **The node picker for an unknown node lives in the card's settings dialog**, not on the card face. Cards get no way to change their own config outside edit mode (`CardRenderProps` has no setter, and `DashboardView.tsx` belongs to phase 2). In view mode an unknown node shows "Node not known on this install" with the name hint and "Edit the dashboard and pick a node in this card's settings"; the settings dialog opens with the picker searching for the name hint.
4. **Own-radio metrics read the default radio** (no radio filter), as phase 1's `core.own_battery` does. Following the multi-radio picker needs `DashboardView.tsx` (phase 2).
5. **Repeater telemetry is offered for repeaters only** (type 2), because `/repeater/telemetry-history` returns 400 for every other type. Room servers get contact telemetry (LPP), signal and last heard.
6. **Refresh of stored data:** cards re-read stored data from this server (never the radio) every 60 s (own radio, SNMP, Node watch) or 5 min (contact list, telemetry histories, relay signal). Same pattern as `core.own_battery` (60 s).

## Global Constraints

- Never transmit on RF. Cards and settings call only GET endpoints. Never call `requestContactTelemetry`, `repeaterLppTelemetry`, `repeaterStatus`, `pollSnmp`, `putNodeWatch` or any POST/PUT/DELETE.
- Files: only `frontend/src/components/dashboards/cards/entity/**`, new tests under `frontend/src/test/dashboardEntity*.test.ts(x)`, locale files `frontend/src/i18n/locales/{en,nl,de}.json`, the registry test line in `frontend/src/test/dashboardCoreCards.test.tsx`, docs. Do not edit `cards/mynode/`, `cards/app/`, `DashboardView.tsx`, `MyNodeView.tsx`.
- Card types: `entity.value`, `entity.gauge`, `entity.graph`, `entity.status`; family `'entity'`.
- Node reference: `{public_key: string, name_hint: string}` (64-char lowercase hex key). `name_hint` is refreshed to the contact's current name whenever settings are applied.
- All user-visible text through `t()`, keys prefixed `dashboards_entity_`, in EN, NL and DE.
- Card config must stay under 8192 bytes (phase 1 limit); entity configs are well under.
- Branch `feat/dashboards-entity-cards`. Changelog fragment `changelog.d/2026-12-08-feat-dashboards-entity-cards.md`. Never edit `CHANGELOG-DMC-EV.md` or `CHANGELOG.md`.
- No commits or pushes until the user says so; the commit steps run only after that.
- CI-equivalent checks in `frontend/`: `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build`. Backend untouched, so no backend checks are needed (run `git diff --stat main -- app tests` to prove it).

## Review Focus

- **A card config from an import that this version cannot read** (missing `public_key`, unknown `source`, `channel` as a string, `min` as text): the card shows "not set up" or "metric not supported", never crashes, and the config is exported unchanged. Pinned in Task 1 (`parseEntityConfig`) and Task 3.
- **Imported node key unknown here, or a node deleted later:** "Node not known on this install" plus the name hint; settings search starts with the name hint. Pinned in Task 3 and Task 4.
- **Non-numeric stored values** (LPP GPS objects, SNMP text fields, `null`, `NaN`): skipped, never drawn as 0 and never offered as a metric. Pinned in Task 1.
- **Reading timestamps in the future** (node clock ahead): age shows "just now", status is not stale, no negative numbers. Pinned in Task 1.
- **Many entity cards on one node:** one request per source and window, not per card; and every request is a GET. Pinned in Task 2.

---

### Task 1: Config types, metric catalogue, point extraction (pure)

**Files:**
- Create: `frontend/src/components/dashboards/cards/entity/entityConfig.ts`
- Create: `frontend/src/components/dashboards/cards/entity/metrics.ts`
- Create: `frontend/src/components/dashboards/cards/entity/series.ts`
- Create: `frontend/src/components/dashboards/cards/entity/relayPrefixes.ts`
- Test: `frontend/src/test/dashboardEntityPure.test.ts`

**Interfaces:**
- Produces in `entityConfig.ts`:

```ts
export type EntitySource =
  | 'own_radio' | 'contact_telemetry' | 'repeater_telemetry'
  | 'snmp' | 'signal' | 'contact' | 'node_watch';
export interface EntityNodeRef { public_key: string; name_hint: string }
export interface EntityMetricRef { source: EntitySource; key: string; channel: number | null }
export interface EntityThresholds { warn_below: number | null; warn_above: number | null }
export interface EntityBaseConfig { node: EntityNodeRef | null; metric: EntityMetricRef | null; label: string }
export type EntityValueConfig = EntityBaseConfig;
export interface EntityGaugeConfig extends EntityBaseConfig, EntityThresholds { min: number | null; max: number | null }
export interface EntityGraphConfig extends EntityBaseConfig { time_range: string | null } // null = follow dashboard
export interface EntityStatusConfig extends EntityBaseConfig, EntityThresholds { stale_after_minutes: number }
export type EntityPresentation = 'value' | 'gauge' | 'graph' | 'status';
export function defaultEntityConfig(kind: EntityPresentation): EntityBaseConfig & Record<string, unknown>;
export function parseEntityConfig(raw: unknown, kind: EntityPresentation): EntityBaseConfig & Record<string, unknown>;
```

  `parseEntityConfig` keeps every unknown field of `raw` (so the export stays unchanged) and normalises the known ones: `node` is null unless `public_key` matches `^[0-9a-f]{64}$` (lowercased first); `metric` is null unless `source` is one of the seven and `key` is a non-empty string; `channel` is a finite integer or null; numbers that are not finite become null; `stale_after_minutes` defaults to 120 and is clamped to 1-43200; `time_range` must be a `BASE_TIME_RANGES` id or null. Own radio = `node: null` with `metric.source === 'own_radio'`.

- Produces in `metrics.ts`:
  - `OWN_RADIO_KEYS = ['battery_volts', 'noise_floor_dbm', 'airtime_tx_pct', 'airtime_rx_pct', 'rx_errors', 'packets_per_hour'] as const`
  - `REPEATER_KEYS = ['battery_volts', 'noise_floor_dbm', 'last_rssi_dbm', 'last_snr_db', 'packets_received', 'packets_sent', 'recv_errors', 'uptime_seconds', 'tx_queue_len'] as const`
  - `metricId(m: EntityMetricRef): string` (`${source}:${key}:${channel ?? ''}`)
  - `metricLabel(m: EntityMetricRef, t: TFn): string` (reuse `formatLppLabel` from `components/repeater/repeaterPaneShared.tsx` plus ` (ch N)` for LPP; `SNMP_FIELDS[].labelKey` from `components/snmp/snmpFields.ts`; own keys `dashboards_entity_metric_<key>`)
  - `metricUnit(m: EntityMetricRef): string` (`LPP_UNIT_MAP` for LPP; SNMP unit map `dbm`->`dBm`, `db`->`dB`, `millivolts`->`mV`, `celsius`->`°C`, `percent`->`%`, `seconds`->`s`; `battery_volts` `V`, `noise_floor_dbm`/`last_rssi_dbm`/`rssi` `dBm`, `last_snr_db`/`snr` `dB`, airtime `%`; else `''`)
  - `formatMetricValue(m: EntityMetricRef, value: number): string` (decimals: V 2, dB and LPP 1, %, 1, everything else 0; value + unit, e.g. `4.02 V`)
  - `suggestedRange(m: EntityMetricRef): {min: number; max: number} | null` (`battery_volts` 3.0-4.3, noise floor -125 to -80, SNR -20 to 15, RSSI -130 to -40, `%` keys 0-100, else null)
  - `staticMetrics(target: Contact | 'own'): EntityMetricRef[]` ('own' -> six own keys; any contact -> `contact:last_heard`, `node_watch:open_events`; type 2 -> also `REPEATER_KEYS` as `repeater_telemetry`; types 2 and 3 -> also `signal:snr`, `signal:rssi`; channel null everywhere)
  - `discoverMetrics(input: {contactTelemetry?: TelemetryHistoryEntry[]; repeaterTelemetry?: TelemetryHistoryEntry[]; snmp?: SnmpHistoryEntry[]}): EntityMetricRef[]` (LPP sensors as `key: type_name, channel`; repeater scalar keys with a finite number; SNMP keys whose field has no `format` and a finite number; deduplicated by `metricId`)
  - `collectionLink(contact: Contact, m: EntityMetricRef): {href: string; labelKey: string} | null` (`contact_telemetry`, `repeater_telemetry`, `node_watch` -> contact info page via `getConversationHash({type: 'contact-info', id, name})`, label `dashboards_entity_link_contact_info`; `snmp` -> `#snmp/<key>`, `dashboards_entity_link_snmp`; sensors (type 4) with `contact_telemetry` -> the sensor chat hash, `dashboards_entity_link_sensor`; `own_radio`, `signal`, `contact` -> null)
- Produces in `series.ts`:
  - `interface Point { ts: number; value: number }`
  - `telemetryPoints(entries: TelemetryHistoryEntry[], m: EntityMetricRef): Point[]` (channel set: the `lpp_sensors` entry with that `type_name` and `channel`; else `data[key]`; finite numbers only; sorted by ts)
  - `snmpPoints(entries: SnmpHistoryEntry[], key: string): Point[]` (finite numbers, skip `isSnmpSentinel`)
  - `ownRadioPoints(key: string, raw: {battery?: BatterySample[]; noise?: NoiseFloorSample[]; airtime?: AirtimeSample[]; stats?: StatisticsResponse}): Point[]` (battery mV -> V; `rx_errors` skips null; `packets_per_hour` from `stats.packets_per_hour_72h`)
  - `signalPoints(detail: RelayDetailResponse, key: 'snr' | 'rssi'): Point[]` (`series[].avg_snr` / `avg_rssi`, skip null)
  - `inWindow(points: Point[], startTs: number, endTs: number): Point[]`
  - `latestPoint(points: Point[]): Point | null`
  - `entityStatus(latest: Point | null, th: EntityThresholds, staleAfterSec: number, nowSec: number): 'ok' | 'warn' | 'stale' | 'no_data'` (stale when `nowSec - latest.ts > staleAfterSec`; future ts is never stale; warn when below `warn_below` or above `warn_above`)
  - `gaugeFraction(value: number, min: number, max: number): number` (clamped 0-1; 0 when `max <= min`)
  - `formatAge(ageSec: number, t: TFn): string` (negative -> `dashboards_entity_age_now`; then minutes, hours, days like `OwnBatteryCard`'s `ageText`)
- Produces in `relayPrefixes.ts`: `relayPrefixes(publicKey: string, contactType: number, otherRelayKeys: string[]): string[]`, a port of `app/node_watch.py:relay_prefixes` (types 2 and 3 only; widths 1-3 bytes; a width is skipped when another relay key shares it).

- [ ] **Step 1: Write the failing tests** in `dashboardEntityPure.test.ts`:

```ts
it('parseEntityConfig keeps unknown fields and drops broken references', () => {
  const raw = { node: { public_key: 'XYZ' }, metric: { source: 'moon', key: 'x' }, future: 1, min: 'a' };
  const c = parseEntityConfig(raw, 'gauge');
  expect(c.node).toBeNull();
  expect(c.metric).toBeNull();
  expect(c.future).toBe(1);
  expect(c.min).toBeNull();
});
it('parseEntityConfig lowercases a valid key and keeps the name hint', () => {
  const key = 'AB'.repeat(32);
  expect(parseEntityConfig({ node: { public_key: key, name_hint: 'Rep X' } }, 'value').node)
    .toEqual({ public_key: 'ab'.repeat(32), name_hint: 'Rep X' });
});
it('telemetryPoints picks the LPP channel and skips non-numbers', () => {
  const entries = [
    { timestamp: 20, data: { lpp_sensors: [{ channel: 1, type_name: 'temperature', value: 21.5 }, { channel: 2, type_name: 'temperature', value: 9 }] } },
    { timestamp: 10, data: { lpp_sensors: [{ channel: 1, type_name: 'gps', value: { lat: 1 } as never }] } },
  ];
  expect(telemetryPoints(entries, { source: 'contact_telemetry', key: 'temperature', channel: 1 }))
    .toEqual([{ ts: 20, value: 21.5 }]);
});
it('discoverMetrics lists LPP channels, numeric repeater keys and numeric SNMP keys once', () => { /* ids: contact_telemetry:temperature:1, repeater_telemetry:battery_volts:, snmp:<a numeric SNMP_FIELDS key>: ; a text SNMP key absent */ });
it('ownRadioPoints converts battery mV to volts', () => {
  expect(ownRadioPoints('battery_volts', { battery: [{ timestamp: 5, battery_mv: 4020 }] })).toEqual([{ ts: 5, value: 4.02 }]);
});
it('entityStatus: warn outside thresholds, stale when old, never stale in the future', () => {
  const th = { warn_below: 3.5, warn_above: null };
  expect(entityStatus({ ts: 1000, value: 3.4 }, th, 600, 1100)).toBe('warn');
  expect(entityStatus({ ts: 1000, value: 3.9 }, th, 600, 2000)).toBe('stale');
  expect(entityStatus({ ts: 5000, value: 3.9 }, th, 600, 1000)).toBe('ok');
  expect(entityStatus(null, th, 600, 1000)).toBe('no_data');
});
it('formatAge shows now for a future reading', () => { expect(formatAge(-300, t)).toBe(t('dashboards_entity_age_now')); });
it('gaugeFraction clamps', () => { expect(gaugeFraction(5, 0, 4)).toBe(1); expect(gaugeFraction(1, 2, 2)).toBe(0); });
it('relayPrefixes matches node_watch.relay_prefixes', () => {
  expect(relayPrefixes('aabbcc' + '0'.repeat(58), 2, ['aa' + '1'.repeat(62)])).toEqual(['aabb', 'aabbcc']);
  expect(relayPrefixes('aa'.repeat(32), 1, [])).toEqual([]);
});
it('formatMetricValue and metricUnit', () => {
  expect(formatMetricValue({ source: 'repeater_telemetry', key: 'battery_volts', channel: null }, 4.0234)).toBe('4.02 V');
  expect(metricUnit({ source: 'signal', key: 'rssi', channel: null })).toBe('dBm');
});
it('collectionLink points at SNMP page and contact info', () => { /* snmp -> '#snmp/<key>'; repeater_telemetry -> starts with '#contact-info/'; signal -> null */ });
```

- [ ] **Step 2: Run, expect FAIL:** `npx vitest run src/test/dashboardEntityPure.test.ts` -> import errors.
- [ ] **Step 3: Implement the four modules** with the signatures above. Add the i18n keys they use (`dashboards_entity_age_*`, `dashboards_entity_metric_*`, `dashboards_entity_link_*`) in EN, NL, DE.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** (after the user allows commits) `feat(dashboards): entity card config, metrics and series helpers`.

### Task 2: Data hook (shared, read-only)

**Files:**
- Create: `frontend/src/components/dashboards/cards/entity/useEntityData.ts`
- Test: `frontend/src/test/dashboardEntityData.test.tsx`

**Interfaces:**
- Consumes: Task 1; `useSharedQuery` from `../../data/sharedQuery`; `resolveRange`, `BASE_TIME_RANGES` from `utils/timeRanges`; `api` read methods: `getContacts`, `contactTelemetryHistory`, `repeaterTelemetryHistory`, `snmpHistoryRange`, `getRelayReceptionDetail`, `getNodeWatch`, `getBatteryRange`, `getNoiseFloorHistory`, `getAirtimeRange`, `getStatistics`.
- Produces:

```ts
export function useEntityContacts(): SharedQueryState<Contact[]>; // key 'entity-contacts', pages getContacts(1000, offset) like useContactsAndChannels.fetchAllContacts, refresh 300000
export function useNowSec(intervalMs?: number): number;           // ticks every 30 s by default
export type EntityWindow = { id: string; startTs: number; endTs: number } | 'latest';
export function entityWindow(cardRange: string | null, dashboard: DashboardTimeRange): EntityWindow;
export type EntityData =
  | { status: 'unset' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'unknown_node'; nameHint: string }
  | { status: 'unsupported' }                      // metric not available for this node type
  | { status: 'no_data'; contact: Contact | null }
  | { status: 'ok'; contact: Contact | null; points: Point[]; latest: Point };
export function useEntityData(config: EntityBaseConfig, window: EntityWindow): EntityData;
```

- Query keys (one per source and window, so cards share): `entity:ct:<key>`, `entity:rt:<key>` (30-day histories, refresh 300000, filtered to the window client-side), `entity:snmp:<key>:<windowKey>` (60000), `entity:signal:<key>:<windowKey>` (300000; relay hexes from `relayPrefixes` with the other type 2/3 keys from the contact list; no prefixes -> `unsupported`), `entity:nw:<key>` (60000; `null` -> `no_data`; value = `open_events.length`, ts = now), `entity:own:<battery|noise|airtime>:<windowKey>` (60000), `entity:own:stats` (300000). `windowKey` is the range id, or `custom-<start>-<end>`. `'latest'` reads the last 24 h for range sources. `contact:last_heard` -> one point `{ts: last_seen, value: last_seen}` from the contact list.
- Unused sources pass key `null` (hooks stay unconditional).

- [ ] **Step 1: Write the failing tests:**
  - Two cards (two `renderHook`s) for the same node and `repeater_telemetry:battery_volts` and `...:noise_floor_dbm` -> `repeaterTelemetryHistory` called once.
  - Unknown key (not in the contact list) -> `{status: 'unknown_node', nameHint: 'Rep X'}`.
  - Repeater metric on a type 1 contact -> `unsupported`; `repeaterTelemetryHistory` never called.
  - Empty history -> `no_data` with the contact.
  - **GET only:** with the real `api` and `globalThis.fetch` mocked to answer each URL with a minimal JSON body, render hooks for one metric of every source; assert every `fetch` call has `method` undefined or `'GET'`, and no URL contains `/telemetry` without `-history`, `/poll`, `/status`, `/lpp-telemetry` or `/node-watch/` with a non-GET.
- [ ] **Step 2: Run, expect FAIL:** `npx vitest run src/test/dashboardEntityData.test.tsx`.
- [ ] **Step 3: Implement `useEntityData.ts`.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(dashboards): shared read-only data for entity cards`.

### Task 3: The four cards and their registration

**Files:**
- Create: `frontend/src/components/dashboards/cards/entity/EntityCardBody.tsx`
- Create: `frontend/src/components/dashboards/cards/entity/EntityValueCard.tsx`, `EntityGaugeCard.tsx`, `EntityGraphCard.tsx`, `EntityStatusCard.tsx`
- Modify: `frontend/src/components/dashboards/cards/entity/index.ts`
- Modify: `frontend/src/test/dashboardCoreCards.test.tsx` (registry test: assert core types and the empty `mynode`/`app` families only by family, so phases 2-4 stop colliding on one line; expect a trivial merge conflict with whichever phase lands first)
- Test: `frontend/src/test/dashboardEntityCards.test.tsx`

**Interfaces:**
- Consumes: Tasks 1-2; `CardRenderProps` and `defineCard` from `../../cardTypes`; `ZoomableChart`, `ResponsiveContainer` from `components/charts/` and Recharts `LineChart`/`Line`/`XAxis`/`YAxis`/`Tooltip` for the graph.
- `EntityCardBody({ config, window, children }: { config: EntityBaseConfig; window: EntityWindow; children: (data: Extract<EntityData, {status: 'ok'}>) => ReactNode })` renders the shared states:
  - `unset`: `dashboards_entity_unset` ("Pick a node and a metric in this card's settings.")
  - `unknown_node`: `dashboards_entity_unknown_node` with the name hint, plus `dashboards_entity_unknown_node_hint`
  - `unsupported`: `dashboards_entity_unsupported`
  - `no_data`: `dashboards_entity_no_data` plus a link from `collectionLink` (when not null)
  - `error`: `dashboards_card_error` (phase 1 key); `loading`: `common_loading`
  - always a heading: `config.label` if set, else `<node name or "Own radio"> · <metricLabel>`; node name = the contact's current name, else the name hint.
- Cards (all `Render` only here; `Settings` arrives in Task 4):

| type | Render | default size | min size | presentation |
|---|---|---|---|---|
| `entity.value` | `EntityValueCard` | 3x2 | 2x2 | `formatMetricValue(latest)` large; `formatAge` below; `last_heard` shows the age as the value |
| `entity.gauge` | `EntityGaugeCard` | 3x3 | 2x3 | SVG half circle, `role="meter"` with `aria-valuemin/max/now`; min/max from config, else `suggestedRange`, else the window's min/max; arc colour warn (`text-warning`) when outside thresholds |
| `entity.graph` | `EntityGraphCard` | 6x4 | 3x3 | line over `entityWindow(config.time_range, timeRange)` inside `ZoomableChart` (title = heading); empty window -> `dashboards_entity_no_points` |
| `entity.status` | `EntityStatusCard` | 3x2 | 2x2 | dot + word for `entityStatus` (`ok` / `warn` / `stale`), `latest` value and age underneath |

- [ ] **Step 1: Write the failing tests** (mock the `api` read methods as in `dashboardCoreCards.test.tsx`):
  - registry: `cardsByFamily().entity.map(d => d.type)` equals the four types; each has `Render`.
  - value: repeater `battery_volts` 4.02 two minutes old -> shows `4.02 V` and the minutes age text.
  - unknown node: config with a key absent from `getContacts` -> shows the unknown-node text and `Rep X`.
  - no data: SNMP metric with `snmpHistoryRange` -> `[]` -> link with `href` `#snmp/<key>`.
  - broken imported config (`{node: 5, metric: 'x'}`) -> unset text, no throw.
  - gauge: `role="meter"` with `aria-valuenow="4.02"`, `aria-valuemin="3"`, `aria-valuemax="4.3"`.
  - status: `warn_below: 3.5`, value 3.4 -> warn text; reading 3 h old with `stale_after_minutes: 60` -> stale text.
  - graph: three points in the window -> the chart container renders (`data-testid="entity-graph"` with `data-points="3"`); no points -> `dashboards_entity_no_points` text.
- [ ] **Step 2: Run, expect FAIL:** `npx vitest run src/test/dashboardEntityCards.test.tsx src/test/dashboardCoreCards.test.tsx`.
- [ ] **Step 3: Implement**, with i18n keys (card titles and descriptions `dashboards_card_entity_<kind>_title/_desc`, state texts, status words) in EN, NL, DE.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(dashboards): entity value, gauge, graph and status cards`.

### Task 4: Settings (node picker, metric picker, presentation fields)

**Files:**
- Create: `frontend/src/components/dashboards/cards/entity/NodePicker.tsx`
- Create: `frontend/src/components/dashboards/cards/entity/EntitySettings.tsx`
- Modify: `frontend/src/components/dashboards/cards/entity/index.ts` (add `Settings` per card)
- Test: `frontend/src/test/dashboardEntitySettings.test.tsx`

**Interfaces:**
- Consumes: Tasks 1-3; `CardSettingsProps`.
- `NodePicker({ value, onChange }: { value: EntityNodeRef | null | 'own'; onChange: (next: EntityNodeRef | 'own') => void })`: an "Own radio" option first, then a search box over `useEntityContacts()` matching name (case-insensitive substring) or key prefix; at most 50 rows shown with name, type and short key; when `value` is a node not in the list, shows `dashboards_entity_unknown_node` with the name hint and starts the search with the name hint.
- `EntitySettings(kind: EntityPresentation)` returns the `Settings` component for that card. Fields:
  - node (NodePicker); metric (`<select>` of `staticMetrics` + `discoverMetrics`, labelled with `metricLabel`; discovery fetches run only while the dialog is open, one-shot, through `useSharedQuery` keys `entity:discover:<source>:<key>` without refresh); label (text, max 60);
  - gauge: min, max, warn below, warn above (number inputs, empty = null);
  - status: warn below, warn above, stale after (minutes, default 120);
  - graph: time range `<select>` with "Follow the dashboard" (null) and the `BASE_TIME_RANGES` ids.
  - Picking a node writes `{public_key, name_hint: contact.name ?? ''}`; picking another node clears a metric that `staticMetrics` + discovery do not offer for it.
- Every field has a `<label>`; all reachable by keyboard.

- [ ] **Step 1: Write the failing tests:**
  - typing `rep` lists only matching contacts; choosing one calls `onChange` with its key and name.
  - more than 50 matches -> 50 rows and `dashboards_entity_picker_more` text.
  - unknown node in config -> notice shown and the search box holds the name hint.
  - metric list for a repeater with an LPP temperature on channel 1 in its contact telemetry history contains the `Temperature (ch 1)` option and `Battery` (static).
  - gauge settings: clearing "min" stores `null`; graph settings: choosing "Follow the dashboard" stores `time_range: null`.
- [ ] **Step 2: Run, expect FAIL:** `npx vitest run src/test/dashboardEntitySettings.test.tsx`.
- [ ] **Step 3: Implement**, with i18n keys in EN, NL, DE.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(dashboards): entity card settings with node and metric picker`.

### Task 5: Docs, checks, live verification

**Files:**
- Modify: `README.md` (the Dashboards bullet at line 156: replace "more cards follow" with the entity cards: pick a node and a metric, as value, gauge, graph or status, read from stored data only)
- Modify: `frontend/src/content/manual/en.md`, `nl.md`, `de.md` (the "Dashboards" section: entity cards, the sources, empty states and where to switch collection on, unknown node after import, signal only for relays, never asks a node for anything)
- Create: `changelog.d/2026-12-08-feat-dashboards-entity-cards.md` (`## Update 2026-12-08 (Dashboards: entity cards)`, branch `feat/dashboards-entity-cards`, `### Dashboards`, no migration)

- [ ] **Step 1: Write the docs and the fragment.**
- [ ] **Step 2: CI-equivalent checks** in `frontend/`: `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build`; all clean. `git diff --stat main -- app tests` prints nothing (no backend change).
- [ ] **Step 3: Live verification** on a radio-less scratch backend built from this worktree (memory recipe "Scratch backend verify recipe"), with a copy of stored data if available, never the live radio: add each of the four cards, pick a repeater and a metric, Done, reload; check value and age, gauge, a graph over 24 h and a per-card 7 d, status; an SNMP metric for a node without SNMP shows the link; import a code whose node key does not exist -> unknown-node text; the browser network log during all of this shows GET requests only. Record what was observed; anything not observed is reported as NOT VERIFIED.
- [ ] **Step 4: Commit** `docs(dashboards): entity cards in README, manual and changelog fragment`.
