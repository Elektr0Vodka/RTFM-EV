## Update 2026-12-10 (Frontend code health: one API path, shared helpers, chart theme)

Branch `fix/frontend-code-health`. No migration. Nothing changes on screen.

### Frontend
- **One way to call the backend.** The Mesh Health panels, the dashboard
  cards, the Mesh summary share card and the file uploads in `api.ts` now go
  through `apiFetch` in `api.ts` instead of calling `fetch` themselves. Each
  keeps its own messages. A lost reverse-proxy session (401, or a 403 from
  the proxy) now leads to the sign-in page from these screens too, as it
  already did everywhere else. ESLint now refuses a raw `fetch(` outside the
  API clients and the few files that load external or static files.
- **Shared helpers.** File downloads, export file name stamps, CSV cells,
  byte-to-hex and the map distance each have one implementation in
  `utils/` (`download`, `timeStamp`, `csv`, `hex`, `geo`) instead of
  identical copies in several files.
- **Shared tile, chip and chart style.** The Mesh Health stat tile and the
  small loop and scope chips live in `components/ui/`; the chart tooltip,
  axis, grid and colours come from `components/charts/chartTheme.ts`.
  Every value is the one the screens used before.
- **Faster frontend tests.** The test suite runs in Vitest's `vmThreads` pool,
  which sets up the browser environment once per worker instead of once per
  test file. A full run went from about 16 minutes to under 3 on the same
  machine.
