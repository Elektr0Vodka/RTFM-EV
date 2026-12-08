## Update 2026-12-08 (desktop full width, compact chart tooltips)

Branch `feat/desktop-full-width`. No migration.

### Layout
- **Pages use the full width on desktop.** Mesh Health, Spam Guard,
  Performance, Contact info, Mesh Discovery, the Fleet asset and template
  pages, the Knowledge base, the User Guide and Settings no longer sit in a
  centred column with empty dark margins. Phone and tablet layouts are
  unchanged.

### Mesh Health
- **Chart hover boxes are compact.** The hover box on Packet types,
  Requests, Spam & bots and the advert RSSI/SNR scatter grew with the page
  width (about 16 px text on a 1920 px screen, covering much of the chart).
  It now has small fixed-size text, like the chart legend, at every screen
  width. The charts themselves still scale with the width.
