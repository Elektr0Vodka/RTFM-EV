# Custom dashboards (user-built pages, Home Assistant style)

Date: 2026-12-08. Status: design, awaiting approval.

## Intent and why

Users want to build and edit their own pages, the way Home Assistant dashboards
work: pick cards from a catalog, place and size them on a grid, save, and come
back to the same page later. Today the My Node page (`frontend/src/components/MyNodeView.tsx`,
3,363 lines) is one fixed layout: Identity, Live Activity charts, Stats, Session
breakdowns, Live signal, Radar, Neighbors, Details. Nobody can reorder, hide or
add anything.

Layouts must also travel: a user can hand a dashboard to someone running their
own RTFM-EV install.

## Goals

- Any number of dashboards per install, created, renamed, reordered and deleted
  by the user.
- An edit mode: add a card from a catalog, drag, resize, configure, remove. Done
  saves.
- Three card families (full scope, option C):
  1. **My Node cards**: today's My Node sections as separate cards.
  2. **App cards**: cards from elsewhere in the app (Mesh Health, SNMP, a small
     map, a channel feed, Node watch).
  3. **Entity cards**: pick a node and a metric, show it as value, gauge, graph
     or status.
- Layouts are stored on the server.
- Export a layout as a `.json` file or a copyable text code; import on another
  install.
- The share format leaves room for a public gallery later.

## Non-goals

- Per-person dashboards. The app has no user accounts (one app-wide Basic auth,
  or Home Assistant Ingress in add-on mode). Dashboards belong to the install;
  everyone who opens it sees the same ones, like Mesh Deck. Per-person would need
  accounts first: a separate project.
- A layout gallery in this project. Only the format is designed for it.
- Cards that start data collection. Entity cards are read-only (see Decisions).
- Permissions on who may edit. There is no viewer role in the app today.

## Anti-goals (a failure even if it technically works)

- The existing My Node page loses information, behaviour or performance after it
  becomes a dashboard. Anyone who never presses Edit must see what they see today.
- An exported layout leaks secrets. Channel keys must never be in an export.
- A card transmits on RF. Dashboards are local-only, like Mesh Deck.
- Each card opens its own WebSocket or polls the same endpoint as its neighbour.
  Cards that need the same data share one source.

## Constraints

- React 19, Vite, Tailwind, existing card styling (`rounded-lg border border-border bg-card`).
- All user-visible strings through `t()` with EN, NL and DE keys (enforced by eslint
  and tests).
- Touch and keyboard must reach every edit action (the sidebar `DragList` sets the
  pattern: drag for pointers plus move buttons for touch and keyboard).
- Backend follows the existing router + repository + migration pattern. Next free
  migration number at the time of writing is `_188`; claim whatever is free when
  each PR is built.
- CI gates: `ruff check`, `ruff format --check`, pytest; frontend `lint`,
  `format:check`, `test:run`, `build` (see `docs/agents/ci-checks.md`).
- Changelog through a `changelog.d/` fragment per PR. README feature list and the
  manual (`frontend/src/content/manual/en.md`) updated in the PR that ships the
  user-facing part.

## Approaches considered

The backend shape had one obvious answer (a table + router like Mesh Deck). The
real choice was the grid library. All candidates are MIT and work with React 19.

| Option | Trade-off |
|---|---|
| **react-grid-layout 2.4** (picked) | Mature, stable, 2.4 released 2026-12-01. Drag, resize, responsive breakpoints, touch. Layout is a plain `{i, x, y, w, h}` list, which maps straight onto the share format. No keyboard drag: covered by edit-mode move/resize buttons. |
| SnapGrid 0.13 (`@snapgridjs/react`) | React-first on dnd-kit, keyboard drag, masonry packing. Pre-1.0 itself and on dnd-kit `@dnd-kit/react` 0.5 (also pre-1.0); with the always-latest dependency policy that means repeated breaking upgrades. About 39 kB brotli. |
| Build our own on CSS grid + native drag | No dependency, but resize, collision, touch and breakpoints are all ours to write and maintain. |
| Packery 3 (MIT since v3) | Vanilla JS/jQuery, no React binding, no item resize, needs Draggabilly. Ruled out. |
| gridstack 14 | Vanilla with a React wrapper; nothing over react-grid-layout here. Ruled out. |

User picked react-grid-layout.

## Decisions

Decided by the user:

- Scope C: framework, My Node cards, app cards, entity cards.
- Stored on the server.
- Sharable between installs: file and text code now, gallery later.
- react-grid-layout.
- The playback below was confirmed ("looks right").

Proposed by me and confirmed in that playback:

- **Navigation.** The current My Node page becomes the built-in "My Node"
  dashboard. It cannot be deleted; it can be edited and reset to the default
  layout. User dashboards are listed in the sidebar under it.
- **Time range.** One time-range selector per dashboard (today's
  `TimeRangeSelector`, same windows). Any chart card may override it with its own.
- **Phones.** Below the narrow breakpoint, cards stack in one column in grid
  order (sorted by `y`, then `x`). On phones, edit mode allows reorder and height
  only.
- **Entity cards are read-only.** If no data is collected for the chosen node and
  metric, the card says so and links to where collection is switched on (contact
  telemetry schedule, SNMP config, sensor push). No card ever starts polling.
- **Node references on import.** Cards about "own radio" are generic and work on
  any install. Cards about a specific node store its public key (plus the name as a
  hint). On import, an unknown key renders the card as "Node not known on this
  install" with a node picker.
- **Build order and PRs.** Four PRs, in order (see Phases).

My calls (not yet seen by the user; correct if wrong):

- **Channel references never carry the key.** A channel-feed card exports the
  channel name only. Hashtag channels re-derive on import; private channels must be
  re-picked. Same rule for any future card that touches a secret.
- **Unknown card types survive.** A layout imported from a newer install keeps
  cards whose type this install does not know, shown as "Card not supported by
  this version", and re-exports them unchanged. That keeps the format forward
  compatible for the gallery.
- **Concurrent edits: last save wins.** Two browsers editing the same dashboard is
  rare on a single-install app; the server keeps the last PUT. Other open tabs see
  the change on their next load.
- **Radio picker.** On installs with more than one radio, the dashboard header
  carries today's `RadioStatPicker` next to the time range, and own-radio cards
  follow it, the same as the time range. It stays hidden on single-radio installs,
  as today.
- **Duplicate.** The overflow menu has Duplicate (same as export + import on the
  same install), so users can start from the My Node layout without editing the
  built-in one.
- **Breakpoints stored:** the desktop layout (`lg`, 12 columns) is the saved
  source of truth. Tablet (`md`) and phone layouts are derived, not stored, so a
  shared layout has one layout to reason about.

## How it works

### Storage (backend)

New table `dashboards`:

| column | type | note |
|---|---|---|
| `id` | TEXT PK | uuid |
| `name` | TEXT | |
| `position` | INTEGER | sidebar order |
| `builtin` | TEXT NULL | `'my_node'` for the built-in one, NULL otherwise |
| `doc` | TEXT | JSON: the dashboard document below |
| `created_at`, `updated_at` | INTEGER | unix seconds |

Router `app/routers/dashboards.py` under `/api/dashboards`:

- `GET /` list (id, name, position, builtin, updated_at)
- `GET /{id}` one dashboard with its document
- `POST /` create (empty, or from an imported document)
- `PUT /{id}` replace name and document
- `PUT /order` reorder
- `DELETE /{id}` (refused for builtin)
- `POST /{id}/reset` builtin only: restore the default document

The server validates the document's envelope (format, version, grid fields,
sizes, card count limit) with Pydantic, and stores each card's `config` as an
opaque object so unknown card types pass through. Nothing in this router touches
the radio.

### Dashboard document (also the share format)

```json
{
  "format": "rtfm-ev-dashboard",
  "version": 1,
  "name": "Repeater watch",
  "time_range": { "window": "1h" },
  "cards": [
    {
      "id": "c1",
      "type": "mynode.battery_chart",
      "x": 0, "y": 0, "w": 4, "h": 3,
      "config": { "time_range": null }
    },
    {
      "id": "c2",
      "type": "entity.gauge",
      "x": 4, "y": 0, "w": 3, "h": 3,
      "config": {
        "node": { "public_key": "ab12...", "name_hint": "Repeater X" },
        "metric": { "source": "contact_telemetry", "key": "temperature", "channel": 1 },
        "min": -10, "max": 50
      }
    }
  ]
}
```

- `type` is namespaced (`mynode.*`, `app.*`, `entity.*`).
- Export = this JSON. Text code = the same JSON, compressed and base64url-encoded,
  prefixed so it is recognisable (exact prefix and compression left to the builder;
  no new dependency if the browser's `CompressionStream` is enough).
- `version` bumps only on breaking changes; the importer refuses a higher major
  version with a clear message.

### Frontend

- `components/dashboards/`:
  - `DashboardView`: header (name, time range, Edit, overflow menu with Export,
    Import, Rename, Delete or Reset), grid, edit toolbar.
  - `cardRegistry.ts`: one entry per card type: id, i18n title key, family, default
    and minimum size, config editor component, render component, which shared data
    sources it needs.
  - `CardFrame`: common chrome (title, edit handles, settings, remove, move and
    resize buttons for keyboard and touch).
  - Card catalog dialog grouped by family.
- **Shared data sources.** Cards declare what they need (own radio config and
  health, raw packet stream, live stats, historical bins for the current time
  range, contacts, latest telemetry). A dashboard-level provider loads each needed
  source once and cards read from it. The existing My Node state logic moves out of
  `MyNodeView.tsx` into this provider, keeping today's behaviour: WebSocket raw
  packets, the radio picker, historical loading, the window restore.
- Routing: a new conversation type `dashboard` with the id in the hash
  (`#dashboard/<id>`). `#node` keeps working and opens the built-in My Node
  dashboard, so existing links and the Atlas tab bar entry still work.
- Charts reuse what exists: `ChartCard`, `ZoomableBinChart`, `useChartSize`, the
  chart-expand "+" panel and share cards.

### Card catalog

**My Node (PR 2).** One card per current section and per chart: Identity, Stats,
Session breakdowns, Live signal, Radar, Neighbors, Details (or its sub-blocks:
connection, network totals, nodes heard, path hash width), and each Live Activity
chart (packets, bytes, packets by type, RSSI, SNR, noise floor, airtime, rx errors
where present, battery). The default "My Node" document reproduces today's page
order and widths.

**App cards (PR 3).** Mesh Health charts, SNMP latest values for a node, a small
map (centred on own node or a chosen node), a channel feed (reuses the Mesh Deck
column), Node watch status. The exact list is settled at the start of PR 3 by
checking which views already split into reusable pieces.

**Entity cards (PR 4).** Source × presentation:

- Sources (read-only, already stored): own radio (battery, noise floor, airtime,
  packet counts); contact telemetry history (CayenneLPP sensors,
  `/contacts/{key}/telemetry-history` and the repeater variant); SNMP history
  (`/contacts/{key}/snmp/history`); repeater stats; Node watch state; last heard,
  RSSI and SNR from contacts.
- Presentations: value (with unit and age), gauge (min/max/thresholds), graph
  (over the dashboard or card time range), status (ok/warn/stale from thresholds
  or last-heard age).
- If the source has no data for that node and metric: empty state + link to the
  setting that turns collection on.

## Phases (one PR each)

1. **Framework.** Migration + router + repository + tests; `DashboardView`, grid,
   edit mode, catalog shell, export/import, sidebar entries, routing. Ships with a
   small set of placeholder-free cards (Identity and one chart) so it is usable.
2. **My Node cards.** Split `MyNodeView` into cards and the shared provider; the
   built-in My Node dashboard replaces the old page. Existing My Node tests must
   pass against the new page.
3. **App cards.**
4. **Entity cards.**

Each phase is its own branch (`feat/dashboards-…`), its own changelog fragment,
and its own docs update.

## Left to the builder

- Exact grid metrics (row height, margins, breakpoints) as long as the default
  My Node dashboard matches today's page closely.
- Text-code encoding details.
- Card size limits and the per-dashboard card cap.
- Whether `PUT /order` is its own endpoint or part of a bulk update.
- Test layout and names.
