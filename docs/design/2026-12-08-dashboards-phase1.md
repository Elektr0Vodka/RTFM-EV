# Custom dashboards, phase 1 (framework) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Users can create, edit, arrange, export and import their own dashboards, stored on the server, with a small starter card set.

**Architecture:** A `dashboards` table and `/api/dashboards` router store one JSON document per dashboard (cards with grid position and opaque config). The frontend renders the document with react-grid-layout, cards come from a registry split per card family so phases 2-4 each add cards in their own folder, and cards share fetched data through one deduplicating query hook.

**Tech Stack:** FastAPI + Pydantic + aiosqlite (backend); React 19, Tailwind, react-grid-layout 2.4.0, vitest (frontend).

**Spec:** `docs/design/2026-12-08-custom-dashboards-design.md`

## Parallel tracks

Two independent tracks, each its own session, worktree, branch and PR. The API
contract below is fixed, so neither waits for the other while building.

| Track | Branch | Tasks | Merge order |
|---|---|---|---|
| A backend | `feat/dashboards-api` | A1-A3 | first |
| B frontend | `feat/dashboards-ui` | B1-B6 | second; rebase on main after A merges, then live-verify |

Phases 2 (My Node cards), 3 (app cards), 4 (entity cards) start after both merge;
they touch only their own `cards/<family>/` folder plus locale files and docs, so
they can run as three parallel sessions, each writing its own plan from the spec.

## Global Constraints

- No RF transmission anywhere in this feature; local only.
- Migration number: `_188` at time of writing. If `_188` is taken on main when Track A starts, use the next free number and update `LATEST_SCHEMA_VERSION` in `tests/test_migrations/conftest.py` to match.
- Every user-visible string via `t()` with keys in `frontend/src/i18n/locales/{en,nl,de}.json`.
- react-grid-layout pinned to `2.4.0` exactly (latest at time of writing; per project policy use the newest release if a newer one exists when B1 runs).
- Share format id `rtfm-ev-dashboard`, format version `1`. Text code prefix `RTFMDASH1:`.
- Channel keys never appear in an export.
- Unknown card types are kept, rendered as a placeholder, and exported unchanged.
- Grid: 12 columns on desktop; only the desktop layout is stored.
- Built-in dashboard: id `my-node`, `builtin = "my_node"`, cannot be deleted, cannot be renamed (name in PUT ignored), `doc = NULL` means "use the frontend default layout". In phase 1 the built-in dashboard is not shown in the UI.
- Limits: 50 dashboards, 60 cards per dashboard, card `config` at most 8192 bytes as JSON, name 1-60 chars after trim.
- Changelog via `changelog.d/2026-12-08-<branch-slug>.md` (`## Update` heading, branch, changes by area). Never edit `CHANGELOG-DMC-EV.md` or `CHANGELOG.md`.
- No commits or pushes unless the user says so; the commit steps below run only once the user has authorised committing for the session.
- CI-equivalent checks before any push: backend `uv run ruff check app/ tests/`, `uv run ruff format --check app/ tests/`, `uv run pyright app/`, `PYTHONPATH=. uv run pytest tests/ -q`; frontend `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build` (see `docs/agents/ci-checks.md`).

## API contract (shared by both tracks)

```
GET    /api/dashboards              -> DashboardSummary[]   (ordered by position, id)
GET    /api/dashboards/{id}         -> Dashboard            404 unknown
POST   /api/dashboards              DashboardCreate -> Dashboard   409 when 50 exist
PUT    /api/dashboards/order        {ids: string[]} -> DashboardSummary[]   422 unless ids == set of all ids
PUT    /api/dashboards/{id}         DashboardUpdate -> Dashboard   404 unknown
DELETE /api/dashboards/{id}         -> {"deleted": true}   404 unknown, 409 builtin
POST   /api/dashboards/{id}/reset   -> Dashboard (doc null)   404 unknown, 409 not builtin

DashboardSummary = {id: str, name: str, position: int, builtin: "my_node" | null, updated_at: int}
Dashboard        = DashboardSummary + {doc: DashboardDoc | null}
DashboardCreate  = {name: str, doc?: DashboardDoc | null}      (null/absent -> empty doc)
DashboardUpdate  = {name: str, doc: DashboardDoc}
DashboardDoc     = {format: "rtfm-ev-dashboard", version: 1,
                    time_range: {window: str, start: int | null, end: int | null},
                    cards: DashboardCard[]}
DashboardCard    = {id: str, type: str, x: int, y: int, w: int, h: int, config: object}
```

Field rules: card `id` matches `^[A-Za-z0-9_-]{1,40}$`, unique within a doc;
`type` matches `^[a-z][a-z0-9_]*\.[a-z0-9_.]{1,60}$`; `0 <= x`, `x + w <= 12`,
`1 <= w <= 12`, `0 <= y <= 10000`, `1 <= h <= 40`; `time_range.window` 1-32 chars,
default `"1h"`. `version` greater than 1 is refused with the message
`"This dashboard was made by a newer version of RTFM-EV"`. Unknown extra fields
on the doc are ignored (not stored).

## Review Focus

- Import of a file from a newer install (higher `version`, unknown card types): refused cleanly for version, placeholders kept for card types. Tested in A2 and B2.
- Pasting a garbage or truncated text code: a clear error, nothing created. Tested in B2.
- Overlapping or out-of-bounds cards in an imported or stored doc (x + w > 12, duplicate ids): rejected by the server with 422, nothing stored. Tested in A2/A3.
- A phone user opening a desktop-built dashboard: cards stack in y-then-x order, nothing off-screen. Tested in B3.
- Deleting the dashboard that is currently open: the view navigates away instead of showing a broken page. Tested in B6.

---

## Track A: backend (`feat/dashboards-api`)

### Task A1: Migration `_188` creates `dashboards` and seeds the built-in row

**Files:**
- Create: `app/migrations/_188_create_dashboards.py`
- Create: `tests/test_migrations/test_migration_188.py`
- Modify: `tests/test_migrations/conftest.py:5` (`LATEST_SCHEMA_VERSION = 188`)

**Interfaces:**
- Produces: table `dashboards(id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, builtin TEXT, doc TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`; seeded row `('my-node', 'My Node', 0, 'my_node', NULL, <now>, <now>)` via `INSERT OR IGNORE`.

- [ ] **Step 1: Write the failing test** (pattern: `tests/test_migrations/test_migration_187.py`)

```python
class TestMigration188:
    async def test_creates_table_seeds_builtin_and_is_idempotent(self):
        # migrate twice on :memory:
        rows = await (await conn.execute("SELECT * FROM dashboards")).fetchall()
        assert len(rows) == 1
        assert rows[0]["id"] == "my-node"
        assert rows[0]["builtin"] == "my_node"
        assert rows[0]["doc"] is None
        assert rows[0]["position"] == 0

    async def test_run_migrations_reaches_latest(self):
        # set_version(conn, 187); run_migrations; get_version == LATEST_SCHEMA_VERSION
```

- [ ] **Step 2: Run, expect FAIL** `uv run pytest tests/test_migrations/test_migration_188.py -v` -> ImportError on `_188_create_dashboards`.
- [ ] **Step 3: Implement `async def migrate(conn: aiosqlite.Connection) -> None`** with `CREATE TABLE IF NOT EXISTS`, `INSERT OR IGNORE`, docstring describing the columns, and `await conn.commit()`.
- [ ] **Step 4: Run, expect PASS** (same command, plus `uv run pytest tests/test_migrations -q`).
- [ ] **Step 5: Commit** `feat(dashboards): migration 188 creates dashboards table`.

### Task A2: Pydantic models and validation

**Files:**
- Modify: `app/models.py` (append after the MeshDeck models, around line 1185)
- Create: `tests/test_dashboards.py` (class `TestValidation`)

**Interfaces:**
- Produces in `app.models`: constants `DASHBOARD_FORMAT = "rtfm-ev-dashboard"`, `DASHBOARD_FORMAT_VERSION = 1`, `DASHBOARD_GRID_COLUMNS = 12`, `DASHBOARD_MAX_CARDS = 60`, `DASHBOARD_MAX = 50`, `DASHBOARD_CONFIG_MAX_BYTES = 8192`, `DASHBOARD_NAME_MAX = 60`; models `DashboardCard`, `DashboardTimeRange`, `DashboardDoc`, `DashboardSummary`, `Dashboard`, `DashboardCreate`, `DashboardUpdate`, `DashboardOrder` with the fields in the API contract. `DashboardDoc.empty() -> DashboardDoc` classmethod returns `time_range.window="1h"`, `cards=[]`.

- [ ] **Step 1: Write failing tests**

```python
def _card(card_id="c1", **kw):
    return {"id": card_id, "type": "core.note", "x": 0, "y": 0, "w": 4, "h": 3, "config": {}, **kw}

def _doc(cards):
    return {"format": "rtfm-ev-dashboard", "version": 1, "time_range": {"window": "1h"}, "cards": cards}

class TestValidation:
    def test_valid_doc_round_trips_and_ignores_extra_fields(self):
        doc = DashboardDoc.model_validate({**_doc([_card()]), "name": "x", "future": 1})
        assert doc.cards[0].type == "core.note"
        assert "future" not in doc.model_dump()

    def test_unknown_card_type_is_accepted(self):
        DashboardDoc.model_validate(_doc([_card(type="entity.gauge_v9")]))

    @pytest.mark.parametrize("bad", [
        _card(x=9, w=4), _card(w=0), _card(w=13), _card(h=41), _card(y=-1),
        _card(card_id="a b"), _card(type="Core.note"), _card(type="nodot"),
        _card(config={"blob": "x" * 9000}),
    ])
    def test_rejects_bad_cards(self, bad):
        with pytest.raises(ValidationError):
            DashboardDoc.model_validate(_doc([bad]))

    def test_rejects_duplicate_ids_and_too_many_cards(self): ...  # 2x "c1"; DASHBOARD_MAX_CARDS + 1

    def test_newer_version_refused_with_message(self):
        with pytest.raises(ValidationError, match="newer version of RTFM-EV"):
            DashboardDoc.model_validate({**_doc([]), "version": 2})

    def test_wrong_format_refused(self): ...  # format "something-else"

    def test_name_trimmed_and_bounded(self):
        assert DashboardCreate.model_validate({"name": "  Shack  "}).name == "Shack"
        # "" and "   " and 61 chars raise
```

- [ ] **Step 2: Run, expect FAIL** `uv run pytest tests/test_dashboards.py -k TestValidation -v` -> ImportError.
- [ ] **Step 3: Implement the models.** `model_config = ConfigDict(extra="ignore")` on `DashboardDoc`; config size check is `len(json.dumps(config, separators=(",", ":")).encode()) <= DASHBOARD_CONFIG_MAX_BYTES`; version check is a `field_validator` raising `ValueError("This dashboard was made by a newer version of RTFM-EV")` for `> 1` and a plain error for `< 1`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(dashboards): document and request models`.

### Task A3: Repository, router, docs

**Files:**
- Create: `app/repository/dashboards.py`
- Create: `app/routers/dashboards.py`
- Modify: `app/main.py` (import beside `meshdeck` at ~line 99, `app.include_router(dashboards.router, prefix="/api")` beside line 494)
- Modify: `tests/conftest.py` (add `dashboards` to both repository lists, beside `meshdeck` at lines 148 and 198)
- Modify: `tests/test_dashboards.py` (classes `TestRepository`, `TestRouter`)
- Create: `changelog.d/2026-12-08-feat-dashboards-api.md`

**Interfaces:**
- Consumes: A1 table, A2 models.
- Produces `DashboardRepository` (all `@staticmethod async`):
  - `list() -> list[DashboardSummary]`
  - `get(dashboard_id: str) -> Dashboard | None` (stored doc that no longer validates reads as `None` doc, with a warning log, like `MeshDeckRepository.get`)
  - `count() -> int`
  - `create(name: str, doc: DashboardDoc) -> Dashboard` (uuid4 hex id, position = max + 1)
  - `update(dashboard_id: str, name: str, doc: DashboardDoc) -> Dashboard | None` (built-in keeps its stored name)
  - `delete(dashboard_id: str) -> bool` (never deletes built-in; router checks first)
  - `set_order(ids: list[str]) -> list[DashboardSummary]`
  - `reset(dashboard_id: str) -> Dashboard | None` (sets doc NULL)
- Router: exactly the API contract. Declare `PUT /order` before `PUT /{dashboard_id}`. Module docstring states "Local only: nothing is sent over RF."

- [ ] **Step 1: Write failing tests**

```python
class TestRepository:
    async def test_builtin_listed_first_with_null_doc(self, test_db): ...
    async def test_create_update_get_round_trip(self, test_db): ...
    async def test_update_builtin_keeps_name(self, test_db): ...
    async def test_invalid_stored_doc_reads_as_none(self, test_db): ...
    async def test_set_order_rewrites_positions(self, test_db): ...

class TestRouter:
    async def test_crud_flow(self, test_db, client):
        # POST {"name": "Shack"} -> 200, doc == empty doc; GET list has 2 entries;
        # PUT /{id} with one card -> 200; GET /{id} returns that card; DELETE -> {"deleted": True}; GET -> 404
    async def test_builtin_cannot_be_deleted_and_can_be_reset(self, test_db, client):
        # DELETE /api/dashboards/my-node -> 409; PUT a doc on my-node, POST reset -> doc is None
    async def test_reset_refused_for_user_dashboard(self, test_db, client): ...  # 409
    async def test_order_requires_exact_id_set(self, test_db, client):
        # missing id -> 422, unknown id -> 422, exact permutation -> 200 in that order
    async def test_create_refused_past_limit(self, test_db, client, monkeypatch):
        # monkeypatch app.routers.dashboards.DASHBOARD_MAX to 2 -> third POST 409
    async def test_put_invalid_doc_keeps_stored(self, test_db, client):
        # PUT with x+w > 12 -> 422; GET still returns the earlier doc
```

- [ ] **Step 2: Run, expect FAIL** `uv run pytest tests/test_dashboards.py -v`.
- [ ] **Step 3: Implement repository** (`db.readonly()` for reads, `db.tx()` for writes, docs stored with `json.dumps(doc.model_dump())`, timestamps `int(time.time())`).
- [ ] **Step 4: Implement router and wire `app/main.py`.** Router imports `DASHBOARD_MAX` into its own module namespace so the limit test can patch it.
- [ ] **Step 5: Run, expect PASS**, then the full suite: `PYTHONPATH=. uv run pytest tests/ -q` (on Windows about 14 known Windows-only failures exist; compare against main or run in the container).
- [ ] **Step 6: Write the changelog fragment** (`## Update`, branch `feat/dashboards-api`, area "Backend": dashboards table and API for user-built pages; local only).
- [ ] **Step 7: CI-equivalent checks** `uv run ruff check app/ tests/`, `uv run ruff format --check app/ tests/`, `uv run pyright app/`: all clean.
- [ ] **Step 8: Commit** `feat(dashboards): repository and /api/dashboards router`.

---

## Track B: frontend (`feat/dashboards-ui`)

All paths below are under `frontend/src/` unless they start with `frontend/`.

### Task B1: Dependency, types, API client

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json` (`npm install react-grid-layout@2.4.0`)
- Modify: `types.ts` (append dashboard types after the MeshDeck types, ~line 4530)
- Modify: `api.ts` (dashboard methods beside `getMeshDeck`, ~line 1070)
- Create: `test/dashboardsApi.test.ts`

**Interfaces:**
- Produces in `types.ts`: `DashboardTimeRange {window: string; start: number | null; end: number | null}`, `DashboardCard {id: string; type: string; x: number; y: number; w: number; h: number; config: Record<string, unknown>}`, `DashboardDoc {format: 'rtfm-ev-dashboard'; version: number; time_range: DashboardTimeRange; cards: DashboardCard[]}`, `DashboardSummary {id; name; position; builtin: 'my_node' | null; updated_at}`, `Dashboard extends DashboardSummary {doc: DashboardDoc | null}`.
- Produces in `api.ts`: `listDashboards()`, `getDashboard(id)`, `createDashboard(name, doc?)`, `saveDashboard(id, name, doc)`, `orderDashboards(ids)`, `deleteDashboard(id)`, `resetDashboard(id)`; each a `fetchJson` call matching the API contract, ids passed through `encodeURIComponent`.

- [ ] **Step 1: Failing test** mocks `fetch` and asserts method, URL and body for each of the seven calls (e.g. `saveDashboard('a b', 'X', doc)` -> `PUT /api/dashboards/a%20b` with body `{"name":"X","doc":...}`).
- [ ] **Step 2: Run** `npx vitest run src/test/dashboardsApi.test.ts` -> FAIL.
- [ ] **Step 3: Install the package, add types and methods.** Check its bundled types work with React 19 (`npm run build` type check); if the package ships its own `.d.ts`, add no `@types` package.
- [ ] **Step 4: Run test -> PASS; `npm run build` -> succeeds.**
- [ ] **Step 5: Commit** `feat(dashboards): react-grid-layout, types and API client`.

### Task B2: Share format (export, import, text code)

**Files:**
- Create: `lib/dashboards/shareFormat.ts`
- Create: `test/dashboardShareFormat.test.ts`

**Interfaces:**
- Consumes: `DashboardDoc`, `DashboardCard` (B1); `getCardDefinition(type)` from B3 for `exportConfig` (pass the lookup in as a parameter to keep this module pure).
- Produces:
  - `interface DashboardExport extends DashboardDoc { name: string }`
  - `buildExport(name: string, doc: DashboardDoc, exportConfig: (card: DashboardCard) => Record<string, unknown>): DashboardExport`
  - `parseImport(json: unknown): { ok: true; name: string; doc: DashboardDoc } | { ok: false; errorKey: string }` with error keys `dashboards_import_error_format`, `dashboards_import_error_newer`, `dashboards_import_error_invalid`
  - `encodeTextCode(exp: DashboardExport): Promise<string>`: `RTFMDASH1:` + base64url(deflate-raw(UTF-8 JSON)) via `CompressionStream('deflate-raw')`
  - `decodeTextCode(code: string): Promise<unknown>` (trims whitespace; throws on bad prefix or bad data)
  - `downloadExport(exp: DashboardExport): void` (file `dashboard-<slug>.json`, same Blob/anchor approach as `lib/wordlistLayout.ts:downloadWordlist`)
- Validation in `parseImport` mirrors the server rules in the API contract (format, version, card id/type patterns, bounds, unique ids) so the user sees errors before the request; unknown card types pass.

- [ ] **Step 1: Failing tests**
  - `buildExport` runs `exportConfig` on every card and sets `name`.
  - `parseImport` accepts a valid export and keeps an unknown card type unchanged.
  - `parseImport` returns `dashboards_import_error_newer` for `version: 2`, `..._format` for a wrong `format`, `..._invalid` for `x + w > 12` and for duplicate ids.
  - `encodeTextCode` then `decodeTextCode` round-trips; the code starts with `RTFMDASH1:`.
  - `decodeTextCode('RTFMDASH1:%%%')` and `decodeTextCode('hello')` reject.
- [ ] **Step 2: Run** `npx vitest run src/test/dashboardShareFormat.test.ts` -> FAIL.
- [ ] **Step 3: Implement.** If jsdom lacks `CompressionStream`, the test file imports it from `node:stream/web` onto `globalThis` in a `beforeAll`.
- [ ] **Step 4: Run -> PASS.**
- [ ] **Step 5: Commit** `feat(dashboards): share format and text codes`.

### Task B3: Card registry, layout helpers, shared queries, starter cards

**Files:**
- Create: `components/dashboards/cardTypes.ts` (interfaces below)
- Create: `components/dashboards/cardRegistry.ts`
- Create: `components/dashboards/cards/core/index.ts`, `cards/core/NoteCard.tsx`, `cards/core/OwnBatteryCard.tsx`
- Create: `components/dashboards/cards/mynode/index.ts`, `cards/app/index.ts`, `cards/entity/index.ts` (each `export const CARDS: CardDefinition[] = [];` with a one-line comment naming the phase that fills it)
- Create: `lib/dashboards/layout.ts`
- Create: `components/dashboards/data/sharedQuery.ts`
- Create: `test/dashboardLayout.test.ts`, `test/dashboardSharedQuery.test.tsx`, `test/dashboardCoreCards.test.tsx`

**Interfaces:**
- Produces in `cardTypes.ts`:

```ts
export type CardFamily = 'core' | 'mynode' | 'app' | 'entity';
export interface CardSize { w: number; h: number }
export interface CardRenderProps<C> { card: DashboardCard & { config: C }; timeRange: DashboardTimeRange; editing: boolean }
export interface CardSettingsProps<C> { config: C; onChange: (next: C) => void }
export interface CardDefinition<C = Record<string, unknown>> {
  type: string;            // namespaced: 'core.note'
  family: CardFamily;
  titleKey: string;        // i18n key
  descriptionKey: string;  // i18n key, shown in the catalog
  defaultSize: CardSize;
  minSize: CardSize;
  defaultConfig: () => C;
  Render: ComponentType<CardRenderProps<C>>;
  Settings?: ComponentType<CardSettingsProps<C>>;
  /** Remove secrets (channel keys) before export. Default: config unchanged. */
  exportConfig?: (config: C) => C;
}
```

- Produces in `cardRegistry.ts`: `ALL_CARDS: CardDefinition[]` (concatenation of the four family `CARDS` arrays), `getCardDefinition(type: string): CardDefinition | undefined`, `cardsByFamily(): Record<CardFamily, CardDefinition[]>`, `exportCardConfig(card: DashboardCard): Record<string, unknown>`.
- Produces in `lib/dashboards/layout.ts`:
  - `toGridLayout(cards: DashboardCard[], getDef): Layout` (react-grid-layout items with `i`, `x`, `y`, `w`, `h`, `minW`, `minH` from the definition; unknown types get `minW: 1, minH: 1`)
  - `applyGridLayout(cards: DashboardCard[], layout: Layout): DashboardCard[]` (copies x/y/w/h back by id, keeps order and config)
  - `stackOrder(cards: DashboardCard[]): DashboardCard[]` (sorted by `y`, then `x`, then id)
  - `moveCard(cards, id, dir: 'up' | 'down' | 'left' | 'right'): DashboardCard[]` and `resizeCard(cards, id, dw: number, dh: number, getDef): DashboardCard[]` (keyboard and touch path; clamp to grid bounds and min size)
  - `placeNewCard(cards, def): DashboardCard` (new id via `crypto.randomUUID().slice(0, 8)`, `x: 0`, `y` = bottom of the lowest card, default size)
- Produces in `sharedQuery.ts`: `useSharedQuery<T>(key: string | null, fetcher: (signal: AbortSignal) => Promise<T>, opts?: { refreshMs?: number }): { data: T | undefined; error: unknown; loading: boolean }`. Callers with the same `key` share one in-flight request, one cached value and one refresh timer; the timer stops when the last subscriber unmounts. `key === null` fetches nothing.
- Starter cards (the only phase-1 cards; they deliberately touch no `MyNodeView` code so phase 2 can split that file without conflicts):
  - `core.note`: config `{text: string}` (max 2000 chars); renders plain text with line breaks preserved, no HTML or markdown; Settings is a textarea. Default size 4x3, min 2x2.
  - `core.own_battery`: config `{}`; reads `api.getBatteryHistory()` through `useSharedQuery('own-battery', ..., {refreshMs: 60000})`; shows `latest_battery_mv` as volts with 2 decimals and the age from `latest_timestamp`; empty state `dashboards_card_no_data` when `latest_battery_mv` is null. Default size 3x2, min 2x2.

- [ ] **Step 1: Failing layout tests**: `stackOrder` sorts y then x; `applyGridLayout` keeps config; `moveCard` right at `x + w = 12` is a no-op; `resizeCard` clamps at `minSize` and at column 12; `placeNewCard` lands below the lowest card.
- [ ] **Step 2: Failing shared-query test**: two components with key `k` mount -> fetcher called once; both render the value; unmount both -> refresh timer cleared (fake timers, advance past `refreshMs`, fetcher count unchanged).
- [ ] **Step 3: Failing core-card tests**: note renders `"a\nb"` as two lines and renders `<b>x</b>` as literal text; battery card shows `4.02 V` for `latest_battery_mv: 4020` and the no-data text when null.
- [ ] **Step 4: Run** `npx vitest run src/test/dashboardLayout.test.ts src/test/dashboardSharedQuery.test.tsx src/test/dashboardCoreCards.test.tsx` -> FAIL.
- [ ] **Step 5: Implement**, adding i18n keys (EN/NL/DE) for card titles, descriptions, `dashboards_card_no_data`.
- [ ] **Step 6: Run -> PASS.**
- [ ] **Step 7: Commit** `feat(dashboards): card registry, layout helpers, shared queries, starter cards`.

### Task B4: `DashboardView` (view mode, edit mode, catalog, settings)

**Files:**
- Create: `components/dashboards/DashboardView.tsx`, `components/dashboards/CardFrame.tsx`, `components/dashboards/CardCatalogDialog.tsx`, `components/dashboards/CardSettingsDialog.tsx`, `components/dashboards/UnknownCard.tsx`
- Create: `test/dashboardView.test.tsx`

**Interfaces:**
- Consumes: B1 API, B3 registry/layout/cards.
- Produces: `DashboardView({ dashboardId, onDeleted }: { dashboardId: string; onDeleted: () => void })`.
- Behaviour:
  - Loads with `api.getDashboard`. Header: name, dashboard-level `TimeRangeSelector` (value `doc.time_range.window`; custom start/end into `start`/`end`), Edit button, overflow menu (Rename, Duplicate, Export file, Copy code, Delete).
  - View mode: `ResponsiveGridLayout` with `isDraggable={false}`, `isResizable={false}`; breakpoints `{lg: 1024, md: 640, sm: 0}`, cols `{lg: 12, md: 6, sm: 1}`. Only `lg` comes from the doc; for `md` and `sm` pass layouts built from `stackOrder` (sm: one column, full width, each card keeps its `h`; md: two cards per row of width 3, in stack order).
  - Edit mode (lg): drag by the `CardFrame` title bar handle, resize from the corner, `compactType="vertical"`. `CardFrame` in edit mode shows settings (if the definition has `Settings`), remove, and move/resize buttons (up/down/left/right, wider/narrower, taller/shorter) that call `moveCard` / `resizeCard`, each with an `aria-label`. In edit mode below `lg`, the left/right/wider/narrower buttons are hidden (reorder and height only).
  - Add card: catalog dialog grouped by family (families with no cards are hidden), each entry title + description; adding uses `placeNewCard`.
  - Done saves via `api.saveDashboard` (one PUT with the whole doc); Cancel discards local changes. Save error shows a toast and stays in edit mode.
  - Unknown card types render `UnknownCard` ("not supported by this version", i18n) and survive save and export untouched.
  - Delete asks for confirmation, calls `api.deleteDashboard`, then `onDeleted()`.
  - Duplicate: `createDashboard(name + ' (copy)', doc)` then navigate to it.
- Every string through `t()`; add EN/NL/DE keys.

- [ ] **Step 1: Failing tests** (mock `api`):
  - renders the cards of the loaded doc in view mode with no edit controls;
  - Edit -> add `core.note` from the catalog -> Done calls `saveDashboard` with a doc containing a `core.note` card;
  - the "move right" button changes the saved `x` by 1;
  - Cancel discards an added card (no save call);
  - an unknown card type renders the placeholder and is present unchanged in the saved doc;
  - Delete -> confirm -> `deleteDashboard` called and `onDeleted` called.
- [ ] **Step 2: Run** `npx vitest run src/test/dashboardView.test.tsx` -> FAIL.
- [ ] **Step 3: Implement.** Import `react-grid-layout/css/styles.css` and `react-resizable/css/styles.css` (or the paths the 2.4.0 package documents) once in `DashboardView.tsx`; theme the placeholder and handles with existing CSS variables.
- [ ] **Step 4: Run -> PASS.**
- [ ] **Step 5: Commit** `feat(dashboards): dashboard view with edit mode and card catalog`.

### Task B5: Import, the dashboards list page, routing, sidebar

**Files:**
- Create: `components/dashboards/DashboardsListView.tsx`, `components/dashboards/ImportDashboardDialog.tsx`
- Modify: `types.ts` (`ConversationType` union at ~line 1328: add `'dashboard'`)
- Modify: `utils/urlHash.ts` (parse `#dashboards` -> `{type: 'dashboard', name: 'dashboards'}`, `#dashboard/<id>` -> `{type: 'dashboard', name: <decoded id>}`; build the reverse, pattern of `#snmp/<key>` at lines 151-155 and 398-401)
- Modify: `hooks/useConversationRouter.ts` (case `'dashboard'` beside `'meshdeck'` at lines 70 and 275)
- Modify: `components/ConversationPane.tsx` (lazy-load `DashboardsListView` for id `dashboards`, else `DashboardView`; pattern at lines 64 and 740)
- Modify: `utils/sidebarLayout.ts` (`SidebarToolKey` add `'dashboards'`; insert into `ALL_TOOL_KEYS` directly after `'my-node'`)
- Modify: `components/Sidebar.tsx` (tool row `'dashboards'` beside `case 'meshdeck'` at ~line 1733, icon `LayoutDashboard` from lucide-react, label `t('nav_dashboards')`, opens `#dashboards`; under it, one indented row per non-built-in dashboard from `api.listDashboards()`, active when its id is open; label map entry beside line 2293)
- Create: `test/dashboardRouting.test.ts`, `test/dashboardsListView.test.tsx`

**Interfaces:**
- Consumes: B1-B4.
- `DashboardsListView`: lists non-built-in dashboards (name, last change), New (name prompt -> `createDashboard(name)` -> open it), Import (opens `ImportDashboardDialog`), reorder with the existing `DragList` component (`components/sidebar/DragList.tsx`) -> `orderDashboards` with the full id list including `my-node` at its current position.
- `ImportDashboardDialog`: two tabs, "File" (`.json` picker) and "Code" (textarea). Runs `decodeTextCode` when the text starts with `RTFMDASH1:`, else `JSON.parse`; then `parseImport`; shows the error key's text on failure; on success shows name and card count, Import -> `createDashboard(name, doc)` -> open it.
- Deleting the open dashboard (B4 `onDeleted`) navigates to `#dashboards`.
- Sidebar list refreshes after create, rename, delete and reorder (a small `dashboardsChanged` event on `window` or a shared hook; implementer's choice, one mechanism only).

- [ ] **Step 1: Failing routing tests**: `#dashboards` and `#dashboard/abc` parse; a conversation `{type: 'dashboard', id: 'abc'}` builds `#dashboard/abc`; an id with `/` is encoded.
- [ ] **Step 2: Failing list/import tests**: New creates and opens; importing a valid code creates with the decoded name; a bad code shows `dashboards_import_error_invalid` text and creates nothing; the built-in row is not listed.
- [ ] **Step 3: Run** `npx vitest run src/test/dashboardRouting.test.ts src/test/dashboardsListView.test.tsx` -> FAIL.
- [ ] **Step 4: Implement**, with i18n keys EN/NL/DE (`nav_dashboards` and the page strings).
- [ ] **Step 5: Run -> PASS; run the existing sidebar tests** `npx vitest run src/test/sidebar.test.tsx` -> PASS (update expected tool lists if they enumerate `ALL_TOOL_KEYS`).
- [ ] **Step 6: Commit** `feat(dashboards): list page, import, routing and sidebar`.

### Task B6: Docs, checks, live verification

**Files:**
- Modify: `README.md` (Features > Interface or Tools: one bullet "Dashboards (Tools > Dashboards)")
- Modify: `frontend/src/content/manual/en.md`, `nl.md`, `de.md` (a "Dashboards" section after MeshDeck: create, edit mode, keyboard/touch buttons, export file, copy code, import, local only)
- Create: `changelog.d/2026-12-08-feat-dashboards-ui.md`

- [ ] **Step 1: Write docs and the fragment.**
- [ ] **Step 2: CI-equivalent checks** from `frontend/`: `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build`. All clean.
- [ ] **Step 3: Live verification** (after Track A is on main and this branch is rebased): run the app against a scratch backend (radio-less Docker recipe), then in the browser: create a dashboard, add both starter cards, drag, resize with buttons, Done, reload (layout persists), export file, copy code, delete, import the code (layout restored), narrow the window to 390 px (cards stack in one column), open a deleted dashboard's URL (navigates to the list). Record what was observed. Nothing in this flow may transmit.
- [ ] **Step 4: Commit** `docs(dashboards): README, manual and changelog fragment`.
