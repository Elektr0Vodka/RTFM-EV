## Update 2026-12-11 (Reach forecast: how good is this forecast here)

Branch `feat/reach-forecast-phase-3`. No migration.

### Map
- **Reach forecast** has a new section, **How good is this forecast here**.
  When the site is on a known node (a contact or your radio) it compares the
  drawn forecast with what the app has measured: that node's direct links
  with a measured RSSI to located nodes inside the radius, and, with the
  Wardrive plugin on, Wardrive receptions heard straight from that node,
  averaged per forecast cell, both from the last 30 days. It reports how
  many were compared, the mean of forecast minus measured with its spread,
  and how many really heard links or places the forecast calls out of reach,
  and says plainly when there are fewer than 5. It is shown only, never applied to the forecast.
- The known nodes list shows a node's measured RSSI and SNR (or the SNR from
  a repeater's neighbour list) next to the forecast level.
- New option, off by default: **Use my radio's measured noise floor** puts
  the median noise floor of the last 24 hours in place of the thermal noise
  floor where it is higher.

### Backend
- New read-only endpoint `GET /api/reach/measured-links?node=<key>&days=30`:
  the measured direct links of one node from the link edge log and
  `link_signal`, only of the last `days` days (default 30, at most 365), each
  read on an index. It never transmits.
