## Update 2026-12-11 (Map node overlay settings without a radio, fix/map-overlay-without-radio)

No migration. No new dependency.

### Map and location

- **External analyzer node overlay shows without a connected radio.** The block
  was part of the radio settings, so it vanished from Settings > Map and
  location while no radio config was available, although it only uses server
  settings. It now sits above Units and coordinates.
