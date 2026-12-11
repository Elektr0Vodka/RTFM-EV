## Update 2026-12-11 (Map controls: phase 2, regrouped)

Branch: `feat/map-controls-phase-2`. Frontend only, no migration. Every map
setting keeps its stored key and value; the buttons are in new places.

### Map

- A search box is always at the top of the Node Map (on a phone: the
  magnifier at the top left). The filters that are set show under it as chips:
  the x on a chip resets that filter, **Reset all** resets them all, a click on
  the chip opens Filters.
- The left rail has four buttons instead of ten: **Layers** (basemap, labels
  and every overlay as one switch per row, with its help behind an (i) and its
  own settings behind an arrow), **Filters** (with the number of active
  filters), **Map settings** (node size and colours, packet arc width and trail
  fade-out, link line width, 3D buildings, screensaver) and **Tools** (Line of
  sight, Reach forecast, Export GPX, Fullscreen).
- **Analyzer nodes** moved from Filters to Layers; **Discover nodes** moved from
  the packet options to Filters (it still needs Visualize packets on).
- A navigation group on the right: zoom in and out, a compass that resets north
  and tilt, **3D view** and **Home** (the home point from Settings > Map and
  location, else all nodes).
- One 3D control: **3D view** tilts and rotates the map, and buildings are drawn
  while it is on when **3D buildings in 3D view** (Map settings) is on. A saved
  "3D buildings on, tilt off" now shows no buildings until 3D view is switched
  on.
- The legend sits at the bottom left as a **Legend** button with its card above
  it, and explains only what is on the map: besides nodes and packets also
  links, battery badges, relay rings, guessed locations, shared locations,
  beacons, trackers, analyzer nodes and antenna masts. It is no longer a
  draggable card; a saved legend position is not used.
- Panels are wider (320 px), move focus into themselves when they open, and are
  named for screen readers; the buttons that open them say whether they are
  open.
- Phone and touch tablet: a bar at the bottom of the map opens Layers, Filters
  and Map settings as a sheet over half the screen, so the map stays visible
  and usable above it; drag or press the handle for a taller sheet. Zoom
  buttons are left out there (pinch to zoom), and the legend is at the end of
  the Layers sheet.
- A mouse user on a 768 to 1024 px window now gets the desktop panels instead
  of the phone sheets.
- The Line of sight and Reach forecast panels open left of the navigation
  group.

### Shared controls

- New in `components/ui`: `MapControlButton` and `MapControlGroup`,
  `FloatingPanel`, `BottomSheet` (half and full height), `Slider`, `SettingRow`
  and `FilterChip`.

### Documentation

- User Guide (EN, NL, DE) map controls section, `docs/features/map.md` and
  `frontend/AGENTS.md` describe the new layout. The screenshots
  `docs/images/node-map.jpg` and `docs/images/phone-map.png` show the old
  controls and need to be taken again.
