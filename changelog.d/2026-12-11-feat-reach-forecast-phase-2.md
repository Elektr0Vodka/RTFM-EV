## Update 2026-12-11 (Reach forecast phase 2)

Branch `feat/reach-forecast-phase-2`. No migration, no backend change.

### Map
- **Reach forecast: Netherlands buildings and trees.** A new Terrain choice
  reads the AHN height model from PDOK at 2 to 5 m per cell (radius 1, 2 or
  5 km): buildings and trees block the signal, receivers and the site antenna
  stand on the bare ground, water falls back to the terrain tiles. Netherlands
  only; elsewhere the choice is off.
- **Rooftop pick** (Netherlands): the 3D BAG roof (or the AHN surface) at the
  site minus the AHN ground, plus a typed mast height, sets the antenna height;
  the panel shows the ground height used and its source.
- **Compare** up to three forecasts on the map, with a **Difference** view
  (where only one reaches) and a **Best of** view, with areas in km².
- **Export** the bands shown as **GeoJSON** or **KML**.
- **Copy link** (opens the tool with the same settings on this instance) and
  **Copy parameters** / **Paste parameters** between instances. Both contain
  the site position, as the panel says.
- Node popup **More** menu: **Reach forecast from here**.
