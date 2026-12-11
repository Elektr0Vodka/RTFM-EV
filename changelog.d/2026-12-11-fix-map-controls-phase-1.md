## Update 2026-12-11 (Map controls: phase 1 fixes)

Branch: `fix/map-controls-phase-1`. Frontend only, no migration.

### Map

- The packet playback bar fits a phone: when the map is too narrow for one
  row it wraps onto two, so Play/Pause and the look-back menu stay on screen at
  360 and 390 px.
- On a short map (a phone on its side) the control rail continues in a second
  column, so 3D view, 3D buildings, Fullscreen, Line of sight and Export GPX
  can be reached again. The desktop rail looks as before.
- A desktop map panel now closes with Escape, a click on the map or the new
  close button in its header. Panning the map, or a click in a node popup, the
  playback bar or the Line of sight panel, leaves it open. An Escape that closes
  a dialog above the map leaves the panel open.
- The Filters button shows how many filters are set, and its name and tooltip
  list them ("Filters, 2 active: Since: 24h, Node roles (3/4)").
- Search says when nothing matches, lists up to 8 matches when there are
  several, and also finds nodes a filter hides: "Hidden by a filter, show
  anyway" puts such a node on the map until another node is picked. A single
  match still flies straight to the node, and the panel then closes.
- The tilt button is always called "3D view" (on/off is its pressed state)
  instead of "2D"/"3D". The 3D buildings button is dimmed below zoom 12, where
  buildings are not drawn, and says to zoom in.
- The map attribution starts folded to its (i) button, and the playback bar
  keeps clear of it.
- A newly pinned legend opens beside the open panel instead of on top of it.
- At exactly 768 px the rail no longer moves aside for a sidebar drawer that
  is not there.
- The dashboard map card has no Layers button any more (it sat inside the
  card's image role, hidden from screen readers).

### Documentation

- User Guide (EN, NL, DE): the map controls section describes the buttons as
  they are (3D view, 3D buildings, Fullscreen, Line of sight and Export GPX are
  rail buttons, not part of Display), how a panel closes, the filter count and
  search.
