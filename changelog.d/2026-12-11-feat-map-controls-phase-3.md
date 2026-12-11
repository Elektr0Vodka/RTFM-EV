## Update 2026-12-11 (Map controls phase 3: map links, one time window, Wardrive navigation, Auto base map, feat/map-controls-phase-3)

No migration. No new dependency.

### Node Map

- **Map links.** The page address now holds the view (centre, zoom, rotation,
  tilt), the base map, the time window and the hidden roles, so a reload or a
  bookmark opens the same map. **Tools > Copy map link** copies that address
  with the layers that are on. A link's values apply to that visit only and
  are not saved as your own settings until you change something. The keys sit
  in the query string beside `#map` and leave the address when the map closes.
  The link contains the map position.
- **One time window.** Filters > Since is now **Time window**, with a note on
  what it applies to (nodes, shared locations, beacons, trackers, relay signal
  and links). Links can still have their own window in their settings; while
  they do, a **Links: ...** chip shows it on the map and its x puts links back
  on the map's window. Guessed locations say in their row that they always use
  the last 24 hours.
- **Auto base map.** The default base map is now **Auto (follows the theme)**:
  Nova dark on a dark theme, OpenFreeMap Positron on a light one. A base map
  you picked before stays.
- **Small maps** (contact info, paths, traces, dashboard cards and the other
  embedded maps) have no Layers button any more and use the Node Map's base
  map; only the Node Map saves a choice.
- The stored legend position (`remoteterm-map-legend-pos`), unused since the
  docked legend, is removed from the browser when the map opens.

### Wardrive

- The coverage map uses the Node Map's navigation buttons (zoom, North up,
  3D view) at the top right, with Node positions under them, instead of its
  own rail.
