# Custom dashboards, phase 2 (My Node cards) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (inline, no subagents, per the session brief). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The My Node page becomes the built-in "My Node" dashboard: every section and chart is a card, the page's data logic is shared by all cards, and a user who never presses Edit sees what the old page showed.

**Architecture:** `MyNodeView.tsx` is split into chart primitives, small section parts and one card component per section/chart under `components/dashboards/cards/mynode/`. Data moves into keyed shared queries (phase 1 `useSharedQuery`) plus a small dashboard context (radio filter, contacts, map click), so a source loads once per key however many cards read it, and a per-card time range simply uses a different key. `DashboardView` gains four generic card capabilities (own chrome, fit-to-content height, hide-when-empty, follows radio picker), the radio picker in its header, and built-in behaviour (default document, Edit from default, Reset).

**Tech Stack:** React 19, react-grid-layout 2.4.0, Tailwind, vitest + Testing Library. No backend change, no migration.

**Spec:** `G:\Github\repositories\Elektr0Vodka\RTFM-EV\.claude\worktrees\custom-my-node-page-9a38f9\docs\design\2026-12-08-custom-dashboards-design.md` (not on main). Phase 1 plan: same folder, `2026-12-08-dashboards-phase1.md`.

## Global Constraints

- No RF transmission anywhere. No card sends, adverts, traces or logins. Verification uses read-only views only.
- Every user-visible string via `t()` with keys in `frontend/src/i18n/locales/{en,nl,de}.json`.
- Card types are namespaced `mynode.*` and registered only in `components/dashboards/cards/mynode/index.ts`. Do not touch `cards/app/` or `cards/entity/` (phases 3 and 4 run in parallel).
- Built-in dashboard: id `my-node`, `builtin === 'my_node'`; `doc === null` means "show the default My Node document". It cannot be deleted or renamed.
- Data calls keep today's exact URLs and arguments (tests pin them): `./api/radio/config`, `./api/health`, `./api/statistics`, `./api/packets/timeseries?start_ts=S&end_ts=E&bin_count=40`, `./api/packets/historical-stats?start_ts=S&end_ts=E`, `api.getNoiseFloorHistory(S, E, radioFilter)`, `api.getBatteryRange(S, E, radioFilter)`, `api.getAirtimeRange(S, E, 40, radioFilter)`, `api.getBatteryHistory()`, `api.getRadioIdentities()`.
- Live window id `20m` (WebSocket raw packets, no DB). Preset windows refresh every 30 s, as today. Extra window `1y` (365 d) stays available.
- Built-in time range with `doc === null` persists in `localStorage` key `rtfm-mynode-window` (`{id, customStart, customEnd}`, today's format), default `20m`.
- Branch `feat/dashboards-mynode-cards`. Changelog fragment `changelog.d/2026-12-08-feat-dashboards-mynode-cards.md`. Never edit `CHANGELOG-DMC-EV.md` or `CHANGELOG.md`.
- No commits or pushes unless the user says so in this session; the commit steps run only after that.
- Checks before any push, from `frontend/`: `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build`. Backend untouched, so no backend checks unless `app/` changes.

## Decisions for review (please confirm or correct)

1. **Command line card. Decided by the user: option B.** Today My Node shows `CompanionCliConsole` (the radio's command line) between Details and Network totals. It runs on the radio and, per its code and the manual, never transmits, but it is interactive, not read-only. Options:
   - **A (recommended):** not a card. The built-in My Node dashboard renders it below the grid, as today's page does near the bottom; it cannot be added to other dashboards. Keeps "cards are read-only".
   - B: a `mynode.cli_console` card in the default layout at today's position (users can remove or move it; the only interactive card).
   - C: drop it from My Node; it stays in Settings > Radio.
2. **"Provider" as keyed shared queries.** The brief asks for one dashboard-level provider. Per-card time ranges need per-range sources, so data lives in shared queries keyed by source + range + radio (one fetch per key, phase 1 mechanism) instead of one provider holding one range. A small `DashboardContext` holds what is not fetched (radio filter, contacts, map click). Same effect: one request per source and range, no request per card.
3. **Custom range before Apply.** Pressing Custom in the dashboard header shows the date fields; until Apply, cards get an unresolved custom range and show nothing for it (the old My Node page behaved this way for stats and neighbours, and `myNodeWindowRestore.test.tsx` pins it). This applies to every dashboard, a small change to phase 1, where cards kept the old range until Apply.
4. **What moves on screen.** The page header ("My Node - name" and the refresh button) becomes the dashboard header ("My Node", time range, radio picker, a Refresh button that refetches every shared query, "refreshed ... ago"). The Live Activity box splits into an "Activity summary" card (window totals, loading/error, historical note) and one card per chart. Charts no longer sit inside one shared border. On phones (< 640 px) cards stack in one column (phase 1 rule); today's page shows charts two per row there.
5. **Radio disconnected.** Today the whole page is replaced by an error with Retry. Now the Identity card shows that error and Retry; cards that need the radio config hide themselves; charts from stored history and live packets still show.
6. **Grid steps.** Card heights are whole grid rows (56 px + 12 px gap, phase 1 values, unchanged because stored user dashboards depend on them). Fit-to-content cards round up to the next row, so some cards end with up to one row of empty space.

## Review Focus

- A user with an existing `rtfm-mynode-window` in localStorage (7d, or a custom range) opens My Node: the restored range drives every card, the 24 h page-load seed never overwrites range data. Pinned by the adapted `myNodeWindowRestore.test.tsx` (Task 5).
- A radio without airtime, receive-error or battery data: those charts are left out in view mode and the remaining charts close the gap on the same row, as the old CSS grid did. Pinned in Task 3 and Task 5 tests.
- Six chart cards on one dashboard: one timeseries request, not six; a chart with its own range adds exactly one more. Pinned in Task 2 and Task 4.
- An imported dashboard whose chart card carries a malformed `time_range` override: the card follows the dashboard range instead of crashing. Pinned in Task 2 (`readTimeRangeOverride`).
- Reset on the built-in dashboard after editing it: confirm, `POST /api/dashboards/my-node/reset`, default layout back; Delete and Rename never offered there. Pinned in Task 5.

---

All paths below are under `frontend/src/` unless they start with `frontend/` or `docs/`.

### Task 1: Move chart primitives and section parts out of `MyNodeView.tsx`

A pure move, no behaviour change. It makes the cards in later tasks small.

**Files:**
- Create: `components/mynode/charts.tsx` (from `MyNodeView.tsx` lines 135-1537 and helpers 163-238: `BIN_COUNT`, `Bin`, `fmtTime`, `mean`, `noiseFloorPerBin`, `estimatedNoiseFloorPerBin`, `buildLiveBins`, `BarChart`, `LineChart`, `StackedBarChart`, `niceCeilPct`, `rxErrorBins`, `hasRxErrorData`, `AirtimeLineChart`, `NoiseFloorLineChart`, `BatteryLineChart`, chart constants, `binPlotLeftFrac = PAD_L / CW`, `binTime`, `sampleTime`)
- Create: `components/mynode/parts.tsx` (`Skeleton`, `ChartCard` (adds optional `badge?: string` shown after the title), `StatTile`, `SectionTitle`, `KV`, `HBarSection`, `nodeTypeLabel`, `relTime`, `fmtPct`, `fmtRssi`, `fmtBytes`)
- Create: `components/mynode/RadioStatPicker.tsx` (moved verbatim)
- Modify: `components/MyNodeView.tsx` (import from the new files; unchanged otherwise until Task 6 deletes it)
- Modify tests (import path only; they target the old file structure): `test/myNodeChartsStaleHover.test.tsx`, `test/myNodeNoiseFloorOverlay.test.tsx`, `test/myNodeRxErrors.test.tsx` -> `../components/mynode/charts`; `test/myNodeRadioPicker.test.tsx` -> `../components/mynode/RadioStatPicker`
- Modify: `lib/chartZoom.ts:8` comment (names `mynode/charts.tsx`)

**Interfaces:**
- Produces: the names above, exported with today's signatures. `buildLiveBins(packets: RawPacket[], windowMs: number): Bin[]` becomes exported.

- [ ] **Step 1:** Move the code; update the four test imports.
- [ ] **Step 2:** Run `npx vitest run src/test/myNode` -> all five `myNode*` test files PASS (`myNodeWindowRestore` still renders the old `MyNodeView`).
- [ ] **Step 3:** `npx tsc -b --noEmit` (or `npm run build`) -> no type errors.
- [ ] **Step 4: Commit** `refactor(mynode): move charts and section parts out of MyNodeView`.

### Task 2: Time range helpers and the My Node data layer

**Files:**
- Create: `lib/dashboards/timeRange.ts`
- Modify: `components/dashboards/data/sharedQuery.ts` (add `refetchAllSharedQueries`)
- Create: `components/dashboards/data/dashboardContext.tsx`
- Create: `components/dashboards/cards/mynode/data/useNowSec.ts`, `cards/mynode/data/queries.ts`
- Create: `test/dashboardTimeRange.test.ts`, `test/myNodeData.test.tsx`

**Interfaces:**
- Produces in `lib/dashboards/timeRange.ts`:
  - `DASHBOARD_RANGE_EXTRAS: TimeRange[]` = `[{ id: '1y', labelKey: 'time_range_1y', seconds: 31536000 }]`
  - `LIVE_WINDOW_ID = '20m'`
  - `interface ResolvedRange { windowId: string; isLive: boolean; isCustom: boolean; valid: boolean; startTs: number; endTs: number; windowSeconds: number }`
  - `resolveDashboardRange(tr: DashboardTimeRange, nowSec: number): ResolvedRange` (preset: `endTs = nowSec`, `startTs = nowSec - seconds`; custom: `valid` only when both finite and `end > start`; unknown window id -> treated as `20m`)
  - `rangeKey(tr: DashboardTimeRange): string` (`'p:7d'` for presets, `'c:S:E'` for custom; stable across ticks)
  - `rangeLabel(tr: DashboardTimeRange, t: TFn): string` (today's `fmtWindowLabel`: `node_window_last` with the window label; custom as `"<start> – <end>"` with `formatDateTime(..., {month: 'short', day: 'numeric'})`; custom without range `node_window_custom_range`)
  - `storedToRange(s: StoredTimeRange): DashboardTimeRange` and `rangeToStored(tr: DashboardTimeRange): StoredTimeRange` (datetime-local strings <-> unix seconds, as `toLocalInput` in `DashboardView` and `new Date(str).getTime() / 1000`)
  - `readTimeRangeOverride(config: Record<string, unknown>): DashboardTimeRange | null` (null unless `config.time_range` is an object with a string `window` of 1-32 chars and `start`/`end` each a finite number or null)
- Produces in `sharedQuery.ts`: `refetchAllSharedQueries(): void` (runs every entry that has subscribers; keeps current data while refetching).
- Produces in `dashboardContext.tsx`:

```ts
export interface DashboardContextValue {
  radioFilter: RadioStatFilter;
  contacts: Contact[];
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
}
export const DashboardContext: React.Context<DashboardContextValue>; // default {radioFilter: null, contacts: []}
export function useDashboardContext(): DashboardContextValue;
```

- Produces in `cards/mynode/data/useNowSec.ts`: `useNowSec(): number` (one shared 30 s interval for all subscribers via `useSyncExternalStore`; stops with the last subscriber).
- Produces in `cards/mynode/data/queries.ts` (every hook reads `radioFilter` from `useDashboardContext()` where noted):
  - `useMyNodeBase(): { config: RadioConfig | null; health: HealthStatus | null; stats: StatisticsResponse | null; loading: boolean; error: 'radio-disconnected' | string | null; loadedAt: number }`. Key `mynode:base`, no refresh. Fetch order as today: config first (503 -> error `radio-disconnected`, other non-OK -> `Could not load radio config`), then health and statistics in parallel (non-OK health/stats leave them null).
  - `useBins(tr): { bins: Bin[]; loading: boolean; error: string | null }`. Live: `buildLiveBins(useRawPackets(), windowSeconds*1000)` cached per (packets array, windowMs) in a module-level single-entry cache, so N cards compute once per packet update. Else key `mynode:timeseries:${rangeKey}`, preset `refreshMs: 30000`; while loading or on error the hook returns the live bins (today's `historicalBins ?? liveBins`). Invalid custom -> live bins, no fetch.
  - `useHistoricalStats(tr): { data: HistoricalStatsResponse | null; loading: boolean; error: string | null }`. Key `mynode:hstats:${rangeKey}`, preset `refreshMs: 30000`; invalid custom -> `data: null`, no fetch. (`HistoricalStatsResponse` and `HistoricalNeighbor` move here from `MyNodeView.tsx`.)
  - `useNoiseFloor(tr): NoiseFloorSample[]`. Live and `radioFilter === null`: `useMyNodeBase().stats?.noise_floor_24h.samples` trimmed to `timestamp >= nowSec - windowSeconds`. Else key `mynode:noise:${rangeKey}:${radioKey}`, `api.getNoiseFloorHistory(S, E, radioFilter)`, preset `refreshMs: 30000`.
  - `useBattery(tr): BatterySample[]`. Live and `radioFilter === null`: key `own-battery` with `api.getBatteryHistory()` (`refreshMs: 60000`, the same key the phase 1 `core.own_battery` card uses) trimmed to the window. Else key `mynode:battery:${rangeKey}:${radioKey}`, `api.getBatteryRange(S, E, radioFilter)`.
  - `useAirtime(tr): AirtimeSample[]`. Key `mynode:airtime:${rangeKey}:${radioKey}`, `api.getAirtimeRange(S, E, 40, radioFilter)` (live included, as today).
  - `useRadioList(enabled: boolean): RadioIdentityList | null`. Key `mynode:radios` (null key when not enabled).
  - `useSessionSnapshot()` -> `buildRawPacketStatsSnapshot(useRawPacketStatsSession(), 'session', useNowSec())`.
  - `useDirectNeighbors(): { mostActive: DirectNeighbor[]; strongest: DirectNeighbor[] }` (today's `lastHopNeighborMap` logic, contacts from context; top 5 each).
  - `radioKey` = `'all'`, `'u'` or `'r<id>'`.
  - Every fetcher computes `S`/`E` at fetch time from `resolveDashboardRange(tr, now)`, so a 30 s refresh moves the window like today's `nowSec` tick.

- [ ] **Step 1: Failing tests** `test/dashboardTimeRange.test.ts`:
  - `resolveDashboardRange({window:'7d',start:null,end:null}, 1000000)` -> `{startTs: 1000000-604800, endTs: 1000000, isLive: false, valid: true}`; `'20m'` -> `isLive: true`; `'1y'` -> `windowSeconds: 31536000`; custom `{start: 10, end: 5}` -> `valid: false`.
  - `rangeKey` gives `'p:7d'` and `'c:10:20'`.
  - `storedToRange({id:'custom', customStart:'2026-10-01T00:00', customEnd:'2026-10-02T00:00'})` start equals `Math.floor(new Date('2026-10-01T00:00').getTime()/1000)`; `rangeToStored` round-trips it.
  - `readTimeRangeOverride({time_range: {window: 7}})`, `({time_range: 'x'})`, `({})` -> `null`; a valid one comes back equal.
- [ ] **Step 2: Failing tests** `test/myNodeData.test.tsx` (render probe components that call the hooks; mock `../api` and `fetch`):
  - two components calling `useBins({window:'7d',...})` -> `fetch` called once with a `./api/packets/timeseries?...&bin_count=40` URL; a third with `'24h'` adds exactly one more call.
  - `useNoiseFloor` live with radio null returns the stats seed trimmed to 20 m and never calls `getNoiseFloorHistory`; with `DashboardContext` `radioFilter: {radioId: 2}` it calls `getNoiseFloorHistory(S, E, {radioId: 2})`.
  - `useHistoricalStats` with custom `{start: 20, end: 10}` makes no request and returns `data: null`.
  - `useMyNodeBase` maps a 503 config response to `error: 'radio-disconnected'`.
  - `refetchAllSharedQueries()` runs the fetcher of a subscribed key again.
- [ ] **Step 3: Run** `npx vitest run src/test/dashboardTimeRange.test.ts src/test/myNodeData.test.tsx` -> FAIL (modules missing).
- [ ] **Step 4: Implement** the files above.
- [ ] **Step 5: Run** the same command -> PASS; `npx vitest run src/test/dashboardSharedQuery.test.tsx` -> still PASS.
- [ ] **Step 6: Commit** `feat(dashboards): time range helpers and shared My Node data`.

### Task 3: Generic card capabilities in the framework

**Files:**
- Modify: `components/dashboards/cardTypes.ts`
- Modify: `lib/dashboards/layout.ts`
- Modify: `components/dashboards/CardFrame.tsx`
- Modify: `components/dashboards/DashboardView.tsx`
- Modify: `test/dashboardLayout.test.ts`, `test/dashboardView.test.tsx` (new cases only)

**Interfaces:**
- Produces in `cardTypes.ts` (all optional, so phase 1/3/4 cards are unaffected):

```ts
/** 'own': the card draws its own border and heading (My Node sections); the frame
 *  adds the title bar and controls only in edit mode. Default 'frame'. */
chrome?: 'frame' | 'own';
/** In view mode the card grows to fit its content; `h` is the minimum. */
fitContent?: boolean;
/** Hook: true while the card has nothing to show. View mode leaves the card out
 *  and closes the gap on its row; edit mode always shows it. */
useHidden?: (props: CardRenderProps<C>) => boolean;
/** The card reads the dashboard radio picker; the picker shows only when at least one such card is present. */
usesRadioFilter?: boolean;
```

- Produces in `layout.ts`:
  - `collapseHidden(cards: DashboardCard[], hidden: ReadonlySet<string>): DashboardCard[]` (drops hidden cards; each visible card on the same `y` to the right of a hidden one moves left by that card's `w`, then `compactCards`)
  - `tabletLayout(cards: DashboardCard[]): LayoutItem[]` (replaces the `md` branch of `stackedLayout`: in `stackOrder`, a card with `w > 6` takes a full row of 6, other cards pair two per row of width 3; each keeps its `h`)
  - `rowsFor(px: number, rowHeight: number, marginY: number): number` (`Math.max(1, Math.ceil((px + marginY) / (rowHeight + marginY)))`)
- `CardFrame` new props: `chrome: 'frame' | 'own'`, `onContentHeight?: (px: number) => void`. View mode with `chrome === 'own'`: no header, border or padding, children in a plain `div`. Edit mode: unchanged chrome around the children. When `onContentHeight` is set, a `ResizeObserver` on an inner unconstrained wrapper reports its `offsetHeight` plus the frame's own header/toolbar/padding height.
- `DashboardView` changes:
  - New props `contacts?: Contact[]`, `onCoordinateClick?: (lat, lon, label) => void`; wraps the grid in `DashboardContext.Provider` with them and the radio filter.
  - Hidden probes: for each card whose definition has `useHidden`, render `<HiddenProbe>` (outside the grid, renders `null`) that calls the hook and reports into `hiddenIds: Set<string>`. View mode renders `collapseHidden(cards, hiddenIds)`.
  - Fit content: `measured: Map<id, px>`; view-mode layouts use `h = max(card.h, rowsFor(px, 56, 12))` for `fitContent` cards. `startEdit` copies those heights into the draft so the editor opens at the same size.
  - Radio picker: when any card's definition has `usesRadioFilter`, read `useRadioList(true)`; show `RadioStatPicker` beside the time range when `radios.length > 1 || has_unassigned_history`. State is local (not stored), as today.
  - Time range selector gets `extrasAfter={DASHBOARD_RANGE_EXTRAS}`. While `pendingCustom`, cards receive `{window: 'custom', start: null, end: null}` (Decision 3).
  - Header Refresh button (icon, `title={t('repeater_refresh')}`) calls `refetchAllSharedQueries()` and sets `refreshedAt`; small text `t('node_refreshed_suffix', {time})` next to it.
- [ ] **Step 1: Failing layout tests**: `collapseHidden` on row `[a x0 w4, b x4 w4, c x8 w4]` hiding `a` gives `b.x 0, c.x 4`; hiding `a` and `b` gives `c.x 0`; cards on other rows keep `x`. `tabletLayout` gives a `w: 12` card `w: 6` and pairs two `w: 4` cards at `x: 0` and `x: 3`. `rowsFor(124, 56, 12) === 2`, `rowsFor(0, 56, 12) === 1`.
- [ ] **Step 2: Failing view tests** (register two test-only definitions via `vi.mock('../components/dashboards/cardRegistry', ...)` wrapping the real registry):
  - a card whose `useHidden` returns true is absent in view mode and present after Edit;
  - a `chrome: 'own'` card has no frame heading in view mode and has one in edit mode;
  - with `getRadioIdentities` returning two radios and a `usesRadioFilter` card, the picker shows; choosing radio 2 makes the card read `radioFilter {radioId: 2}` from context; with one radio, no picker;
  - pressing Custom without Apply passes `{window: 'custom', start: null, end: null}` to the card.
- [ ] **Step 3: Run** `npx vitest run src/test/dashboardLayout.test.ts src/test/dashboardView.test.tsx` -> new cases FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** -> PASS (old and new cases).
- [ ] **Step 6: Commit** `feat(dashboards): own-chrome, fit-content, hide-when-empty and radio picker for cards`.

### Task 4: The My Node cards

One file per card under `components/dashboards/cards/mynode/`, each moving its JSX from `MyNodeView.tsx` (render section `{/* ── ... ── */}` blocks) with data from Task 2 hooks. All have `family: 'mynode'`, `chrome: 'own'`, `fitContent: true`.

**Files:**
- Create: `cards/mynode/ChartCards.tsx` (the nine charts), `IdentityCard.tsx`, `ActivitySummaryCard.tsx`, `StatsCard.tsx`, `SessionBreakdownsCard.tsx`, `LiveSignalDashCard.tsx` (wraps `components/mynode/LiveSignalCard` with `useRawPackets()`), `RadarCard.tsx`, `NeighborsCards.tsx`, `DetailsCard.tsx`, `NetworkTotalsCard.tsx`, `NodesHeardCard.tsx`, `BusiestChannelsCard.tsx`, `PathHashWidthCard.tsx`, `ChartTimeRangeSettings.tsx`
- Modify: `cards/mynode/index.ts`
- Modify: `i18n/locales/{en,nl,de}.json`
- Create: `test/myNodeCards.test.tsx`

**Interfaces:**
- Consumes: Task 1 charts/parts, Task 2 hooks, Task 3 capabilities.
- Produces in `cards/mynode/index.ts` the `CARDS` array, in this order (type, default size `w x h`, extra flags; titles reuse existing keys where shown, else new `dashboards_card_mynode_<name>_title`; every card gets a new `dashboards_card_mynode_<name>_desc`):

| type | size | title key | notes |
|---|---|---|---|
| `mynode.identity` | 12x2 | `node_page_title` | skeleton while loading; disconnected error + Retry (`refetchAllSharedQueries`) |
| `mynode.activity_summary` | 12x2 | `node_live_activity_heading` | window totals, `node_loading`, `node_historical_load_error`, historical note |
| `mynode.bytes_chart` | 4x3 | `node_chart_bytes_received` | chart |
| `mynode.packets_chart` | 4x3 | `settings_radio_stat_packets_received` | chart |
| `mynode.packet_types_chart` | 4x3 | `node_chart_packets_by_type` | chart |
| `mynode.snr_chart` | 4x3 | `node_chart_snr_title` | chart |
| `mynode.rssi_chart` | 4x3 | `node_chart_rssi_title` | chart, noise overlay; `usesRadioFilter` |
| `mynode.noise_floor_chart` | 4x3 | `settings_radio_stat_noise_floor` | chart; `usesRadioFilter` |
| `mynode.airtime_chart` | 4x3 | `node_chart_airtime_title` | chart; `usesRadioFilter`; hidden when no samples |
| `mynode.rx_errors_chart` | 4x3 | `node_chart_rx_errors_title` | chart; `usesRadioFilter`; hidden unless `hasRxErrorData` |
| `mynode.battery_chart` | 4x3 | `settings_radio_stat_battery` | chart; `usesRadioFilter`; hidden when no samples |
| `mynode.stats` | 12x4 | `node_stats_heading` | session/DB tabs; hidden when today's show condition is false |
| `mynode.session_breakdowns` | 12x5 | `node_session_breakdown_heading` | hidden when session has no packets |
| `mynode.live_signal` | 12x6 | new | `LiveSignalCard` |
| `mynode.radar` | 12x6 | `node_radar_title` | share button + dialog as today |
| `mynode.neighbors_active` | 6x5 | `node_neighbors_most_active` | live: session neighbours; else DB |
| `mynode.neighbors_strongest` | 6x5 | `node_neighbors_strongest_signal` | same |
| `mynode.details` | 12x6 | `node_details_heading` | hidden without config |
| `mynode.cli_console` | 12x6 | new | `CompanionCliConsole` for the radio (props as today); hidden unless `health.radio_connected`; the only interactive card (Decision 1, option B) |
| `mynode.network_totals` | 12x5 | `node_network_totals_heading` | hidden without stats |
| `mynode.nodes_heard` | 12x2 | `node_nodes_heard_heading` | hidden without stats |
| `mynode.busiest_channels` | 12x3 | `node_busiest_channels_24h` | hidden when the 24 h list is empty |
| `mynode.path_hash_width` | 12x2 | `node_path_hash_width_24h_heading` | hidden when 24 h total is 0 |

- Chart cards: config `ChartConfig = { time_range: DashboardTimeRange | null }`, `defaultConfig: () => ({ time_range: null })`, `Settings: ChartTimeRangeSettings`. Effective range = `readTimeRangeOverride(card.config) ?? timeRange`. With an override, `ChartCard` shows `badge={rangeLabel(override, t)}`. `ChartTimeRangeSettings`: radio "Follow the dashboard" / "Own time range"; the second shows `TimeRangeSelector` with `DASHBOARD_RANGE_EXTRAS` and custom fields (custom applies on its Apply button). New keys `dashboards_mynode_range_follow`, `dashboards_mynode_range_own`.
- Hidden-check hooks reuse the same data hooks the card uses (no extra request: same keys).
- In edit mode a hidden card renders its empty state (`dashboards_card_no_data`) so it can be placed.

- [ ] **Step 1: Failing tests** `test/myNodeCards.test.tsx` (mock `../api`, `fetch`, `DirectRadar`; render each card's `Render` inside `DashboardContext.Provider`):
  - every `mynode.*` definition has a `titleKey` and `descriptionKey` present in `en.json`, `nl.json` and `de.json`;
  - bytes chart for `7d` with timeseries bins of 1000 bytes each shows the stat `40,000 B` (today's `node_value_bytes_compact`);
  - a bytes chart with override `{window: '24h'}` requests the 24 h timeseries and shows the `24h` badge; malformed override `{time_range: {window: 5}}` follows the dashboard range;
  - `mynode.rx_errors_chart` `useHidden` is true for samples without `rx_errors` and false with one;
  - identity card with a 503 config shows `settings_radio_not_connected` text and a Retry button;
  - `mynode.cli_console` `useHidden` is true when `health.radio_connected` is false;
  - neighbors card in `20m` lists a direct (0-hop) session observation by contact name; in `7d` lists `historical-stats` `neighbors_by_count`.
- [ ] **Step 2: Run** `npx vitest run src/test/myNodeCards.test.tsx` -> FAIL.
- [ ] **Step 3: Implement** the cards, registry entries and locale keys (EN, NL, DE).
- [ ] **Step 4: Run** -> PASS; `npx vitest run src/test/i18nParity.test.ts` -> PASS.
- [ ] **Step 5: Commit** `feat(dashboards): My Node cards`.

### Task 5: Built-in My Node dashboard

**Files:**
- Create: `components/dashboards/cards/mynode/defaultDoc.ts`
- Modify: `components/dashboards/DashboardView.tsx`
- Modify: `components/dashboards/DashboardsListView.tsx`
- Modify: `components/ConversationPane.tsx` (type `node` renders `DashboardView dashboardId="my-node"` with `contacts`, `onCoordinateClick`, `onOpen`, `onDeleted` -> `#dashboards`; the `dashboard` branch also passes `contacts` and `onCoordinateClick`)
- Delete: `components/MyNodeView.tsx` (everything moved in Tasks 1, 2, 4)
- Modify tests (they target the old component structure): `test/myNodeWindowRestore.test.tsx` (render `DashboardView dashboardId="my-node"` with `getDashboard` mocked to the built-in with `doc: null`, grid width stubbed as in `dashboardView.test.tsx`; assertions unchanged); `test/appStartupHash.test.tsx` (mock `../components/dashboards/DashboardView` instead of `../components/MyNodeView`)
- Create: `test/dashboardBuiltin.test.tsx`

**Interfaces:**
- Produces in `defaultDoc.ts`: `myNodeDefaultDoc(timeRange?: DashboardTimeRange): DashboardDoc` with the cards of Task 4 in table order, ids equal to the type without the `mynode.` prefix, positions: identity y0, activity_summary y2, the three chart rows at y4/y7/y10 (x 0/4/8), stats y13, session_breakdowns y17, live_signal y22, radar y28, neighbors y34 (x0 and x6), details y39, cli_console y45, network_totals y51, nodes_heard y56, busiest_channels y58, path_hash_width y61. Default time range `{window: '20m', start: null, end: null}`.
- `DashboardView` built-in behaviour (`dashboard.builtin === 'my_node'`):
  - `doc === null`: shows `myNodeDefaultDoc(shownRange)`; time range read from and written to `localStorage['rtfm-mynode-window']` via `storedToRange`/`rangeToStored` (default `20m`); nothing is PUT on a time-range change.
  - Edit is offered; `startEdit` uses the shown document (default when `doc === null`) with the fit-content heights; Done PUTs it (name unchanged).
  - Overflow menu: Duplicate, Export file, Copy code, Reset (no Rename, no Delete). Duplicate and export use the shown document, so a built-in with `doc === null` exports the default layout, not an empty one. Reset asks `t('dashboards_reset_confirm')`, calls `api.resetDashboard('my-node')`, sets the returned dashboard (doc null), `notifyDashboardsChanged()`.
  - When the doc is stored, the time range is the doc's, as for user dashboards.
- `DashboardsListView`: the built-in row first (name, "Built-in" tag `t('dashboards_builtin_tag')`), opening `#node` via `onOpen('my-node', ...)` mapped by `ConversationPane` to the `node` conversation; it has no delete or reorder handle (reorder keeps it in its current position, as today).

- [ ] **Step 1: Failing tests** `test/dashboardBuiltin.test.tsx`:
  - built-in with `doc: null` renders the identity, bytes chart and details cards; no Delete or Rename menu items; Reset present;
  - Edit -> Done calls `saveDashboard('my-node', 'My Node', doc)` with 23 cards whose ids match `myNodeDefaultDoc().cards`;
  - Reset -> confirm -> `resetDashboard('my-node')` called; Reset with confirm cancelled -> not called;
  - a time-range click on the null-doc built-in writes `rtfm-mynode-window` and calls no `saveDashboard`;
  - Duplicate on the null-doc built-in calls `createDashboard` with the default doc's cards;
  - `myNodeDefaultDoc()` passes `parseImport` (share format) and every card type is registered;
  - with airtime and rx errors empty and battery present, battery renders at the grid's first column of that row (`collapseHidden` applied);
  - `DashboardsListView` lists the built-in first and opening it calls `onOpen('my-node', 'My Node')`.
- [ ] **Step 2: Run** `npx vitest run src/test/dashboardBuiltin.test.tsx` -> FAIL.
- [ ] **Step 3: Implement**, adapt the two tests, delete `MyNodeView.tsx`.
- [ ] **Step 4: Run** `npx vitest run src/test/dashboardBuiltin.test.tsx src/test/myNodeWindowRestore.test.tsx src/test/appStartupHash.test.tsx src/test/dashboard src/test/myNode` -> PASS.
- [ ] **Step 5: Commit** `feat(dashboards): My Node becomes the built-in dashboard`.

### Task 6: Docs, checks, live check

**Files:**
- Modify: `README.md` (line 98 My Node bullet: "the built-in My Node dashboard: same sections as cards, edit and reset"; line 156 Dashboards bullet: card list now includes the My Node cards, per-chart time range, radio picker)
- Modify: `frontend/src/content/manual/en.md`, `nl.md`, `de.md` (`### My Node` and `### Dashboards` sections: edit, reset, per-chart range, radio picker; the command line is now a My Node card)
- Create: `changelog.d/2026-12-08-feat-dashboards-mynode-cards.md` (`## Update`, branch, areas Frontend and Docs)
- Write a hand-over note in the shared notes folder: new generic capabilities in `cardTypes.ts`, `DashboardContext`, `lib/dashboards/timeRange.ts`, `refetchAllSharedQueries`, `DashboardView` props, for phases 3 and 4.

- [ ] **Step 1:** Write docs, fragment and note.
- [ ] **Step 2: CI-equivalent checks** from `frontend/`: `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build` -> all clean. Record output.
- [ ] **Step 3: Live check (read-only)** on a scratch radio-less backend built from this branch (scratch backend recipe): open `#node` at 1280 px and 390 px, Edit, move a chart, Done, reload (layout kept), Reset (default back), duplicate, set a chart's own range, check the timeseries request count in the network panel. A radio-less backend cannot show radio data; anything needing a connected radio is reported NOT VERIFIED unless the user allows a read-only check on the live instance. Nothing may transmit.
- [ ] **Step 4: Commit** `docs(dashboards): My Node cards in README, manual and changelog`.
