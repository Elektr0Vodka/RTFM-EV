## Update 2026-12-12 (Faster measured links over long periods, faster name order in Mentions)

Branch `perf/minors-6-backend-indexes`. Migration `_191` (one index on
`link_edge_events` replaced). No new dependency. Times are from a desktop with an
invented database of 1,000,000 messages and 991,000 link records.

### Backend
- **Measured links (Reach forecast).** The index on the link log now also holds
  RSSI and SNR, so averaging a node's links no longer reads the table for every
  record. Own radio over 365 days: 2.2 s before, 0.5 s now; over 30 days: 59 ms
  before, 45 ms now. The signal graph of a single link uses the same index (one
  busy link over 365 days: about 0.3 s before, 0.07 s now).
- The new index replaces the old one, so a received packet costs the same number
  of writes as before, and the database grows by about 1% of the link log.
- **The first start after the update takes a little longer** while the index is
  rebuilt: about 8 s in this test, with up to 250 MB of extra memory during the
  rebuild. It will take longer on a Raspberry Pi (not measured).
- **Mentions sorted by conversation or sender** read the message table in order
  instead of jumping through it: 5 to 6 s before, 1.2 to 1.9 s now. The order and the
  results are the same.
- **Search sorted by conversation or sender** takes as long as a search for a rare
  word (about 1 to 2 s), because it has to read every message. It now counts as a
  heavy read, so it cannot hold the last free database connection. Bookmarks
  needed no change (under 0.15 s with 6,000 bookmarks).
