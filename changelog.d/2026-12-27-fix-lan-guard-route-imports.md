## Update 2026-12-27 (LAN observers: import rule, restarts in long graphs, mixed totals)

Branch: `fix/lan-guard-route-imports`. No migration.

### LAN observers

- Receive-only is checked more strictly: a test lists every import of the LAN side by other code, the API router included. The outbound guard also finds observer data inside a larger payload.
- A graph over a longer period keeps the gap of a restart or cleared statistics. Reports stored before the counters were recorded give no point, so they make no spike either.
- The page says when the totals of a packet filter mix a dry run with real drops: the repeater goes on with the same counters when a dry run begins or ends.
- `filter-history` has `reset`: when the counters last started over.
