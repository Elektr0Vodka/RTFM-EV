## Update 2026-12-10 (Backend: fewer event-loop stalls and table scans)

Branch `perf/backend-leftovers`. No migration, no new dependency.

### Map and analysis
- Advert links, traffic links, the partial-resolution preview and the location
  parsing behind the shared-locations map layer now do their number crunching
  in a worker thread. Radio events, WebSocket updates and other requests no
  longer wait up to a second or more while one of these runs. The answers are
  unchanged.

### Status pages
- Retention tab: row counts are kept for up to 60 s instead of scanning every
  table on each open. Running a prune shows its effect at once; other new or
  deleted rows show within a minute.
- Antenna register and analyzer map status: the node count is kept until the
  next sync instead of being counted on every call.
- Map tile cache stats come from running totals instead of walking the whole
  tile folder on every call. Clearing the cache recounts.

### Background jobs
- Learn from chat no longer writes its settings row every 30 s when nothing
  changed (also when switched off). The "last run" time in its dialog still
  moves on.
- The scheduled backup makes its first check 180 s after start instead of
  60 s, so it no longer runs in the same moment as Node watch every five
  minutes. The check interval is unchanged.

### Database
- The first planner-statistics run after an update (no statistics yet) no
  longer blocks message and packet storage for its whole duration (85 s on a
  1 GB database). Each index is analyzed in its own short step, and writes go
  in between. Later runs are unchanged.

### Docker
- The container no longer syncs dependencies at start. Before, every start
  downloaded ruff, pyright and pygments, and without network the container
  did not start at all. Compose files that override the command with
  `uv run uvicorn ...` are covered too.
