## Update 2026-12-24 (Clocks tab in Mesh Health)

Branch: `feat/clock-report`.

### Mesh Health

- New **Clocks** tab (`#mesh-health/clocks`): how far each node's clock is from the server, from the newest advert of each node in the last 7 days. Counts, a histogram, your tracked repeaters, and the other nodes that are out of sync (sortable, with a repeaters-only filter). Rows open the contact page. Passive.
- **Sync clocks...** on that tab sets the clocks of tracked repeaters that are behind or have no reading. After a confirmation it logs in to each one over the mesh in turn, 5 seconds apart, and shows the result per repeater. Not tried against real repeaters.
- New endpoint `GET /api/packets/mesh-health/clocks`. No migration.
