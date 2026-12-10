## Update 2026-12-10 (Backend: faster map links, unread counts and settings reads)

Branch `perf/backend-read-path`. No migration, no new dependency. From the
2026-12-09 audit (backend findings F1, F2, F4, F12).

### Map
- Traffic links for a narrow time window read through the time index instead of
  walking the whole link table. A window that covers at most half of the stored
  span uses `ix_link_edge_events_ts`; an unwindowed or wider window keeps the
  old plan. Same rows as before. On a snapshot of a 1 GB database: 24 h window
  2.7 s to 0.003 s, 7 d 0.35 s to 0.025 s. A 30 d window on that warm snapshot
  went from 0.7 s to 2.0 s; on a cold, disk-bound database the time index was
  the faster of the two at 30 d as well.

### Chat
- Unread counts read only the unread tail of each conversation instead of every
  message of a type. Same result as before (counts, mentions, oldest unread,
  last message times). On the same snapshot: 0.09 to 0.34 s down to about
  0.01 s per call.

### Backend
- App settings are kept in memory after the first read. A settings write drops
  the copy, so the next read sees the change. 200 reads: 0.44 s to 0.06 s, and
  background loops no longer wait for a database reader to read settings.
- Planner statistics: `PRAGMA optimize` runs 30 s after start and after each
  retention prune (row limit 400 per index). First run on the 1 GB snapshot
  took 3.1 s.

### Docs
- `app/AGENTS.md`: settings cache rule for new writers, statistics upkeep, the
  link window index rule.
