# Dashboards phase 3: app cards. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This session runs it inline (executing-plans), per the brief.

**Goal:** Add seven read-only "app" dashboard cards that show views from elsewhere in the app: three Mesh Health charts, SNMP latest values for a node, a small map, a channel feed and Node watch status.

**Architecture:** Every card lives in `frontend/src/components/dashboards/cards/app/` and is registered in its `index.ts`. Cards fetch through `useSharedQuery` (phase 1) with fixed keys, so two cards on one source make one request. Existing view pieces are reused by exporting them where they are (four one-word `export` changes and one optional prop), not by moving them.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, MapLibre (`map/MiniMap`), existing i18n (`useT`, EN/NL/DE JSON).

**Spec:** `docs/design/2026-12-08-custom-dashboards-design.md` in worktree `custom-my-node-page-9a38f9` (sections "Card catalog > App cards", "Decisions", "My calls", "Anti-goals"). Phase 1 conventions: `docs/design/2026-12-08-dashboards-phase1.md` in the same worktree, and the code on main `cfe66d23`.

## What already splits into reusable pieces (survey, 2026-12-08)

| Spec item | Reusable piece found | Card(s) |
|---|---|---|
| Mesh Health charts | `TrafficChart` (`MeshPacketTypesPanel.tsx:131`), `VolumeChart` (`MeshRequestsPanel.tsx:81`), `TrendChart` (`MeshFilterStatsPanel.tsx:110`): self-contained SVG charts sized by `useChartWidth`/`useChartHeight`, fed by one GET each. Module-private today. | `app.mesh_packet_types`, `app.mesh_requests`, `app.mesh_filter_trend` |
| SNMP latest values | `SnmpValueGroups` and `SnmpLatestDashboard` take `values` only; `api.snmpNodes()` returns every SNMP node with its newest poll. | `app.snmp_latest` |
| Small map | `map/MiniMap` (centre + zoom + `onReady`), same as `LocationPreviewMap`. Own position from `api.getRadioConfig()` (`lat`/`lon`), a node's from contacts. | `app.map` |
| Channel feed | `MeshDeckCard` (one message) and `utils/meshDeck` (`deckHistoryParams`, `deckColumnMatches`, `mergeDeckMessages`, `passesDeckFilter`, `deckSenderName`); live updates from `subscribeLiveMessageEvents` (the app's one WebSocket). `MeshDeckColumnView` itself is NOT reusable: its header has move/remove/rename controls wired to the Mesh Deck page. | `app.channel_feed` |
| Node watch | `api.getNodeWatches()` + `OpenEventBadges` / `statusLines` in `nodeWatch/nodeWatchShared.tsx`. | `app.node_watch` |

Left out, and why: the Mesh Adverts scatter and heatmap (bound to the Adverts table state), Mesh Trends historical panel (own window model), the other Mesh Health tabs (tables, not charts).

## Global Constraints

- Read-only. No card calls a POST/PUT/DELETE endpoint; never `api.pollSnmp`, sends, adverts, traces, logins or SNMP set. Nothing may transmit on RF.
- Exports never carry channel keys: `app.channel_feed`'s `exportConfig` sets `channel.key` to `null` and keeps `name` and `hashtag`.
- A node reference is `{ public_key: string; name_hint: string }` (spec document example). An unknown key renders "Node not known on this install".
- Data goes through `useSharedQuery`. No card opens a WebSocket or its own interval timer.
- Only files in `cards/app/`, the four reused source files listed in Task 1, the channel-feed `MeshDeckCard` prop, i18n, docs and tests change. Do NOT edit `cards/mynode/`, `cards/entity/`, `DashboardView.tsx`, `MyNodeView.tsx` (parallel phases 2 and 4).
- All user-visible strings through `t()` with keys in `en.json`, `nl.json`, `de.json`. No em dashes in copy.
- No new dependency, no migration.
- Card sizes on the 12-column grid, row height 56 px (phase 1). Chart cards default `{w: 6, h: 5}`, min `{w: 3, h: 4}`.

## Open question for the reviewer (blocks Task 2's unknown-node UI)

Phase 1's `CardRenderProps` has no way for a card body to change its own config; only the Settings dialog (gear, edit mode) can. So "shows a node picker when the key is unknown" can be done two ways:

- **A (planned):** the card body shows "Node not known on this install" with the name hint and "Press Edit, then this card's settings, to pick a node". The picker lives in the card's Settings. No change outside `cards/app/`.
- **B:** add optional `onConfigChange` to `CardRenderProps` and pass it from `DashboardView.tsx`, so the picker sits in the card body. Touches `DashboardView.tsx`, which phase 2 is editing: merge conflict risk.

## Review Focus

1. A shared/imported layout whose card config is malformed (missing `node`, `channel` a string, unknown `split`): each card must fall back to defaults and render, not throw. Pinned by `parse*Config` tests in Tasks 2, 3, 5.
2. An imported channel feed for a private channel (key stripped): must say "pick it again", never show another channel's messages. Pinned in Task 5.
3. Two cards on the same source (two SNMP cards, two Mesh Health cards, same window): one request. Pinned in Tasks 3 and 4.
4. A node with no location (map) or no SNMP poll yet (SNMP): a clear empty state, not a map of (0, 0) or a blank card. Pinned in Tasks 4 and 6.
5. A dashboard set to a custom time range: chart cards fetch that exact start/end, and the shared-query key differs from the relative window's key. Pinned in Task 2.

---

### Task 1: Export the reused pieces (no behaviour change)

**Files:**
- Modify: `frontend/src/components/MeshPacketTypesPanel.tsx` (add `export` to `TrafficChart`, `valueLabel`, `valueColor`, `interface Series`, `type ChartStyle`)
- Modify: `frontend/src/components/MeshRequestsPanel.tsx` (export `VolumeChart`, `interface RequestTrafficResponse`)
- Modify: `frontend/src/components/MeshFilterStatsPanel.tsx` (export `TrendChart`, `type TrendMode`)
- Modify: `frontend/src/components/meshdeck/MeshDeckCard.tsx` (`onOpen?: (message: Message) => void`; when absent the card is a plain `<div>` with no `role="button"`, `tabIndex`, click or key handler)
- Test: `frontend/src/test/meshDeckCardReadOnly.test.tsx`

**Interfaces:**
- Produces: the named exports above with unchanged signatures; `MeshDeckCardProps.onOpen` optional.

- [ ] **Step 1: Write the failing test** `renders without onOpen as a plain block`: render `MeshDeckCard` with a minimal channel `Message` and no `onOpen`; `expect(screen.queryByRole('button', { name: /open/i })).toBeNull()` and the message text is shown. Second test `still opens with onOpen`: click the card, `expect(onOpen).toHaveBeenCalledWith(message)`.
- [ ] **Step 2:** `cd frontend; npx vitest run src/test/meshDeckCardReadOnly.test.tsx` → first test FAILS (role button present).
- [ ] **Step 3:** Make the exports and the optional prop.
- [ ] **Step 4:** Same command → PASS. Also `npx vitest run src/test/meshdeck* src/test/meshHealth*` (whatever exists) → PASS, proving no behaviour change.
- [ ] **Step 5:** No commit (repo rule: commit only when the user says so).

### Task 2: Shared helpers in `cards/app/`

**Files:**
- Create: `cards/app/cardWindow.ts`, `cards/app/nodeRef.ts`, `cards/app/appData.ts`, `cards/app/NodePicker.tsx`, `cards/app/UnknownNodeNotice.tsx`, `cards/app/CardState.tsx`
- Test: `frontend/src/test/dashboardAppHelpers.test.tsx`

(All paths under `frontend/src/components/dashboards/` from here on.)

**Interfaces:**
- `cardWindow.ts`:
  - `export const CARD_WINDOW_OPTIONS: TimeRange[]` = `BASE_TIME_RANGES` (override choices; `null` = follow the dashboard).
  - `export function cardWindow(tr: DashboardTimeRange, override: string | null): { key: string; refreshMs: number | undefined; resolve: () => { startTs: number; endTs: number } | null }`. Uses `override ?? tr.window`. `key` = the window id for a relative window, `custom:<start>-<end>` for a custom one (override never custom). `resolve` calls `resolveRange` at fetch time (so a refresh moves the window). `refreshMs` = 30000 when the window is 1 h or shorter, else `undefined` (same rule as Mesh Health).
- `nodeRef.ts`:
  - `export interface NodeRef { public_key: string; name_hint: string }`
  - `export function parseNodeRef(v: unknown): NodeRef | null` (needs a 64-hex `public_key`; lowercases it; `name_hint` defaults to `''`).
- `appData.ts`, shared-query keys and fetchers (one place, so cards agree):
  - `CONTACTS_KEY = 'contacts:all'`, `fetchAllContacts(signal)`: pages `api.getContacts(1000, offset)` until a short page (same loop as `useContactsAndChannels`).
  - `CHANNELS_KEY = 'channels'` → `api.getChannels()`; `RADIO_CONFIG_KEY = 'radio-config'` → `api.getRadioConfig()`; `SNMP_NODES_KEY = 'snmp-nodes'` → `api.snmpNodes(signal)`; `NODE_WATCHES_KEY = 'node-watches'` → `api.getNodeWatches()`.
  - These keys are written to the shared notes folder so phases 2 and 4 reuse them with the same fetchers.
- `NodePicker.tsx`: `NodePicker({ nodes, value, onChange }: { nodes: { public_key: string; name: string | null }[]; value: string | null; onChange: (ref: NodeRef) => void })`: a filter `<input>` (name or key prefix, case-insensitive) above a `<select size=8>` capped at 200 shown rows, label via `t()`. Local to `cards/app/`; later dedupe candidate with phase 4's picker.
- `UnknownNodeNotice.tsx`: `UnknownNodeNotice({ hint, editing }: { hint: string; editing: boolean })`: "Node not known on this install" + `name_hint` when set + "Press Edit, then this card's settings, to pick a node" (when `editing`: "Open this card's settings to pick a node").
- `CardState.tsx`: `CardLoading`, `CardError`, `CardEmpty({ text })`: the three muted/destructive one-liners every card uses (same classes and keys as `OwnBatteryCard`: `common_loading`, `dashboards_card_error`, `dashboards_card_no_data`).

- [ ] **Step 1: Write failing tests**
  - `cardWindow follows the dashboard window`: `cardWindow({window:'3h',start:null,end:null}, null)` → `key === '3h'`, `refreshMs === undefined`, `resolve()` spans 10800 s.
  - `cardWindow override wins`: dashboard `'24h'`, override `'1h'` → `key === '1h'`, `refreshMs === 30000`.
  - `cardWindow custom range`: `{window:'custom', start:100, end:200}` → `key === 'custom:100-200'`, `resolve()` → `{startTs:100,endTs:200}`.
  - `parseNodeRef`: valid ref round-trips lowercased; `null`, `'abc'`, `{public_key:'xyz'}`, `{public_key: 64-hex}` without hint → `name_hint ''`.
  - `fetchAllContacts pages until a short page`: mock `api.getContacts` returning 1000 then 3 rows → 1003 rows, called with offsets 0 and 1000.
  - `NodePicker filters by name and key prefix`: type `rep` → only "Repeater X" option; choose it → `onChange({ public_key, name_hint: 'Repeater X' })`.
  - `UnknownNodeNotice shows the name hint`: text "Node not known on this install" and "Repeater X".
- [ ] **Step 2:** `npx vitest run src/test/dashboardAppHelpers.test.tsx` → FAIL (modules missing).
- [ ] **Step 3:** Implement the files and add their i18n keys (EN/NL/DE).
- [ ] **Step 4:** Same command → PASS.

### Task 3: Mesh Health chart cards

**Files:**
- Create: `cards/app/MeshPacketTypesCard.tsx`, `cards/app/MeshRequestsCard.tsx`, `cards/app/MeshFilterTrendCard.tsx`, `cards/app/ChartWindowSetting.tsx`
- Modify: `cards/app/index.ts`
- Test: `frontend/src/test/dashboardAppMeshCards.test.tsx`

**Interfaces:**
- Consumes: `cardWindow`, `CardState`, Task 1 exports.
- Configs (each with `parse<Name>Config(v: unknown)` returning defaults for bad fields):
  - `app.mesh_packet_types`: `{ window: string | null; split: 'type' | 'route' | 'hash'; style: 'lines' | 'stacked' }`, default `{ window: null, split: 'type', style: 'lines' }`. Fetch `./api/packets/type-traffic?start_ts&end_ts`, key `mesh:type-traffic:<windowKey>`; series and buckets built like the panel (`dimensionValues`, `buildBuckets` with `NOTHING_HIDDEN`, `valueLabel`, `valueColor`, `useSeriesColor`).
  - `app.mesh_requests`: `{ window: string | null }`. Fetch `./api/packets/request-traffic?...`, key `mesh:request-traffic:<windowKey>`, render `VolumeChart series={data.series}`.
  - `app.mesh_filter_trend`: `{ window: string | null; mode: 'count' | 'share' }`, default `mode: 'count'`. Fetch `./api/filter-stats?...` (no channel), key `mesh:filter-stats:<windowKey>`, render `TrendChart series={report.series} mode label`.
- `ChartWindowSetting({ value, onChange })`: a `<select>` with "Dashboard time range" (null) plus `CARD_WINDOW_OPTIONS`.
- Each card: `defaultSize {w:6,h:5}`, `minSize {w:3,h:4}`, `Settings` = window select (+ split/style or mode where present). Empty data → `CardEmpty`.

- [ ] **Step 1: Write failing tests** (mock `global.fetch`):
  - `packet types card fetches the dashboard window once for two cards`: render two `app.mesh_packet_types` cards with the same window → `fetch` called once with a URL containing `/api/packets/type-traffic?start_ts=` whose span is 3600 for `'1h'`; an `svg[role=img]` is shown in each.
  - `override window changes the request`: config `window: '24h'` under a `'1h'` dashboard → URL span 86400.
  - `requests card shows the empty state when there is no traffic`: response with empty `series` and zero totals → "No data yet".
  - `filter trend card passes mode share`: render with `mode:'share'` → chart present; `parseFilterTrendConfig({mode:'x'})` → `mode 'count'`.
  - `bad configs fall back`: `parsePacketTypesConfig({split: 7, window: 5})` → defaults.
- [ ] **Step 2:** Run `npx vitest run src/test/dashboardAppMeshCards.test.tsx` → FAIL.
- [ ] **Step 3:** Implement and register; add i18n keys.
- [ ] **Step 4:** Same command → PASS.

### Task 4: SNMP latest values card

**Files:**
- Create: `cards/app/SnmpLatestCard.tsx`
- Modify: `cards/app/index.ts`
- Test: `frontend/src/test/dashboardAppSnmpCard.test.tsx`

**Interfaces:**
- Config `app.snmp_latest`: `{ node: NodeRef | null; layout: 'list' | 'dashboard' }`, default `{ node: null, layout: 'list' }`; `parseSnmpLatestConfig`.
- Data: `useSharedQuery(SNMP_NODES_KEY, fetchSnmpNodes, { refreshMs: 60000 })`.
- Render: no node → "Pick a node in this card's settings"; node not in the SNMP list → `UnknownNodeNotice`; `latest === null` → "No SNMP poll stored yet"; else header line (name + poll age) and `SnmpValueGroups` (`list`) or `SnmpLatestDashboard` (`dashboard`). Never polls.
- Settings: `NodePicker` over SNMP nodes (`public_key`, `name`), layout select.
- Size: default `{w:4,h:6}`, min `{w:3,h:3}`.

- [ ] **Step 1: Write failing tests** (mock `api.snmpNodes`, `api.pollSnmp`):
  - `shows the values of the chosen node`: one node with `latest.values` → a `snmp-row-*` test id appears; `api.pollSnmp` not called.
  - `two SNMP cards fetch the node list once`.
  - `unknown key shows the notice with the name hint`.
  - `node without a stored poll shows the no-poll text`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement, register, i18n. **Step 4:** Run → PASS.

### Task 5: Channel feed card

**Files:**
- Create: `cards/app/channelRef.ts`, `cards/app/ChannelFeedCard.tsx`
- Modify: `cards/app/index.ts`
- Test: `frontend/src/test/dashboardAppChannelFeed.test.tsx`

**Interfaces:**
- `channelRef.ts`:
  - `export interface ChannelRef { key: string | null; name: string; hashtag: boolean }`
  - `parseChannelRef(v: unknown): ChannelRef | null` (key upper-cased 32-hex or null; `name` string required).
  - `resolveChannel(ref: ChannelRef, channels: Channel[]): { status: 'ok'; channel: Channel } | { status: 'missing' | 'repick' }`:
    1. `key` set: channel with that key (case-insensitive) → ok, else `missing`.
    2. `key` null and `hashtag`: a hashtag channel whose name equals `ref.name` after stripping leading `#` (case-sensitive) → ok, else `missing`. A hashtag channel's key is SHA-256 of its name, so the same name on this install is the same key; this is the "re-derive" from the spec without hashing (`crypto.subtle` is missing on plain-http installs).
    3. `key` null, not hashtag → `repick`.
- Config `app.channel_feed`: `{ channel: ChannelRef | null; hide: MeshDeckHide[] }`, default `{ channel: null, hide: ['spam', 'duplicates', 'malformed', 'name_filtered', 'bots'] }`; `parseChannelFeedConfig` drops unknown hide kinds.
- `exportConfig: (c) => ({ ...c, channel: c.channel ? { ...c.channel, key: null } : null })`.
- Data: channels via `CHANNELS_KEY`; contacts via `CONTACTS_KEY` (sender names); history page `api.getMessages({ ...deckHistoryParams({kind:'channel', key, keyword:null}), limit: MESHDECK_PAGE_SIZE }, signal)` through `useSharedQuery('channel-feed:<KEY>', ..., )` (no refresh; live events keep it current); live events from `subscribeLiveMessageEvents` merged into card state with `mergeDeckMessages` (handles `message`, `acked`, `deleted`, `spam` like `MeshDeckColumnView`); filter with `passesDeckFilter({sender:'', hide}, …, isBot)` where `isBot` = `useBotLists() !== null && isBotMessage(m)`. Rows are `MeshDeckCard` without `onOpen` (read-only), newest first.
- Render states: no channel → "Pick a channel in this card's settings"; `missing` → "Channel {name} is not on this install"; `repick` → "Private channel {name}: pick it again in this card's settings (keys are never shared)".
- Settings: channel `<select>` over `channels` (stores key, name, `is_hashtag`), hide checkboxes with the existing `meshdeck_hide_*` labels.
- Size: default `{w:4,h:8}`, min `{w:3,h:4}`.

- [ ] **Step 1: Write failing tests:**
  - `export drops the channel key`: `exportCardConfig({type:'app.channel_feed', config:{channel:{key:'AB..',name:'#test',hashtag:true}, hide:[]}})` → `channel.key === null`, name kept; `JSON.stringify` of the result does not contain the key.
  - `resolveChannel`: key match → ok; hashtag by name (with and without `#` on either side) → ok; private without key → `repick`; unknown key → `missing`.
  - `imported private channel asks to re-pick and fetches no messages`: `api.getMessages` not called.
  - `shows the channel history and hides spam`: two messages, one `spam: true` → one `meshdeck-card`, no element with `role="button"` inside the card.
  - `a live message for the channel appears`: `emitLiveMessageEvent({ kind: 'message', message })` (from `utils/messageEvents`) → new card shown; a message for another channel → not shown.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement, register, i18n. **Step 4:** Run → PASS.

### Task 6: Map card

**Files:**
- Create: `cards/app/MapCard.tsx`, `cards/app/MapCardMap.tsx` (lazy: only this file imports `map/MiniMap` and `maplibre-gl`)
- Modify: `cards/app/index.ts`
- Test: `frontend/src/test/dashboardAppMapCard.test.tsx`

**Interfaces:**
- Config `app.map`: `{ target: 'own' | 'node'; node: NodeRef | null; zoom: number }`, default `{ target: 'own', node: null, zoom: 11 }`, zoom clamped 3..16; `parseMapConfig`.
- Position: `own` → `RADIO_CONFIG_KEY` `lat`/`lon`; `node` → contact from `CONTACTS_KEY`. `(0,0)` or null → "No location known for {name}". Unknown key → `UnknownNodeNotice`.
- `MapCardMap({ lat, lon, zoom, label })`: `MiniMap` filling the card body (`h-full`), one marker as in `LocationPreviewMap`, `role="img"` with `aria-label`. Loaded with `React.lazy` + `Suspense` fallback `CardLoading`.
- Settings: target radio (own radio / a node), `NodePicker` over contacts that have a location, zoom number input.
- Size: default `{w:4,h:5}`, min `{w:2,h:3}`.

- [ ] **Step 1: Write failing tests** (mock `./MapCardMap` with a stub that prints `lat,lon,zoom`):
  - `own target centres on the radio position`: config lat 52.1/lon 5.1 → stub shows `52.1,5.1,11`.
  - `node target uses the contact position`.
  - `no location shows the empty text` (radio lat/lon 0,0 → "No location known").
  - `unknown node key shows the notice`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement, register, i18n. **Step 4:** Run → PASS.

### Task 7: Node watch card

**Files:**
- Create: `cards/app/NodeWatchCard.tsx`
- Modify: `cards/app/index.ts`
- Test: `frontend/src/test/dashboardAppNodeWatch.test.tsx`

**Interfaces:**
- Config `app.node_watch`: `{ only_alerts: boolean }`, default `false`; `parseNodeWatchConfig`.
- Data: `NODE_WATCHES_KEY`, `refreshMs: 60000`.
- Render: list, nodes with open alerts first, then by name: name (or key prefix) + `OpenEventBadges` + first `statusLines` line. No watches → "No nodes watched. Watch a node from its contact page." `only_alerts` and none open → "All watched nodes are OK".
- Settings: checkbox "Only nodes with alerts".
- Size: default `{w:4,h:5}`, min `{w:3,h:3}`.

- [ ] **Step 1: Write failing tests:** `lists watched nodes with alerts first`; `only_alerts hides quiet nodes`; `empty list text`; `api.putNodeWatch`/`deleteNodeWatch` never called.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement, register, i18n. **Step 4:** Run → PASS.

### Task 8: Registry test, docs, changelog, full checks

**Files:**
- Modify: `frontend/src/test/dashboardCoreCards.test.tsx` (the `has the two core cards and empty phase 2-4 families` test asserts `fams.app` is empty; change it to check only the core family. Phases 2 and 4 edit the same test: expect a small merge conflict there for whoever merges second.)
- Create: `frontend/src/test/dashboardAppRegistry.test.ts`
- Modify: `README.md` (Dashboards bullet, line ~156: replace "more cards follow" with the app card list), `frontend/src/content/manual/en.md`, `nl.md`, `de.md` (Dashboards section: one paragraph per card, the unknown-node and private-channel behaviour)
- Create: `changelog.d/2026-12-08-feat-dashboards-app-cards.md` (`## Update` heading, branch, changes by area)

- [ ] **Step 1: Write failing test** `dashboardAppRegistry.test.ts`: `cardsByFamily().app.map(d => d.type)` equals the seven types; each has title/description keys present in `en.json`, `nl.json`, `de.json`; each `defaultConfig()` survives its own `parse*Config` unchanged; `defaultSize` ≥ `minSize`.
- [ ] **Step 2:** Run → PASS expected after Tasks 2-7 (if it fails, fix the card it names).
- [ ] **Step 3:** Docs, manual (EN/NL/DE), changelog fragment.
- [ ] **Step 4:** CI-equivalent checks in `frontend/`: `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build`. Expected: all exit 0. Backend untouched, so no ruff/pytest needed (state this in the report).
- [ ] **Step 5:** Runtime check in a scratch build (radio-less backend, see memory "Scratch backend verify recipe"): add each card, configure it, export, re-import. Anything not observable without a radio or live data is reported as NOT VERIFIED.
- [ ] **Step 6:** Report; no commit, push or PR until the user says so.
