## Update 2026-12-24 (new nodes per day)

Branch: `feat/new-nodes-chart`.

### Mesh Health

- **Trends > Historical** has a new **New nodes per day** chart after Activity: the nodes first heard per bar, over 24 hours (hourly bars), 7 days, 30 days or everything stored (days, then weeks or months), with a node type filter. A line below sums it up and names the busiest bar; click a bar to list its nodes with links to their pages. Days follow your browser's time zone.
- It counts stored contacts by their first heard time, so a deleted or pruned contact no longer counts. It loads on its own and reads the contacts table only.
- New endpoints `GET /api/statistics/new-nodes` and `GET /api/statistics/new-nodes/list`. No migration.
