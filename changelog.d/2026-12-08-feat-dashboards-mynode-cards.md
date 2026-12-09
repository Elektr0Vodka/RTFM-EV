## Update 2026-12-08 (Dashboards: My Node cards)

Branch `feat/dashboards-mynode-cards`. No migration, no backend change.

### Dashboards
- **My Node is the built-in dashboard.** `#node` and the sidebar My Node
  entry open it. Until you edit it, it shows the old My Node page in the
  same order. **Edit** moves, resizes, removes or adds cards; the **...**
  menu has **Reset to default** (no Rename or Delete). It is listed first on
  the Dashboards page. Its time range is still remembered in this browser.
- **23 My Node cards** in the catalog: node identity, activity summary, the
  nine Live Activity charts (bytes, packets, packet types, SNR, RSSI, noise
  floor, airtime, receive errors, battery), stats, session breakdowns, live
  signal, directly heard radar, most active and strongest neighbours, radio
  details, the radio command line, network totals, nodes heard, busiest
  channels and path hash width.
- **Per-chart time range**: a chart card follows the dashboard time range or
  its own (card settings); the card shows its own range next to the title.
  The 1y window is available on every dashboard.
- **Radio picker** in the dashboard header on installs with more than one
  radio, for the cards that read the own radio (battery, noise floor,
  airtime, receive errors, RSSI overlay).
- Cards with nothing to show (for example receive errors on a radio that
  does not count them) are left out outside edit mode and the cards next to
  them close the gap; My Node cards grow to fit their content. Tablets keep
  wide cards on a full row.
- **Refresh** button in the dashboard header reloads every card's data.
- Every data source loads once per time range and radio, however many cards
  use it.
- **Docs**: README and the user guide (English, Dutch, German).
- Local only: nothing is sent over the radio; the radio command line card
  runs commands on your own radio, as the My Node page did.
