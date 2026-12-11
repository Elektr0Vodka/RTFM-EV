## Update 2026-12-11 (Reach forecast on the map)

Branch `feat/reach-forecast`. No migration, no backend change.

### Map
- **Reach forecast**, a new map tool next to Line of sight: a theoretical,
  terrain-only forecast of where a node at one site could be heard, drawn as
  three margin bands (good, fair, weak). Free-space loss plus one equivalent
  knife edge per path (ITU-R P.526, with its eq. 57 taper for terrain with
  several ridges) and earth curvature, against the LoRa
  sensitivity from spreading factor and bandwidth. Site from a map or node
  click, a node search, your radio or typed coordinates; heights, radio
  settings (prefilled, with the preset list), TX power, gains (0 dBi by
  default), cable losses and a radius of 5 to 50 km. Computed in the browser
  in Web Workers, preview first; power, gain, SF and bandwidth only recolour.
  Lists the known nodes inside with their margin, keeps named studies in the
  browser, and shares as an image (without base map and coordinates when Hide
  my position is on). It never transmits; without terrain data it refuses.

### Radio presets
- Added MeshCore's **Netherlands** (869.618 MHz, 62.5 kHz, SF7, CR5) and
  **Netherlands (Limburg)** (869.618 MHz, 62.5 kHz, SF8, CR8) presets to the
  built-in list.
