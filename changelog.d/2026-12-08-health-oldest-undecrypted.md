## Update 2026-12-08 (fast health check)

Branch `fix/health-oldest-undecrypted`. No migration.

### Backend
- **The health check answers quickly again on a large database.** Finding
  the oldest undecrypted packet read every undecrypted row, which took 2 to
  29 s on a live database where 87% of 150k raw packets are undecrypted. It
  now walks the timestamp index and stops at the first match, in under
  10 ms with the same result. The health check feeds `/api/health`, the
  WebSocket health updates and the Performance page.
