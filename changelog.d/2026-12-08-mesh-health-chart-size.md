## Update 2026-12-08 (Mesh Health charts keep their size)

Branch `fix/mesh-health-chart-size`. No migration.

### Mesh Health
- **Charts no longer grow with the page width.** Since pages use the full
  desktop width, the charts on Packet types, Requests, Spam & bots and the
  advert RSSI/SNR scatter were stretched to fill it: about 760 px tall on a
  1920 px screen, with axis labels about five times their normal size. They
  now draw at their real width with a fixed height (200 px, the scatter
  240 px) and normal-size labels, on desktop, tablet and phone. The "+"
  panel still shows them larger. Zoom, pan, hover and Share work as before.
