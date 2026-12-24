## Update 2026-12-24 (MCEU themes: map controls)

Branch `feat/mceu-map-controls`. No migration. Only the Node Map under MCEU Light and MCEU Dark changes; every other theme and the small maps keep their controls.

### Node Map in the MCEU themes

- A row of chips along the top replaces the buttons on the left and, on a phone, the bar at the bottom. **Nodes**, **Links**, **Live packets** and **Relay signal** come first, then the other layers; **Positions** groups shared locations, beacons and trackers. A click switches a layer on or off, the arrow opens its card.
- One card under the row holds the options of that layer, its legend and the number of active filters with **Clear**. It closes with Escape, a second click on the arrow or a click on the map. On a phone it is as wide as the map and at most 60 % high.
- The **Nodes** card has everything from the Filters panel, plus telemetry labels, guessed locations and analyzer nodes.
- The gear at the end of the row holds the base map, labels, node and line settings, 3D buildings, screensaver and the full legend.
- Buttons at the bottom right: share (map link, GPX), compass while the map is turned, 3D view, home, fullscreen and zoom (no zoom buttons on a touch screen).
- Layers, filters and settings are the same stored choices as in the other themes.

### Code

- `MapControls` picks the arrangement with `useMapArrangement()` and passes the same content to `MapChipControls` (`MapChipRow`, `MapLayerCard`, `MapButtons`, `ui/map-chip.tsx`). `test/mapArrangementParity.test.tsx` fails when a layer, filter, setting or tool is in only one arrangement.
