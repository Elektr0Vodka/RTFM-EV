# Changelog - RTFM-EV (DMC-EV fork)

This changelog covers work done in the **RTFM-EV** fork
(`Elektr0Vodka/RTFM-EV`) since it diverged from upstream
`jkingsman/Remote-Terminal-for-MeshCore`.

- Fork base commit: `33b3b8d` (upstream `main`), 2026-07-26
- Commits since fork: 456 total (307 non-merge), as of `c0985781` (#242)
- Generated: 2026-09-10; updated 2026-09-26

Entries are grouped by area and reference the non-merge commit that introduced
the change. Upstream development is on hold; the fork is the active repository.

## Update 2026-12-13 (region gate reads the last 60 seconds)

Branch: `feat/host-repeater-duty-gate-60s`.

### Upgrade note

The host repeater's region gate now measures how much of the last 60 seconds the radio spent transmitting, like the DMC firmware. Before, it measured how much of an hourly airtime budget was used. If you had region gating on, it stays on, but your earlier threshold and hysteresis (70 and 10 by default) are not carried over: they are replaced by 5 and 2. Expect it to close regions much sooner than before. Check the values under **Settings > Host repeater > Regions and region gating**.

### Host repeater

- New settings `dc_gate_duty_threshold` (5) and `dc_gate_duty_hysteresis` (2). `dc_gate_threshold` and `dc_gate_hysteresis` are ignored wherever they still occur and leave the stored settings at the next save.
- The gate also works outside the EU 863-870 MHz band, where there was no budget to measure.
- In armed mode a forward no longer counts twice for the gate (once when decided, once in the radio's transmit counter), and a forward that was never sent no longer counts at all.
- The settings show what the threshold means in seconds and when regions open again, and warn when the hysteresis is so high that they never would.
- Statistics API: `region_gate.duty_percent` replaces `budget_used_percent` and `budget_max_ms`. On MQTT the field names are unchanged; `region_gate.duty` in the `filter` topic now is the transmit duty cycle, as in the observer firmware.

## Update 2026-12-13 (host repeater filter follows the DMC firmware of 12 December)

Branch: `feat/host-repeater-dmc-filter-1212`.

The host repeater's copy of the DMC packet filter is brought up to firmware `dmc-dev` `0ecf6d4c`. Every new setting is off until you set it.

### Host repeater

- Sender and text rules take the firmware's patterns: `a|b`, `[a-z]`, `{n}`, `{n,m}`, `.{n,m}`, a closing `$`, `\s` and `\` escapes. A pattern with broken syntax is refused when you save, with a translated message. Check rules you saved earlier that contain `[ { | \` or `$`: those characters now have a meaning.
- New: allow exceptions. A sender on the list is let past the sender and text rules, on one channel or on all of them, with a count per exception.
- New: minimum SNR. Floods heard below it are not forwarded.
- New: watch a private channel by its key, so the rules and the age limit can read it. The key is stored on the server and never returned. Names of private channels are not published over MQTT.
- The advert window remembers each node by its full public key instead of the first 4 bytes of the last 256 nodes, starts only when the advert is really forwarded, and starts over when you change its length.
- A path prefix longer than the hops in a packet now matches 2- and 3-byte hops on the bytes they hold. Before, it never matched.
- The rules read every watched channel that shares a hash byte, and the malformed scan also refuses Unicode non-characters, like the firmware.
- Removing a rule, exception, path prefix or blocked channel clears its own count; the totals keep it.
- The DMC filter statistics show the new reason and the exceptions that were used. The MQTT `filter` topic carries `totals.snr`, `totals.allow`, `snr` and `allow` like the observer firmware.

## Update 2026-12-13 (DMC console suggestions follow the firmware of 12 December)

Branch: `feat/dmc-cli-catalogue-1212`

### Console suggestions

- The repeater console suggestions now match DMC firmware `dmc-dev` `0ecf6d4c` and `dmc-observer-dev` `9805f288`. New: `clock mesh`, `bat.gate`, `radio2`, `fleet`, `filter allow`, `filter snr`, `filter channel add hash`, private `filter watch` channels, `radio.rxps`, `cpu.freq`, and on observer firmware `get crash`, `wifi.txpower`, `wifi.ipv6`, `mqtt.selfheal`, `mqtt.breaker.interval`, `mqtt.stacks` and the per-slot `neighbors` and `iata` settings.
- Updated: the duty gate (`dc.gate`) is now described as TX duty over the last 60 seconds with the new defaults, and `filter`, `mqtt.neighbors` and `ota branch` show their current syntax. Commands only the observer firmware still has say so.
- The companion command line also suggests the DMC companion commands: receive filter, SNMP, OTA, MAC addresses and `radio.rxps`.

### Companion receive filter

- Fixed: the reply parser now reads the DMC firmware's statistics lists, which put a space after each comma. The filter panel itself is still shown for meshcomod radios only.

## Update 2026-12-13 (no Reply button on your own messages)

Branch: `fix/no-reply-on-own-messages`

### Chat

- Your own messages no longer show the **Reply** button. React, Delete and the other actions stay.

## Update 2026-12-13 (Open Contact Manager button works from Settings)

Branch: `fix/open-contact-manager-button`

### Settings

- Fixed: the "Open Contact Manager" button under Settings, Contacts and channels did nothing when Settings had been opened with the Settings button. Closing Settings steps back in the browser history, and that step put the previous chat back over the Contact Manager page. The button now waits for that step, as the other links out of Settings do, and it asks about unsaved edits first.
- Fixed the same flaw in three other places that leave Settings: "open message" and "show on map" on the distress banner, and the buddy's jump to a mention. All four now use one helper (`frontend/src/utils/closeSettingsThen.ts`).

## Update 2026-12-12 (The app answers during a database migration)

Branch `feat/migration-progress-page`.

### Upgrades
- While a database migration runs at startup the browser now shows a page that says so, instead of a connection error: which step is running ("Step 2 of 3"), that it can take minutes and that you should not restart. It opens the app by itself when the update is done. The page follows the browser language (English, Dutch, German). This replaces the "does not answer at all" behaviour noted for migration 191.
- An app that was already open shows the same message under the top bar and in the chat window, and continues by itself.
- `GET /api/health` answers 200 with `"status": "migrating"`, the current and target schema version and the step. Other API routes and the WebSocket answer 503 with `Retry-After` and `"code": "database_migrating"`.
- With several radios, the workspace of a radio whose database is being updated shows the same page.
- A start without pending migrations, and the first start with a new database, are unchanged.
- A failed migration now stops the process with exit code 3. Before, it logged the failure and then kept hanging without answering, so Docker or systemd did not see it. With a restart policy the server starts again and repeats the migration and the error.

## Update 2026-12-12 (small UI leftovers)

Branch: `fix/small-ui-leftovers`

### Network scan
- A scan that stops on an unexpected failure no longer shows the raw Python error text. The status carries the code `scan_failed`, the screen shows a translated line (EN, NL, DE) that points to the server log, and the detail stays in the log only.

### Accessibility
- The "Canonical style reference" button in the theme preview reports `aria-expanded` and points to the section it opens with `aria-controls`.

### Home Assistant MQTT editor
- A failed load of the contacts, the radio identity or the tracked repeaters is now shown inline in the editor (translated), instead of only in the console. A failed settings load no longer shows "no repeaters are tracked" as if it were saved.

## Update 2026-12-12 (Network scan errors in your language, migration downtime notes)

Branch `fix/leftovers-scan-errors-migration`.

### Network scan
- The refusals of **Network scan** (a scan already running, an empty or invalid address, a public address, IPv6, a network that is too large, no check chosen) are now shown in English, Dutch or German. The server sends a stable `code` and `params` next to the English `detail`, which is unchanged; an unknown code or an older server still shows the English text.

### Upgrades
- Heads up for this release: migration 191 (faster link history, with RSSI and SNR) rebuilds an index on the link history table. On a 1 GB database on a desktop PC it took about 4 minutes 14 seconds. During a migration the app does not answer at all (the browser cannot connect), because the server opens its port only after the database is ready. Do not restart the container while it runs; follow it with `docker compose logs -f` (`Applying migration 191` until `Applied N migration(s)`). On a Raspberry Pi expect longer (not measured).
- `docs/backup-and-upgrade.md` has a new section, "An update with a database migration": what to expect, how to follow it in the log, and the migrations after 180 that scale with table size (191 on `link_edge_events`, 181 on `raw_packets`).

## Update 2026-12-12 (Leftovers: seen dots and tests)

Branch: `fix/leftovers-seen-dots-tests`

### Sidebar and chat list
- In a brand-new browser, contacts that loaded after the channels all got the green "new" dot (35 in the demo data). Channels and contacts now each take their own "already seen" baseline when their own list first arrives, in either order. A contact or channel that really appears afterwards still gets its dot. Browsers that already have a stored seen list keep it unchanged.

### Tests
- New tests for the MQTT Home Assistant and Community editors, the theme preview, the contact telemetry, annotations and activity sections, and the host repeater filter extras.

## Update 2026-12-12 (Reach forecast: a site under a tree is not indoors)

Branch `fix/leftovers-reach-roof-tree`. No migration.

### Reach forecast

- **Buildings source: a site under a tree no longer counts as indoors.** AHN
  does not tell a roof from a tree crown, so a site antenna below the surface
  always got the building entry loss (14 dB). The forecast now asks 3D BAG once
  which building stands at such a site. Below the roof of a building within one
  grid cell (2 to 5 m) nothing changes. Otherwise there is no building loss:
  the trees next to the site are no obstacle and each direction gets the ITU-R
  P.833-10 vegetation loss for the metres under them (about 1 dB for a single
  crown, at most 25 dB, at 869 MHz). At 10 m under a 19 m tree in a Utrecht park
  the share of a 2 km disc in reach goes from 44.9 % to 86.2 %. Sites in a
  building, on a street and in open ground give the same result as before.
- The panel says which case applied: indoors (building), under trees, or that
  the building check was not available (then the site counts as indoors, with a
  **Try again** button).
- An antenna above the roof of its building but below a tree that overhangs it
  counts as under trees, not as indoors.
- The answer is kept per site position while the page is open and shared with
  the rooftop pick, so changing heights or radio settings does not ask again.
  Sites in the open make no 3D BAG request.
- The docs and the share note now list the hosts that see the area you study
  (terrain tiles, PDOK, 3D BAG).

## Update 2026-12-12 (Tests for the large components that had none)

Branch `test/minors-6-component-tests`. Test files only: no production code, no migration.

### Frontend tests
- New test files for components over 300 lines that no test file rendered
  on its own: the Spam Guard overview tab, the Mesh Health Adverts panel,
  the Offenders tables, the historical Trends panel, the Performance page
  sections, the repeater Neighbors pane, the Mesh Deck column, the Antenna
  test panel (history, compare, delete), the channel registry edit modal,
  the fanout Scope selector, the My Node section and chart dashboard cards,
  and the Radio settings section.
- One known bug is recorded as an expected failure (`it.fails`): the My Node
  stored statistics request does not check the HTTP status, so an error
  response is read as statistics.

### Dashboards

- Fixed: when the stored statistics request failed, the My Node Stats card read the error as data and crashed on its DB tab. It now shows the error.

## Update 2026-12-12 (Sidebar and App split into smaller files)

Branch `refactor/minors-6-split-sidebar-app`. No migration, no backend change, no change in behaviour or layout.

### Frontend (code structure)
- **Sidebar**: `components/Sidebar.tsx` went from 2555 to about 570 lines and stays the memo boundary. Its state and derivations are now hooks in `components/sidebar/` (layout, contact groups, rail, section folds, lists, rows) and its markup is components there (chat sections, section heading, conversation row, tool rows, Chats entry, Customize panel, rail).
- **App**: `App.tsx` went from 1597 to about 700 lines. Handlers and state moved into small hooks in `hooks/`, in the same effect order; the prop bundles for the conversation pane, the info panes and the settings view are built by plain functions in the new `app/` folder.
- **Registry names**: the list of Channel Registry names used for #hashtag links is now read again when a mention adds a channel, instead of through a memo with a cache-busting dependency and a disabled lint rule. `npm run lint` shows no warnings.
- `resolveUnreadMarkerId` can still be imported from `App`.

## Update 2026-12-12 (Faster measured links over long periods, faster name order in Mentions)

Branch `perf/minors-6-backend-indexes`. Migration `_191` (one index on
`link_edge_events` replaced). No new dependency. Times are from a desktop with an
invented database of 1,000,000 messages and 991,000 link records.

### Backend
- **Measured links (Reach forecast).** The index on the link log now also holds
  RSSI and SNR, so averaging a node's links no longer reads the table for every
  record. Own radio over 365 days: 2.2 s before, 0.5 s now; over 30 days: 59 ms
  before, 45 ms now. The signal graph of a single link uses the same index (one
  busy link over 365 days: about 0.3 s before, 0.07 s now).
- The new index replaces the old one, so a received packet costs the same number
  of writes as before, and the database grows by about 1% of the link log.
- **The first start after the update takes a little longer** while the index is
  rebuilt: about 8 s in this test, with up to 250 MB of extra memory during the
  rebuild. It will take longer on a Raspberry Pi (not measured).
- **Mentions sorted by conversation or sender** read the message table in order
  instead of jumping through it: 5 to 6 s before, 1.2 to 1.9 s now. The order and the
  results are the same.
- **Search sorted by conversation or sender** takes as long as a search for a rare
  word (about 1 to 2 s), because it has to read every message. It now counts as a
  heavy read, so it cannot hold the last free database connection. Bookmarks
  needed no change (under 0.15 s with 6,000 bookmarks).

## Update 2026-12-12 (Frontend leftovers 6)

Branch: `fix/minors-6-frontend`

### Contact info
- A contact with a known position has **Reach forecast from here** under its location. It opens the Node Map in a new tab with the Reach forecast on that position (the existing `reach=` share link with default inputs).

### Wardrive
- The coverage map leaves out the zoom buttons on touch screens and phone widths, as the Node Map does. Pinch to zoom.

### USB and serial
- The errors of the USB cable (fleet device read and apply, onboarding) and of the Wardrive position sources (browser location, USB GPS) are now shown in the interface language (EN, NL, DE) instead of English only. Errors that the server writes (for example a LAN scan that fails on the server) are still the server's English text; they need server-side codes first.

### Settings
- Without a connected radio, Settings > Radio now still shows the Messaging (with regions), Advertising & discovery (advert interval) and OpenHop link blocks. They are disabled and say they need a connected radio. Before, the whole section was replaced by "Radio is not available." The blocks that read the radio itself (identity, parameters, firmware panels) stay out until a radio is connected.

## Update 2026-12-12 (Calmer collapsed sidebar)

Branch `feat/sidebar-rail-groups`. No migration.

### Frontend
- **The collapsed sidebar shows one icon per tool group** instead of one per
  tool: 7 icons instead of 25 with every feature on. An icon opens a menu beside
  it with the tools of that group, in your own order and without hidden tools.
  It works by mouse and keyboard (Enter, Space or right arrow opens, up and down
  move, Escape or left arrow closes).
- The group with the open page is marked, and so is the open tool in its menu. A
  dot on the Library icon shows that the Channel Finder is running. A group with
  one visible tool opens that tool directly.
- New setting **Collapsed sidebar** (Settings > Appearance and accessibility):
  **Groups** (default) or **Every tool**, saved per browser.
- The guided walkthrough points at the group icons while the sidebar is
  collapsed.
- **No chat avatars in the collapsed sidebar while the chat list column has the
  chats** (both column choices, from 1100 px wide). With "In the sidebar" and on
  narrower screens they stay.
- The **Chats** entry turns red for an unread direct message too, not only for a
  mention, like the other unread marks.
- The expanded sidebar and the phone menu are otherwise unchanged.
- **New browsers start with the chat list "Separate column, only with chats"**:
  the column shows with a chat open and tool pages get the full width. A browser
  that used RTFM-EV before keeps what it had.

### Docs
- User Guide (EN/NL/DE), `docs/features/interface-and-settings.md`,
  `docs/features/chat.md`, `frontend/AGENTS.md`.

## Update 2026-12-12 (order choice for the lists that only ran newest first)

Branch: `feat/list-sort-order`

### Lists

- Mentions, Bookmarks (the page and a chat's "Bookmarked only" view), Message Search, the Spam Guard Messages, held and activity lists, a contact's positions, TEAM beacons and tracker fixes, and the fleet asset log now have a **Newest first / Oldest first** switch, the same wording MeshDeck and the Packets pages use.
- The default is what each list always did (newest first). The choice is remembered per list in this browser (`rtfm-list-order-<list>` in localStorage).
- Oldest first is real, not a reversed newest page: the server sorts, so **Load more results** goes on from the oldest message, mention or bookmark.
- Mentions, Bookmarks and Message Search also have **Sort by**: Time, Conversation or Sender (Bookmarks: Bookmarked, Message time, Conversation, Sender). Name sorts run A to Z or Z to A, case-insensitive, and the choice is kept per list in this browser. The server does the sorting, so Load more works in every sort.
- The normal chat, MeshDeck's per-column order and the Packets order are unchanged.

### API

- `GET /api/messages/mentions`, `GET /api/bookmarks` and `GET /api/messages` take `order=newest|oldest` (default `newest`, anything else is a 422). Mentions and bookmarks page oldest first with `after` / `after_id`; message search keeps `offset`.
- The same three endpoints take `sort` (`time` default; `conversation`, `sender`; bookmarks also `message`). Name sorts accept `order=asc|desc`, page with `offset` and use a temporary sort over the matching rows, so they cost more than the time sorts on a very large history. The queries use the same indexes in both directions (no temporary sort).

### Docs

- The buddy tips and the notes under the lists say "newest first by default"; the User Guide (EN/NL/DE) and `docs/features/chat.md` describe the switch.

## Update 2026-12-12 (Reach forecast: an antenna inside a building)

Branch `fix/reach-buildings-dense-centres`. No migration, no backend change.

### Frontend
- **Reach forecast, Netherlands buildings source: an antenna lower than the
  roof at its own point now counts as indoors.** Before, the AHN surface of
  that building walled the antenna in: at 10 m inside the Utrecht Dom tower
  the forecast reached 2.3 % of a 2 km disc. Now that building is no
  obstacle and every point gets the ITU-R P.2109 median building entry loss
  instead (about 14 dB at 869 MHz): 29.8 % at 10 m, 58.6 % at 30 m (was
  3.2 %). The panel says so under the site. Sites on open ground, receivers
  and the terrain-tiles source are unchanged.
- The dense-town-centre warning is reworded to what the numbers show: a
  street site in the Utrecht centre gives 78 % at 10 m and 95 % at 30 m; the
  model only counts diffraction over roofs, so with the antenna below the
  rooftops it is on the low side. A multiple knife-edge method was tried on
  failing paths and gave more loss, not less.

### Docs
- User Guide (EN/NL/DE), `docs/features/map.md`, `frontend/AGENTS.md`.

## Update 2026-12-12 (Radio settings pill: coding rate alone is not other settings)

Branch: `fix/radio-pill-coding-rate`

### Chat list and contacts

- Fixed: a contact could show two radio settings pills with the same text (for example `SF7 869.618` twice) in the chat list and the sidebar. They were two stored settings sets that differ only in coding rate. A coding rate difference no longer counts as "other settings" for a pill, because a LoRa packet carries its own coding rate and radios that differ only in coding rate still hear each other. The same applies to the pill on messages and packets.
- Where several settings sets are listed (the contact's radio settings section), pills that would read alike now also show the bandwidth and, if needed, the coding rate.

## Update 2026-12-11 (Reach forecast: how good is this forecast here)

Branch `feat/reach-forecast-phase-3`. No migration.

### Map
- **Reach forecast** has a new section, **How good is this forecast here**.
  When the site is on a known node (a contact or your radio) it compares the
  drawn forecast with what the app has measured: that node's direct links
  with a measured RSSI to located nodes inside the radius, and, with the
  Wardrive plugin on, Wardrive receptions heard straight from that node,
  averaged per forecast cell, both from the last 30 days. It reports how
  many were compared, the mean of forecast minus measured with its spread,
  and how many really heard links or places the forecast calls out of reach,
  and says plainly when there are fewer than 5. It is shown only, never applied to the forecast.
- The known nodes list shows a node's measured RSSI and SNR (or the SNR from
  a repeater's neighbour list) next to the forecast level.
- New option, off by default: **Use my radio's measured noise floor** puts
  the median noise floor of the last 24 hours in place of the thermal noise
  floor where it is higher.

### Backend
- New read-only endpoint `GET /api/reach/measured-links?node=<key>&days=30`:
  the measured direct links of one node from the link edge log and
  `link_signal`, only of the last `days` days (default 30, at most 365), each
  read on an index. It never transmits.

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

## Update 2026-12-11 (Doc screenshots retaken, docs/retake-screenshots)

No migration. No new dependency.

### Documentation

- Retook the documentation screenshots that no longer matched the app (chat
  list column, grouped sidebar, current wording and message layout):
  chat-channel, chat-channel-mceu-dark, contact-manager, fleet, meshdeck,
  mesh-health-adverts, mesh-health-relay-reception, packets-history, settings
  and phone-chat. All show only the seeded demo data.
- Captions of the chat, MeshDeck and phone chat images now describe what the
  new images show.
- `scripts/demo/take_doc_screenshots.mjs` hides toasts before each capture, so
  the scratch backend's "Reconnection failed" notice no longer lands in a shot.

## Update 2026-12-11 (Map controls phase 4: one store for map settings, node popup actions, playback store, feat/map-controls-phase-4)

No migration of the database. No new dependency.

### Node Map

- **Map settings in one place.** Every per-browser map setting (filters,
  layers, styles, screensaver, base map, legend, folded rows, last position)
  is now kept in one browser entry, `remoteterm-map-prefs`, instead of 55
  separate keys in three formats. The first time the map opens, settings saved
  by an older version are taken over, so nothing is lost; the old entries are
  left in place.
- **Node popup actions.** Message (or Open room), Details and Message owner are
  buttons; Line of sight from here, Orbit, Flyover and Triangulate are under a
  **More** menu.
- **Smoother packet replay.** The replay clock no longer re-renders the whole
  map view several times a second; only the playback bar updates.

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

## Update 2026-12-11 (Chat list column only with chats)

Branch `feat/chat-list-only-on-chats`. No migration.

### Frontend
- **Third choice for "Chat list": "Separate column, only with chats".** The
  column shows while a channel, a contact chat or a contact's info page is
  open. Every other page (map, Mesh Health, Packets, Contacts, Settings and so
  on) gets the full width. The column's search, filter, scroll position and
  folded state are kept while it is hidden.
- In that mode the sidebar has a **Chats** entry, also in the collapsed rail,
  with the total unread count. It opens the chat that was open last, or the
  first one in the list.
- The setting is now a list of three options with a line of explanation each.
  "Separate column" stays the default and behaves as before, and so does "In
  the sidebar". Nothing changes below 1100 px or on phones.
- The guided walkthrough points its "Your conversations" stop at the Chats
  entry while the column is hidden.

### Docs
- User Guide (EN/NL/DE) "Chat list", `docs/features/chat.md`,
  `docs/features/interface-and-settings.md`, `frontend/AGENTS.md`.

## Update 2026-12-11 (Channel Finder performance settings)

Branch `feat/channel-finder-controls`. No migration.

### Channel Finder
- New **Performance** block (folded away by default, also in the finder
  window): **GPU** Auto or Off (CPU only), **GPU intensity** Light (0.25 s per
  GPU batch), Normal (1 s, the default) or Turbo (10 s), and the number of
  **CPU workers** (Auto = logical cores minus one, up to the cores the browser
  reports). **Reset to defaults** puts them back. Remembered in the browser
  (`meshcore-finder-performance`). With the defaults the finder runs exactly
  as before: the GPU through the cracker library, same options.
- The **Turbo mode** checkbox is now the Turbo intensity.
- Without WebGPU the finder no longer refuses to start: it searches on CPU
  workers (Web Workers in the browser), much slower. GPU Off does the same on
  purpose. Found names are checked by the cracker library itself, so the
  timestamp, UTF-8 and sender checks are unchanged.
- While searching, the progress line shows what it runs on (GPU, or CPU with
  the worker count) next to the keys per second. GPU and worker settings are
  locked during a search; the intensity applies from the next packet.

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

## Update 2026-12-11 (Map node overlay settings without a radio, fix/map-overlay-without-radio)

No migration. No new dependency.

### Map and location

- **External analyzer node overlay shows without a connected radio.** The block
  was part of the radio settings, so it vanished from Settings > Map and
  location while no radio config was available, although it only uses server
  settings. It now sits above Units and coordinates.

## Update 2026-12-11 (Map node import no longer shows an analyzer address, fix/external-map-default-source)

Migration `_190` (`app_settings.analyzer_url`). No new dependency.

### Map and location

- **The node import has no analyzer address by default.** Since 2026-10-19 the
  nodes already came from map.meshcore.io, but Settings still showed
  `https://meshcore-analyzer.eu/api/nodes` in a URL field next to it, because
  the same field also named the analyzer for route checks and packet lookups.
- **Node source** now reads **MeshCore map (default)** or **Analyzer (custom
  URL)**. The URL field only shows for the second one and is empty until you
  fill it in. The MeshCore map choice says how large the list is.
- **Reset to default** goes back to the MeshCore map.
- The status line says where the cached nodes came from. Nodes cached from an
  analyzer stay until you press **Sync now**.

### Data and storage

- **Analyzer for route checks and packet lookups** is now its own setting under
  External analyzers (default `https://meshcore-analyzer.eu`).

### Upgrading

- Never changed the URL: the node import URL is emptied, route checks and packet
  lookups keep asking meshcore-analyzer.eu.
- Set your own URL: it is kept, and its host is copied to the new analyzer
  setting. Nothing you reach changes.
- API: `external_map_sync_url` no longer picks the analyzer host; use
  `analyzer_url`. `GET /api/external-map/status` has a new `source_url`.

## Update 2026-12-11 (Colour rule: Reach forecast pin, codemod regex)

Branch `fix/colour-rule-after-reach`. No migration. Nothing changes on screen.

### Developers
- The Reach forecast site pin (`src/reach/useReachMapLayer.ts`) is listed in
  `frontend/colour-tokens.json` as a map marker drawn over the tiles. Reach
  forecast and the colour tokens merged at the same time, so the colour lint
  rule flagged its three classes on main.
- `scripts/colour_tokens.py`: the pattern that finds chart series arrays no
  longer has two adjacent optional whitespace runs (CodeQL `py/redos`). It
  matches the same arrays.

## Update 2026-12-11 (colour tokens)

Branch `feat/colour-tokens`. Frontend only, no migration.

### Look and feel

- Status text (warnings, "active", "saved", region notes) now uses one readable colour per status: the theme's own status colour on dark themes, and a darker shade on light themes, at least 4.5:1 on every theme. Before, several of these were light yellow or green on white (under 2:1 on the light themes).
- Category colours (the byte fields in the raw packet inspector, chart series on Contact info, Mesh Trends, Mesh Health, repeater telemetry, SNMP and My Node) keep their hue on every page and use a darker shade on light themes, so lines and borders stand out from white cards.
- The TransportFlood and TransportDirect badges in the packet list use a category text colour that is at least 4.5:1 on every theme (the purple badge was 2.5:1 on the light themes).
- Paper Grove: the keyboard focus outline is a little darker, 3.3:1 against the page (was 2.98:1).
- On dark themes a few colours moved to the theme's status colour or the 500 shade of their hue: status text from the lighter 300/400 shades, the inspector's selected-field borders and rings from the 600 shade, the hourly-activity lines on Contact info from blue-600 and orange-600.
- The live dot on the map's playback bar uses the theme's error colour and its text colour.
- Map paint and markers, share cards, Wardrive, the QR code, avatars and the packet-type colours keep their own colours.

### Developers

- New colour tokens in `src/index.css`: `text-success-text`, `text-warning-text`, `text-info-text`, `cat-<hue>` (18 category colours), `text-cat-<hue>-text` (category text), and `text-region-override`. Charts take category colours from `CAT` and the shared series lists in `components/charts/chartTheme.ts`.
- `scripts/colour_tokens.py` rewrites palette classes and palette hex strings to the tokens (`--check` lists what is left, `--dry-run`, `--stats`, `--contrast`). Mapping and exceptions: `frontend/colour-tokens.json`.
- ESLint rule `local/no-hard-coded-colour` fails on new palette classes and colour literals outside the exceptions.
- `themes.css`: Monochrome's rules that repeated its own token values on `.bg-card`, `.bg-popover`, `.bg-primary` and the bubbles are gone; the remaining utility-class selectors draw theme chrome (gradients, glass, bevels, radii).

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

## Update 2026-12-11 (Shared buttons for links, compact actions and chips)

Branch `feat/remaining-buttons`. No migration, no backend change.

### Frontend
- **Links, compact text buttons and small icon buttons use the shared
  button.** The button gets a link look (`variant="link" size="inline"`, the
  surrounding font size), a 24px compact size (`2xs`, 12px text) and a 20px
  icon size (`icon-xs`). 155 hand-made buttons moved onto them, so they share
  one hover, disabled and keyboard focus look. Most keep their size; some move
  by 2px to land on a shared size (for example the OpenHop pane buttons, 24
  and 26px before, now 24 and 28px). In the Windows 95 theme these buttons
  keep the shared size instead of growing with the theme's button padding,
  and the small icon buttons no longer get that padding.
- **Chip toggles look the same everywhere.** Time windows and filter chips on
  My Node (live signal), the companion filter history, link details,
  Performance, SNMP counters, the map panels (since, heard, hops, antenna band,
  screensaver mode, link age) and the shared time range picker are one
  `ToggleChip`: 22px, a border in both states, filled when on. Screen readers
  hear on or off on each (the time range picker did not say this before).
- **First and last page buttons** in the Mesh Health adverts and power outage
  tables now have a name for screen readers.
- **New hand-made buttons fail the lint.** A raw `<button>` is allowed only in
  the files listed in `frontend/shared-controls.json`, each with its reason
  (list rows, map and Wardrive controls, menu and tab items, and controls that
  would change size by more than 2px). `python scripts/shared_controls.py`
  does the conversions again after a merge; `--check` lists what is left.

## Update 2026-12-11 (Large frontend components split into smaller files)

Branch `refactor/split-large-components`. No migration, no backend change, no change in behaviour or layout.

### Frontend (code structure)
- **Fanout settings**: each integration editor (private MQTT, Home Assistant, community MQTT, observer poll, map upload, Apprise, webhook, SQS), the create dialog and the scope selector now live in `components/settings/fanout/`, with the type definitions, save normalisation and list summaries as plain modules. `SettingsFanoutSection.tsx` went from 4008 to 730 lines.
- **Map**: the stored map choices, the packet contact resolver and the filter and overlay panels moved into `map/` (`mapViewSettings.ts`, `resolvePacketContacts.ts`, `controls/mapExtraFabs.tsx`). `MapView.tsx` went from 3106 to 2310 lines.
- **Contact info**: telemetry, notes, activity, location, groups and nearest repeaters sections moved into `components/contactInfo/`. `ContactInfoBody.tsx` went from 2318 to 901 lines.
- **Radio settings**: radio details, the Advertising block and the External map block moved into `components/settings/radio/`.
- **Channel registry**: helpers, table rows, the edit modal and the add dialog moved into `components/channelRegistry/`.
- **Local settings**: the theme preview and the Web Push device list moved into `components/settings/local/`.
- **Message list**: the message content renderers (payloads, tokens, markup, replies, badges, `MessageCardBody`) moved into `components/messageList/`. The list component, its memo boundary and row cache are unchanged.
- Old import paths still work (re-exports). New characterisation tests were added before each move, plus unit tests for the moved helpers and tests for `ChannelImportExportModal` and `MeshRequestsPanel`.

## Update 2026-12-11 (Chat list column)

Branch `feat/chat-list-column`. No migration.

### Frontend
- **Chats in their own column on desktop.** From 1100 px wide the chats get a
  column between the sidebar and the conversation, and the sidebar keeps only
  the navigation (Add channel/contact, the Tools groups, Settings). Each row
  shows the contact's avatar or a colored channel tile, the name (nickname
  first), the time of the last message and that message on one line as
  "sender: text" ("You:" for your own), with unread counts, mute state and
  "new" dots. Favorites first, then newest message; sort by name instead.
  Filter pills All, Channels, Contacts, Favorites plus one per contact group,
  a search by name, nickname or key, Mark all as read, keyboard navigation
  (arrows, Home, End, Enter), and a fold button that collapses it to a strip
  of avatars with unread dots. The list is virtualised; a new message redraws
  only its own row. Previews update live from the WebSocket.
- **Setting "Chat list"** under Settings > Appearance and accessibility:
  "Separate column" (default) or "In the sidebar". Saved per browser.
  Narrower screens, tablets and phones keep the chats in the sidebar, rail
  and drawer as before. Works in the classic and the Atlas layout.
- The guided walkthrough points its "Your conversations" stop at the column.

### Backend
- **`GET /api/read-state/previews`**: the newest shown message of every
  conversation (text cut to 100 characters, sender, own or not, time). Same
  hide filters as the unread counts; never returns text for a channel without
  a stored key. One index seek per conversation: about 31 ms for 4,000
  conversations and 137,000 messages on a synthetic database (`/unreads` on
  the same data: about 212 ms, unchanged and still free of message text).

### Docs
- User Guide (EN/NL/DE) "Chat list", `docs/features/chat.md`,
  `docs/features/interface-and-settings.md`, `frontend/AGENTS.md`,
  `app/AGENTS.md`.

## Update 2026-12-11 (Frontend fixes: map stacking, unsaved settings, phone tables)

Branch: `fix/frontend-minors-5`. Frontend only, no migration.

### Map

- On a phone the map's control buttons no longer draw on top of the menu drawer or on top of dialogs.

### Settings

- Switching tabs in the OpenHop section asks before it drops unsaved edits.
- Browser Back/Forward and a typed address ask before leaving a settings section with unsaved edits.
- Going Back from Settings to a page other than the one you came from now shows that page.

### Phones and touch

- Fleet, SNMP and Mesh Health > Relay reception fit a phone screen: the key columns stay, the other details are listed under each row.
- Larger touch targets (44 px) on the Channel Registry toolbar and filters, Contact Manager controls and checkboxes, Fleet and SNMP buttons, packet filters and the Watches checkbox. Mouse layouts are unchanged.

### Fleet

- The name column is wider. The public key column only shows on screens 1536 px and wider (it is also on the asset's page).

### Contact Manager

- Shift-click a second checkbox to tick or clear everything in between.

### Languages

- Errors from Fleet over USB, device onboarding, radio config import, Home Assistant import and OpenHop config import/export start with a translated line; the original message follows.

## Update 2026-12-11 (Line of sight: Share in the map tool)

Branch `fix/los-share-map-panel`. No migration.

### Map
- Line of sight: the map tool's panel now has the **Share** button too. It
  makes the same picture of the result as the line of sight window that opens
  from a contact or a hop. A point clicked on the map has no name, so the
  picture shows it as A or B with its coordinates.

## Update 2026-12-11 (Shared tabs, checkboxes, buttons and focus)

Branch `feat/shared-controls-adoption`. No migration and no backend change.

### Look and feel
- **One checkbox look.** Every checkbox is now the themed box of the theme
  (border and tick in the theme colour). The ones that used the browser's own
  box are 1 px larger (13 to 14 px); nothing else moves. They still work with
  their labels, the keyboard and shift-click.
- **One keyboard focus ring.** Moving through the app with Tab now shows the
  same 2 px ring in the theme's ring colour on every control, also on the many
  buttons that had none or the browser's own. The CRT and Windows 95 themes
  keep their own focus style.
- **Tabs and switches.** Channel Import / Export and Import a dashboard use
  the same tabs as the other dialogs (they were underlined or bordered
  buttons). The OpenHop settings rows and its Plugins pane use the page tab
  strip; arrow keys move between tabs. The Mesh Health toggles (prefix width,
  power outage, loop kind, packet types, filter tables and trend) share one
  switch control; the arrow keys move along it.
- **Small buttons.** Dense toolbar buttons and the small icon buttons in the
  chat header, contact and repeater pages, Contact Manager, Power outage and
  the Wardrive map page use the shared button sizes: the same size, or 2 px
  larger where the icon was 14 px.

### Developers
- New in `components/ui/`: `SegmentedControl`, `Button` sizes `xs` and
  `icon-sm`, `Input` `fieldSize` (`default`, `sm`, `xs`); `Checkbox` is a
  native input underneath (`onChange` and `onCheckedChange` both work).
- ESLint fails on a raw `<input type="checkbox">` outside `components/ui/`;
  exceptions go in `frontend/shared-controls.json`.
- Global `:focus-visible` rule in `src/index.css`; the 129 per-element rings
  that repeated it are gone.
- Codemod `python scripts/shared_controls.py` (`--dry-run`, `--only`,
  `--check`, `--stats`, `--classify-buttons`). See `frontend/AGENTS.md`, Form
  controls.

## Update 2026-12-11 (Shared menus, popovers, tables, empty and loading states)

Branch `feat/menus-tables-empty-states`. No migration, no new dependency.

### Interface
- Menus (language, radio switcher, dashboard and MeshDeck menus) now work
  from the keyboard: arrow keys, Home and End move between items, Enter or
  Space on the button opens the menu on its first item, Escape closes it and
  puts focus back on the button, Tab leaves it. A menu that would stick out of
  a phone screen is moved back in.
- The emoji picker, the sound menu in the header and the MeshDeck column
  filter are popovers: Escape closes them and returns focus to their button.
  The sound panel's Play button is now a toggle button (it was announced as a
  menu item).
- Wide tables show a soft shadow at the edge that has more columns behind it.
- Loading lines and "nothing here" messages use one shared look.

### Developers
- New in `components/ui/`: `DropdownMenu`, `Popover`, `EmptyState`,
  `Loading` and the table set (`TableScroll`, `Table`, `TableHeader`,
  `TableBody`, `TableRow`, `TableHead`, `TableCell`, `SortableTableHead`), and
  the `useDismiss` hook for Escape and outside-press closing.
- A named z-index scale (`z-rail-tooltip`, `z-tap-tooltip`, `z-map-overlay`,
  `z-map-chrome`, `z-map-panel`, `z-map-popover`, `z-screensaver`) replaces
  the hand-typed values.
- ESLint fails on a raw `<table>`, a hand-built `role="menu"` or
  `role="dialog"` outside the listed exception files.

### Docs
- `frontend/AGENTS.md`: menus and popovers, empty and loading states,
  tables, the z-index scale and the new lint rules.

## Update 2026-12-11 (Fewer redraws and less boot work in the frontend)

Branch `perf/frontend-redraw-boot`. No migration, no backend change.

### Frontend
- **Live events redraw only what they change.** The sidebar, status bar,
  chat header and message list now skip a redraw when their own data did not
  change. A health update redraws the status bar only; a message in another
  chat redraws the sidebar only; a contact update no longer redraws the status
  bar. Four settings contexts no longer hand out a new value on every render.
  In a test that mounts the whole app, 10 health updates went from 10 redraws
  each of sidebar, chat header and message list (180 message rows) to none.
  In Chrome with 3,000 contacts, 10 health updates took about 530 ms of
  script time before and about 20 ms now; 10 messages in the open chat about
  920 ms before and about 590 ms now.
- **A new message draws one row.** The message list keeps each drawn row and
  reuses it while nothing it shows changed, so a message arriving in the open
  chat draws that row instead of every visible one (10 messages: 270 row
  redraws before, 10 now). Delivery marks, the unread divider, replies and
  contact names and nicknames still update.
- **Recent packets load after the first screen.** The packet history that
  fills the packet views, map and status bar sparkline is now requested once
  the contacts are in and the page is idle, so it no longer competes with what
  the first screen needs (on a test database: 42 KB and one request moved out
  of the startup burst).
- **Settings load per section.** Opening Settings loads the page shell and the
  section on screen instead of every section at once (Settings code on first
  open: 94 KB compressed before, 10 KB plus the section shown now). Settings
  search still finds every section.

## Update 2026-12-11 (walkthrough on a collapsed sidebar)

Branch: `fix/buddy-tour-rail-steps`. No migration.

### Desktop buddy

- With the sidebar collapsed to the icon rail, the "Add and search" and "Your conversations" steps of the walkthrough point at the expand button and say to expand the sidebar (EN, NL, DE). They pointed at nothing. After expanding, the step shows its usual text.

## Update 2026-12-11 (frontend minors, round 4)

Branch `fix/frontend-minors-4`. No migration.

### Navigation

- The classic header has a "Search anything" button (desktop widths) that opens the command palette.
- The Channel Finder row in the sidebar is marked as a panel toggle (pressed state and a panel icon).
- Customize sidebar says how to switch on Spam Guard and Wardrive while they are off.
- The sidebar scrolls the open page's row into view.

### Chat and desktop

- The analyzer button's tooltip is shorter, and an empty direct chat says how to start it.
- The message box is no longer focused automatically on touch screens, so tablets do not open the keyboard.
- The last hand-formatted dates follow the date and time setting.
- Mentions shows how many there are.

### Phone

- A message shows its actions when tapped; Reply stays visible.
- Tool pages have a "Switch chat" button.
- The app name is no longer cut off: the language button shows the flag only.
- A link to a Settings section opens that section.
- The Power outage table drops the Role and Island columns; time range chips are easier to hit.
- Integration status is written out, not only a colored dot.

### Language

- Error pop-ups have a translated title, with the server's own text underneath.
- Two texts named the old "Radio-App Management" section; they point at the current ones.
- English uses American spelling. One shared key each for Cancel and Save; 88 unused translation keys removed.
- Lint now fails on English attribute text and on raw error text as a toast title.

## Update 2026-12-11 (backend audit leftovers)

Branch `perf/backend-leftovers-2`. No migration.

### Performance

- `GET /api/messages/locations` filters candidate messages in SQL and builds
  them off the event loop. The response is unchanged. On a synthetic database
  with 60,000 messages: 1.8 s to 0.57 s, longest event-loop stall 1.36 s to
  49 ms. Not measured on a Raspberry Pi.
- Measured and left alone: GZip already runs in a worker thread for large
  responses, and JSON encoding is a small share of the largest endpoints.

### Logging

- Map upload dry run: INFO now has one summary line per upload; the signed
  payload moved to DEBUG (`MESHCORE_LOG_LEVEL=DEBUG`). The settings text says so.

### Code and docs

- `BatteryChemistry` is defined once, in `frontend/src/types.ts`.
- `docs/sources-of-truth.md` says that file paths belong to the repository named
  in their entry.

## Update 2026-12-10 (README and docs split)

Branch: `docs/readme-docs-rewrite`. No migration.

### Documentation

- `README.md` is now a short front page: what RTFM-EV is and who it is for,
  the feature areas in one table, a quick start, links and credits.
- Everything else moved into `docs/`, with an index at `docs/README.md`:
  install pages (source and systemd, Docker, Home Assistant add-on),
  configuration (every environment variable from `app/config.py`, with default
  and effect, including `MESHCORE_SKIP_POST_CONNECT_SYNC` and the add-on
  variables that were not documented), security with HTTPS and reverse proxies,
  backup, restore, data retention and upgrades, troubleshooting and FAQ,
  multiple radios, feature guides that follow the sidebar groups (chat,
  contacts and radio, map, monitor, packet tools, network and assets,
  protection, library, interface and settings, wardrive) and integration pages
  (MQTT and automation, Home Assistant MQTT discovery, SNMP agent, TAK,
  companion bridge, metrics and API).
- `README_ADVANCED.md` and `README_HA.md` are pointer pages now: every old
  heading is kept and links to its new place, so old links and anchors work.
- The data retention table lists all rows the app has (link traffic history,
  relay receptions, hourly relay history, device history and wardrive were
  missing).
- The documentation site also publishes the `docs/` pages and has a Docs entry
  in its menu.
- User Guide (EN, NL, DE): the Mesh Health list names the Packet types and
  Firmware updates tabs, the integrations list names Observer poll readings,
  and the sidebar customize text uses the group name Packet tools.

- New screenshots in `docs/images/` (desktop 1440 x 900 and phone 390 x 844)
  in the README and the feature pages, every one with alt text. They show only
  invented demo data. The old `app_screenshot.png` is removed.
- The docs use the labels of the current app (after the label capitalisation
  change) and describe the Contact Manager page.

### Tooling

- `scripts/demo/seed_demo_db.py` creates a new scratch database with invented
  demo data (40 nodes, channels with a conversation, packets through the app's
  own pipeline, telemetry, fleet assets); `scripts/demo/take_doc_screenshots.mjs`
  takes the documentation screenshots from a scratch instance with headless
  Chrome. How to run both: `docs/images/README.md`.

- `scripts/build/check_doc_links.py` checks every relative link, image and
  heading anchor in the READMEs, `docs/` and the User Guide;
  `tests/test_check_doc_links.py` runs it in CI.
- Log messages, the Docker compose example and the service installer point at
  the new pages instead of the old README sections. The Home Assistant link in
  Settings > Integrations opens the new Home Assistant page.

## Update 2026-12-10 (guided tours after the regroup)

Branch: `fix/buddy-tours-after-regroup`. No migration.

### Desktop buddy

- The walkthrough points at the Tools section when the My Node or User Guide row is not on screen (Tools starts folded). It pointed at nothing.
- The Settings stop points at the More tab in the Atlas phone layout.
- The Tools stop also works in a low window with all tool groups open.
- On a phone the add-on tours unfold Settings > Radio, so their stops there have something to point at.
- A stop on a page that is still loading (the command line on My Node) is scrolled back into view when the loading pushes it away.
- Walkthrough and Settings tip texts name what exists now: Packets instead of Mesh Trends and Packet Feed, and the "This browser", "Server" and "Radio" labels instead of Local Configuration (EN, NL, DE).

## Update 2026-12-10 (font-size tokens)

Branch `feat/font-size-tokens`. Frontend only, no migration.

### Look and feel

- Text sizes come from one small scale: `text-micro` (10px), `text-tiny` (11px), `text-xs` (12px), `text-compact` (13px) and Tailwind's `text-sm` and up. 939 hand-typed sizes in 187 files now use it. At the default font size the text is the same size as before.
- Text that was set in px (badges, chart captions, Mesh Health and Performance tiles, 211 places) now follows the font-size setting in Settings, like the rest of the page.
- Two one-off sizes moved to the nearest step: 10.4px to 10px and 11.2px to 11px. 16 places that used 12px through `text-[0.75rem]` now use `text-xs`, which also sets Tailwind's 16px line height.
- Chart text drawn in SVG units, Recharts ticks, map markers, the Wardrive page and a few glyphs in fixed-size boxes keep their own sizes.

### Developers

- `scripts/font_size_tokens.py` rewrites hand-typed sizes to the tokens (`--check` lists what is left, `--dry-run`, `--stats`). Mapping and exceptions: `frontend/font-size-tokens.json`.
- ESLint rule `local/no-arbitrary-font-size` fails on new `text-[..]` sizes and literal `fontSize` values outside the exceptions.
- `cn()` knows the new tokens, so a token next to a text colour keeps both.

## Update 2026-12-10 (Contact Manager page and local contact names)

Branch `feat/contacts-page`. Migration `_189` (`contacts.nickname`). No new dependency.

### Contact Manager
- New page **Contact Manager** in the Library group (`#contacts`; sidebar, rail
  and command palette): every contact in one table with name, type, public key
  (short, copy button), last heard, first heard, hops, on radio (with pinned or
  app only), favorite, blocked and groups. Search by name, local name or key;
  filter by type, state (favorite, blocked, on radio, pinned, app only) and
  group; sort on every column. Rows are windowed, so a few thousand contacts
  stay smooth. On a phone the rows become cards with a sort menu.
- Bulk actions on the selection: favorite and unfavorite, block and unblock,
  add to or remove from a contact group, radio residency (auto, pinned, app
  only) and delete (with the same scope choice as the existing bulk delete).
  Favorite, radio residency, block and delete ask first and say when the
  radio's contact list changes. Long runs show progress and a list of the
  contacts that failed. Nothing on the page transmits.
- Export the selection, or everything the filters show, as CSV or JSON:
  the table fields plus local name, notes, owner, owner key, positions and
  power source. Contacts hold only public keys; nothing secret is exported.
- **Add contact** and **Import link** buttons open the existing New message
  dialog on its contact tabs. A row opens Contact info.
- **Blocked and cleanup** holds the blocked keys and names with unblock, the
  bulk delete by date and the name lookup for unnamed contacts. These moved
  from Settings > Contacts and channels, which now links to the page.

### Local contact names
- Rename a contact from its row or from the Contact info header. The name is
  stored in the app (`contacts.nickname`), adverts never change it, and
  clearing it shows the advertised name again. The sidebar, chat, Contact
  info, Node Map, Message Search, the command palette and Web Push DM titles
  show it; the advertised name stays visible as "Advertises as ..." and stays
  searchable.
- A local name is never sent over the air: a click on a sender and a DM reply
  mention the advertised name, and fanout keeps the advertised name.

### Backend
- `POST /contacts/bulk-favorite` and `POST /contacts/bulk-radio-policy`:
  database only, plus loading new favorites onto the radio's contact list as
  the single toggle does.
- `POST /contacts/{key}/annotations` takes `nickname` (max 64, blank clears).

### Docs
- User Guide (EN/NL/DE) Contacts and nodes: Contact Manager and local names.
  README feature list, `frontend/AGENTS.md`, `app/AGENTS.md`.

## Update 2026-12-10 (frontend leftovers, third batch)

Branch: `fix/frontend-leftovers-3`. Frontend only, no migration.

### Settings

- Leaving a section now asks first for every form with its own Save button, not only the radio, map home point and integration forms: host repeater, the OpenHop connection, policy, rule, radio, MQTT, plugin and CAD forms, SNMP agent, team beacon, name filter, clock-ahead limit, channel sets, radio notes, analyzer site editing, line of sight tiles, tile cache limits and the wardrive calibration and region. Controls that save on change are unchanged.

### Chat

- A mention shows as `@Name` instead of `@[Name]`, in chat and on the Mentions page. What is stored and sent is the same.

### Wording

- Menu, sidebar and settings labels use sentence case in English and Dutch ("Save radio config", "Add channel/contact"). The two page names that differed from the rest are now "Network Scan" and "Knowledge Base". "Advertisement" reads "advert" and "Favourites" reads "Favorites".

### Phone layout

- The status bar no longer runs wider than the screen while the radio is disconnected (Reconnect is an icon there). That overflow also pushed the bottom of the Switch chat sheet off screen.
- Wardrive map: the toolbar takes two rows; the view, group and radio selects open from one button.
- SNMP and Fleet lists: node names are readable and rows are shorter.
- Host repeater: the per-type limits table fits without scrolling sideways.

### Development

- `appStartupHash.test.tsx` no longer loads three real pages, which made one of its tests take up to 12 seconds in a full run.
- The radio config and OpenHop config downloads use `utils/download`.

## Update 2026-12-10 (Sidebar tool groups can be moved)

Branch `feat/sidebar-group-order`. No migration, no new dependency, no backend change.

### Sidebar
- Customize sidebar: each tool group heading under Tool Order (Chat tools, Map,
  Monitor, Packet tools, Network and assets, Protection, Library) has a drag handle
  and up/down buttons that move the whole group. The first group cannot move
  up, the last cannot move down. Tools still move within their group.
- The chosen group order applies to the sidebar, the collapsed rail, the phone
  drawer and the command palette (Ctrl+K). It is saved with the tool order on
  the server, so it survives a reload and follows you to other browsers.
- Orders saved before this change show the groups in the default order, as
  before. "Reset to defaults" also resets the group order.

## Update 2026-12-10 (fewer, tabbed pages for monitoring and packets)

Branch: `feat/monitor-packet-pages`. No migration.

### Navigation

- Packet Feed, Packet History and Analyze Packet are one **Packets** page
  with three tabs: Live feed, History and Analyze. The open tab is in the
  address (`#packets`, `#packets/history`, `#packets/analyze`), so a tab can
  be bookmarked and survives a reload. The old links `#raw`,
  `#packet-history` and `#analyze` open their tab. Switching tabs keeps the
  live packets: the feed shows the same list when you come back. History and
  Analyze still load only when first opened.
- Mesh Trends is the **Trends** tab of Mesh Health. Every Mesh Health tab
  now has its own address (`#mesh-health/loops` and so on); plain
  `#mesh-health` opens the tab used last, as before, and `#mesh-trends` opens
  Trends.
- New **Watches** page in the Monitor group: the watched nodes with their
  state and recent alerts, the Web Push switch, **Edit rules** and
  **Stop watching** per node, and **Watch another node** by name or public
  key. Route watch stays a Mesh Health tab (its push alerts open Mesh
  Health); the page has a button to it, and the buddy's route alerts now open
  that tab. Settings > Notifications and sound keeps the Node watch push
  switch and links to the page.
- The sidebar group that holds Packets, Trace and Mesh Discovery is called
  **Packet tools**, so it no longer has the same name as the page. Trace and
  Mesh Discovery stay pages of their own: both send over the radio.
- A custom sidebar order keeps working: Packets takes the place of the first
  old packet tool, Mesh Health that of Mesh Trends. Hiding one of the old
  pages does not hide the page that holds it now.

### Docs

- User Guide (EN, NL, DE): Packets, Trends, Watches and the tab addresses.
  README feature list and `frontend/AGENTS.md` (tabbed pages in the page
  registry, how to merge a page into another as a tab).

## Update 2026-12-10 (settings grouped by task)

Branch: `feat/settings-by-task`. No migration, no backend change.

### Settings

- Sections are grouped by what you want to do: Radio, Connection, Host
  repeater, OpenHop, Messages and chat, Notifications and sound, Contacts and
  channels, Protection, Map and location, Appearance and accessibility,
  Integrations, Wardrive, Data and storage, About and links. "Local
  Configuration", "Radio-App Management", "MQTT & Automation", "Database" and
  "Handy Info" are gone; their content moved into these sections. Nothing that
  is saved, or when it is saved, changed.
- Moved: Connection and Radios from Radio to Connection; the external analyzer
  node overlay from Radio to Map and location; Sign-in Redirect to Connection;
  chat display, chat parsing and Replace as you Type to Messages and chat; the
  mention sound, distress alerts, node watch, new node notifications and Web
  Push to Notifications and sound; the Spam Guard switch and bot lists link,
  Hide by name pattern and Malformed: sender clock ahead to Protection; distance
  units and coordinate format to Map and location; TEAM beacon, TAK Stream,
  companion bridge and SNMP agent to Integrations; the Ollama settings to
  Messages and chat; Handy Info into About and links as "Links and external
  tools".
- Old links still work: `#settings/local`, `#settings/radio-app`,
  `#settings/fanout`, `#settings/database` and `#settings/handy-info` open the
  section that now holds that content.
- Every group shows where it is kept: This browser, Server or Radio. The
  "These settings apply only to this device/browser" note is gone; it was wrong
  for about a third of that section.
- A search field at the top finds settings by name or description in the
  language you use, across all sections.
- Changes that save themselves show Saving..., Saved or Save failed next to the
  search field.
- Leaving a section with unsaved edits (radio settings, the map home point, an
  integration being edited) asks first.

### Docs

- User Guide, README, README_ADVANCED, README_HA and `frontend/AGENTS.md` use
  the new section names.

## Update 2026-12-10 (Frontend code health: one API path, shared helpers, chart theme)

Branch `fix/frontend-code-health`. No migration. Nothing changes on screen.

### Frontend
- **One way to call the backend.** The Mesh Health panels, the dashboard
  cards, the Mesh summary share card and the file uploads in `api.ts` now go
  through `apiFetch` in `api.ts` instead of calling `fetch` themselves. Each
  keeps its own messages. A lost reverse-proxy session (401, or a 403 from
  the proxy) now leads to the sign-in page from these screens too, as it
  already did everywhere else. ESLint now refuses a raw `fetch(` outside the
  API clients and the few files that load external or static files.
- **Shared helpers.** File downloads, export file name stamps, CSV cells,
  byte-to-hex and the map distance each have one implementation in
  `utils/` (`download`, `timeStamp`, `csv`, `hex`, `geo`) instead of
  identical copies in several files.
- **Shared tile, chip and chart style.** The Mesh Health stat tile and the
  small loop and scope chips live in `components/ui/`; the chart tooltip,
  axis, grid and colours come from `components/charts/chartTheme.ts`.
  Every value is the one the screens used before.
- **Faster frontend tests.** The test suite runs in Vitest's `vmThreads` pool,
  which sets up the browser environment once per worker instead of once per
  test file. A full run went from about 16 minutes to under 3 on the same
  machine.

## Update 2026-12-10 (frontend minor fixes, second batch)

Branch `fix/frontend-minors-2`. Frontend only, no migration.

### Chat and wording

- The Mentions page draws `@[Name]` the same way chat does, for every name, not only your own.
- The login status on repeaters and room servers, new message notification titles and the "x ago" text in the Mesh Visualizer are translated (EN, NL, DE).
- Labels, headings and buttons inside pages use sentence case ("Last heard", "Add channel"). Page names keep their capitals. One term per concept: "advert", "favorite", "Sync now", and `...` for the ellipsis.
- More timestamps follow the date and time setting: antenna test runs, chat word learning, remote CLI commands, sensor push, Spam Guard and the Wardrive drivers list.
- The Public channel is labelled "Public" in its info pane instead of "Private key".

### New

- A list of keyboard shortcuts. Press `?`, or use **Keyboard shortcuts** at the top of the User Guide.
- The map shows "Loading map..." until its first full render.

### Phone

- Mesh Visualizer: the controls and legend start closed, so the graph is visible. A choice you saved earlier is kept.
- Channel Registry: the channel name column no longer shrinks to nothing; the table scrolls sideways inside its own box.
- Wardrive map tab: the introduction is hidden and the empty "On the road now" list takes one line, so the map starts higher.
- Larger axis labels on the My Node charts, and 10px instead of 8 to 9px on the labels around them and the advert heatmap.

### Small fixes

- Mesh Health no longer shows the refresh note on tabs that have no time range.
- The telemetry history tooltip in the map popup follows the theme.

## Update 2026-12-10 (tools grouped by task, one page registry)

Branch: `feat/nav-page-registry`. No migration.

### Navigation

- The sidebar's Tools are grouped by task: Chat tools (Message Search,
  Mentions, Bookmarks, MeshDeck), Map (Node Map, Mesh Visualizer, Wardrive),
  Monitor (My Node, Dashboards, Mesh Health, Mesh Trends, Performance,
  Soundscape), Packets (Packet Feed, Packet History, Analyze Packet, Trace,
  Mesh Discovery), Network and assets (Fleet, SNMP, Network scan), Protection
  (Spam Guard) and Library (Channel Registry, Channel Finder, Knowledge base,
  User Guide). Before, all 26 were one flat list.
- Each group heading folds its group, and the sidebar remembers which groups
  are folded. The narrow rail keeps every icon, with a thin rule between
  groups. A group with nothing in it (Protection while Spam Guard is off) is
  left out.
- Customize sidebar shows the tool order per group; a tool moves within its
  group. A custom tool order you saved before keeps its order inside each
  group.
- The command palette lists the same pages under the same group names as the
  sidebar, instead of one Tools list.
- The Atlas phone tab bar calls the map "Node Map", the name the sidebar,
  palette and page header already use (it said "Map").

### Developers

- `navigation/pageRegistry.ts` declares every full-page view once: hashes
  (with the old aliases), title, icon, group, feature switch and lazy view.
  The sidebar, command palette, URL hash parsing, router, Atlas tab bar and
  buddy page tips read from it, so a new page is one entry plus its render
  branch in `ConversationPane`. Every old address keeps working.

## Update 2026-12-10 (backend: WAL limit, cache sizes on small hosts, short reads first)

Branch: `perf/backend-minors`. No migration.

### Database

- The database's write-ahead log file is cut back to 64 MB after a checkpoint.
  Before, a log that grew while a long read was running kept its largest size
  on disk.
- SQLite page caches are sized from the host's memory (the container's memory
  limit when one is set). Hosts with 3 GB or more keep 64 MB per connection
  (256 MB in total). A 1 GB Raspberry Pi now uses 112 MB, a 2 GB one 160 MB.
  The first reader keeps a large cache and serves all sequential reads.
  `MESHCORE_SQLITE_CACHE_KB` sets one size for every connection. The sizes in
  use are logged at start.
- Long analytics reads (map links, channel stats, retention stats, mentions,
  located nodes and a few others) can use at most two of the three reader
  connections at once, so short reads such as settings and the packet path no
  longer wait behind them.

### API

- The first request for `/openapi.json` (the API docs) builds the schema in a
  worker thread instead of blocking every other request for a few seconds.
  The content is unchanged.

### Logging

- New `MESHCORE_ACCESS_LOG`: `quiet` leaves out the per-request lines of
  successful GET requests (mostly the browser's polling), `off` drops all
  access lines. The default `all` logs every request as before.

## Update 2026-12-10 (one page layout and one tab style)

Branch: `feat/page-shell-tabs`. No migration.

### Pages

- Every tool page opens with the same header: the page's sidebar icon, the
  title, an optional line of explanation and the page's buttons on the right.
  Before, some pages had an icon (in two sizes) and most had none, and a few
  pages drew their title differently (Soundscape, Visualizer).
- The page content has the same padding on every page, and the header stays in
  place while the content scrolls (Link detail scrolled the header away).
- Pages opened from another page (Fleet asset, templates and onboarding, SNMP
  node, link detail) have the same back arrow in the same place.
- Node map has the same header; the map itself still fills the rest.

### Tabs

- Mesh Health, Performance, Mesh Trends, Spam Guard, Wardrive and Trace use one
  tab style: a row of pills with the open tab filled. Before there were four
  (pills, underlines, highlighted buttons and the dialog tabs).
- The tabs work with the arrow keys and Home/End, and screen readers announce
  them as tabs. On a phone they are one row that scrolls sideways and keeps the
  open tab in view, as on Mesh Health.

## Update 2026-12-10 (shared form controls)

Branch `feat/form-primitives`. No migration.

### Interface

- Drop-down menus and multi-line text boxes now look the same across the app, with the same border, corner radius, keyboard focus ring, disabled look and invalid look as the text fields. They are still the browser's own controls, so phones keep their native picker.
- Checkboxes in Settings now use the same themed checkbox as the rest of Settings. The two bulk delete lists keep the browser's checkbox, because they support Shift-click range selection.
- The "remote CLI" and "sensor push" toggles are now real switches.

### Development

- New `Select`, `Textarea` and `Switch` components in `frontend/src/components/ui/`; `Checkbox` gained a small size.
- ESLint rejects a raw `<select>` or `<textarea>` outside `components/ui/`.

## Update 2026-12-10 (themed confirm box and standard dialog sizes)

Branch: `feat/confirm-dialog`. Frontend only, no migration.

### Confirm questions

- Every "are you sure" question now uses the app's own dialog instead of the browser's grey box, so it follows the theme and the app language.
- Destructive questions have a red button and start with Cancel selected. Escape or a click outside cancels.
- The OpenHop "delete rule" and "delete group" questions are now real sentences in English, Dutch and German.

### Dialogs

- Dialog widths come from one scale (small to full screen) instead of twenty different settings. Some dialogs are a little wider or narrower than before.
- The "pick a location" window is now a normal dialog: Escape closes it, keyboard focus stays inside it, and it no longer covers other dialogs.

## Update 2026-12-10 (small usability and accessibility fixes)

Branch: `fix/frontend-minors`. No migration.

### Tour offer

- The "New here?" offer is a bar at the bottom of the window instead of a card
  floating over the page, so it no longer covers buttons or values, and dialogs
  open above it.

### Copying

- Every copy button also works when the app is opened over plain http. The
  "copied" message shows only after the copy succeeded.

### Translations

- Messages, tooltips, loading texts and labels that were always English are now
  translated (Dutch and German), among them the radio, notification, trace and
  discovery messages and the Close button of dialogs.

### Links

- An unknown address after `#` now says "Page not found" before showing a chat.
- `#settings/handy-info` opens that settings section again after a reload.

### Accessibility

- Form fields and icon buttons that had no name for screen readers have one.
- Clickable table rows and sortable column headers work with Tab and Enter.
- With "reduce motion" set in the operating system, animations stop, the mention
  ticker stands still (scroll it by hand) and the map screensaver no longer
  starts by itself.

### Cleanup

- Removed unused API client functions and an unused packet filter module.

## Update 2026-12-10 (phone layout fixes)

Branch: `fix/phone-layout`. Frontend only, no migration.

### Chat header

- On phone widths the header keeps the notification bell and the favorite star;
  every other button is in a new "More actions" menu with a label per row, with
  Delete set apart at the bottom. The contact name is readable again (it was
  squeezed to nothing in direct messages).

### Mesh Health

- The tabs have their own row below the title. On a phone they are one strip
  that scrolls sideways and keeps the active tab in view, so the pinned header
  is about a third of its old height.
- On desktop the "auto-refresh 30s" label is no longer squeezed onto three lines.

### Node Map

- On phones and tablets the round map buttons are hidden while a control sheet
  is open, and the sheet has side padding, so no setting is covered or clipped.

### Touch screens

- The buttons in the top bar and the chat header have hit areas of 40 px. Icons
  keep their size and mouse layouts do not change.
- In the always-visible message actions on a phone, delete sits apart from the
  other icons.

### Wide tables

- On phone widths the SNMP, Fleet, Power Outage, Relay reception and Host
  repeater rule tables show a shadow on the side that has more columns.

### Settings

- The "Back to Chat" button is now called "Back": it returns to the page you
  came from, which is not always a chat.

## Update 2026-12-10 (Backend: fewer event-loop stalls and table scans)

Branch `perf/backend-leftovers`. No migration, no new dependency.

### Map and analysis
- Advert links, traffic links, the partial-resolution preview and the location
  parsing behind the shared-locations map layer now do their number crunching
  in a worker thread. Radio events, WebSocket updates and other requests no
  longer wait up to a second or more while one of these runs. The answers are
  unchanged.

### Status pages
- Retention tab: row counts are kept for up to 60 s instead of scanning every
  table on each open. Running a prune shows its effect at once; other new or
  deleted rows show within a minute.
- Antenna register and analyzer map status: the node count is kept until the
  next sync instead of being counted on every call.
- Map tile cache stats come from running totals instead of walking the whole
  tile folder on every call. Clearing the cache recounts.

### Background jobs
- Learn from chat no longer writes its settings row every 30 s when nothing
  changed (also when switched off). The "last run" time in its dialog still
  moves on.
- The scheduled backup makes its first check 180 s after start instead of
  60 s, so it no longer runs in the same moment as Node watch every five
  minutes. The check interval is unchanged.

### Database
- The first planner-statistics run after an update (no statistics yet) no
  longer blocks message and packet storage for its whole duration (85 s on a
  1 GB database). Each index is analyzed in its own short step, and writes go
  in between. Later runs are unchanged.

### Docker
- The container no longer syncs dependencies at start. Before, every start
  downloaded ruff, pyright and pygments, and without network the container
  did not start at all. Compose files that override the command with
  `uv run uvicorn ...` are covered too.

## Update 2026-12-10 (Less render and per-event work in the frontend)

Branch `perf/frontend-render-cost`. No migration, no backend change.

### Frontend
- **Unchanged health events no longer re-render the app.** The server sends
  `health` on many events, often with the same content. The app now keeps the
  current health object when nothing in it changed, so the tree below it does
  not re-render (in a test: 10 identical events caused 10 child renders before,
  0 now). A changed field (radio stats, a fanout status) still updates as before.
- **Sidebar contact list builds faster.** Duplicate contacts and channels are
  dropped with a set instead of a scan per item, and every name sort shares one
  collator. Same order as before. On a real list of 1,304 contacts the contact
  dedupe and sort went from about 11 ms to about 2 ms.
- **Message list looks contacts up by key and name.** Lookups go through an
  index built once per contact list instead of a linear search per row and per
  token. With 1,304 contacts and 200 direct messages one re-render compared
  about 335,000 contacts before, none now.
- **Live packet statistics cost the same at any session length.** Recording a
  packet no longer copies and scans up to 20,000 stored observations; the copy
  is made only when a stats view reads it. The top bar packet sparkline counts
  only what it draws instead of building the full statistics every 2 seconds.
  The numbers shown are unchanged. At the 20,000 cap a packet took about
  0.78 ms before and 0.02 ms now; a sparkline refresh about 7 ms before and
  about 1.3 ms now.
- **One unread-counts request at startup instead of three.** Opening the
  default conversation at startup and the contact and channel lists arriving
  no longer trigger extra `/api/read-state/unreads` requests. Leaving a
  conversation while a request is in flight still fetches a fresh answer, so a
  stale snapshot is never applied.
- **Polling pauses in a background tab.** Views that poll the server (Mesh
  Health panels, Spam Guard, host repeater stats, OpenHop system, SNMP pages,
  network scan, sensor push, map advert paths, My Node noise floor, dashboard
  card refresh, gateway radio list, buddy battery and SNMP checks) and the top
  bar sparkline stop while the page is hidden. When the page shows again they
  refresh once if a refresh was missed, then carry on at their normal pace.

## Update 2026-12-10 (usability quick wins)

Branch: `fix/ux-quick-wins`. No migration.

### Sidebar

- By default the chat sections come first and Tools sits below them, collapsed.
  A saved section order or collapse state is kept as it was.

### Page names

- Each page now has one name, the one in the sidebar: Node Map, Mesh
  Visualizer, Trace, Packet Feed and Spam Guard (also the heading in Settings).
- "Channel Registry" and "Favorite Room Servers" are translated.

### Command palette

- Lists every tool in the sidebar and every settings section. Tools of
  switched-off features stay hidden.
- Removed the second "(ACL login + load all)" entry per repeater, so nothing in
  the palette transmits. Log in and load from the repeater page.

### Settings

- A failed save now shows an error and the screen goes back to the stored value.
- Save and Reboot, Set Private Key and Reboot, Delete undecrypted packets and
  Purge archival packets ask for confirmation first.

## Update 2026-12-10 (Faster first load: smaller main bundle, precompressed files)

Branch `perf/frontend-bundle`. No migration, no new dependency.

### Performance
- The app's main script is about 60% smaller (4.97 MB to about 2.05 MB; about
  1.40 MB to about 0.47 MB on the wire with brotli). Phones and Pi-hosted
  instances start faster.
- Dutch and German translations are loaded only for users who choose them.
  A saved Dutch or German choice is fetched alongside the main script, and the
  app waits for it (up to 3 seconds) instead of showing English first. If the
  language cannot be loaded when switching, the app stays in the current
  language and says so.
- The map engine and the chart library now load with the first map, chart or
  contact/channel info panel that needs them, instead of with the app. The
  contact info pane, the location picker, the line of sight dialog and the
  channel pane's hop-width chart show a short loading state on first open.
- The build now writes brotli (`.br`) and gzip (`.gz`) copies of its scripts,
  styles and data files, and the server sends those to browsers that accept
  them. Before, the server gzipped the main script on every load, which took
  0.5 to 1 second of CPU on a desktop and more on a Pi. Builds without these
  copies (older prebuilt releases, other build setups) are served as before.
- A full `npm run build` takes a little longer because of the compression
  step (about 9 seconds on the test desktop; slower machines take longer).

## Update 2026-12-10 (Backend: faster map links, unread counts and settings reads)

Branch `perf/backend-read-path`. No migration, no new dependency. From the
2026-12-09 audit (backend findings F1, F2, F4, F12).

### Map
- Traffic links for a narrow time window read through the time index instead of
  walking the whole link table. A window that covers at most half of the stored
  span uses `ix_link_edge_events_ts`; an unwindowed or wider window keeps the
  old plan. Same rows as before. On a snapshot of a 1 GB database: 24 h window
  2.7 s to 0.003 s, 7 d 0.35 s to 0.025 s. A 30 d window on that warm snapshot
  went from 0.7 s to 2.0 s; on a cold, disk-bound database the time index was
  the faster of the two at 30 d as well.

### Chat
- Unread counts read only the unread tail of each conversation instead of every
  message of a type. Same result as before (counts, mentions, oldest unread,
  last message times). On the same snapshot: 0.09 to 0.34 s down to about
  0.01 s per call.

### Backend
- App settings are kept in memory after the first read. A settings write drops
  the copy, so the next read sees the change. 200 reads: 0.44 s to 0.06 s, and
  background loops no longer wait for a database reader to read settings.
- Planner statistics: `PRAGMA optimize` runs 30 s after start and after each
  retention prune (row limit 400 per index). First run on the 1 GB snapshot
  took 3.1 s.

### Docs
- `app/AGENTS.md`: settings cache rule for new writers, statistics upkeep, the
  link window index rule.

## Update 2026-12-09 (Dashboards: cards fill their grid cells in view mode)

Branch `fix/dashboard-card-gaps`. No migration, no new dependency.

### Dashboards
- Cards that draw their own box (all My Node cards) now fill their whole grid
  cell in view mode, as they do in edit mode. Before, the box stopped at the
  card's content and left a gap of up to one grid row below it, so cards did
  not line up with their neighbours. Card sizes and positions are unchanged;
  only the box is drawn at the cell's full height.

## Update 2026-12-09 (Spam Guard: control over Known people)

Branch `feat/known-people-control`. No migration, no new dependency.

### Spam Guard
- New setting **Learn Known people by itself** (Exceptions tab, next to "known
  after"; tunable `learn_known`, default on). Off: Spam Guard adds no new names
  to Known people and counts no messages, including no seeding from stored chat
  on a start or reset. Names already listed stay until they age out or
  **Forget** is clicked. New people never become known by themselves while it
  is off.
- New message action **Add to Known people** on incoming channel messages with a
  sender name, shown while Spam Guard is on. It makes the name known at once
  (its count is set to the "known after" number; a higher count is kept), with
  learning on or off. Refused for a blank name or a name on Never-trusted
  names. Hand-added names age out like learnt ones. The activity feed shows
  "{sender} added to Known people by hand". Backend: `POST /spam-guard/action`
  op `add_known`.

### Docs
- Manual (EN/NL/DE), Spam Guard Exceptions: the new switch and the message
  button. `app/AGENTS.md`: seeding is skipped while `learn_known` is off.

## Update 2026-12-09 (MeshDeck: refill after reconnect)

Branch `fix/meshdeck-reconnect-refill`. No migration, no new dependency.

### MeshDeck
- Columns fetch their newest page again after the WebSocket reconnects and
  merge it in, so messages sent while it was down show up. Older pages stay
  loaded; a column scrolled away from its live edge holds the new ones behind
  the **N new** pill. Uses the `reconnected` live message event added for the
  dashboard Channel feed card.

### Docs
- Manual (EN/NL/DE), MeshDeck: columns refill after a reconnect.

## Update 2026-12-09 (Dashboards: small follow-ups)

Branch `fix/dashboards-minors`. No migration, no new dependency.

### Dashboards
- **New dashboard** and **Rename** ask for the name in an in-app dialog
  instead of the browser prompt: the field takes at most 60 characters, Enter
  submits, Cancel closes. Delete and Reset keep their confirm question.
- App cards (SNMP values, Map) and entity cards now share one node picker:
  search by name or the start of the key, the node type next to each row, at
  most 50 rows with a "Showing 50 of N" note, a loading and error state, and no
  row marked as chosen when the stored key is not in the list.
- Entity cards set to the own radio's battery, noise floor, airtime or RX
  errors follow the dashboard's **Radio** picker on a multi-radio install, as
  the My Node cards do. Packets per hour still reads the default radio
  (`/statistics` has no per-radio split).
- Entity card settings put a node's current name in the card as soon as they
  open, so **Apply** without an edit no longer keeps an outdated name. That
  name is what an import on another install shows for an unknown node.
- The **Channel feed** card fetches the channel history again after the
  WebSocket reconnects, so messages that arrived while it was down show up
  without reopening the dashboard. The reconnect is passed on as a new
  `reconnected` live message event.

### Docs
- Manual (EN/NL/DE), Dashboards: the name dialog, and which own-radio entity
  metrics follow the Radio picker.

## Update 2026-12-09 (Dashboards: edit buttons name the card)

Branch `fix/dashboards-card-labels`. No migration.

### Dashboards
- In edit mode, the move, resize, settings and remove buttons of an entity
  card now name that card, for example "Settings for Value: Repeater X ·
  Battery" or "Remove Gauge: Roof", instead of "Settings for Value" on every
  value card. Screen readers and button tooltips can tell cards of one kind
  apart. The visible card titles are unchanged.
- Card types can give each card its own name (`cardLabel` in the card
  registry); cards without one keep their type title.

## Update 2026-12-09 (Dashboards: app cards)

Branch `feat/dashboards-app-cards`. No migration, no new dependency.

### Dashboards
- **Seven app cards** in the card catalog, all read-only:
  - **Packet types**, **Request volume** and **Spam & bots trend**: the
    Mesh Health charts. They follow the dashboard's time range (custom ranges
    included) or a range of their own; windows of an hour or less refresh
    every 30 seconds. Packet types splits by type, route or hash size, as
    lines or stacked; the spam trend shows counts or shares.
  - **SNMP values**: the newest stored poll of one node, as a list or as the
    SNMP page's wide layout. Never polls.
  - **Map**: a small map on the own radio or a chosen node, with a zoom
    level. MapLibre loads only when a map card is on the page.
  - **Channel feed**: one channel's messages as in a Mesh Deck column, kept
    current by the live message events, with Mesh Deck's hide options. The
    export drops the channel key: a hashtag channel is found again by its
    name on import, a private channel is picked again in the card settings.
  - **Node watch**: watched nodes and their open alerts, alerts first,
    optionally alerts only.
- A card about one node stores its public key and name; an unknown key shows
  "Node not known on this install" with the name, and the node is picked
  again in the card settings.
- Cards that read the same source (SNMP nodes, contacts, channels, radio
  config, Node watch, one Mesh Health report per window) fetch it once.
- Mesh Deck message cards can be shown without the open-chat button
  (used by the feed); Mesh Deck itself is unchanged.

### Docs
- README and the user guide (English, Dutch, German) describe the app cards.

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

## Update 2026-12-08 (Dashboards: entity cards)

Branch `feat/dashboards-entity-cards`. No migration and no backend change.

### Dashboards
- **Entity cards** in the card catalog: **Value**, **Gauge**, **Graph** and
  **Status**. Each shows one metric of one node, or of your own radio. The
  card settings pick the node (search by name or key prefix, at most 50 rows
  shown, or **Own radio**), the metric, and a label.
- **Metrics** come from data RTFM-EV already stores: LPP sensors from contact
  telemetry (per channel), repeater telemetry (repeaters only), SNMP values,
  last heard, Node watch alerts, and the SNR and RSSI of packets a repeater or
  room server relayed (relay reception history). Own radio: battery, noise
  floor, TX and RX airtime, RX errors, packets per hour (default radio).
- **Value** shows the newest reading with unit and age; **Gauge** a half-circle
  scale (own min/max or the metric's usual range) that turns amber outside the
  thresholds; **Graph** the metric over the dashboard's or its own time range,
  with the zoom and "+" panel of the other charts; **Status** OK, Warning or
  Stale (newest reading older than a set number of minutes).
- **Read-only**: entity cards and their settings only send GET requests to
  this server. They never ask a node for telemetry and never poll SNMP. Cards
  on the same node share one request per source. With nothing stored, a card
  links to where collection is switched on (the node's info page, its SNMP
  page, or the sensor).
- **Sharing**: a card stores the node's public key and name. On an install
  that does not know the key it shows "Node not known on this install" with
  the name; the settings search starts with that name.
- **Docs**: README and the user guide (English, Dutch, German).

## Update 2026-12-08 (Dashboards: build your own pages)

Branch `feat/dashboards-ui`. No migration (the dashboards table comes with
`feat/dashboards-api`). New dependency: `react-grid-layout` 2.4.0.

### Dashboards
- **Tools > Dashboards**, a new tool row right after My Node. The page lists
  your dashboards with **New dashboard**, **Import** and **Change order**;
  each dashboard also gets its own row under Dashboards in the sidebar.
  Links: `#dashboards` and `#dashboard/<id>`.
- **Edit mode** on a dashboard: **Add card** from a catalog grouped by kind,
  drag a card by its title bar, resize it from its corner, change its
  settings or remove it. Every card also has move, wider/narrower and
  taller/shorter buttons for keyboard and touch. **Done** saves the whole
  dashboard in one request, **Cancel** drops the changes.
- **Starter cards**: Note (your own plain text, line breaks kept, no HTML)
  and Battery (own radio), the latest battery voltage with its age. Cards
  that need the same data share one request.
- **Sharing**: the **...** menu has Export file (`.json`) and Copy code (an
  `RTFMDASH1:` text code), plus Rename, Duplicate and Delete. Import checks a
  file or code before anything is created: a file from a newer version is
  refused with a message, a broken code says so. Cards this version does not
  know are kept, shown as "not supported by this version" and exported again
  unchanged. Channel keys are never exported.
- **Phones**: cards stack in one column (top to bottom, then left to right).
  Edit mode there changes order and height only. Tablets show two cards per
  row.
- **Docs**: README and the user guide (English, Dutch, German) describe
  Dashboards.
- Local only: nothing on a dashboard is sent over the radio.

## Update 2026-12-08 (Dashboards: storage and API)

Branch `feat/dashboards-api`. Migration `_188` (`dashboards`).

### Backend
- **Dashboards table and API for user-built pages.** New table `dashboards`
  holds one JSON document per dashboard (cards with their grid position and
  their own settings), with a built-in "My Node" row (`my-node`) seeded by the
  migration. `/api/dashboards` lists, creates (empty or from an imported
  document), saves, reorders and deletes dashboards; the built-in one cannot
  be deleted or renamed and can be reset to the default layout. The server
  checks the document (format `rtfm-ev-dashboard` version 1, a 12-column grid,
  card sizes, at most 60 cards and 8 KB of settings per card, at most 50
  dashboards) and refuses a document from a newer version with a clear
  message. Card types it does not know are kept unchanged. Local only:
  nothing is sent over RF. The pages themselves follow in the frontend change.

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

## Update 2026-12-08 (Channel Finder: historical scan, search methods, list controls, pop-out window)

Branch `feat/finder-historical-scan`. No migration. Read only: it reads stored
packets and changes wordlists; nothing is sent on the radio.

### Channel Finder
- **Historical scan**: searches group text messages already stored in the
  database that could not be decrypted, so channels used in the past can be
  found. It runs in rounds: each round takes up to 8 of the newest untried
  messages per channel hash byte (busiest hashes first, at most 2048 per
  round), and the next round starts when the finder has worked through it,
  passing the ids already tried, until the whole stored history (or the chosen
  time range: 24 h, 7 d, 30 d, everything) was tried. **Stop historical scan**
  ends it at any time. Only still-undecrypted packets are used, so hash bytes
  of known channels are not skipped and a second channel on the same byte is
  not missed. Live packets go first; a stored packet that a found key already
  decrypted is skipped. Found channels fill in their old messages through
  **Decrypt historical packets if key found**, as before.
- Fix: a found message older than 30 days was always rejected by the cracker's
  timestamp filter. The window is now the packet's age plus the chosen number
  of days (default 30), so stored packets can be found.
- **Search methods**, separately for live and stored packets: wordlists on or
  off, word pairs, and **Name guess** (brute force) on or off with a minimum
  and maximum length (replaces the single Max Length and the word pairs
  checkbox). Plus how many days older than the packet a found message may be.
- **Wordlists** panel: word count per list, **All on** / **All off**, move
  lists up or down (they are tried in that order, first match wins), view and
  search a list's words, download any list or all words in use, and edit your
  own lists (add words, remove ticked words). The synced lists and "Sync from
  channels" names can be switched off too.
- **Pop out**: the finder in its own window keeps searching when you switch
  pages, reload or close the main tab. The main tab's finder then shows that
  the window is open and does not search itself (no double work); the window
  makes no sounds or notifications.
- Fix: two quick wordlist changes could leave the older list loaded.

### Backend
- `POST /api/packets/undecrypted/group-samples` (one round: `hours`,
  `per_hash` default 8, `limit` default 2048, `exclude_ids`) and
  `POST /api/packets/undecrypted/check` (read only, reader connection, no
  write lock).
- `POST /api/wordlists/{id}/words` and `POST /api/wordlists/{id}/words/remove`
  (normalized like uploads, accented letters converted).

## Update 2026-12-08 (fast health check)

Branch `fix/health-oldest-undecrypted`. No migration.

### Backend
- **The health check answers quickly again on a large database.** Finding
  the oldest undecrypted packet read every undecrypted row, which took 2 to
  29 s on a live database where 87% of 150k raw packets are undecrypted. It
  now walks the timestamp index and stops at the first match, in under
  10 ms with the same result. The health check feeds `/api/health`, the
  WebSocket health updates and the Performance page.

## Update 2026-12-08 (Channel Finder: Learn from chat and #channel mentions)

Branch `feat/learn-from-chat`. Migration `_187`. Read only: it reads stored
messages and changes wordlists; nothing is sent on the radio.

### Channel Finder
- New **Learn from chat** dialog (button next to **Wordlists**) to build
  wordlists from the words people use in channel chat. Only received channel
  messages are read: no direct messages and none of your own. A word is kept
  when it can be a hashtag channel name (`a-z`, `0-9`, `-`, 2 to 30
  characters, not only digits; accented letters converted, so `zürich` becomes
  `zurich`) and none of your uploaded or learned wordlists holds it.
- **Live learning** (off by default) learns from chat as it comes in, with a
  choice per setting: hold new words for review, or add them straight to the
  wordlist. Words go into a list you pick or a **From chat** list (made
  once, then reused).
  Channels to skip are configurable, starting with `#coredrive` and
  `#wardrive`.
- **Review** of held words (with how many messages used them): add the chosen
  ones to a list, or reject them so they are not offered again (with a way to
  offer rejected words again).
- **Scan stored chat** over the last 24 hours, 7 days, 30 days or everything,
  with the same pick-and-add list. Nothing is stored until you add words.
- **Hide words the finder already has** filters the review and scan lists
  against every word the finder loaded, including the English and Dutch lists.
- **#channel mentions**: every `#name` mentioned in channel chat is counted
  (on by default, stored chat included), with which names are channels you
  already have and which are not found yet, where it was last mentioned and
  the last message. **Mentioned #channels** under **Wordlists** (on by
  default) feeds these names to the finder.

### Backend
- `chat_word_learner`, `chat_words` and `chat_channel_mentions` (migration
  `_187`). A loop every 30 s reads new received channel messages; the mention
  count catches up on stored chat 50,000 messages per tick.
- API: `GET|PUT /api/chat-words/config`, `GET /api/chat-words/pending`,
  `POST /api/chat-words/scan`, `POST /api/chat-words/add`,
  `POST /api/chat-words/reject`, `DELETE /api/chat-words/rejected`,
  `GET /api/chat-words/mentions`, `GET /api/chat-words/mentions/words`.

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

## Update 2026-12-08 (Spam Guard: Show more past 200 names)

Branch `fix/spam-guard-known-paging`. Frontend only, no migration.

### Spam Guard page
- **Known people** (Exceptions tab) no longer shows "Could not load the
  list." after Show more passes 200 names. The list asked the backend for
  all shown names in one request, and the backend serves at most 200 per
  request, so the page after 200 was refused. The list is now read 200 at a
  time. Reported by Richard.
- **Trusted contacts** (Exceptions tab) had the same limit and is fixed the
  same way.

## Update 2026-12-07 (line of sight: image and elevation sources)

Branch `feat/los-share-image`. Migration `_186` (four `app_settings` columns
for the line of sight elevation source).

### Line of sight
- **Share the result as an image.** The line of sight window (from a
  contact's info or a hop in the path view) has a **Share** button that opens
  the usual share dialog: preview, Share, Copy image and Download image. The
  picture shows both ends, the verdict with the worst point, distance,
  free-space path loss, antenna heights, frequency, the elevation profile
  with its legend, and the notes with the elevation source. **Hide my
  position** leaves the coordinates out. A still picture only, no animation.
  The map tool's floating panel has no Share button.
- **Choose the elevation source** in Settings > Map > Line of sight
  elevation: the worldwide terrain (as before), AHN ground or AHN surface
  (0.5 m, Netherlands, from PDOK), AHN ground plus 3D BAG buildings (highest
  roof point of every building the path crosses), or your own XYZ elevation
  tiles (terrarium or Mapbox Terrain-RGB). Points without AHN data (abroad,
  water) use the worldwide terrain; the notes say how many. The browser
  fetches the data, so the chosen host sees the area you check.
- **Very short paths show "Too short to check".** Below four elevation
  pixels of the source in use (about 93 m with the worldwide terrain) or ten
  radio wavelengths (about 3.4 m at 869 MHz), the window and the share image
  give no verdict, worst point or Fresnel percentage. Short distances on the
  chart axis and in the notes now have decimals, so the axis no longer reads
  "0m, 1m, 1m, 2m, 2m" and the sample spacing no longer reads "0 m".
- The error line no longer names AWS as the only source.

## Update 2026-12-07 (Spam Guard: one tab per protection function)

Branch `feat/spam-guard-tabs`. Frontend only, no migration. Every setting
keeps its value; only where it is shown changed.

### Spam Guard page
- Each protection function has a tab of its own, right after **Overview**:
  **Active blocks**, **Channels**, **Exceptions**, **Blocking by source
  repeater**, **Blocking by message text**, **Duplicate suppression** and
  **Sender names**. Messages, Spam sources, Bot lists, Settings and (OpenHop)
  Policy follow. The **Protection** tab is gone; the active block count moved
  to the Active blocks tab.
- **Timing and limits** is gone from Settings. Each timing is on the tab of
  the function that uses it: **Detection window** and **Repeater blocks last
  for** on Blocking by source repeater, **Remember spam texts for** on
  Blocking by message text, **Most rules at once** on Active blocks and
  **Switch to Protect by itself after watching** on Overview.
- **Long window (slow spam)** (used by source repeater, message text and
  duplicate suppression) and **Automatic blocks last for** (source repeater
  and message text) are on each tab that uses them. They stay one value: a
  note names the other tabs, and changing it on one tab changes it there too.
- **Lockdown** moved to Overview, under Mode and Sensitivity. **Possibly
  genuine, held** and **Block a repeater yourself** are on Blocking by source
  repeater, below its settings; **Block a text yourself** is on Blocking by
  message text. **Known people** is at the top of Exceptions, with the
  known-people settings at the bottom.
- The settings form is shared by the tabs: an edit survives a switch to
  another tab, and **Save settings** stores the edits of every tab together.
  Tabs without a form show the Save bar only while there are unsaved edits.
- Settings keeps the profiles, the evidence log, the rules preview and the
  two resets.

### Docs
- README Spam Guard section and the in-app manual (EN, NL, DE) describe the
  new tabs.

## Update 2026-12-07 (bookmarks tab sync race)

Branch `fix/bookmarks-tab-sync-race`. No migration.

### Bookmarks
- **A note changed in another tab right after the list loaded is shown.**
  The Bookmarks view could miss such a note and reload the list instead,
  which showed the old note. This also made a frontend test fail now and
  then in CI.

## Update 2026-12-07 (retention prune write stall)

Branch `fix/startup-retention-stall`. Backend only, no migration, no setting
changes. Nothing goes over the air.

### Database
- Saving anything (a bookmark, a setting, a received message) no longer waits
  for the retention prune. The prune runs about a minute after every start.
  It deleted old SNMP history in one statement that read the whole
  `snmp_history` table (about 100 MB) while holding the database's only
  write lock: about 10 s on the live instance, and 94 to 114 s on a copy of
  it when the disk was busy.
- Age pruning now finds the old rows on a read connection and deletes them
  in batches of 200 rows, one short write each, so other writes go in
  between. Each batch checks the age again. The rows deleted are the same
  as before.
- Reclaiming free space after a prune (`PRAGMA incremental_vacuum`) now runs
  in steps of 64 pages instead of one go.
- Measured on a copy of the live database. Prune after a start: the longest
  write wait went from 94 to 114 s (disk busy) to 0.29 s. A large prune
  (842k link edge rows, after lowering that retention to 30 days): from
  889 s to 2.7 s; the prune itself takes longer (40 min instead of 29), with
  other writes going in between.

## Update 2026-12-07 (Route watch)

Branch `feat/route-watch` (plan 46). Migration `_185`. Passive: nothing goes
over the air (no traces, pings or path discovery). Builds on Node watch's
alert delivery.

### Mesh Health
- New **Route watch** tab: routes of two or more relays (repeaters or room
  servers) in order. Each route is matched against the packet paths the radio
  already stored: the relays in that order, other hops allowed between them
  (at most 8 from the first to the last), the reverse order too by default,
  copies of one packet counted once, paths with hop ids narrower than the match
  width (default 2 bytes) ignored.
- Judgement over a window (default 6 h, at most 24): **Healthy** from 5
  packets (**clear** from 15, else **marginal**), **Unhealthy** with fewer
  while every relay was seen as a hop, **No coverage** when one was not seen
  at all. A card per route with a traffic light, the counts, the relays, a
  30-day strip (UTC, worst state per day) and the recent matching packets,
  which open in the packet view.
- Editor with the relays (by name, key or hex prefix) and every knob, plus
  **Preview on stored data** before saving. Switch a route off, edit it or
  delete it; changing its relays or numbers starts its judgement over.
- Web Push switch and the last 10 alerts in the same tab.

### Path view and link page
- **Watch route** next to each received path adds its relays as a route
  (a hop with one known relay becomes its key). The link page has the same
  button for both ends of the link.

### Desktop buddy
- The **Watched nodes** group is now **Watched nodes and routes**, with lines
  when a route turns unhealthy or loses coverage and when it is healthy again.

### Backend
- `route_watches`, `route_watch_days` and `route_watch_events` (migration
  `_185`) plus `app_settings.route_watch`. A check every 5 minutes, also with
  no browser open, reads `packet_receptions` once per tick. The day strip is
  stored per day, so it outlives the 48 h reception retention (kept 90 days).
- An alert only when a route that was healthy turns unhealthy or loses
  coverage; it clears with a note when the route is healthy again. One open
  alert per route; turning bad again within 6 hours is stored without push or
  buddy line. A bad state is only judged once the radio has been connected for
  the whole window, so a restart or an outage does not raise every route.
- API: `GET|POST /api/route-watch`, `GET|PUT|DELETE /api/route-watch/{id}`,
  `POST /api/route-watch/preview`, `GET /api/route-watch/events`,
  `GET|PUT /api/route-watch/settings`. WS event `route_watch`. Push through
  `PushManager.dispatch_alert(kind="route_watch")` with locale keys, shown in
  the page's language like Node watch.

## Update 2026-12-07 (soundscape)

Branch `feat/soundscape`. Frontend only, no migration. Nothing goes over the
air. The sound engine, the instruments and the nine moods are the work of
Kasper Hägele (Kas), written for the soundscape of EV-Sentinel Dash; here
they play the MeshCore packets RTFM-EV hears.

### Tools
- **Soundscape:** generative music made from the packets the radio hears. A
  sound button in the header plays it on every page; the **Soundscape** page
  under Tools adds a light field (a light per sound, in the colour of its
  packet type, with a count per voice) that goes full screen for a wall
  display, its controls fading when nobody touches it.
- Every packet type is a voice with a loop of its own length: adverts, channel
  messages, direct messages, acks, paths and traces, requests and responses,
  and the rest. A loop speaks on its turn when its type was heard, with more
  notes for more packets. A clearer signal plays a higher note, more hops a
  longer echo, and every packet is also a soft high note at once. A packet
  from a contact with a known position stands where that contact is in the
  stereo image and on the light field.
- Nine moods (Eno, Richter, Richter + beats, Kita Kouhei, Cozy lofi, Boards
  of Canada, Air, Laurent Garnier, Kangding Ray), each on the chords, key and
  tempo of a reference piece, never its melody. A **Music bed** switch turns
  off the held strings, pulse and band, leaving only the packet sounds. Mood,
  volume and bed are kept per browser; the sound never starts by itself.
- All sound is synthesised in the browser with Web Audio, with no audio files.
  The engine loads only when the sound is first wanted.

## Update 2026-12-07 (Node watch)

Branch `feat/node-watch` (plan 35). Migration `_184`. Passive: nothing goes
over the air (no pings, traces, status or telemetry requests).

### Contact page
- New **Node watch** card: **Watch this node** switches watching on for any
  contact. Nothing is watched by default (favourites neither). Rules per node,
  each with its own switch: **Not heard for** N hours (default 24 for repeaters
  and room servers, 72 for other types), **Battery at or under** 20% or 3.5 V
  (either field can be left empty), **SNR drop** of 6 dB with at least 20
  receptions. The card shows last heard, the newest battery reading, the SNR
  medians with their sample counts, and open alerts.

### Settings > Local Configuration
- **Node watch**: Web Push on or off for these alerts, the watched nodes with
  their state (click a name to open its contact page) and the last 10 alerts.
- Desktop buddy: new **Watched nodes** group under **Tell me about**, with
  lines for silent, back, low battery and weaker signal.

### Backend
- `node_watches` and `node_watch_events` (migration `_184`) plus
  `app_settings.node_watch`. A check every 5 minutes, also with no browser
  open: last heard from `contacts.last_seen` (this server's receive time; not
  `last_advert`, which can carry a node clock that runs ahead) and the relay
  history, battery from the stored telemetry (readings over 7 days old are
  skipped), SNR as the weighted median of hourly last-hop receptions, last 24 h
  against the 7 days before. SNR only for repeaters and room servers whose
  prefix no other known repeater shares.
- Re-alert guard: an open alert blocks a new one for the same node and kind; a
  condition raised again within 6 hours is stored without push or buddy line.
  Battery and SNR alerts end with a margin (5 points and 0.1 V, 2 dB). A silent
  node that is heard again sends a "back" note. Silence only counts while the
  radio is connected, so a restart or an outage does not raise every watch.
- API: `GET /api/node-watch`, `GET|PUT|DELETE /api/node-watch/{key}`,
  `GET /api/node-watch/events`, `GET|PUT /api/node-watch/settings`. WS event
  `node_watch`.
- Push through `PushManager.dispatch_alert(kind="node_watch")`, which takes an
  optional `i18n` block (locale keys and parameters). The page stores the
  `push_*` strings of its language in Cache Storage and the service worker shows
  the push in that language; without them the English text is used.

## Update 2026-12-07 (sidebar rail chats, tablet rail, phone chat switcher)

Branch `feat/sidebar-rail-switcher`. Frontend only, no migration; the new state
is localStorage only. Nothing goes over the air.

### Sidebar
- The collapse/expand button moved from the bottom to the top of the sidebar.
  `[` toggles it as well, unless you are typing in a field or a dialog is open
  (AltGr+8 on German layouts). The choice is stored as before
  (`remoteterm-sidebar-rail-collapsed`).
- The collapsed rail shows your favourites and then your 8 most recent other
  conversations below the tool icons, as avatars with unread badges (red for a
  direct message or a mention). The name shows next to the rail on hover and
  keyboard focus; click opens the conversation. Hidden sections and favourite
  groups, the Favorites Order and per-group sort follow the sidebar settings;
  blocked contacts and muted channels stay out of the recent list. Tools and
  chats scroll separately, so the rail never overflows.
- Tablet widths (768 to 1099 px) start with the rail when you never chose
  expanded or collapsed; an explicit choice wins on every width, and Reset to
  defaults hands it back to the width. 1100 px is where the conversation header
  already switches to its wide layout.

### Phone
- **Switch chat** (two arrows, left of the conversation name) opens a bottom
  sheet with favourites and recent conversations, and **All chats** to open the
  full drawer. A dot on the button means another conversation has unread
  messages.

### Docs
- Manual (EN/NL/DE) Sidebar and Command palette sections, README interface
  list, `frontend/AGENTS.md` (storage key, breakpoint, shortcut, components).

## Update 2026-12-07 (MeshDeck)

Branch `feat/meshdeck`. Migration `_183`. Read-only: nothing goes over the air.

### MeshDeck (Tools > MeshDeck, `#meshdeck`)
- A page of columns side by side, each following one thing: a channel, a DM
  or room, or a word or phrase across the whole mesh or in one channel
  (case-insensitive, and like Message Search it also matches a channel
  sender's name).
- New messages arrive live over the existing WebSocket and are matched in the
  browser. A column scrolled away from the top keeps them behind an "N new"
  pill that jumps back up. **Load older** pages back through history.
- Cards use the chat's own rendering (markup, links, reply quote, pictures and
  other payloads) with the distress and signature badges, hop count, heard
  count and time, and date separators between days. Clicking a card opens the
  message in the chat.
- Per column: a sender filter and the chat's hide filters (spam, duplicates,
  malformed, name pattern, bots, unscoped channel messages); a new column
  starts with the hide filters the chat uses. Reorder by dragging a column's
  header or with Move left / Move right in its menu; remove from the same menu.
- Sort per column, in its menu: newest first (default), oldest first (chat
  order; new messages come in at the bottom and the "N new" pill jumps down),
  most heard first, or fewest hops first (new messages take their place at
  once, without date separators). **Sort columns** in the header puts the
  columns in order by name, by type or by latest message, once; dragging and
  the menu keep working afterwards.
- On a phone the page shows one column at a time with a switcher.

### Backend
- `app_settings.meshdeck_columns` (JSON list, migration `_183`) and
  `GET` / `PUT /api/meshdeck` for the column set (at most 24 columns, validated
  per kind, with each column's `sort`: `newest`, `oldest`, `heard` or `hops`). The columns load history through the existing `GET /api/messages`
  (`type` + `conversation_key`, or `q` for a keyword, 50 per page); a keyword
  column runs that bounded query once when it opens, never per new message.

### Docs
- README feature list, User Guide (EN/NL/DE, Messaging > MeshDeck), AGENTS
  files.

## Update 2026-12-07 (flaky MCOimg send test)

Branch `fix/mcoimg-nonce-test-flake`. Tests only, no app change.

### Tests
- `test_two_sends_of_the_same_picture_are_two_rows` failed about 1 run in
  255 (CI on #430): each send draws a random nonce that only has to differ
  from the body's own, so two sends of one body could draw the same one and
  the second was stored as the first. The test now fixes the two draws.

## Update 2026-12-07 (changelog fragments)

Branch `chore/changelog-fragments`. Process change only; no app change, no
migration.

### Repository
- **Changelog entries go in `changelog.d/`.** Each pull request now adds its
  fork changelog entry as its own file (`changelog.d/YYYY-MM-DD-<slug>.md`)
  instead of editing the top of this file. Parallel pull requests no longer
  conflict here, so they can merge without waiting on each other.
  `scripts/fold_changelog.py` folds the fragments into this file, newest
  first, and deletes them. How to write one: `changelog.d/README.md`.

## Update 2026-12-07 (unread sync between browsers, phone menu double tap)

Branch `fix/read-sync-mobile-tap`. Two bugs reported upstream and present in
the fork; our own fixes. No migration. Nothing goes over the air.

### Chats
- **Unread badges sync between browsers** (upstream issue #368). Reading a
  conversation on one device left the unread badge on every other open
  browser until a reload. Mark read, mark unread and mark all read now
  broadcast a `read_state` WebSocket event. Other browsers clear the badge,
  mention and unread divider boundary right away; when unread messages may be
  left (a partial read or mark unread) they fetch the counts once, with bursts
  sharing one fetch. The conversation open in a browser is left as it is, so
  its unread divider and "summarize after" point do not move while reading.

### Phone layout
- **A quick second tap on the menu button no longer opens Add Channel/Contact**
  (upstream issue #366). The drawer used to open with that button exactly
  where the menu button was. It now starts with a header row: the app logo and
  name on the left (not a button) and a close button on the right, with Add
  Channel/Contact below it. Taps on the drawer are also ignored for half a
  second after it opens. Desktop and tablet are unchanged.

## Update 2026-12-07 (split message grouping)

Branch `feat/split-message-grouping`, from upstream
jkingsman/Remote-Terminal-for-MeshCore#361. Frontend only, no migration.
Nothing goes over the air.

### Chat
- A long text that the sender split into numbered parts is shown as one
  message: the parts joined in order, the part numbers removed. Recognised
  markers, each sent by a real client: `(1/3) text` (meshmonitor),
  `[1/3] text` (mesh-client) and `text (1/3)` (meshcore-bot).
- Parts are grouped when they come from the same sender in the same
  conversation, carry the same total and the same marker form, and arrive
  within 10 minutes. Order of arrival does not matter. A lone part, or a
  number elsewhere in the text, is left alone. A repeated copy of a part is
  not joined twice; a part number that repeats with other text starts a new
  series.
- The badge next to the time reads "3 parts" or "2 of 3 received"; a missing
  part shows as `…` in the joined text. Click the badge to list the original
  parts, each with its own time, hops, path view and actions (reply, react,
  bookmark, translate, delete).
- Display only: stored messages, unread counts, search and notifications are
  unchanged. Outgoing messages are never grouped.

### Settings > Local Configuration
- **Group split messages** (on by default) turns the grouping off for this
  browser.
- **Also group a bare "1/3" at the end** (off by default) adds the form from
  the upstream issue. Off because messages on the live mesh end that way
  without being split (battery alerts "alert 1/3", "alert 2/3").

## Update 2026-12-07 (README review)

Docs only. No code change, no migration.

### README.md
- Link to the documentation site
  (https://elektr0vodka.github.io/RTFM-EV/) at the top, under the intro.
- The two Docker notes (rootless Docker, root-owned `./data`) had ended up under
  the Home Assistant add-on heading; they are back in the Docker notes.
- Integrations list the companion bridge and the Prometheus metrics endpoint,
  both already described in README_ADVANCED.
- Channel Finder mentions synced wordlists from up to 10 URLs (#427).
- The README_ADVANCED topic list in Documentation names every section it has now.
- The "Image (not supported)" line says it covers chunked meshcore-open image
  transfers, next to the MCOimg pictures that are shown.

## Update 2026-12-06 (wordlist sync from several URLs)

Branch `feat/wordlist-multi-url` (plan 09, item 6b). Migration `_182`. Nothing
goes over the air.

### Settings > Database
- **Channel Finder Wordlist** takes a list of sync URLs (up to 10) instead of
  one. Add and remove URLs in place; each row shows the outcome of the last
  sync (names from that URL, or why it failed).
- **Sync now** fetches every URL in parallel and merges their names in URL
  order, dropping duplicates without regard to case. A URL that cannot be
  reached, is not a JSON string array or has more than 100,000 entries fails on
  its own; the names of the other URLs still arrive and a warning says how many
  URLs failed. Only when every URL fails does the sync fail as a whole (the
  message names each URL) and the cached words stay as they were.

### Backend
- `app_settings.wordlist_sync_urls` (JSON list, migration `_182`). The
  migration copies an existing `wordlist_sync_url` into the list, so a
  configured source is kept. The old column stays and follows the first list
  entry, so a rollback to an older build still has a URL.
- `PATCH /api/settings` takes `wordlist_sync_urls` (trimmed, blanks and exact
  duplicates dropped, 400 above 10). The old `wordlist_sync_url` still works on
  write (it replaces the list with that one URL, or clears it) and on read (the
  first list entry).
- `GET /api/registry/wordlist-sync` returns `sources` (url, ok, count, error per
  URL) next to the merged `words`; 502 only when every URL failed. The 10 s
  timeout and the 100,000-entry cap apply per URL.

## Update 2026-12-06 (add contact from analyzer)

Branch `feat/add-contact-from-analyzer` (plan 04, step 5). No migration and no
new endpoint: adding still goes through `POST /api/contacts`, so the type stays
Client, Repeater or Room Server (no Sensor). Nothing goes over the air.

### Conversations
- **Paste analyzer link or public key** on the New contact tab: a node link of
  one of the analyzer sites in Settings > Database > External Analyzers
  (reverse-matched against each site's node URL template), a bare 64-hex key or
  an `#add-contact` link fills in the public key, and the name when the link
  carries one. An unknown link or a bad key gives an inline message and fills
  nothing (`parseContactPaste`, `matchNodeLookupUrl` in `utils/analyzerLink.ts`).
- **`#add-contact?pubkey=<64 hex>&name=<text>`** link: opens the New contact
  tab pre-filled, with a note to check the key and name first. It never adds
  the contact by itself; that takes the **Create** click. The key must be 64
  hex, the name is plain text capped at 32 characters, and the hash is cleared
  at once so a reload does not reopen the form. An invalid link shows a toast
  (`useAddContactHashRoute`, `parseHashAddContact` in `utils/urlHash.ts`).

## Update 2026-12-06 (Packet types chart)

Branch `feat/packet-types-chart`, asked for by a tester after a flood of
transport-flood text messages with 2-byte path hashes. Migration `_181`.
Nothing goes over the air: it counts stored packets only.

### Mesh Health
- **Packet types** tab: received packets over time, split by payload type,
  route (flood, transport flood, direct, transport direct) or path hash size
  (1, 2 or 3 bytes). The two dimensions not used for the split are filters, the
  legend switches series off, and the chart draws lines or stacked areas. Tiles
  show the packets shown, the busiest bucket, the largest share and the bucket
  size. Same time window, bucket steps (about 60 per window) and "+" large
  panel with share as the other Mesh Health charts (`MeshPacketTypesPanel`,
  `frontend/src/utils/packetTypeTraffic.ts`).
- `GET /api/packets/type-traffic?start_ts&end_ts` (31 days at most) reads the
  new per-minute rollup `packet_type_minutes` (migration `_181`): one row per
  minute, payload type, route and hash size. `RawPacketRepository.create` adds to
  it in the transaction that stores a new packet, so a packet heard again
  through another repeater counts once, as in `raw_packets`. The hash size comes
  from the path byte in the stored bytes, so a packet heard with no hops yet
  still shows the sender's hash size. The migration fills the table once from
  the last 31 days of `raw_packets`; the retention pruner drops rows older than
  31 days. Measured on a copy of the live database with 5.2 million synthetic
  packets added: grouping `raw_packets` directly took 28 to 48 s for 24 hours
  and 39 to 53 s for 7 days; the rollup answers in about 0.3 s and 1.3 to 1.8 s.
  The one-time fill took 109 s for 5.1 million packets.

## Update 2026-12-06 (Scope audit)

Branch `feat/scope-audit` (plan 37, second half: the scope audit, with phase 2
storage). Migration **_180** (`repeater_declared_regions`). Nothing goes over
the air: no new region request exists, automatic or otherwise.

### Mesh Health
- **Scope audit** tab: per repeater, the regions it declares next to the
  regions of the transport-flood copies we heard it forward. A copy counts for
  its last hop when that id is 2 bytes or longer and exactly one known node has
  it; its region is named by recomputing the transport code for each name in
  Known Regions. Flags: a declared (flood-allowed) region never heard, a heard
  region not in its flood-allowed list (blocked ones marked), and the share of
  its copies whose region is not in Known Regions. Declared names missing from
  Known Regions are shown as not checkable instead of "never heard". Statuses:
  Mismatch, Matches, Not heard (list but no copies), No list. Relays heard
  without a stored list are hidden behind a checkbox. Rules in
  `app/services/scope_audit.py`; `GET /api/analysis/scope-audit` (window
  defaults to 48 h, observed side cached for a minute) in
  `app/routers/analysis.py` (`MeshScopeAuditPanel`).

### Contact info
- **Scope audit (48 h)** section on repeaters, from
  `GET /api/analysis/scope-audit/node/{public_key}`; "No list" when no region
  answer is stored (`ContactScopeAuditSection`).

### Storage
- `repeater_declared_regions` keeps each repeater's last region answer that the
  user fetched: the dashboard **Regions** pane (CLI dump or guest anon list), a
  bare `region` command in the repeater Console (only a reply holding the `*`
  root counts), and **Discover Regions**. The host repeater neighbour poll and
  the telemetry collector are not hooked (scheduled requests). Migration _180
  seeds the table from the newest `regions` snapshot in `device_config_history`.

## Update 2026-12-06 (Verified senders)

Branch `feat/verified-senders` (plan 38, phase 1 only: MCMP v3 signature
verification). Migration `_179`. Receive only: nothing is signed or sent.

### Chat
- **Verified senders**: an MCO Advanced (MCMP v3) channel message that carries
  an Ed25519 signature gets a small shield icon. The signature is checked at
  ingest against the full keys of known contacts whose name (trimmed,
  case-sensitive) equals the sender name, with the channel bound in
  (`HMAC-SHA256(channel key, "MCOAPP:MCMP:BIND:v3")`). Green shield: a key
  verified it (the tooltip shows the key fingerprint, and says a signature
  proves a key, not a name). Muted shield with a question mark: no known
  contact of that name has a full key, or no such key verified it (shown
  softly: a renamed node or a changed message can cause it). Unsigned and
  non-MCMP messages show nothing. Text (`mcmp3:`) and datagram
  (`data_type 0x0120`) forms both count. Verification in `app/signed_posts.py`;
  `app/mcmp.py` now keeps the signature and flags byte. Stored as
  `messages.signature_status` (`unsigned` / `valid` / `invalid` /
  `unverifiable`) and `messages.signer_key` (migration `_179`, no backfill),
  returned in the message API and WS `message` payload (`SignatureBadge`).
  The status is set once at ingest: a contact advert heard later does not
  re-check older messages. Room posts and DMs are not checked. Not checked
  against captured on-air signed traffic.

## Update 2026-12-06 (Distress alerts)

Branch `feat/distress-alerts` (plan 34). Migration `_178` (`distress_events`
table, `app_settings.distress_alerts`). Receive only: nothing is sent,
acknowledged on air or rebroadcast.

### Messaging
- **Distress alerts**: received channel messages, DMs and room posts are checked
  for three emergency formats. MECP (`MECP/<severity>/<codes> [text]`, max 200
  bytes) raises an alarm for MAYDAY (0) and URGENT (1); SAFETY, ROUTINE and
  drills (`D01`, `D02`) are only marked. FieldMesh `!SOS` raises an alarm only in
  a channel whose name contains "sos". An MCLite-style keyword at the start of a
  message (default `SOS`) is off by default. Rules in `app/distress.py`, storage
  and notification in `app/services/distress.py`, `GET /api/distress`,
  `POST /api/distress/{id}/ack`, `POST /api/distress/ack`,
  `GET|PUT /api/distress/settings`.
- An alarm shows a red banner above the chat (Open message, Show on map,
  Acknowledge, Acknowledge all), a red marker on the message, a siren made in the
  browser, a Web Push notification that stays on screen and a desktop buddy
  line. It bypasses the push conversation list, channel mute, per-chat sound
  mute, buddy quiet hours and group switches, Spam Guard and the hide filters
  (hop size, radio SF, malformed, name pattern, spam, duplicates, bot lists). The
  user's own block list still applies. A throttle (3 per sender per 10 minutes,
  5 overall per minute) stores further alerts without siren or push.

### Settings
- **Local Configuration > Distress alerts**: switches for MECP, FieldMesh and the
  keyword (with the keyword itself) and Web Push for alarms (server-wide), plus
  this browser's siren on/off, volume and **Test siren** (plays the sound only).

### Web Push
- `PushManager.dispatch_alert` sends non-message alerts (no conversation gate);
  the service worker keeps alerts with `require_interaction` on screen.

## Update 2026-12-05 (Loop finder)

Branch `feat/loop-finder` (plan 37, phase 1: the Loop finder only; the scope
audit is not built). No migration. Nothing goes over the air: it reads stored
packet copies only.

### Mesh Health
- **Loops** tab: packets whose stored path passes the same relay id more than
  once, from the copies in `packet_receptions` (kept 2 days by default; the
  retention is unchanged). Each repeated id is **Loop** (2+ byte id, exactly one
  known node has it), **Probable** (several known nodes, one left after dropping
  located candidates farther than the longest radio hop from all known
  neighbours in the path) or **Possible** (1-byte id, no known node, or several
  candidates). The packet table marks the repeated ids in the path, filters by
  kind and opens the stored packet; a per-node table counts each packet once per
  node. Settings kept in the browser: smallest hop id (default 2 bytes) and
  longest radio hop (default 80 km). Rules in `app/services/loop_finder.py`;
  `GET /api/analysis/loops` (paged, kind filter, totals over the whole window,
  scan cached for a minute) in `app/routers/analysis.py` (`MeshLoopsPanel`).

### Contact info
- **Loops (48 h)** section: looped packets that point at the node (resolved to
  its key, or a Possible id that is a prefix of it), from
  `GET /api/analysis/loops/node/{public_key}`. Always shown for repeaters, for
  other contacts only when a loop points at them (`ContactLoopsSection`).

## Update 2026-12-05 (line of sight)

Branch `feat/line-of-sight` (plan 36). No migration. Nothing goes over the air:
the only requests are the elevation tiles the browser fetches.

### Map
- **Line of sight** (mountain button in the map controls): click the map or a
  node for point A, then B; drag a pin to move it, a third click starts over.
  A node popup has **Line of sight from here**. The panel has an antenna
  height per end (2 m default), the frequency (the connected radio's by
  default), an elevation profile with the straight line, the first Fresnel
  zone, its 60 % line and the earth bulge (k = 4/3), a verdict (**Clear**,
  **Fresnel zone obstructed**, **Blocked**) with the worst point, distance and
  free-space path loss. The path and the worst point are drawn on the map
  (`los/`, `useLineOfSightMap`).
- Elevation comes from the key-free AWS Open Data terrarium tiles that the
  Wardrive 3D view already uses, now shared from `map/engine/demTiles.ts`.
  Tiles are read at z12 (about 24 m per pixel at 52 degrees north), one zoom
  lower at a time while a path needs more than 24 tiles, with one sample per
  pixel (128 to 1024 samples). Bare ground only: no buildings or trees.

### Contacts and paths
- Contact info: **Line of sight to me** under Location, from the radio's own
  position to the contact.
- Path view of a message: **Line of sight** on each hop whose node and the
  node before it are known and located.

## Update 2026-12-05 (Translate)

Branch `feat/message-translate` (plan 43). Migration `_177`. Nothing goes over
the air.

### Chat
- **Translate** row action on a message: the Ollama server and model set for
  unread summaries translate the message into the UI language (English, Dutch
  or German), on demand, one message per click. The result shows under the
  original as plain text with "Machine translation by <model>", or "Already in
  your language" when the model says so. Offered only while Ollama is on with a
  model set, and not on pictures or reactions. `POST
  /api/messages/{id}/translate {target}` (`app/routers/message_translations.py`,
  `app/services/message_translate.py`): 409 when not configured, 404 for an
  unknown message or a blocked sender, 422 with no text, 502 when the server
  fails (details only in the log). Answers are cached per (message, language,
  model) in the new `message_translations` table (migration `_177`), removed
  with the message by FK cascade, so retention cleanup and Delete take them
  along.
- The Ollama call moved into a shared client (`app/services/ollama_client.py`);
  unread summaries behave as before.

### Settings
- The Ollama settings text says that Translate uses the same server and model.

## Update 2026-12-05 (region catalog presets)

Branch `feat/catalog-regions` (plan 41, regions half). No migration. Nothing goes
over the air: it only changes `known_regions`.

### Settings > Radio
- **From community catalog** under Known Regions: pick a country from the
  community region catalog
  [meshcore-regions](https://github.com/marcelverdult/meshcore-regions)
  (CC0-1.0), search on code or name, tick codes in the tree and add them to
  `known_regions` through the existing settings path, then backfill stored
  messages, as **Load Dutch scopes** does. The full `code` (`nl-nh-ams`) is
  stored, not the leaf `name`. Codes already listed are marked; nothing is
  removed. `GET /api/catalog/regions/countries` and
  `GET /api/catalog/regions?country=` (`app/routers/catalog.py`) read the tree
  of `index.json` with the channel catalog's fetch, 8 MiB cap and one-hour
  cache, and validate it: lowercase codes with segments of at most 29 chars,
  names 1-200 chars, at most 12 levels and 50,000 nodes. A bad node is left
  out with its children and counted. The base URL can be changed with
  `MESHCORE_CATALOG_REGIONS_BASE_URL` (`CatalogRegionsDialog`).
- Catalog fetches now answer 502 instead of 500 for absurdly nested JSON.

## Update 2026-12-05 (skip new nodes without a location: radio contact sync)

Branch `fix/skip-no-location-radio-sync`. No migration. Nothing goes over the air.

### Settings
- **Skip New Nodes Without a Location** and **Block Discovery** now also apply
  to the radio's own contact list. The radio adds every node it hears to that
  list, and the app copies it into the database on connect and whenever the
  radio fills up, so nodes without a location still came in that way. New nodes
  from it now go through the same filter; existing contacts and radio
  favourites are not affected, and a skipped node stays out of the database so
  the normal contact reconcile can drop it from the radio
  (`radio_sync.sync_contacts_from_radio`, `discovery_filter.should_skip_new_contact`).

## Update 2026-12-04 (channel catalog presets)

Branch `feat/catalog-presets`. No migration. Nothing goes over the air.

### Channel Registry
- **From catalog**: pick channels per country from the community catalog
  [meshcore-channels](https://github.com/marcelverdult/meshcore-channels)
  (CC0-1.0), search on name and description, and add the ticked ones to the
  registry, optionally also to the app's channels through the existing
  bulk-hashtag and create-channel paths. Entries already in the registry or
  channel list are marked; the list pages 100 at a time.
  `GET /api/catalog/channels/countries` and `GET /api/catalog/channels?country=`
  (`app/routers/catalog.py`) fetch `channels-by-country.json`, validate it
  against the catalog's schema patterns, derive hashtag keys, turn base64 keys
  into hex, cap the size at 8 MiB and cache it for an hour. The base URL can be
  changed with `MESHCORE_CATALOG_CHANNELS_BASE_URL` (`CatalogChannelsDialog`,
  `addFromCatalog`).
- The same dialog can use the **MCCL masterlist**
  ([MCCL](https://github.com/Elektr0Vodka/MCCL) `list_nl/channel-rainbow.json`)
  as its source: `GET /api/catalog/mccl`, same fetch, cap and one-hour cache.
  A `#` name whose key is not the one derived from the name is left out and
  counted. The URL can be changed with `MESHCORE_CATALOG_MCCL_URL`.

## Update 2026-12-05 (exact replies)

Branch `feat/exact-replies` (plan 42, phases 2 and 3). Migration **_176**
(`messages.reply_to_id`, nullable). Phase 3 changes the text of replies you send
(no extra packets).

### Chat
- **Exact reply anchor**: an incoming MCMP v3 reply carries the replied
  message's author and timestamp. Ingest now keeps both (`DecodedBody`,
  `McoDatagram.reply_author/reply_timestamp` in `app/message_codec.py`) and
  resolves them to the one channel message with that `sender_name` and
  `sender_timestamp` (`MessageRepository.find_reply_target`), stored as
  `messages.reply_to_id`. No match, or more than one, stores nothing. Covers
  `mcmp3:` text bodies, MCO Advanced datagrams and the companion fallback path;
  DMs are not resolved.
- Message payloads (API and WebSocket) carry `reply_to_id` and `reply_to_text`
  (the replied message's stored text, read with the reply). The quote block
  prefers the anchor over the fragment match, also when the replied message is
  not loaded, and shows "not found" when retention or a delete removed it.
- The quote block also reads the reply form RTFM-EV sent before this change
  (`@[Name]` newline `>first 10 chars..`), so earlier replies show as quotes.
  Fragment matching skips a leading mention or quote line in the quoted message
  and also matches a fragment cut through a markup pair.

### Composer
- Reply now sends the MeshCore Open exact-quote form `@[Name] >fragment...`
  newline, in channels, DMs and rooms (was `@[Name]` newline `>fragment..`). The
  fragment is the first 10 characters (code points, so a UTF-8 character is
  never split) of the replied text without its leading mention or quote line,
  trailing spaces and `. + , -` trimmed, `...` when cut. It sits in the
  composer, so the byte counter includes it (`frontend/src/utils/replyText.ts`).
- A room reply mentions the post's author instead of the room.

### Settings
- **Quote the message when replying** in Settings > Local Configuration (per
  browser, on by default). Off sends only `@[Name] `.

## Update 2026-12-04 (chat markup and quote replies)

Branch `feat/chat-markup` (plan 42, phase 1). No migration. Display only: nothing
changes in what is sent.

### Chat
- Chat markup from other apps (MeshCore Open) is rendered in channel, DM and room
  messages and in the chat popup: `**bold**`, `__italic__`, `_underline_`,
  `~~strike~~`, triple-backtick mono and colour tags `[r]..[/r]` (keys
  `lb bk gr r g b y o p w`). Colours map to theme tokens and follow the colourblind
  mode; black and white become the text colour or a chip. A span only opens when
  its closer follows; `snake_case`, dunder names in code and ASCII art stay as
  typed; URLs, mentions and coordinates are never split
  (`frontend/src/utils/chatMarkup.ts`, written fresh from the format rules).
- Quote replies (`@[Name] >fragment` on the first line) show the quoted message
  above the reply: the newest loaded message from that sender, before the reply,
  that starts with the fragment, with jump-to. Unmatched shows the fragment and
  "Quoted message not found here". MCOimg `reply_to` uses the same quote style.
- Search results, bookmarks, browser notifications and web push show the text
  without markers (`plainMessageText`, `app/chat_markup.py`).

### Settings
- **Render chat formatting** in Settings > Local Configuration (per browser, on by
  default). Off shows messages exactly as received, markers and quote line included.

## Update 2026-12-04 (Wireshark export)

Branch `feat/pcapng-export`, plan [40] phase 1. Frontend only, no migration. The
file layout is checked by unit tests; opening it in Wireshark with the dissector is
not verified.

### Packet history
- **Export pcapng** next to **Export CSV** saves the selected packets as a pcapng
  file for Wireshark with the community MeshCore dissector
  (aaronb/wireshark-meshcore): one frame per stored packet, link type 147
  (DLT_USER0, provisional upstream), a 6-byte radio header with the SNR (0 when
  unknown), times in whole seconds in storage order. Our own encoder, written from
  the published format (`frontend/src/utils/packetPcapng.ts`).

## Update 2026-12-04 (full node delete, skip nodes without location, send MCO pictures)

Branch `claude/node-cleanup-mco-picture-send-fbac59`. Migration `_175`. Picture
sending was only checked with the radio mocked; nothing was transmitted.

### Contacts
- Deleting a contact (single, from the chat header, contact info or repeater
  dashboard, and the bulk delete in Settings) now asks what to remove: **Remove
  contact only** (as before, the default) or **Remove everything about this
  node**, with an optional **Also delete its messages**. Everything removes its
  adverts, locations, telemetry, SNMP history, config history, path outcomes,
  links on either side, resolved names and radio sightings, so the node counts as
  new when it is heard again. Bot lists, sensor push and fleet entries are kept.
  Its messages are its DMs and its channel posts (by sender key), with their
  bookmarks and linked raw packets (`ContactRepository.purge`,
  `DELETE /api/contacts/{key}?scope=all&messages=true`, bulk `scope`/`messages`;
  `DeleteContactDialog`, `DeleteScopeOptions`).

### Settings
- **Skip New Nodes Without a Location** per type (Client, Repeater, Room, Sensor),
  next to Block Discovery. A new node of a checked type is only added when its
  advert carries a location (0,0 counts as none). Existing contacts keep updating;
  manual adds and radio contact sync are not filtered
  (`discovery_require_location_types`, migration `_175`,
  `app/services/discovery_filter.py`).

### Chat
- Send MCOimg v3 pictures to channels (as an MCO Advanced datagram) and to client
  DMs (as `im3:` text) from a new Picture button next to the message box. The
  picture is encoded in the browser by the upstream MIT encoder from
  HDDen/meshcore-open (vendored unchanged in `frontend/src/vendor/mcoimg/`, loaded
  only when the dialog opens), sized to fit the byte budget, previewed, and
  checked by our own decoder before it is sent (`POST /api/messages/picture`,
  `app/services/mcoimg_send.py`). Whether the MCO app sends DM pictures exactly
  this way is not verified.

## Update 2026-12-04 (observer poll readings, #411)

Receive side of the observer polling draft standard (CoreScope#2502), written from
`POLLING_PROTOCOL.md` sections 6.1, 6.3 and 6.4 on Dutch-MeshCore/MeshCore
`dmc-observer-poll-dev` (`23e685f1`). Migration `_174`. Not tried against a live
observer or broker; tested with the firmware's own signed test vectors.

### Integrations
- New integration type **Observer poll readings** (`observer_poll`, off until you add
  one): subscribes to `<prefix>/<IATA or +>/+/telemetry` and `.../pollkey` on a broker
  you choose and adds the signed repeater readings that DMC / agessaman observer poll
  firmware publishes to the repeater telemetry history. Receive only: nothing is sent
  on RF or published to the broker (`app/fanout/observer_poll.py`).
- Receiver rules from the standard: strict JSON (no duplicate keys, NaN or Infinity),
  exact field shapes and precision, the node-key Ed25519 signature over
  `corescope-reading/v2`, `sampled_at` no older than an hour and not more than 300 s
  ahead, and a replay drop per observer and repeater. Readings signed with the early
  `corescope-reading/v1` format are refused. The wire format lives in one module,
  `app/services/observer_poll_format.py`, so a change to the draft touches one file.
- The retained polling-key binding is checked with both signatures and stored per
  observer; each stored reading records whether its polling key was backed by a
  verified binding at the time. Optional allowlist of observer keys; with none set,
  any observer whose signature verifies is accepted.
- Only readings of repeaters and room servers that are already contacts are stored.
  Claims (`.../polling`) and the HTTP coordination extension are not used.

### Repeaters
- Telemetry history rows from observer polls carry `source: "observer_poll"` and the
  observer's key, name, SNR / RSSI to the repeater, login access and key status; the
  telemetry chart tooltip shows them. The integration editor lists the observers seen,
  with their reading counts and binding state (`GET /api/fanout/observer-poll/observers`).

## Update 2026-12-03 (MeshCore 1.19 parity, feat/meshcore-1-19-parity)

Checked against the MeshCore 1.19.0 source (`companion-v1.18.0...companion-v1.19.0`).
The companion link to the app did not change. No migration. Not tried on a 1.19
radio, repeater or sensor.

### Repeaters
- Live telemetry push on the repeater dashboard (under LPP Sensors): the same pane as
  sensors, for repeaters on firmware 1.19+. Needs a read-only or admin login; the
  repeater grants at most an hour, so the backend renews about hourly (each renewal
  transmits). A 1.18 repeater does not answer; the pane says so and retries every
  15 minutes while push is on (`app/routers/sensor_push.py`,
  `app/services/sensor_push.py`, `SensorPushPane`).
- Settings editor: read-only login password `ro.password` (firmware 1.19+; older
  firmware shows it empty). The repeater refuses a value equal to the admin or guest
  password. Clearing it is console only (`set ro.password`).
- `ro.password` is masked in the logs like the other passwords, read by the fleet
  device CLI on 1.19+, and stored in the fleet vault as its own kind.

### Sensors
- Movement push (firmware 1.19+): tick the `gps` channel and enter a distance in
  metres; the sensor pushes when it moves further. Takes 11 of the 14 bytes. Needs an
  admin login (the sensor refuses it for read-only and guest logins).

### Console and chat
- Command suggestions: `ro.password`, `get/set advert.loc`, the reworked `gps`
  commands (`fix`, `once`, `period`, `firstfix`, `fix_stats`, `guard`, `fence`, `ref`)
  and the companion's `ble.name`, `adc.multiplier`, `buzzer`, `gps` and `ui.*`.
- Channel data from Road Events (0x0150), Knit (0x0160) and MeshTrax (0x0170) is
  named in the chat placeholder.

## Update 2026-12-01 (dependency updates, chore/dependency-upgrades-2026-12-01)

Every dependency moved to its newest release that the rest of the toolchain
supports. No migration, no new direct dependency. Tested without a radio;
`meshcore` 2.3.22 is not tried on hardware.

### Backend (`pyproject.toml`, `uv.lock`)
- `meshcore` pin 2.3.19 to 2.3.22: releases a dropped Bluetooth link, checks frame
  lengths before reading, reports an unreadable reply as an error instead of a
  timeout, keeps message text, PINs and commands out of its log, and writes contact
  names and positions back unchanged.
- It no longer reads the radio's settings before changing one that shares a frame
  with others (advert location, multi ACKs, telemetry modes, manual add), but fills
  them in from the copy read at connect. `radio_commands.refresh_self_info` reads
  them first, so a change another app made on the same radio is not undone. When
  that read fails, nothing is written.
- Sensor push keeps the readings before one it cannot decode; before, the whole push
  was lost (`sensor_push.parse_push`).
- `uv lock --upgrade`, 19 packages: httpx 0.28 to 0.29, uvicorn 0.55, apprise 2.3,
  pycryptodome 4.7, boto3 1.44.17, certifi 2026.11.20. `uv.lock` written by uv 0.13.11.

### Frontend (`frontend/package.json`, `tests/e2e/package.json`)
- Vite 8.3 to 8.4 (adds the optional, Windows-only `napi-windows-process-start-time`),
  maplibre-gl 6.20, deck.gl 9.4.2, lucide-react 1.85, mqtt 5.17, recharts 3.11.3,
  eslint 10.16, typescript-eslint 8.74, Vitest 5.1.2, Playwright 1.65.2.
- `cross-spawn` 7.0.6 to 7.1.2 (eslint tooling): fixes GHSA-ghv9-86vm-4v8m, command
  injection on Windows.
- **TypeScript stays on 6.0.3.** `typescript-eslint` 8.74.0 still requires `<6.1.0`.
- `npm audit`: still open are `image-size` and `fflate` through deck.gl and
  loaders.gl; the only offered fix is a downgrade to deck.gl 9.1.0.

### CI
- `astral-sh/setup-uv` 10.3.3 to 10.4.1.

## Update 2026-12-01 (DMC filter, web push and page loading fixes; fix/fork-check-2026-12-01)

No migration, no new dependency.

### Fleet config (`fleet_device_cli.py`)
- `filter channel list` of newer DMC firmware marks an entry that matches on the
  hash byte alone as `#test (5c hash)`. The whole text was read as the channel's
  name; now the name is read. The config file has no place for the mode, so an
  entry that is already on the device keeps its mode.

### Host repeater (`host_repeater_engine.py`, `host_repeater_settings.py`, `HostRepeaterSettings.tsx`)
- With the malformed scan on, a private channel whose hash byte equals Public's
  (`11`, about 1 in 256 channels) was dropped as malformed. A packet that Public's
  key cannot open is no longer judged.
- A channel can be blocked by name (`#name` or `Public`). The packet must then also
  verify with that channel's key, so other channels on the same hash byte pass.
  Existing entries keep blocking on the hash byte and are marked "hash only".
  Settings that hold a name entry cannot be read by an older build.

### Web push (`push/send.py`)
- Messages are sent with a TTL of 24 hours instead of 0, so the push service can
  hold them for a device that is offline. Edge's push service rejects a TTL of 0.

### Page loading (`PageErrorBoundary.tsx`)
- A page that cannot be loaded, for example in a tab left open across an update,
  shows a message with a Reload button. Before, the whole app went blank. The rest
  of the app keeps working.

## Update 2026-11-29 (Filter menu stays inside the chat; fix/chat-filter-menu-overflow)

Reported by Richard. No migration, no new dependency, frontend only.

### Channel chat (`MessageList.tsx`)
- The **Filter messages** menu no longer runs past the bottom of the chat. When
  it does not fit, it takes the height that is there and scrolls, so the last
  options (Hide bots, Bookmarked only) can always be reached.

## Update 2026-11-29 (MCO Advanced: messages, vector pictures and the right sender; fix/chat-filter-menu-overflow)

Reported by Richard. Receive only. No migration, no new setting, no new
dependency. Adds a 0.9 MB language model file that is read on first use (about
9 MB of memory once an MCMP message arrives).

### Ingest (`app/message_codec.py`, `app/mcotxt.py`, `app/mcmp.py`, `app/mcoimg_v4.py`, `services/messages.py`)
- **Compressed text from MCO Advanced is readable**: MCOtxt v1 (`mct:` text and
  GRP_DATA `0x0120`/`0x31`), MCMP v3 (`mcmp3:` and `0x0120`/`0x20`) and MCMP v2
  (`mcmp2:` and GRP_DATA `0xFFF1`), in channels, DMs and rooms. A datagram
  becomes a normal channel message with the time the sender put in it. A reply
  shows as `@[Name]` in front of the text. Text that does not decode stays as
  it was. MCMP signatures are read but not checked.
- **MCOimg v4 vector pictures** (GRP_DATA `0x0120`/`0x14` and `im4:` text) are
  drawn. The backend renders an SVG (`Message.mcoimg.svg_base64`) that the chat
  shows through an `<img>`. Text in a picture uses a font of the viewer, so it
  can look slightly different from the sender's app. `mcoimg.reply_to` names
  who the picture answers. Output is capped, so a small packet cannot describe
  an endless drawing.
- **Sender**: every MCO Advanced datagram takes its sender from the packet, also
  when the contents cannot be read. The placeholder names the subtype
  (`sub=0x..`) and the payload is kept in `messages.app_payload`.
- Not decoded: MCOimg v1/v2 (`0xFFF0`, `im:`) and the meshcore-open image codec
  (`0xAE1C`). Rows stored before this version stay placeholders.

### Channel chat (`MessageList.tsx`, `BookmarksView.tsx`, `utils/messageImage.ts`)
- A channel message without a sender shows **Unknown**. It used to show the
  first 8 characters of the channel key, which on a private channel is part of
  its secret.

## Update 2026-11-26 (Wardrive HUD warmer / colder trend; feat/wardrive-hud-signal-trend)

No migration, no new dependency, frontend only. Nothing new goes over the air.

### Wardrive page (`wardrive/trend.ts`, `wardrive/screen/Hud.tsx`, `wardrive/WardriveApp.tsx`)
- The HUD shows whether the shown sender's signal is getting stronger or weaker:
  an up arrow with the dB gained, a down arrow with the dB lost, or a flat arrow
  for steady, next to the dBm.
- Median of the sender's last 3 readings against the median of the 3 before;
  less than 3 dB is steady; needs 6 readings; a silence of more than 10 minutes
  between two readings starts the count again.

## Update 2026-11-24 (Bot lists tab on the Spam Guard page; feat/bot-lists-spam-guard-tab)

Request from Richard. No migration, no new dependency, frontend only.

### Spam Guard page (`SpamGuardView.tsx`, `SettingsLocalSection.tsx`, `AppShell.tsx`)
- Everything about bot lists (Hide bots in chat, the lists with Block
  forwards, import, subscribe, export, Never a bot) moved from Settings >
  Local Configuration to a new **Bot lists** tab on the Spam Guard page.
- Bot lists still work without Spam Guard. While Spam Guard is switched off
  the page shows only the Bot lists tab. Settings keeps a short Bot lists line
  with **Open bot lists**, which opens that tab (`utils/spamGuardNavigation.ts`).
- Texts that pointed to Settings for bot lists now point to the tab.

## Update 2026-11-24 (companion bridge: every companion command, #388; feat/companion-bridge-full)

For EV-Mesh (Elektr0Vodka/EV-Sentinel#102) and other companion apps sharing
RTFM-EV's radio. No migration, no new dependency. On-air behaviour not checked
on hardware yet.

### Companion bridge (`app/companion_bridge/commands.py`, `server.py`, `frames.py`)
- **Every companion command is carried out by RTFM-EV** instead of answered
  "unsupported": adverts, login and logout, status, telemetry, binary and
  anonymous requests, remote and own CLI, trace, path discovery, contact and
  channel changes, radio settings, tuning, custom vars, flood scopes, stats,
  battery, device time, contact export/import/share, signing, channel/control/
  raw data, raw packets, key export and import, reboot and factory reset.
  RTFM-EV stays the only program on the radio: state changes go through the
  same code as the web UI (so contacts, channels and radio settings stay in
  step), radio-only commands run under RTFM-EV's radio lock and the radio's
  answer is handed back unchanged.
- **Radio pushes reach the apps** as the radio sends them (adverts, path
  updates, login results, status/telemetry/binary/path responses, trace, RX
  log, control and raw data). Contact deleted is sent when RTFM-EV deletes a
  contact; the radio's own contact-cache pushes are not passed on.
- **`DEVICE_INFO` reports the radio's real protocol version** (14 only while
  it is unknown) and 40 channel slots; a free slot reads as a blank channel,
  like the firmware, so an app can add a channel.
- Requests answered by a push keep the radio lock until the answer arrives,
  because the firmware keeps one pending request at a time.
- `MESHCORE_COMPANION_BRIDGE_ALLOW_SEND=false` refuses everything that changes
  or transmits, plus signing and key export. Key export also needs
  `MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT`.

### Docs
- README_ADVANCED: what the bridge carries out, with the warning next to key
  export/import, reboot and factory reset (no password: trusted network or
  VPN only). Settings help text and manual (EN/NL/DE) updated.

## Update 2026-11-24 (chat on a phone in portrait, #390; fix/mobile-message-layout)

Reported by Recte in #390. No migration, no new dependency, no new strings.

### Chat (`MessageList.tsx`, `MessageRowActions.tsx`, `map/controls/breakpoints.ts`)
- On a touch screen narrower than 640 px (a phone in portrait) the message
  actions no longer sit in a column beside the message. They took about half
  the width, so the text wrapped every few words, the time broke over two
  lines ("07" / ":52") and badges ran under the icons. Now only **Reply**
  stays beside the message; React, Mark unread, Bookmark, Spam, Bot list,
  Share and Delete sit in a row under it, lined up with its edge (left for received,
  right for sent), with bigger tap targets (32 px) that wrap onto a second
  line when there are many.
- A long sender name wraps, and the time with its hop count and badges moves
  to the next line as one unit instead of breaking inside it.
  The SMAZ and bookmark icons are part of that unit. The bookmark note box
  opens from the left edge under a received message, so it stays on screen.
- MCEU (cards) layout: Reply stays in the card header, the other actions close
  the chip row on the right, so a sender name no longer shrinks to a few
  letters.
- Landscape phones, tablets and desktop keep the old layout (checked against
  screenshots taken before the change: identical).

## Update 2026-11-24 (Message bookmarks; feat/message-bookmarks)

Idea from meshcore-open (zjs81/meshcore-open#662), built fresh for RTFM-EV.
Migration `_173`. No new dependency. Nothing is sent over RF.

### Messaging (`app/routers/bookmarks.py`, `app/repository/bookmarks.py`, `BookmarksView.tsx`, `MessageRowActions.tsx`, `MessageList.tsx`)
- **Message bookmarks.** Bookmark any stored message from its row actions and
  add an optional note (up to 500 characters). Bookmarked messages show a
  bookmark icon in chat, with the note as tooltip.
- **Tools > Bookmarks** (`#bookmarks`) lists every bookmark, newest first: click
  one to jump to it in its chat, edit the note, remove it, or export all
  bookmarks as Markdown or CSV.
- **Bookmarked only** in a chat's filter menu shows that chat's bookmarks,
  including ones far back in history.
- Changes show in every open tab (WS `message_bookmark`).
- Stored in a new `message_bookmarks` table (migration `_173`). Message
  retention keeps bookmarked messages and their raw packets; the retention
  confirmation says so. Deleting a message removes its bookmark.

## Update 2026-11-24 (MCOimg v3 pictures in channel chat, #391; feat/mcoimg-v3)

Receive only. Migration `_172`. No new dependency (PNG via stdlib `zlib`).

### Channel chat (`app/mcoimg_v3.py`, `app/mcoimg_palettes.py`, `MessageList.tsx`)
- Pictures from MCO Advanced (HDDen's meshcore-open fork) show in the channel
  chat. Two forms: a GRP_DATA datagram with `data_type 0x0120` and
  `subtypeVersion 0x13`, and channel text that is exactly one `im3:<Base91>`
  token. They are drawn pixelated, scaled up to about 160 px, with size and
  byte count in the tooltip. A payload that does not decode shows "Image
  (could not decode)" and never breaks the message list. `im3:` quoted
  mid-sentence stays text.
- The decoder is a Python port of the upstream JS decoder (MIT, HDDen/
  meshcore-open `b04a0273`). Palette tables are generated unchanged from the
  Dart sources. The 39 upstream decoder fixtures run in
  `tests/test_mcoimg_v3.py`. The backend renders a PNG and sends it as
  `Message.mcoimg` (REST and WebSocket).
- A datagram row uses the sender name from the envelope (not the contact-prefix
  guess) and keeps `0x13 | body` in the new `messages.app_payload` column, so
  pictures also draw from history. Each send is its own row (the body starts
  with a per-send nonce) and repeats of one send collapse. `image_id` is the
  spec identity (MD5 with the nonce zeroed). Other `0x0120` subtypes and the
  legacy `0xFFF0`/`0xFFF1` keep the generic placeholder.

## Update 2026-11-24 (SMAZ compression indicator, feat/smaz-indicator)

Mirrors the optional compression indicator of meshcore-open BETA-99.0.4
(zjs81/meshcore-open#684). Migration `_171`, no new dependency.

### Messages (`app/smaz.py`, `app/services/messages.py`, `app/services/dm_ingest.py`)
- New column `messages.smaz` (migration `_171`): set at ingest when an
  incoming body arrived SMAZ-compressed (`s:<base64>`) and was decoded. Covers
  DMs (packet and fallback path), channel text from raw packets, and fallback
  and queued channel frames. Returned as `smaz` by the message API and the WS
  `message` event. Outgoing messages are never flagged. No backfill: stored
  rows already hold the decoded text, so messages from before this version
  stay unflagged.

### Chat (`MessageList.tsx`, `SettingsLocalSection.tsx`, `utils/smazIndicatorPreference.ts`)
- **Show compression indicator** (Settings > Local Configuration, off by default, stored in
  this browser): a small icon with a tooltip next to the message details of a
  message that arrived SMAZ-compressed. EN/NL/DE strings.
## Update 2026-11-24 (Ignore impossible hops in message paths; feat/prune-impossible-hops)

Frontend only. No migration, no new setting, no new dependency.

### Message path (`utils/pathUtils.ts`, `PathModal.tsx`)
- A hop whose prefix matches several repeaters drops the matches that are too
  far away to be that hop: farther than 250 km per RF link from the nearest
  located point on either side (the sender, our own radio, or a hop that
  resolved to one located repeater). Unknown or unlocated hops in between add
  250 km each. A hop narrowed to one repeater helps narrow its neighbours.
  Repeaters without a location are never dropped, and a hop that would lose
  every match keeps them all.
- The path dialog, its route map and the route share card use the narrowed
  list, so a prefix twin in another country no longer makes a hop ambiguous
  or stretches the map. The dialog shows "N other matches ignored: too far
  away for this hop" under such a hop (names on hover).
- Same idea as meshcore-open's path map change (zjs81/meshcore-open#687),
  built separately for RTFM-EV.

## Update 2026-11-24 (Copy reverse path; feat/copy-reverse-path)

Like the "copy reverse path" button in MeshCore Companion App 1.52.0. No
migration, no new dependency.

### Message path view (`PathModal.tsx`, `utils/pathUtils.ts`)
- Each received path has a **Copy reverse path** action next to **Map route**.
  It copies the hops in reverse order (the route back to the sender) as
  comma-separated hop IDs, e.g. `f13e,ae92`, the format the contact's
  **Routing Override** field accepts. 1, 2 and 3 byte hop IDs stay whole.
- Disabled, with the reason as a tooltip, for a direct (0-hop) path and when
  the hop size cannot be derived (legacy entries without a hop count), instead
  of guessing 1-byte hops. Not shown on echoes of your own channel messages.
- Copying also works on a plain-http address such as `http://192.168.x.x:8000`
  (reported by Richard in Firefox): the browser has no clipboard API there, so
  `utils/clipboard.ts` falls back to a hidden textarea and `execCommand('copy')`.

## Update 2026-11-24 (Spam Guard Trusted names switch; feat/spam-trusted-names-switch)

Request from Richard. No migration (the switch is a field in the stored Spam
Guard settings document), no new dependency.

### Spam Guard (`app/spam/settings.py`, `app/spam/detector.py`, `SpamSettingsTab.tsx`)
- **Use the Trusted names list** switch (`trust_allow_senders`, default on),
  next to the existing **Trust the names of stored contacts** switch, against
  spam that echoes a trusted name. Off: the names on the list are not trusted
  (`trusts()`), are left out of the known-people rule (`known_names()`) and do
  not open a blocked route (`user_allowed`). The list is kept and stays
  editable, so switching back on restores it. Names Spam Guard learnt as known
  by itself stay known. Stored settings without the field load with it on.

## Update 2026-11-21 (Mesh Health charts, duplicate scope; feat/mesh-health-charts-dedupe-known)

Two requests from Richard. No migration, no new dependency.

### Mesh Health (`MeshRequestsPanel.tsx`, `MeshFilterStatsPanel.tsx`, `meshHealthShared.tsx`)
- The Requests volume chart and the Spam & bots trend chart use the My Node
  chart axes: dashed grid lines with 0 / half / max on the left, and a start,
  middle and end time under the chart (`ChartYGrid`, `ChartTimeAxis`). The
  Requests chart had no times; the Spam & bots chart had only start and end.
- The Spam & bots trend chart gets a hover tooltip like the Requests chart:
  the bucket time and the Spam / Malformed / Duplicates / Bots values (counts,
  or percentages in Share mode).

### Spam Guard (`app/spam/detector.py`, `app/spam/settings.py`)
- **Block repeats from** has a fourth choice: **Everyone except known people
  and trusted names** (`dedupe_scope: except_known`). Copies sent by known
  people, trusted names and trusted contacts make no duplicate rule, and the
  duplicate rules it makes let known people through (`gated()` is true for
  them, so the rendered rules carry the known-people allow rule). Fewer wrong
  holds, fewer rules. Changing the scope still drops the old duplicate blocks.

## Update 2026-11-19 (Home Assistant add-on, alpha, feat/ha-addon)

No migration.

### Home Assistant add-on
- **RTFM-EV as a Home Assistant add-on (alpha).** Add-on repository
  `Elektr0Vodka/RTFM-EV-hassio` with **RTFM-EV** (releases) and
  **RTFM-EV (edge)** (every merge to `main`). Opened through HA Ingress, TCP
  radio set on the add-on's Configuration tab, data in the add-on's own storage.
  New add-on mode (`MESHCORE_HA_ADDON=true`, `app/ha_addon/`) reads
  `/data/options.json` and asks the HA Supervisor for the Ingress path, since
  Ingress sends no prefix header; the web manifest and the wardrive cookie use it.
  In add-on mode only Home Assistant Ingress may use the app (other add-ons
  could otherwise reach the unauthenticated API); option `allow_direct_access`
  lifts that.
- **Import from the RemoteTerm add-on.** Settings > Database > Import from
  RemoteTerm lists HA backups that hold the RemoteTerm add-on, can make one,
  and stages the import through the normal restore (applied on add-on restart,
  current database saved first). The database is read together with its WAL,
  as a running add-on keeps most rows there. Encrypted backups and RemoteTerm
  schemas above 63 are refused. A banner offers the import once while the
  database is empty.

### Fixes
- The wardrive page address in Settings stays under a sub-path proxy.

### Build
- The published image is built for amd64 and arm64. Main builds also get
  `edge` and a numbers-only add-on version (`3.18.0.0.2.<run>`); a release tag
  `v<version>` builds `<version>`, its numeric form (`3.18.0.0.3`) and `stable`.
  Home Assistant only offers an update when it can order the versions, which
  it cannot do with `-EV.x`. Publishing from any other branch is refused. CI
  then points the matching add-on at the new image (needs secret
  `HA_ADDON_REPO_TOKEN`). The frontend stage builds on the runner's own
  architecture.

## Update 2026-11-19 (dependency updates, chore/dependency-upgrades-2026-11-19)

Every dependency moved to its newest release that the rest of the toolchain
supports. No migration, no feature change, no new dependency. Tested without a
radio; `meshcore` 2.3.19 is not tried on hardware.

### Backend (`pyproject.toml`, `uv.lock`)
- `meshcore` pin 2.3.17 to 2.3.19. `get_contacts` now keeps waiting while
  contacts are still arriving (we call it in `radio_sync.py`,
  `channel_set_apply.py` and the debug router; no code change needed). Serial
  connect no longer sets DTR/RTS by default: it tries the port as it is, then
  DTR on, then DTR inverted, with a 1 s pause between tries. A radio that
  needs DTR changed may now take longer than the 3 s serial auto-detect probe
  (`test_serial_device`); not tried on hardware.
- `uv lock --upgrade`, 19 packages: FastAPI 0.162 to 0.165 (new optional body
  and form size limits, off unless configured), apprise 2.1 to 2.2, paho-mqtt
  2.1 to 2.2, pycryptodome 4.2 to 4.5, pydantic 2.14.4, bleak 3.1, boto3 1.44,
  pytest-asyncio 1.5, ruff 0.17.6. `uv.lock` written by uv 0.13.9.
- ruff 0.17.6 flags a nested `if` in the ACK branch of
  `app/packet_processor.py` (SIM102); merged into the `elif`, same behaviour
  (it is the last branch).

### Frontend (`frontend/package.json`, `tests/e2e/package.json`)
- maplibre-gl 6.16 to 6.19, recharts 3.10 to 3.11, lucide-react 1.66 to 1.76,
  Vite 8.3.8, Vitest 5.1.1, eslint 10.15, prettier 3.10.1, Tailwind 4.3.5,
  typescript-eslint 8.73.0, `@testing-library/jest-dom` 7 to 8 (needs Vitest
  5), jsdom 30 to 31, Playwright 1.65.1.
- jsdom 31 writes `translate(Xpx, 0px)` back as `translate(Xpx)`. The
  wardrive `MovablePanel` test read both numbers from that string; it now
  treats a missing y as 0. The component is unchanged.
- **TypeScript stays on 6.0.3.** `typescript-eslint` 8.73.0 still requires
  `<6.1.0`.
- `npm audit`: the `minimatch` advisory (eslint tooling) is gone. Still open:
  `image-size`, `fflate` and `texture-compressor` through deck.gl and
  loaders.gl; the only offered fix is a downgrade to deck.gl 9.1.0.

## Update 2026-11-19 (export for original Remote Terminal, feat/upstream-db-export)

No migration.

### Data and backup
- **Download for original Remote Terminal** in Settings > Database
  (`GET /api/backup/download/upstream`) builds a database in the exact schema of
  original Remote Terminal for MeshCore 3.17.1 (schema version 63), for anyone
  switching back. Only upstream's tables and columns are copied; every row is
  kept, so messages hidden here show there as normal messages. The schema ships
  as `app/services/upstream_schema_3_17_1.sql`, generated from a fresh database
  made by upstream's own code.

## Update 2026-11-13 (packet history channel, trusted name lists, feat/packet-feed-trusted-names)

Migration `_170`, next free `_171`.

### Packets
- **Packet history** titles a decrypted channel message as the live feed does:
  `GT from <sender> in <channel> via ...`. The history and recent endpoints
  now fill `decrypted_info` from the linked message and its channel.

### Chat
- **Hide duplicates** in the chat filter menu hides the messages that carry
  the Duplicate marker (caught by Spam Guard duplicate suppression). Your own
  messages stay. Migration `_170` adds the saved setting
  (`app_settings.hide_duplicates`). Unread counts and notifications do not
  follow it.

### Spam Guard
- **Remember spam texts for** is set in hours (0 to 168) instead of days, so
  half a day is possible. A saved days value is read as hours times 24
  (`spam_text_days` became `spam_text_hours`), also in saved profiles.
- **Trusted contacts**: the name of every stored client contact heard by
  advert counts as a trusted name (the most recently heard 2000). The list
  follows the contacts by itself, is shown in Settings > Exceptions, and can be
  switched off (`trust_contacts`). Names can be faked and anyone can send an
  advert, so the list has a warning. A contact name does not open a blocked
  route by itself; only a name on your own Trusted names list does that.
- **Never-trusted names**: a new exception list. A name on it is never learnt
  as a known name and never trusted, also not as a contact, so it stays off
  the Known people list and always counts as new. It is not blocked.
- **Known people**: **Trust** became **Add to Trusted names**, and a trusted
  name leaves the Known people list (it is on the Trusted names list in
  Settings). **Never trust** is new on each row.
- **Settings back to defaults** keeps the Trusted names and Never-trusted
  names lists. Forget what was learnt already kept them.

## Update 2026-11-04 (malformed: sender clock ahead, feat/malformed-clock-ahead)

Migration `_169`, next free `_170`.

### Chat
- **Hide malformed** also hides channel messages from a sender clock running
  ahead: stamped more than N minutes after they were received (Settings >
  Radio-App Management > Contact Management, **Malformed: sender clock
  ahead**, default 60, 0 = off). Migration `_169` adds the setting and flags
  stored messages with the default; saving the limit checks stored messages
  again and open browsers reload the chat (`malformed_applied` event). They
  count as reason `clock` in the Spam & bots statistics, and for Spam Guard's
  malformed signal when that is on.

## Update 2026-11-04 (message details + age limit, feat/message-details-age-future)

### Chat
- The message route dialog (opened from a message's hop count or tick) has a
  **Details** block: the sender's own send time next to the receive time, hop
  count, path hash size and region. The send time is shown as the sender
  stamped it; when it is a minute or more off the receive time it says by how
  much (for example "sender clock 2d 8h ahead"). Outgoing messages show the
  send time and path hash size only.

### Host repeater
- The DMC filter's message age limit (`filter_age_minutes`) now also drops
  group texts stamped more than the limit in the future. The DMC firmware's
  `MessageAge::tooOld` lets every future stamp through and leaves it to the
  malformed scan's one-week window, so a sender clock days ahead slipped past
  the limit. This is a deliberate deviation from the firmware.

## Update 2026-11-04 (Spam Guard bots-only channels, feat/spam-guard-bots-only-channel)

Block only listed bots on a channel, without spam detection there. No
migration: the setting is stored in the Spam Guard settings document.

### Spam Guard
- Each protected channel has a **Detect spam here** checkbox
  (`ProtectedChannel.detect`, on by default, so existing setups are
  unchanged). Unticked, the channel is bots only: Spam Guard no longer reads
  its messages, so it makes no duplicate, flood, repeat or other automatic
  blocks for it and flags nothing there as spam. **Block listed bots here**
  still gives it the bot list rule, and a block made by hand for all
  protected channels still covers it.
- Known people are no longer learnt from the stored chat of a bots-only
  channel, and an evidence replay leaves its messages out, so a replay of the
  unsaved settings shows the effect of unticking the box.
- Requested on Discord: a bot channel such as #test kept getting duplicate
  rules although it carries no spam traffic.

## Update 2026-11-04 (antenna test, feat/antenna-test)

Compare antennas on the connected radio by tracing nearby nodes. Migration
`_168`, next free `_169`.

### Trace
- The Trace page has two tabs: **Path trace** (the existing loop trace) and
  **Antenna test**. A test run sends direct (zero-hop) traces to the selected
  repeaters and room servers, round by round, with a pause between traces
  (default 3 traces per node, 2 s pause). Each trace records how well the node
  heard you (TX, remote SNR) and how well you heard it (RX, local SNR); a trace
  with no answer counts as a missed reply. Any other error, such as the radio
  disconnecting, stops the run and offers to save what ran.
- Nodes whose latest heard advert came in direct (0 hops) are selected by
  default. Companions are not offered: firmware only answers a trace when the
  node forwards packets.
- Each run is saved under the antenna name you enter, with optional notes. The
  report shows nodes that replied, reply rate and average TX/RX SNR, plus a
  per-node table with min and max. Tick two or more saved runs to compare them
  node by node; the best value per row is highlighted.
- The browser sends the traces through the existing
  `POST /api/contacts/{key}/trace`, so leaving the Trace page stops a run.
  New `GET/POST /api/antenna-tests`, `GET/DELETE /api/antenna-tests/{id}`
  store runs and compute reports (`antenna_test_runs`, `app/antenna_test_report.py`).

## Update 2026-11-01 (wardrive build font notices, fix/wardrive-font-notices)

No change to the app.

### Frontend build
- `vite.wardrive.config.ts` marks `/fonts/` URLs as external, so Vite no longer
  prints a "didn't resolve at build time" notice for each of the 19 fonts in the
  wardrive build. The `wardriveFonts` plugin still points them at the copies
  under `/wardrive/fonts/`.

## Update 2026-11-01 (hide by name pattern, feat/hide-by-name-pattern)

Some senders change their name with every message (`Adriaan257`, `Adriaan502`),
so Blocked Names cannot catch them. Migration `_167`, next free `_168`.

### Chat
- New chat filter **Hide by name pattern**, next to Hide malformed. Patterns are
  regular expressions in Settings, under Contact Management, one per line: at
  most 16, 128 characters each. A pattern has to match the whole name and
  ignores case.
- Matching incoming channel messages are flagged on arrival
  (`messages.name_filtered`). With the filter on they are hidden in chat and
  stay out of unread counts, mentions, Web Push and unread summaries. Nothing is
  deleted, and your own messages are never hidden.
- Saving the list re-checks stored messages; browsers reload on the new
  `name_filter_applied` event. An invalid pattern is refused with a 400.
- Not covered: the chat popup window, like the other server-side chat filters;
  the raw packet feed; Spam Guard scoring.

## Update 2026-11-01 (test fix after pytest 9.2, fix/health-tests-radio-proxy)

No change to the app. Fixes the `backend-checks` failure on `main` after the
dependency update.

### Tests
- pytest 9.2 `monkeypatch` reads the target's own `__dict__`. On the
  `RadioRuntime` proxy that is empty, so undoing a patch deleted the attribute
  from the real `RadioManager`. Three tests in `test_health_mqtt_status.py` left
  it without `firmware_ver_code` and other fields, which failed a later test on
  the same xdist worker. They now patch the real manager.

## Update 2026-11-01 (dependency updates, chore/dependency-upgrades-2026-11)

Every dependency in the repo moved to its newest release that the rest of the
toolchain supports. No migration, no feature change, no new dependency. Tested
without a radio; `meshcore` 2.3.17 is not tried on hardware.

### Security
- `certifi` 2026.7.22 to 2026.10.23: drops the emSign root CAs with compromised
  intermediate keys (PYSEC-2026-4320).
- Frontend lockfile refreshed, which clears the npm advisories for `undici`,
  `zod`, `moment` and `@humanfs/node`.
- Still open in `npm audit`, no fix upstream: `image-size`, `fflate` and
  `texture-compressor`, pulled in by deck.gl's loaders.gl packages, plus
  `minimatch` in the eslint tooling. Their code was not found in the built
  bundle (string search).

### Backend (`pyproject.toml`, `uv.lock`)
- `uv lock --upgrade`, 43 packages. Largest steps: FastAPI 0.143 to 0.162,
  Starlette 1.7 to 1.10, apprise 2.0 to 2.1, pydantic-settings 2.15 to 2.16,
  multidict 6 to 7, pycryptodome 3.24 to 4.2. We only use AES-ECB from
  pycryptodome.
- `meshcore` pin 2.3.16 to 2.3.17: fixes an import failure in messaging
  commands on Python 3.10 and 3.11.
- Tooling: ruff 0.16 to 0.17, pytest 9.1 to 9.2. `uv.lock` is now revision 5,
  written by uv 0.13.6 to match the Docker image.

### Frontend (`frontend/package.json`, `tests/e2e/package.json`)
- All direct dependencies to latest: maplibre-gl 6.13 to 6.16, deck.gl 9.4.0
  to 9.4.1, three 0.186 to 0.187, emojibase-data 17 to 18, lucide-react 1.54 to
  1.66, Radix packages, React 19.3.1, Vite 8.3.5, Vitest 5.0.5, Playwright
  1.64.1.
- **TypeScript stays on 6.0.3.** `typescript-eslint` 8.72.1 still requires
  `<6.1.0`, and lint is a CI gate.

### Build and CI
- `astral-sh/setup-uv` v10.3.0 to v10.3.3.

## Update 2026-11-01 (Observer web config over the LAN, plan 32 Phase 4, feat/fleet-lan-webconfig)

No migration, no new dependency, no new environment variable. Needs the key vault switched on and unlocked. Built and tested against answers hand-built from the observer firmware's web config source; not yet tried on a real observer.

### Fleet
- **Web config (LAN).** The Configs block of an asset has a "Web config
  (LAN)" part for a DMC observer. Give the node's LAN address; the server
  reads its settings through the observer's web config and can apply a stored
  config to it, logging in with the node's admin password from the key vault
  (store it there as kind "admin password").
- **Read** shows the node and can store what the web config shows as a
  snapshot. That is not a full backup: the web config shows no packet
  filter, region, hardware, alerts, guest password, private key or owner info,
  and hides the Wi-Fi and broker passwords.
- **Apply** works as over the cable: every difference and every command first,
  a confirm, then one command at a time. Each is its own save on the node; the
  server waits for its result and reads the setting back, and the apply stops
  at the first unexpected answer and writes the log. What the web config
  cannot set is listed and left out (the private key and the guest password
  among them: use the cable). A password the web config hides is only set when
  the node has none. The radio settings need their own tick. The node is never
  told to restart, and the web config's command terminal is never used.
- **Checks before each call:** the address must be a LAN address (10/8,
  172.16/12, 192.168/16, fc00::/7; a name must resolve only to those), the web
  config must be in LAN mode, and the node's public key must start with the
  node id it reports.
- **Start and stop the web config** over the radio: two buttons that each send
  one CLI command (`start webconfig`, `stop webconfig`) to the node, only on a
  second, confirming click. Log in to the node on its repeater page first. On
  an observer without Wi-Fi settings, start opens its setup access point,
  which has no login. LAN mode runs until it is stopped.
- **Security:** the web config is plain HTTP, so the admin password crosses
  the LAN unencrypted, as it does from the web config's own page.

## Update 2026-11-01 (remove vendored meshcore-decoder copy, chore/drop-vendored-meshcore-decoder)

### Build and CI
- Removed `frontend/lib/meshcore-decoder/` (104 files): a vendored copy of
  `@michaelhart/meshcore-decoder` 0.2.7 with its own `package.json` and a
  prebuilt `dist/`. It was added in `f472ff7c` (2026-03-08) as a `file:`
  dependency and went unused the same day, when `77523c1b` switched
  `frontend/package.json` to the published
  `npm:meshcore-decoder-multibyte-patch` and dropped the Dockerfile `COPY`
  line. Nothing references the directory: not `package.json`, the lock file,
  the TypeScript, Vite, Vitest or ESLint config, the Dockerfile, the workflows,
  `scripts/` or `pkg/aur/PKGBUILD`.
- The decoder the app uses is unchanged and comes from the npm registry. No
  dependency, lock file, feature or migration change. The source archive in
  the release zip (`git archive` in `scripts/build/package_release_artifact.sh`)
  no longer carries the directory.
- Checked with the directory gone: `npm run lint`, `npm run format:check`,
  `npm run test:run` (443 files, 4321 tests), `npm run build`.

## Update 2026-11-01 (ghost messages in the wrong channel, fix/unscoped-ghost-messages)

No migration, no new dependency. Backend only. From Richard: messages from one
channel showed up a second time in another channel, marked Unscoped and without
a path.

### Receiving
- A message the radio hands over from its queue names only a channel slot. On a
  TCP radio every channel send shares slot 0, and the app kept the channel that
  slot held at connect. After a send to another channel, that channel's incoming
  messages also landed in the old one. The app now records every slot write.
- The slot is read when the frame arrives, so a send during the 3 second wait
  cannot move a message to another channel.
- A queued copy of a message another channel stored in the last 60 seconds is
  skipped, whatever caused the slot to be wrong.
- Ghost rows stored before this fix stay until they are deleted by hand.

## Update 2026-10-24 (Offenders page size on Spam & bots, fix/offenders-page-size)

No migration, no new dependency. Frontend only. From Richard: the Offenders
list could get very long.

### Mesh Health
- The Offenders tables on the **Spam & bots** tab get a **Show max rows**
  selector (10, 25, 50, 100, All). The tables already paged by the shared Mesh
  Health page size (default 50), but it could only be changed on the Adverts and
  Power Outage tabs. It is the same saved setting, so a change here also applies
  there.

## Update 2026-10-24 (companion bridge for MeshCore apps, feat/companion-bridge)

No migration, no new dependency. New environment variables
`MESHCORE_COMPANION_BRIDGE_ENABLED` (off), `_HOST` (127.0.0.1), `_PORT` (5000),
`_ALLOW_SEND` (true), `_MAX_CONTACTS` (500).

### Integrations
- **Companion bridge**: the MeshCore app (or another companion protocol
  client) connects to RTFM-EV over TCP as if it were a WiFi companion radio.
  It gets the radio's identity, RTFM-EV's contacts and channels and the
  messages RTFM-EV receives, and its direct and channel messages go out
  through RTFM-EV (a delivered DM is confirmed back to the app). Changing
  radio settings, channels or contacts, keys, reboot, adverts, logins,
  telemetry and CLI are refused. Off by default; listens on 127.0.0.1:5000
  unless set otherwise. No password: trusted networks only. Status in
  Settings > Radio-App Management.

## Update 2026-10-24 (channel data send + missing-messages notice, feat/channel-data-send-rx-gap-notice)

No migration, no new dependency.

### Messaging
- **Send channel data (developers)** at the bottom of a channel's info panel:
  floods a binary datagram (GRP_DATA) with a data type (hex, 0001-FFFF) and
  up to 165 bytes of hex payload. New endpoint `POST /api/messages/channel-data`.
  Transmits; nothing is stored.

### Radio
- **"Some messages may be missing"**: when the radio's message queue is full
  as RTFM-EV connects (16 messages on most boards), a warning says that
  channel messages heard while the app was not connected may be lost; the
  radio drops the oldest channel messages first when its queue is full.

## Update 2026-10-24 (radio queue on the Performance page + metrics endpoint, feat/radio-queue-metrics-endpoint)

No migration, no new dependency. New environment variable `MESHCORE_METRICS_ENABLED` (off).

### Performance
- **Radio queue now** (Performance > Radio link and the Overview card): which
  operation holds the radio right now and which ones wait for it, with how
  long. Read-only.

### Integrations
- **Metrics endpoint**: with `MESHCORE_METRICS_ENABLED=true`,
  `GET /api/metrics` serves Prometheus text: the radio and its queue, stored
  counts, the newest telemetry of every tracked node with its LPP sensors, and
  MQTT counters. Off by default (404).

## Update 2026-10-24 (Community MQTT: payload type filter, offline queue, broker refusals, feat/community-mqtt-queue-filters)

No migration, no new dependency. New keys in the community MQTT fanout config.

### Integrations
- **Payload types to publish**: tick the MeshCore payload types that go to
  the broker's packets topic; none ticked keeps sending every type.
- **Keep packets while the broker cannot be reached** (on by default, up to
  500, adjustable to 5000): packets heard while disconnected wait in memory
  and are sent oldest first once the connection is back. When the queue is
  full the oldest are dropped. The MQTT broker table in Mesh Trends shows how
  many wait and how many were dropped.
- Community MQTT packets carry the time they were heard, not the time they
  were published.
- **Show the broker's refusal messages** (off by default): subscribes to
  this node's `.../error` topic and shows a refusal as the integration's
  error, for brokers that publish one.

## Update 2026-10-24 (Mentions page + loading placeholders, feat/mentions-inbox-loading-placeholders)

No migration, no new dependency.

### Messaging
- **Mentions** (Tools > Mentions): every stored message that mentions you as
  `@[your radio name]`, in channels and DMs, newest first, with the mention
  marked. A click jumps to the message; older mentions load on request. It
  leaves out what the chat hides (blocked senders, hidden bots, hop widths and
  SFs, malformed and spam messages when hidden). New endpoint
  `GET /api/messages/mentions`.

### Interface
- While messages, the contact and channel info panes, search, settings and
  other pages load, pulsing placeholders shaped like the content replace the
  "Loading..." text. The text stays available to screen readers.

## Update 2026-10-24 (send spacing, message ingest and privacy fixes, fix/send-pacing-ingest-privacy)

Migration **_161** (`app_settings.send_gap_seconds`). No new dependency.

### Sending
- **Spacing between sends** (Settings > Radio, 0-30 s, default 5, 0 = off). A
  repeater cannot hear while it repeats, so a message sent right behind another
  was often lost. DMs, DM retries, channel sends, resends and the echo watchdog
  now share one send slot: the next send goes 1 s after the previous one's
  first echo or ACK, or after the set seconds at most, and waits for up to 3 s
  until no packet was heard for 2 s.
- Auto-resend waits 6 s for an echo instead of 2 s (repeaters repeat 2-5 s
  after a send, so the resend collided with the normal repeat), and skips the
  resend while another send is waiting.
- An outgoing DM is stored before the radio sends it, like channel messages
  already were; a send cut off by a restart is shown as "unknown" instead of
  staying pending or missing.
- The same echo route heard twice no longer counts as two echoes, and a
  message keeps at most 64 routes (image chunks still record every arrival).
- The channel send log line no longer contains the message text.

### Receiving
- Channel messages and channel data the radio hands over from its queue are
  stored when they never arrived as raw packets (for example heard while the
  app was not connected). Copies of stored messages are recognised as before.
- The radio's "contact table full" signal shows a warning, at most once an
  hour.
- Raw packets are deduplicated on the firmware's packet identity (type +
  payload, plus the path byte for a TRACE): two packets with the same payload
  bytes but a different type are both kept.
- Historical DM decryption runs one scan at a time and does not queue a
  contact twice. The scan started by a new contact's advert no longer shows a
  "Cannot decrypt historical DMs" warning for every new contact when the radio
  does not export its key.
- `GET /api/messages` accepts `after_id` or `after` on their own as a forward
  cursor (before, only the pair worked and a single one was ignored).
- Community MQTT packets carry the time they were heard, not the time they
  were published.

### Interface
- Repeater, sensor and room passwords are remembered only after the server
  confirmed the login, exactly as typed (spaces included). A rejected attempt
  no longer replaces a remembered password.
- Room unread badges follow the channel rule: red only for a mention.
- The message box counts bytes of the trimmed text (what is sent), and the
  mobile counter appears after 100 bytes instead of 100 characters.
- "Try decrypting stored packets" is on by default when adding a channel.
- The region and path hop width override dialogs stay open with your input
  when saving fails, and close once saved.
- A reverse proxy's HTML error page (for example a 524 timeout) no longer
  lands in an error toast; a short "Request failed (HTTP 524)" message does.
- Release builds no longer ship source maps (`FRONTEND_SOURCEMAP=1` for a
  debug build).

## Update 2026-10-23 (coverage map receptions list stays on the map, feat/wardrive-plugin)

No migration. No new dependency.

### Wardrive
- The coverage map's receptions list moved within the live log's limits
  (centred at the top of the window): it could not move up at all, it
  stopped short of the map's right edge, and it went off the left of the
  map over the sidebar and down past the bottom. It now moves anywhere on
  the map and stops at the map's edges. A spot saved with the old limits,
  or one the list outgrows as its rows load, is pulled back onto the map.
  The live log on the wardrive page keeps its limits.

## Update 2026-10-23 (guessed locations for direct-heard nodes + map Hops filter, feat/guessed-locations-direct-hop-filter)

No migration, no new dependency. Frontend only.

### Map
- Guessed locations now also cover nodes your radio heard direct (0 hop):
  a direct advert path heard in the last 24h anchors the guess on your own
  radio's location, alongside any located 2-/3-byte repeater anchors. Needs a
  location set on your radio; without one nothing changes. The popup says
  "Heard direct by your radio" and, for a direct-only guess, that the node can
  be anywhere within radio range.
- New **Hops** filter (Filters group): Any, Direct, or up to 1-5 hops, by the
  hop count of each node's latest heard advert. Nodes with no heard advert are
  hidden while a limit is set; the focused node is exempt. Guessed-location
  markers follow it too. Remembered per browser.
- The advert paths behind both are fetched once for the map and refreshed every
  60 s while either is on (the guessed layer used to fetch only when toggled).

## Update 2026-10-23 (temporary radio settings off on OpenHop, fix/temp-radio-openhop)

No migration, no new dependency. From Richard's test on an OpenHop node.

### Radio
- Temporary radio settings, contact switches, auto switch and scan lists are
  off when the connected radio is an OpenHop node. OpenHop's companion is
  virtual: it answers a radio settings change with OK but leaves the
  repeater's shared radio alone (`openhop_core` `supports_radio_params_mutation`
  is false), and OpenHop's own `tempradio` is not implemented yet, so a
  session would claim a switch that never happened. The chat header button is
  disabled with the reason, the DM header leaves the contact switch out, and
  the contact info pane says so; saved contact settings are kept. The API
  answers 409.

## Update 2026-10-22 (temporary radio settings, feat/temp-radio-settings)

Migration **_160** (`app_settings.temp_radio_state` and `hidden_radio_sfs`,
`radio_freq/bw/sf/cr` on `raw_packets` and `messages`, tables
`contact_radio_sightings`, `contact_radio_profiles`, `radio_scan_lists`). No new
dependency. For people near a border between meshes on different settings
(for example SF7 and SF8).

### Radio
- Chat header button (channels and DMs) opens **Temporary radio settings**: a
  preset or custom frequency, bandwidth, SF and CR, an optional region, and a
  duration in minutes or hours. RTFM applies them with `CMD_SET_RADIO_PARAMS`
  (live, no reboot) and puts the normal settings back when the time is up.
  "Make this my new normal" saves them like Settings > Radio instead.
- Companion firmware has no `tempradio` command (only repeaters and room
  servers do, checked against `companion-v1.18.0`), so RTFM keeps the timer.
  The firmware writes both changes to flash: the session is stored and checked
  on every connect and restart. Radio on the temporary settings: the timer
  resumes, or the restore runs when it is overdue. Radio on the normal
  settings: the session ends. Radio changed outside RTFM: the session is
  dropped and nothing is overwritten. A different companion is never touched.
- An app-wide banner shows the settings, time left and **Restore now**; an
  overdue restore shows as a warning.
- While on temporary settings, automatic adverts, the TEAM beacon, scheduled
  telemetry polls, sensor push renewals, host repeater neighbour polls, client
  repeat and every integration (MQTT, map upload, webhooks, Apprise, SQS)
  pause unless ticked under "While on these settings".
- A switch that fails halfway goes straight back to the previous settings; if
  that fails too, the session stays with the restore pending. A failed restore
  on a connected radio is retried every 30 seconds. A session belongs to one
  companion: another companion is never switched or restored by it, and its
  pauses do not apply there.
- At the end of a session RTFM checks the radio first: settings changed in the
  meantime (for example on the radio's command line) are left alone, and a
  radio already back on normal just ends the session. Packets handled during a
  switch get no SF stamp instead of a possibly wrong one. The expiry timer
  re-checks the clock every minute, so a host waking from sleep restores right
  away.
- The host repeater disarms before a switch, and cannot be armed while
  temporary settings are on.
- Auto switch for a contact whose saved settings are the normal ones ends the
  session instead of starting one. The contact info pane has a "Switch to
  these settings now" button; on phones the DM header leaves its contact
  switch and toggle out for room. A session region overrides per-channel and per-contact region
  overrides; the saved region goes back afterwards. The host repeater keeps its
  own rule: it disarms on a modulation change.
- Per-contact radio settings in the contact info pane, filled from the
  settings the contact was heard on. The DM header then has a switch button
  and an **auto switch** toggle: with it on, RTFM switches before each DM to
  that contact.
- **Scan lists** (Scan tab in the same modal): named lists of settings, each
  with its own time; rounds (0 = until stopped), optional time on normal
  settings between entries, and hold on activity. A scan never resumes after a
  restart or reconnect; the normal settings go back instead.

### Messages, packets, contacts
- Packets and messages store the settings they were heard or sent on; contacts
  keep every settings set they were heard on. An `SF8` pill marks anything not
  heard on the normal settings; contacts heard on two meshes show both.
- SF filters: chat (server side, also for unread counts and Web Push, like the
  hop-size filter), Packet Feed and Packet History (`radio_sfs`), and a "Heard
  on" filter for contacts in the sidebar. Rows from before this change count
  as unknown.

### Not verified
- Switching settings on real hardware and the restore after a restart were not
  tested on a radio; the behaviour comes from the firmware source and the
  tests.
- Translations for nl and de were written with the change; the rtfm-ev-i18n
  pull may replace them.

## Update 2026-10-20 (coverage map and driver management, feat/wardrive-plugin)

Migration `_166` (wardrive last login and audit log). No new dependency.
Nothing is sent over the radio and nothing is published.

### Wardrive
- The Map tab of Tools > Wardrive is a **coverage map** after
  map.mesh-hunter.eu (web 1.27.0), and drivers have the same map on their
  page (Drives tab, **Open the coverage map**) for what their visibility
  shows: Hex, Points and Auto with two cell sizes handing over by zoom, 2D
  and 3D with terrain, a driver picker, a target picker, time ranges with a
  frozen-link copy, filters (packet type, sender id, No path, ignored
  senders, Filtered/All), a receptions list two-way with the map, node
  positions against their estimates and every repeater's reach with
  selection, Locate (their maths, checked against their code), a Repeaters
  heard share card, map settings and a first-time walkthrough. The map's
  state is in the address (query string beside `#wardrive`).
- Server: `GET /api/wardrive/map/points|cells|drivers` and the same under
  `/api/wardrive-admin/map/` with `as_user` / `as_group`; senders read from
  the stored frames by the page's own rules (shared test vectors);
  `GET /api/wardrive-admin/nodes`.
- **View as** (owner): the map exactly as one driver, or a group's members
  together, would see it.
- New **Drivers** tab (`#wardrive/drivers`): the users, radios and groups
  that were in Settings > Wardrive, plus last login, **Set password** (ends
  the driver's sessions; `POST /api/wardrive-admin/users/{id}/password`),
  the audit log (`GET /api/wardrive-admin/audit`) and View the map as.
  Settings > Wardrive keeps the page address, channels, brokers and
  calibration.
- The old stored-data map (WardriveMap, MapPanel) is replaced; its
  every-stored-field reception popup lives on as the reception card.
- Page on a phone narrower than 380 px: Add, Ignore and Float in the HUD
  show only their icon, so the five tools keep one row (the Filtered/All
  button wrapped to a row of its own at 360 px; the HUD is 38 px lower).

## Update 2026-10-20 (Tools > Wardrive, feat/wardrive-plugin)

No migration, no new dependency.

### Wardrive
- Tools > Wardrive map and Tools > Wardrive reports are one page, **Tools >
  Wardrive**, with a Map and a Reports tab (`#wardrive`, `#wardrive/reports`;
  old links open their tab; a customised sidebar keeps the tool's place).
- Map tab: **On the road now**, the drivers whose page uploaded in the last
  10 minutes, listed and on the map with their name (new
  `GET /api/wardrive-admin/live`), refreshed every 30 seconds.
- A tap on a reception (Tools and the page) shows every stored field,
  including who it came through, named by the reports' rules.
- Share cards of the reports: **Frame the map** pans and zooms the view the
  card and its GIF are drawn on.

## Update 2026-10-20 (wardrive page on a phone, feat/wardrive-plugin)

No migration, no new dependency. From the owner's phone test.

### Wardrive
- The live log is its own block: it scrolls inside without moving the top
  bar, can be dragged by its handle (the spot is kept in that browser,
  double-tap puts it back) and stays on screen.
- Follow mode keeps your position (and a picked reception) in the part of
  the map between the top bar and the HUD instead of under the HUD.
- A Full screen button in the top bar (not on an iPhone).
- Float uses picture-in-picture on Android too (a small window over the
  navigation app; fullscreen only where there is no picture-in-picture),
  without the portrait lock; the readout takes the phone's shape and turns
  with it. Not tested on a phone.
- The map credits start folded.

## Update 2026-10-20 (wardrive deferred minors, feat/wardrive-plugin)

Migration **_165** (`wardrive_drive_tombstones`: drive ids the driver deleted,
merged away or split). No new dependency. Nothing new goes over the radio.

### Wardrive
- Drives: an upload is stored in one transaction. A deleted drive no longer
  comes back when a phone sends its rows again (they are dropped and counted
  as `discarded`); late rows of a merged or split drive land in the drive
  their time belongs to. Retention pruning fits partly pruned drives to the
  rows left. A merge whose notes would pass 1000 characters is refused
  instead of making later saves fail. Names and notes lose control
  characters. Split starts at the middle of the drive.
- Reports: at most 1000 picked drives. GPX points and report track points
  carry the time of their position fix. A file from a cut report says so
  (`-truncated` in the name, a GeoJSON flag, a GPX note). The Drive card
  shows nodes heard; the Weak spots card shows the time in every weak cell
  and the best node nearby. The page's Reports tab can narrow to one of the
  driver's groups. Picked drives are cleared on a filter change (Tools) and
  when another driver logs in (page). A refused export on the Tools page now
  shows the server's message. A new tool in a customised sidebar order goes
  next to its default neighbour instead of the end.
- Brokers: removing one in Settings asks first; region codes are taken in
  lower case; an address with a bad port or an account in it is refused. A
  served list that says the same as the built-in one no longer restarts the
  DutchMeshCore forwarders, and a forwarder rebuilt for the same broker no
  longer sends a row twice. A served RSSI calibration outside -30..30 dB is
  ignored.
- Page: contact last-heard times are put on the page's clock (the radio's
  clock is read, never set). Node colours follow colourblind mode. Discover
  replies are matched against every known node (faster, and ambiguous with
  a node off the map). Selection pans no longer keep heading mode's
  look-ahead. Backlog points below zoom 12 cannot be tapped. "Battery -"
  until the radio answers.
- Auto-discover: frames still in the radio's queue hold the next cycle, and
  a held-up cycle buys its airtime floor from its first frame out; a refused
  trace ping no longer drops another live one; only full keys count as
  companion targets (a channel or short id no longer brings an advert each
  cycle); the log says how well a node answering our trace heard us. The
  switch works once its engine exists (fixes a test flake). Not tested on a
  real radio.

## Update 2026-10-20 (wardrive page Auto-discover, feat/wardrive-plugin)

No migration, no new dependency. The page now has one transmitting function,
off at every start.

### Wardrive
- Auto-discover, as rx.mesh-hunter.eu has it: a rail switch, never stored,
  only while a radio is connected. Each cycle (10 s or 50 m, never inside the
  10% airtime floor) sends a Discover request, trace pings to picked
  repeaters or a sweep of heard ones, your own advert with Introduce my node
  to targets on (Settings tab, off by default) and a companion picked, and at
  most one telemetry or anonymous request, always zero-hop. Answers to these
  asks are named after the node asked. Frames and timings as core-hunter;
  not tested on a real radio.
- The About and start screen now say the page transmits only while
  Auto-discover is on.
- Tools > Wardrive map: the map takes the window's height below the filters
  instead of a fixed 320 px strip (716 px on a 1910 x 965 window).

## Update 2026-10-20 (wardrive page radio, signal and brokers, feat/wardrive-plugin)

No migration, no new dependency. Nothing is sent over the radio: the stats
the page reads are a local question to the radio.

### Wardrive
- The page reads the radio's battery (every minute) and noise floor (every
  10 s or 50 m). The Status tab shows the battery, the radio dot turns amber
  below 3.5 V, the HUD shows the noise floor, and a Settings switch (off by
  default) draws noise floor rings on the map.
- Attenuator setting (0, 10, 20, 30 dB) and an owner RSSI calibration
  (-30 to 30 dB, Settings > Wardrive): both shift colours, hexes and
  pillars; the numbers shown, stored, reported and forwarded stay measured.
- Float: the HUD reading in a floating window (picture-in-picture, or
  fullscreen on Android), where the browser can.
- Brokers are now an owner list in Settings > Wardrive: the DutchMeshCore
  hunter and wardriver collectors and meshcore-analyzer.eu are built in
  (all off until a driver switches them on), and the owner can add up to 20
  more (observer packets or wardrive messages, radio-signed token or an
  account). Observer brokers get packets in RTFM-EV's own community MQTT
  shape. on8ar is removed, with the account an older page kept for it.
  The page asks for the list every 10 minutes; a broker no longer served
  stops and loses its switch. Owner broker accounts are removed from the
  browser on log out. A radio reporting 0 mV (no battery sensing) shows no
  battery line.

## Update 2026-10-20 (wardrive page map functions, feat/wardrive-plugin)

No migration, no new dependency. Nothing is sent over the radio.

### Wardrive
- The page's map gets rx's functions: five views (2D points, 2D hexes and
  points, 3D hexes, 3D points, 3D hexes and points), live hex cells with
  labels, 3D cells and pillars by signal, rides (earlier rides faint), terrain
  with hillshade and a terrain setting (1x to 10x), a time-of-day sky, compass
  modes (off, follow north up, follow heading with look-ahead) and a node
  positions layer (advertised, our estimate, drift, reach lines).
- Names: "newer" now uses RTFM-EV's own last-seen time and the radio's own
  contact time instead of the node's clock.
- The HUD's start hint has its own line on a phone.

## Update 2026-10-20 (wardrive drives and reports, feat/wardrive-plugin)

Migration **_164** (`wardrive_drives`; `drive_id` on wardrive receptions and
tracks, `wardrive_tracks.t1_ts`; stored rows split into drives by the
10-minute gap rule). No new dependency. Nothing is sent over the radio; the
collectors' messages are unchanged.

### Wardrive
- Every drive is stored with its own id: Start driving to Stop driving, a new
  drive after more than 10 minutes without anything written, one radio per
  drive. The page tags its rows with the drive id in the browser and uploads
  one drive per batch; rows from older pages join a drive by the gap rule.
- Drives tab on the page and **Tools > Wardrive reports** for the owner: list,
  rename, notes, split, merge, delete; drivers change their own, see what their
  visibility shows.
- Reports over picked drives or a filter: what was driven, coverage by hexagon
  cell (CoreScope's grid, 720 to 40 m), weak spots and gaps with the nodes
  heard next door, nodes heard (receptions, signal, cells, reach). Share cards
  Drive (animated replay), Coverage (animated) and Weak spots; exports
  receptions CSV, cells CSV, GeoJSON and GPX.

## Update 2026-10-20 (Spam Guard and packet filter feedback round 4, fix/spam-guard-feedback-4)

No migration, no new dependency. Nothing is sent over the radio. From Richard's
test list.

### Spam Guard
- Spam sources lists every route spam came in through in the last 7 days. It
  showed the top 15 only, so further sources came into view only after rows
  above them were removed. The cap of 6 candidate repeaters per route is gone
  too.
- Each protected channel has a **Block listed bots here** checkbox (on by
  default, so existing setups keep their rules). The bot lists' Block forwards
  only makes its drop rule on ticked channels, so protecting a channel no
  longer adds a bot rule for it by itself. The Block forwards status says when
  no protected channel has it on.

### Mesh Health
- Spam & bots: the channel table marks the channels Spam Guard protects and
  has a "Protected channels only" toggle; the channel filter names them too.
  The table still counts every channel, since malformed, duplicate and bot
  counts do not depend on Spam Guard.
- Spam & bots: bots have their own colour in the trend chart. In DarkDutch
  (and mceu-light, high-contrast) bots and duplicates were the same blue.
  Colourblind mode now also applies to this chart.

### Packets
- Packet Feed and Packet History filter on route: Flood, TransportFlood,
  Direct and TransportDirect, each with "only". Flood plus TransportFlood
  gives both. Packet History filters on the server (`route_types`).

## Update 2026-10-20 (pull translations from rtfm-ev-i18n, pull-translations)

No migration, no new dependency.

### Internationalization
- New `scripts/i18n/pull_translations.py` (standard library only) downloads the
  latest rtfm-ev-i18n release, checks the tarball against its `.sha256` asset,
  and rewrites `nl.json` and `de.json` in `en.json`'s key order. Per key it uses
  the release translation, else the current app value, else English. A value
  whose shape or `{placeholders}` no longer match English is skipped. `en.json`
  is never written. `--dry-run` prints the counts without writing.
- nl and de are now pulled from the latest release; `_meta` records the
  release tag.

## Update 2026-10-20 (Performance page, feat/performance-page)

Migration **_159** (`perf_samples`). No new dependency (no psutil: CPU from
`time.process_time()`, the rest from `/proc` and cgroup files on Linux).
Nothing is sent over the radio. The unmerged wardrive branch also has a `_159`
and must renumber.

### Tools
- **Performance** page (`#performance`): RTFM-EV watching itself. Overview with
  the overall state and its reasons, uptime, process and host, tiles (CPU,
  memory, event-loop lag, asyncio tasks, packets per minute, database and radio
  timing, overdue tasks), charts and cards. Tabs for the event loop (lag chart,
  stalls with the stack of what was running), background tasks (every
  long-running loop with state, interval, last run, duration, 24-hour strip;
  all asyncio tasks), packet pipeline (time per step, duplicates, decrypted),
  database (file and WAL size, readers busy, lock waits, slowest calls per
  repository function), radio link (slowest radio operations, errors,
  reconnects), outputs (fanout modules, WebSocket, TAK Stream, web push), API
  routes and the latest warnings and errors. Refreshes every 5 s; Live, 15m and
  1h from memory at 10 s detail, 6h to 30d from stored one-minute rows.

### Backend
- `app/perf/`: bounded in-memory recorders fed by hooks in `process_raw_packet`,
  `Database.tx()` / `readonly()`, `RadioManager.radio_operation()` /
  `reconnect()`, `FanoutManager._run_handler()`, an ASGI middleware for `/api`
  routes and a `loops.tick()` wrapper around 17 background loop iterations. A
  watchdog thread captures the event-loop thread's stack when the loop is
  blocked; a loop stall of 1 s or more is also logged as a warning. A 10 s
  sampler keeps an hour in memory and writes one row per minute (30 days).
- `GET /api/perf/snapshot`, `GET /api/perf/history?range=live|15m|1h|6h|24h|7d|30d`.

## Update 2026-10-19 (wardrive plugin, feat/wardrive-plugin)

Opt-in: nothing changes unless `MESHCORE_WARDRIVE=true`. Migrations `_162`, `_163`
(renumbered after main's `_159` perf_samples, `_160` temporary radio settings and `_161` send gap). New
dependencies: `mqtt` (the page's broker client) and `fake-indexeddb` (tests). Nothing is sent over the
radio and the home radio is never used.

### Wardrive page
- **Reads what it hears** (phase 2 of the HUD design): receptions are
  decoded on the phone (packet type, hops, sender, channel and channel
  text; forged adverts lose their identity) and named from RTFM-EV's own
  nodes and the driver radio's contacts (`~` marks a guess). Targets
  (search, Top list), an ignore list, filters (time window, 14 packet
  types, sender id kind, No path) and a Filtered/All switch shared by the
  map, the log and the HUD; a direction arrow toward the shown sender
  (compass when slow, GPS course when moving). The log keeps up to 5000
  receptions plus what the browser stored in the last 7 days, rows render
  only when they change, Space no longer scrolls, Back to live returns to
  the newest, and re-picking a row pans again. A USB GPS's speed and
  course now reach the fix. The page asks the radio for its contact list
  (a local exchange, nothing over the air) and now ships the packet
  decoder (wardrive chunk 633 kB to 802 kB, 195 kB to 247 kB gzip).
- **Map-first screen** (phases 0 and 1 of the HUD design): a full-screen
  live map with trail and receptions, top bar with status dots, notes,
  a live log of what the radio hears (also when not driving), a HUD
  with signal, SNR, age, speed and backlog, a button rail (3D, follow,
  sound), a start screen and a menu with the earlier panels. In the
  RTFM-EV theme: the page now loads the theme styles and ships its own
  copies of the fonts (offline too). Signal colours follow the RX app's
  six bands, with a colourblind ramp.
- **`/wardrive/`**, a separate build served outside the main login. Log in
  or create an account with the radio connected; add a radio to the account
  or start a separate account.
- **The driver's own radio** over Bluetooth (Web Bluetooth; iPhone through
  Bluefy) or USB (Web Serial). The page only listens and asks the radio to
  sign; it sends nothing over the air.
- **Position** from the phone's location or a USB GPS (NMEA); laptops only
  with a USB GPS. A reception is kept only with a fix better than 100 m and
  at most 10 s old.
- **Obs and tracks** built byte for byte like core-hunter's wardrive
  messages (checked against vectors produced by core-hunter itself),
  written to the browser first and uploaded in batches; a service worker
  keeps the page working offline and uploads wait until RTFM-EV is back.
- **Forward to the DutchMeshCore collectors** (`hunter`, `wardriver`) from
  the phone over MQTT/WSS, each switched on per radio and starting with
  what is heard from then on; the radio signs the sign-in token itself.
  on8ar's EMQX only with the driver's own account. Settings stay in the
  browser. New dependency: `mqtt` (MQTT over WebSocket in the browser).
- **Maps**: the page shows the driver's visible data and **Tools >
  Wardrive map** (moved out of Settings > Wardrive, shown only with the
  module on) a coverage map of everything (user, group, radio, 24 h / 7 d /
  30 d): receptions coloured by RSSI and the track lines.
- **Start driving sticks**: a drive started right as the page finished
  loading could end at once (an older cleanup stopped it); only leaving
  the page ends a drive now.
- **Driving aids**: a screen wake lock while driving; log out forgets the
  on8ar password and the collector tokens; uploads retry on 404, 408 and
  429; a broker switched off while connecting closes the late session.
- **Smaller page**: Dutch and German load only when picked, and the page
  no longer pulls in the packet decoder. After an update the service worker
  drops cached files the new build does not list (`assets.json`), and a
  browser whose cache storage fails still loads the page from the network.
  On a stalled link the cached page opens after 4 s instead of waiting,
  and also when the server answers with an error; a new version replaces
  the cached one only once all its files are in.
- **Two drivers, one browser**: uploads to RTFM-EV run per radio, and only
  for radios on the logged-in account. Another account's receptions wait in
  the browser for that account (kept 7 days) instead of being refused and
  set aside. A radio removed from the account (a 403) waits the same way.
- **Steadier radio and storage**: a late error from a timed-out signing no
  longer fails the next one; the page asks the browser to keep its stored
  drive data; a broker switched on again shows Connecting, not its old
  status.

### Wardrive server side
- **Channels and names for drivers** (phase 2, migration `_163`
  `wardrive_config`): `GET /api/wardrive/config` serves the hashtag channel
  names drivers decode (names only, never keys; private channels never),
  set by the owner in Settings > Wardrive (default: the home radio's
  hashtag channels) through `GET/PUT /api/wardrive-admin/config`.
  `GET /api/wardrive/nodes` serves names, roles and advertised positions
  of RTFM-EV's contacts and imported map nodes in a box (public advert
  data only).
- **Module switch.** `MESHCORE_WARDRIVE=true` registers the wardrive API and
  shows **Settings > Wardrive**. Health reports `wardrive_enabled` and
  `wardrive_unprotected`. Not available in multi-radio mode.
- **Own accounts, outside the main login.** `/wardrive/` and
  `/api/wardrive/` skip the Basic auth gate; the owner admin
  (`/api/wardrive-admin/`) stays behind it. With the main login off,
  RTFM-EV logs a warning at startup and Settings > Wardrive shows one,
  because anyone who can open the wardrive page could then open the app.
- **Accounts proven by the radio.** An account starts with a paired radio
  that signs a one-time challenge with its own key; more radios can be
  added to the account the same way. A radio is on one account at most.
  Passwords need 10 characters; logins are throttled after 5 failures in
  15 minutes.
- **Local copy.** The page uploads receptions and listening intervals
  in core-hunter's wardrive obs/track shape; a re-sent batch is not stored
  twice, and every row must belong to the batch's radio.
- **Who sees what.** Per user, set by the owner: own data only (default),
  my groups, or all drivers. The owner manages groups and members, can
  disable or delete a user and remove a radio.
- **Retention.** New row "Wardrive receptions and tracks" in Data
  retention (0 = keep forever).
- **Tighter input checks.** Infinity/NaN, counts above 2^31 and data
  windows out of range are a 422 (a validation error that echoed Infinity
  used to come back as a 500, anywhere in the app); one instant written two
  ways is one row. The login throttle and the radio challenges stay bounded
  in memory; a radio challenge only works in the browser that asked for it
  (device cookie), so another device cannot replace or use it.
- **Owner admin.** A failed action shows its error (the reload after it
  used to clear it at once); a refused group rename puts the stored name
  back; the group Delete button names the group for screen readers.
## Update 2026-10-19 (collapsible map panel sections, feat/collapsible-map-panel-sections)

No migration, no new dependency.

### Map
- Every section inside the map's group panels (Display, Size & colors, Filters,
  Overlays) can be folded shut with a click on its header. The choice is kept
  per browser, so a folded section stays folded after a reload. All sections
  start open.

## Update 2026-10-19 (meshcomod Full capture receiver, feat/full-capture)

Migration **_158** (`rx_bad_frames`, `app_settings.full_capture_flags`). No new
dependency. Nothing is sent over the radio: `0xE0` is a companion command only.
Needs a meshcomod build with Full capture (not released yet); stock firmware is
unaffected.

### Settings
- **Full capture** section in the Meshcomod (DMC-EV) card: over-long frames
  (174-255 bytes), damaged frames (CRC or header error) and a count of frames
  lost to a full receive queue. Shown when the radio supports it, with the lost
  count since connect.

### Packets
- Over-long frames go through the normal pipeline (feed, history, MQTT).
- **Show damaged frames** switch in the Packet Feed filters (off by default):
  damaged frames show as "Damaged frame (CRC error / header damaged / read
  error)" with their bytes, never decoded, and stay out of the map, visualizer,
  stats and signal audio.

### Backend
- `0xC0` pushes are taken from the reader, reassembled (two parts, 2 s expiry)
  and routed. Damaged frames are stored in `rx_bad_frames` (kept 7 days) and
  sent as a WS-only `rx_bad_frame` event; they never reach `raw_packets`,
  fanout or MQTT.
- `GET/PATCH /api/radio/meshcomod`: `full_capture_supported`,
  `full_capture_flags`, `rx_ring_drops`.

## Update 2026-10-19 (MeshCoreNG trackers, feat/meshcoreng-trackers)

No migration, no new dependency. Nothing is sent over the radio. Builds on
feat/third-party-packet-labels (#364).

### Map
- **MeshCoreNG GPS trackers** show on the Trackers overlay in their own colour,
  named after the report's node name (else the contact, else the node id). They
  come from the tracker channel (data type 0x0200; add the channel by its fixed
  key, see README_ADVANCED) and from the older plaintext Location packets
  (0x0D), which need no channel. A flood repeat adds no second fix.
- The TAK Stream sends them as `RTFM-EV-NG-<node id>`.

### Chat
- A channel datagram RTFM-EV does not decode names its project when the data
  type is known, e.g. "MCO Advanced data (not supported)" (MeshCore Open,
  Ripple, MCO Advanced, StreamSensor, Nelos, MeshCoreNG, TAK-MESHCORE, Trail
  Mate). 0xFFFF stays unnamed: MeshCore SAR and MeshCore Companion share it.

### API
- `GET /api/trackers` accepts `source=meshcoreng`.

## Update 2026-10-19 (labels for other firmwares' packets, feat/third-party-packet-labels)

No migration, no new dependency. Nothing is sent over the radio.

### Packets
- **MeshCoreNG** packets get their own type instead of Unknown: Location
  reports (payload type 0x0D, `MCL1` tracker body, decoded with node, position,
  speed, battery and name) and Atlas packets (0x0C). Detection is strict on
  magic and lengths, because both types are otherwise unassigned. MeshCoreNG
  is a filter type in the feed, Packet History and the packet stats, and the
  header breakdown names the type ("not official").
- **CubeCell** discovery responses (CONTROL byte 0x81, a layout the decoder
  read as a discovery request) show as "Discovery response (CubeCell layout)"
  with their own fields.
- **RAW_CUSTOM** packets from known apps are labelled with their fields:
  MeshCore SAR voice/image fragments, fetch requests and swarm requests,
  SigurdOS ping/pong, and Reticulum (Smart MeshCore Interface) fragments.
- FUOTA, MeshCoreNG and these RAW_CUSTOM packets show as **Not encrypted**
  (no lock icon) instead of Encrypted, and the FUOTA header breakdown no
  longer says "Unknown (0xe)".

### Backend
- MeshCoreNG Location / Atlas packets are stored as `MESHCORENG` with their
  route and hop fields and no parse warning. A valid MeshCoreNG packet no
  longer counts towards the region-scope noise floor, which assumes 0x0C-0x0E
  are corrupt captures.

## Update 2026-10-19 (community MQTT publishes other header versions, fix/mqtt-forward-other-version)

No migration, no new dependency. Nothing is sent over the radio.

### MQTT
- Community MQTT now also publishes packets whose header version bits are 1
  to 3 (for example Trail Mate firmware, which sends version 1 by default).
  Before, they were dropped from the feed. Route, packet type, payload length
  and path come from the header as for version 0, and `raw` carries the bytes
  unchanged, so an analyzer can read the version itself. RTFM-EV itself still
  stores and shows them as OtherVersion and does not process them (#358).

## Update 2026-10-19 (code scanning alert 26, share card map credit)

Frontend only. No migration, no new dependency. No visible change.

### Share cards
- **Map credit tag stripping.** CodeQL alert 26
  (`js/incomplete-multi-character-sanitization`) flagged the tag strip that
  turns the base map credit HTML into plain text: an unclosed `<tag` at the
  end survived it. That `<` is now removed too (`share/geo.ts`). Not
  exploitable before: the credit comes from the built-in basemap list and is
  only drawn on a canvas.

## Update 2026-10-19 (FUOTA firmware-update traffic, feat/fuota-traffic)

No migration, no new dependency. Nothing is sent over the radio.

### Packets
- Firmware-update packets of the meshcore_fuota proof of concept
  (marcelverdult.github.io/meshcore_fuota, draft 2026-10-18) are recognised:
  payload type 0x0E, DIRECT, no path, with the fixed Offer / Request / Data /
  Retract lengths. They are stored as **FUOTA** instead of Unknown, with no
  "Failed to parse" warning in the log.
- The packet feed shows them as, for example, "FUOTA Offer · campaign deadbeef ·
  build 5 · from ab", and the detail view lists every field. The draft states no
  byte order, so the numbers are read little-endian (marked "assumed"). FUOTA is
  a filter type in the feed, Packet History and the packet stats.

### Mesh Health
- New tab **Firmware updates**: offers, requests, data fragments, retracts,
  sending neighbours and estimated airtime, plus one row per update campaign
  (build, target, patch size, first and last heard, senders with every contact
  their 1-byte prefix could be, fragments heard, providers asked). FUOTA is
  never forwarded, so only direct neighbours show. A stock companion passes at
  most 173-byte packets to the app, so full Data fragments (186 bytes) do not
  show up; the tab says so. Counts are unique packets (identical repeats, such
  as a Retract sent three times, are stored once), so they and the airtime
  estimate are lower bounds.

### Backend
- `GET /api/packets/fuota-traffic?start_ts=&end_ts=` groups stored FUOTA
  packets by campaign.

## Update 2026-10-19 (share graph: top of My Node charts cut off, fix/share-graph-top-cutoff)

### Share cards
- **My Node graphs keep their top label.** The My Node charts draw the
  highest value on the top edge with its label half above the chart box,
  which shows on screen but was cut off in the shared image and animation.
  The capture now takes in whatever a chart shows outside its box (only for
  charts that show overflow on screen, so Recharts graphs such as Mesh
  Health and Mesh Trends come out as before).

## Update 2026-10-19 (ATAK and MeshCore SAR trackers, TAK Stream)

Migration `_157` (tables `tracker_positions`, `tracker_objects`). No new
dependency. Nothing is sent over the radio. The decoders were built from the
source of the two projects; they are not tested against captured air traffic
yet.

### Messaging
- **ATAK over MeshCore.** Traffic from the ATAK plugin for MeshCore
  ([atakmaps/TAK-MESHCORE](https://github.com/atakmaps/TAK-MESHCORE)) is
  decoded when you have its `ATAK_DATA` channel: positions go to the map,
  GeoChat lines become ordinary channel messages, and shared map objects
  (CoT markers) are kept per uid. Pings, receipts and frames encrypted with
  the plugin's passphrase are only counted; the Trackers overlay says how
  many ATAK messages could not be read. Before this a datagram showed as
  a `[data] type=0xFF01` placeholder (`app/atak_payloads.py`,
  `app/services/trackers.py`). Only a channel line that starts with the
  plugin's `UVAX1|` envelope is treated as plugin data, so a chat line that
  quotes one stays chat.
- **MeshCore SAR.** `S:` markers
  ([dz0ny/meshcore-sar](https://github.com/dz0ny/meshcore-sar)) show as
  location cards in chat and as pins on the shared-locations layer, and its
  16-byte fast-GPS datagrams (data type `0xFFFF`) are decoded as tracker
  positions. A contact that sent them gets a **MeshCore SAR positions**
  section in its contact info.

### Map
- **Trackers overlay** (map controls, Overlays): ATAK users in their team
  colour and MeshCore SAR beacons, the newest fix per tracker or a trail,
  plus ATAK map objects, updated live. `GET /api/trackers`.

### Integrations
- **TAK Stream** (off by default, `MESHCORE_TAK_STREAM_ENABLED=true`): a
  plaintext CoT feed over TCP (port 8088) that ATAK / WinTAK add as a
  network input. It sends positioned nodes, ATAK and SAR trackers, TEAM
  beacons and ATAK map objects; a snapshot on connect and every 30 s, and
  new trackers as they arrive. No authentication and no TLS: trusted
  networks only. Status in **Settings > Radio-App Management**
  (`GET /api/tak-stream/status`). An ATAK user's event uses the plugin's
  own uid only when the full callsign was heard. In multi-radio mode the
  gateway's setting is not passed to the radios; a radio can turn it on in
  its own environment with its own port.

### Data
- Tracker rows age out with the device-history retention setting.

## Update 2026-10-19 (packets with another header version, fix/packet-header-version)

No migration, no new dependency. Nothing is sent over the radio.

### Packets
- Packets whose header version bits are 1 to 3 are now their own type,
  **OtherVersion** (stored as `OTHER_VERSION`). MeshCore 1.18.0 knows only
  version 0 and drops the rest ("unsupported packet version",
  `Dispatcher::tryParsePacket`), but the companion still pushes them to the app.
  Trail Mate firmware sends version 1 by default. Before this change RTFM-EV
  handled them as their inner type: a version-1 advert could create or update a
  contact.
- The packet feed shows them as "Other version (v2, Advert)", with the payload
  as raw bytes instead of decoded fields. OtherVersion is a filter type in the
  feed, Packet History and the packet stats.

### Backend
- `parse_packet` returns None for header versions 1 to 3 unless
  `any_version=True`, so historical decryption, the link-edge backfill and
  advert links skip them. Ingest stores and broadcasts them with their route
  and hop fields, and runs no advert, message, path, ACK, link or relay handling.

## Update 2026-10-19 (antenna layer: faster toggle, 3D masts, radiation patterns, feat/antenna-3d-patterns)

Migration `_156` (`antenna_register_sites.max_height_m`, backfilled from the
stored antenna data). No new dependency. Nothing is sent over the radio.

### Map
- **Faster toggling.** The site list stays loaded after the first switch-on
  (only refetched after a new sync), toggling only hides or shows the layer,
  and the band picker is a filter. Measured in headless Chrome on the full
  register (25,862 sites): switching back on went from 0.8-1.0 s to about
  0.2 s, the first load from 1.3-1.9 s to 0.9-1.2 s.
- **Masts at their height in 3D.** With 3D buildings on, each site is a stick
  up to its highest antenna (registered height from ground level to the
  antenna centre) with a dot at the top; buildings hide the part inside them.
- **Radiation patterns** (estimate, off by default): per antenna a wedge in
  its registered direction, or a circle for an omnidirectional antenna,
  reaching the free-space distance where its signal (dBW ERP as registered)
  falls to a level you pick (-30/-40/-50/-60 dBm, default -40). The register
  has no beamwidth, gain or tilt, so the wedge assumes 65 degrees; buildings,
  terrain and downtilt make the real reach shorter. Shown from a zoom level
  you set (default 12), at antenna height in 3D. Overlapping wedges show as
  one even tint; clicking a mast outlines its own wedges and the popup lists
  each system's estimated reach.

### Backend
- `GET /api/antenna-register/sites/all`: every site as compact rows, kept
  encoded in memory until the next sync (0.14-0.16 s instead of 0.5-1.2 s).
- `GET /api/antenna-register/sites/full`: sites with all transmitters in a
  box, for the patterns. Site summaries now carry `max_height_m`.

## Update 2026-10-19 (Analyzer nodes from map.meshcore.io, feat/analyzer-nodes-meshcore-map)

Migration `_155` (`app_settings.external_map_source`). No new dependency.
Nothing is sent over the radio.

### Map
- **Analyzer nodes can come from map.meshcore.io, now the default.**
  Settings > Radio > External analyzer node overlay has a **Node source**:
  **map.meshcore.io** (`/api/v1/nodes`, nodes worldwide) or **Analyzer**
  (the URL field, as before). meshcore-analyzer.eu and its sub-analyzers
  answer many requests with HTTP 403 at the moment.
- Existing installs on the old default URL (or a blank one) move to
  map.meshcore.io. An install that set its own URL keeps syncing from it.
- The URL field stays the analyzer for route checks ("Check with analyzer")
  and packet who-heard lookups, whichever node source is picked.
- **One User-Agent:** requests that set one now all send
  `RTFM-EV/<version>`: the map.meshcore.io sync, bot list fetches, link
  previews and the antenna register sync (were `RTFM-EV-BotList/1.0 (+...)`,
  `RTFM-EV-LinkPreview/1.0 (+...)` and `RTFM-EV antenna-register sync`).
  The tile cache sends `RTFM-EV/<version> (+https://github.com/Elektr0Vodka/RTFM-EV)`:
  the OSM tile policy asks for a contactable User-Agent. Analyzer requests
  keep the httpx default User-Agent, as before.
- The feed is about 50 MB (17 MB compressed). JSON decoding now runs off the
  event loop, and the node cap went from 50,000 to 200,000 (map.meshcore.io
  lists about 67,000). The map.meshcore.io feed has no advert count or
  mobile flag; its advert type (1-4) maps to Companion / Repeater /
  Roomserver / Sensor. Last seen is the map server's `updated_date`: the
  node-reported `last_advert` was years in the future for about 3,300 nodes.

## Update 2026-10-19 (antenna layer 433 MHz band picker, feat/antenna-register-433)

No migration, no new dependency. Nothing is sent over the radio. Run Sync
now again (Settings > Map) to fetch the 433 MHz data.

### Map
- **Antenna masts (NL)** gets a band picker: **868 MHz** (as before:
  mobile-network masts at 700, 800 and 900 MHz, red) or **433 MHz**: PAMR
  and base stations at 400-470 MHz (orange, with frequency and power) and
  licensed amateur stations (purple ring). The register lists amateur
  stations without band or power, so 70 cm (430-440 MHz, next to 433 MHz) is
  possible but not known for a given station. The popup lists only the
  chosen band's transmitters. Nothing in the register sits inside
  433.05-434.79 MHz: that band is licence-exempt and not registered.
- A sync now stores about 25.9k sites (868 view 17,660, 433 view 8,208: 452
  PAMR / base sites and 7,756 amateur stations).

### Backend
- Sync also keeps 400-470 MHz antennas (band `450`) and amateur sites (band
  `amateur`, no transmitters). `GET /api/antenna-register/sites` accepts a
  limit up to 50000.

## Update 2026-10-19 (open any graph larger + share it animated, feat/graph-zoom-panel-share)

Frontend only. No migration, no new dependency. Nothing is sent over the radio.

### Charts
- **"+" on every graph.** A small + in the top-right corner of each chart
  opens it in a large panel. The panel keeps the chart's controls: wheel
  zoom, drag pan, double-click reset and hover values. It opens at the zoom
  the chart was at; zooming in the panel leaves the small chart as it is.
  Clicking the chart itself still pans and resets as before. Exceptions: the
  Mesh Health signal scatter opens at full view (then zooms on its own), and
  the repeater telemetry history shares one zoom between the chart and its
  panel. Sparklines have no +.
- Covered: My Node charts, Mesh Health (requests, filter trend, scatter),
  Mesh Trends (all four), packet feed stats, link and relay detail, contact
  activity and telemetry, channel hop-width pie, repeater telemetry history
  and neighbour signal, SNMP charts, the map telemetry popup, the live signal
  card and the companion filter history.
- **Share a graph** (Share in the panel): the same share dialog as the other
  cards (Share / Copy image / Download image / Download animation). The
  image shows what the panel shows (the zoomed slice when zoomed), with the
  chart's title, the time range, the legend and the app brand, in the
  current theme's colours. The animation keeps the axes and lets the data
  flow in from left to right (a pie sweeps round) over 4 seconds, whatever
  the time range, with a clock running along and a label such as "24 h in
  4 seconds". A chart that has no time axis (packet type bars, hop counts)
  plays without the clock.
- The channel hop-width pie now sizes its rings in percent of its box (same
  look inline) so it grows in the panel.

## Update 2026-10-19 (antenna register map layer, feat/antenna-register-layer)

Migration `_154` (`antenna_register_sites`). No new dependency. Nothing is
sent over the radio.

### Map
- **Antenna masts (NL)** overlay (Overlays group): mobile-network masts from
  the public Dutch Antenneregister with antennas in the 700, 800 or 900 MHz
  downlink bands, the licensed bands closest to the 868 MHz mesh band. Red
  dots under the nodes, sized by the site's strongest antenna. A click shows
  each system and frequency with its sector count, beam directions, highest
  mount and strongest power (dBW as registered), plus the distance from your
  node. Nothing in the register sits inside 863-870 MHz: that band is
  licence-exempt and not registered.
- **Settings > Map > Antenna register (Netherlands)**: Sync now fetches the
  register (about 168k antennas on 17.7k sites today, a few minutes)
  in the background with progress. No automatic sync. A failed or empty sync
  keeps the previous data.

### Backend
- `GET/POST /api/antenna-register/*` (status, sync, sites, site). The
  register's WFS only serves RD New coordinates; `app/rd_new.py` converts
  them (about 0.3 m off PDOK's own coordinate pairs).

## Update 2026-10-19 (share card map came out empty, fix/share-card-blank-map)

Frontend only. No migration, no new dependency. Nothing is sent over the radio.

### Share cards
- **Empty map behind the routes.** In a long-open browser tab a share card
  could come out with the map credit but no map: the copied map picture was
  fully transparent. The cause is not found yet (a reload fixed it, and it
  did not happen in a fresh tab). The base map is now copied inside the
  frame MapLibre draws right after the map settled, while its pixels are in
  the buffer. A copy that is still (almost) fully transparent is retried
  once with a fresh map; if that is empty too, the dialog says the map did
  not load and offers **Make it without the map**, and the browser console
  gets a warning ("Share card: the base map copy came out empty twice")
  with the basemap, whether the WebGL context was lost, and whether the
  style and tiles had loaded (`share/basemapCapture.ts`).

## Update 2026-10-18 (share cards 2-5: trace, reach, mesh summary, filters, feat/share-cards-more)

No migration, no new dependency. Nothing is sent over the radio. Every card
uses the same 1200 x 630 layout and share dialog as the message card.

### Share cards
- **Trace route** (Share in the trace result header): every hop on the map
  with the SNR received there (one value per hop, coloured by strength), the
  route out and back to your radio, hops, weakest SNR and path length over
  the legs with known positions. The title names the turnaround hop (the
  middle of A,B,A, else the last hop). No round-trip time: the trace reply
  carries only the wait budget. The card shows when the result came in.
- **My node's reach** (Share on the Directly heard radar in My Node): a line
  from your radio to every node heard directly, coloured by signal,
  appearing in the order first heard; nodes heard directly ("50+" at the
  list's cap), furthest, repeaters, median SNR. Without your own position it
  is a diagram.
- **Mesh summary** (Share in the Mesh Health header, on tabs with a time
  window, not Spam & bots): the heard nodes on the map lighting up bin by
  bin with a packets-per-bin strip; nodes heard advertising, packets heard,
  airtime used, flood adverts (each left out when its data is missing).
- **Filter results**: a repeater's filter (SNMP node page, filter group;
  dropped per reason, airtime saved, every label in "would have" form in
  dry run), a
  companion's filter (SNMP companion filter group, or your own radio's
  receive filter history; hidden per reason), RTFM-EV's own filtering
  (Spam & bots tab, **Share as image** because that tab already has a
  "Share" trend toggle; spam, bots, malformed, duplicates, Spam Guard
  airtime saved when no channel filter is set, optional **Show top
  sources**, off by default) and the host repeater lifetime totals (judged
  to drop / forward, neutral wording because the totals mix shadow and armed
  runs; the kicker says off, shadow or armed; an image only). Counters that reset count the new value after a
  reset.
- **Hide my position** on the message, trace and reach cards draws a diagram
  (a loop out and back for a trace, a ring by signal for the reach card); the
  trace and reach titles then name no node ("Trace route", "Who my radio
  hears directly"). A trace with no located hop gets no map.
- The message card's hop figure now says "1 hop" for one hop.

### My Node
- **Custom range fix.** The directly heard neighbours (radar and lists) of a
  custom range were fetched from the start of time and refetched every 30
  seconds; they now use the custom start and end, and show nothing until the
  range is valid.

### API (read-only)
- `GET /api/packets/mesh-health/heard-bins?start_ts&end_ts&bin_count`: which
  contacts were heard (by advert) in each time bin.
- `GET /api/spam-guard/airtime?start_ts&end_ts`: airtime Spam Guard saved in
  a window. Kept hourly for all channels only (not per channel), 8 days;
  `partial` says when the window reaches back further, and nothing before
  `from_ts` is counted.

## Update 2026-10-18 (share a message's route as an image, feat/share-cards)

Frontend only. No migration, no new dependency. Nothing is sent over the radio.

### Messages
- **Share how a message travelled.** Messages with a path get a share
  action in the row, and the path view gets a **Share** button. It makes a
  1200 x 630 card: the user's saved basemap with every route coloured in the
  order it was heard (unknown or ambiguous hops drawn dashed), the message
  text, and up to four figures (routes, hops, straight-line distance, best
  SNR at my radio; a figure without a value is left out). Echoes of your own
  channel message get "How my message came back". The card carries the app
  brand (custom name and icon when set) and the basemap credit, and no URL.
- **Animation.** A GIF made in the browser when the dialog opens: the first
  frame is the finished picture, then the routes draw hop by hop and the
  last frame holds. Own encoder (`share/gifEncoder.ts`).
- **Dialog.** Share (system share sheet, when the browser can share files),
  Copy image (PNG), Download image and Download animation. Share and Copy
  need https or localhost; on a plain-http LAN address only the downloads
  show, with a note. **Hide my position** (remembered per browser) draws the
  routes as a diagram instead of on a map: no basemap, no credit, no node
  names, and no real directions or distances in the drawing. The title (with
  the sender's name), the text and the figures stay, so the straight-line
  distance is still on the card. When the basemap does not load, or WebGL is
  not available, the dialog offers **Make it without the map**; a single
  missing tile does not count as a failed map.
- **Straight line** is only shown when both the sender and your radio have a
  position (an unset position of 0,0 gives no figure).
- **Code.** New `frontend/src/share/` (engine: geometry, basemap capture,
  card layout, GIF encoder, share actions, dialog) and `share/cards/` (card 1
  model, render and wiring). Route line colours moved from `PathRouteMap` to
  `map/routeMapVisuals.ts`; `initialStyleFor` and `resolveBasemapEntry` are
  now exported from `map/MapSurface.tsx`. Behaviour of both is unchanged.

## Update 2026-10-18 (SNMP as a telemetry source, feat/snmp-telemetry-source)

Migration `_153` (`contact_snmp.use_as_telemetry`). No new dependency. Nothing
new is sent over the radio; the change makes RTFM-EV send fewer RF requests.

### SNMP
- **Use as telemetry** switch on a contact's SNMP card (repeater, room server
  or companion, off by default). A marked node's SNMP polls count as its
  telemetry: battery and chip temperature show in the map node popup and the
  map telemetry overlay, Fleet health (including the low-battery rule) uses
  the SNMP battery, and a repeater or room server gets one SNMP row an hour in
  its telemetry history (charts and the Home Assistant repeater sensors). The
  latest-telemetry view now picks each value from the newest reading that has
  it, so a fresh SNMP battery does not hide an older LPP outside temperature
  (`app/services/snmp_telemetry.py`, `routers/contacts.py`
  `get_latest_telemetry`).
- **RF only as a fallback.** A marked repeater on the RF tracked-telemetry list
  gets no status request (nor neighbour signal, region count or clock sync)
  while its SNMP polls are healthy: polling on and a good poll within three
  intervals, at least 10 minutes. When SNMP stops answering, the RF requests
  run again. The LPP sensor list is not affected, because SNMP has no sensor
  values yet (`radio_sync._run_telemetry_cycle`).
- **Clock state** on the SNMP card and node page from the node's `ntp_synced`
  value, with a warning when the clock is not synced, and a note when RF clock
  sync is paused for a marked node.
- Map popup: an **SNMP** tag next to the reading age and a separate **Chip
  temp** row (the MCU temperature, not an outside reading). The repeater
  telemetry history tooltip says "Source: SNMP" for SNMP rows.
- Community MQTT: SNMP-sourced telemetry is only forwarded with the new
  opt-in **Include telemetry read over SNMP** (`publish_snmp_telemetry`, off by
  default, on top of `publish_telemetry`).

## Update 2026-10-18 (SNMP latest values dashboard, snmp-layout-redesign)

Frontend only. No migration, no new dependency. Nothing is sent over the radio.

### SNMP
- **Latest values as a dashboard on desktop.** The "Latest values" block on an
  SNMP node page is no longer one long list per group in uneven columns.
  Radio traffic is a received/sent by flood/direct/total table (duplicates as
  a third row), with receive errors, TX queue and TX duty as figures and set
  error flags as a warning chip. Signal & air time holds RSSI, SNR, noise
  floor, WiFi RSSI, TX and RX air time and the neighbour count. Packet filter
  and companion receive filter drops are bars sorted high to low, with the
  rules at 0 behind a "+N at 0" toggle. Yes/no settings (filter on, dry run,
  NTP clock, gating on) are chips. "Total air time" now reads "TX air time"
  there: the firmware only counts completed transmits in it. Phones keep the
  previous list (`components/snmp/SnmpLatestDashboard.tsx`).

### Layout
- **No sideways scroll on a 390 px phone.** The top status bar needed about
  418 px, which widened every page on a narrow phone. The brand name now
  truncates with an ellipsis when space runs out, and the bar's gaps are
  tighter below the `sm` breakpoint (`StatusBar.tsx`, `shell/AppBrand.tsx`).

## Update 2026-10-18 (screensaver popup buttons close the popup, fix/screensaver-close-popup)

Frontend only. No migration, no new dependency. Nothing is sent over the radio.

### Map
- **Node popup Orbit / Flyover close the popup.** Clicking either button now
  closes the node popup before the screensaver starts, so it no longer sits
  over the moving view. Waking restores the camera; the popup stays closed.

## Update 2026-10-18 (map screensaver, feat/map-screensaver)

Frontend only. No migration, no new dependency. Nothing is sent over the radio.

### Map
- **Map screensaver** (Display panel > Screensaver, off by default, saved per
  browser). After a set number of idle minutes (1 to 120, default 5) the
  camera tilts and moves on its own. **Orbit** circles the selected node (the
  open node popup) or the map centre, a full turn every two minutes.
  **Flyover** glides between heard nodes (`last_seen` set, with a position)
  that the map currently shows under its filters, picking one of the nearest
  unvisited nodes each leg, facing the direction of travel and circling
  slowly over each node. Any pointer, wheel, key or touch input stops it and
  restores the exact previous camera; 2D lock is lifted while it runs and put
  back on wake. The idle clock only runs while the tab is visible, and the
  waking click is caught so it does not also act on the map. The camera it
  moves is not stored as the "remember last position" start view
  (`map/screensaver.ts`, `map/useMapScreensaver.ts`).
- **Orbit and Flyover buttons in the map node popup.** Orbit circles that
  node right away; Flyover flies to that node first and tours on from there.
  Both work with the idle screensaver toggle off. A run started this way
  ignores mouse movement (moving away from the button would end it at once);
  a click, scroll, key press or touch stops it and restores the view.

## Update 2026-10-17 (map node popups: theme fix and per-type layout, fix/map-popup-theme)

Frontend only. No migration, no new dependency. Nothing is sent over the radio.

### Map
- **Map popups follow the theme again.** Node and guessed-location popups
  stayed white with the theme's light text on dark themes (DarkDutch was
  barely readable). Since Tailwind 4 the popup rules sat in a cascade layer,
  and MapLibre's own unlayered stylesheet beat them regardless of specificity.
  They now live in an unlayered `map/maplibreTheme.css` loaded after
  MapLibre's, and the popup tip takes the popup colour on every anchor side.
- **Node popup laid out per node type** (`map/NodeMapPopup.tsx`). Every type
  shows a header (type icon ringed in the role colour, name, a recency dot
  matching the marker fill, "heard X ago", favourite star), chips for route
  (direct neighbour / N hops / flood), distance and direction from your radio,
  and reported vs manual location, and a footer with the actions and
  coordinates. Repeaters and room servers show power source with a battery
  bar, temperature and their neighbour count on the drawn advert/traffic
  links; companions show last DM and a learned/set route; room servers show
  last visited; sensors show temperature and battery as large readings.
  The recency dot and icon ring use the colours the map draws, so they
  follow colourblind mode. Telemetry older than a day is dimmed. An "Adverts heard" rate is fetched
  once per open from `GET /contacts/analytics` (read-only, aborted on close);
  it counts advert copies, so the same advert via several paths counts more
  than once.

## Update 2026-10-17 (Frontend test flake: route suggestions fetch, CI run 39059119427)

Tests only; the app does not change.

### Tests: `asks for route suggestions for companions only` (frontend)
- `src/test/contactInfoPane.test.tsx` failed on `main` (1b8e6335) with
  `expected "vi.fn()" to be called with arguments` / `Number of calls: 0`,
  while the same tests passed on the branch runs before it.
  `ContactRouteSuggestionsSection` calls `api.contactRouteSuggestions` from its
  own mount effect, and the test asserted the call right after the Notes field
  appeared, without waiting for that effect.
- The test now waits for the call with `waitFor`. The negative (repeater) check
  is unchanged.

## Update 2026-10-17 (theme dialog sections: feat/theme-dialog-accessibility-sections)

Follow-up to the accessibility settings. Frontend only: no migration, no new
dependency.

### Theme dialog (sun or moon button)
- New **Accessibility** section with the colourblind mode and reading font,
  the same settings as Settings > Local > Accessibility.
- Every section (Color theme, CRT screen effects, Accessibility, Desktop buddy)
  is collapsed by default. The sections you open stay open next time, per
  browser.
- With a reading font on, the theme picker fits as many columns as there is
  room for and wraps long names, instead of running names over the next
  swatch. With the theme's own font it looks as before.

## Update 2026-10-17 (Accessibility: colourblind mode and reading font: feat/accessibility-colour-reading-font)

Two per-browser settings that work on top of every theme. Frontend only: no
migration, no new npm dependency or environment variable. Not yet checked by
people with colour vision deficiency or dyslexia.

### Accessibility (Settings > Local > Accessibility)
- **Colourblind mode**: Off, red-weak or red-blind (protan), green-weak or
  green-blind (deutan) or blue-yellow (tritan). Each type has its own palette,
  in a light and a dark variant picked from the surface it sits on (the theme's
  cards; for map marks, the basemap). It swaps the status colours (success,
  warning, error, info, connected/disconnected), the map's SNR ramp, node
  recency and role colours, hop and route colours, and the colours that tell
  chart series apart. Role colours you picked yourself are kept. Off looks
  exactly as before. The palettes are tested: every pair that must differ stays
  apart under a CVD simulation (Machado et al. 2009, CIEDE2000 of at least 10),
  and status colours pass WCAG contrast on every theme's cards.
- Monochrome and the CRT themes get real status colour while a mode is on (an
  experiment; easy to switch off per theme).
- **Reading font**: Theme default, OpenDyslexic, Atkinson Hyperlegible or
  Lexend. Replaces the theme's text font, including the DarkDutch and MCEU
  heading fonts and the mIRC chat pane; code and packet data keep their
  fixed-width font. The fonts are served by the app itself (SIL Open Font
  License 1.1, from Fontsource 5.3.0).
- **Not by colour alone**: the radio status in the top bar shows a tick, a
  spinner ring or a cross on narrow screens, where its text is hidden.
- Node role colours are now saved only when they differ from the defaults.

## Update 2026-10-17 (shared dependency folder for worktrees: feat/shared-deps-folder)

Developer tooling only; the app does not change. Windows (PowerShell).

### Development setup
- **`scripts/setup/link_shared_deps.ps1`** links a worktree's
  `frontend/node_modules` and `.venv` to installs kept once in
  `RTFM-EV-deps/` next to the main checkout, so a new worktree needs no
  `npm ci` / `uv sync`. There is one install per lockfile version (plus Node
  major / Python interpreter), created the first time a worktree needs it, so
  a branch with different dependencies gets its own install and a shared one
  never goes stale. `-List` and `-Prune` show and clear installs no worktree
  uses. Documented in `docs/agents/ci-checks.md`.

## Update 2026-10-17 (host repeater: transport code 0 is un-scoped, fix/host-repeater-code0-unscoped)

No migration, no new dependency or environment variable. Not tested on air.

### Host repeater
- **A flood with transport code 0 is judged as un-scoped.** MeshCore 1.18
  treats code 0 as the wildcard region (#3568); the engine dropped such a
  packet as an unknown region. It now follows the rules for `*` like a plain
  flood, as in Dutch-MeshCore/MeshCore#22: it is dropped when unscoped floods
  are denied or the duty-cycle gate holds `*`, and `flood.max.unscoped`
  applies to it. Its policy `region` field is `unscoped`. Stock clients never
  send code 0.

## Update 2026-10-17 (message box keeps the cursor: fix/composer-keep-focus)

Richard's request. No migration, no setting. Not tested on a phone.

### Chat
- **The cursor stays in the message box after sending.** While a message is
  being sent the box is read-only instead of disabled, so it no longer loses
  focus (a disabled box drops it, and on a phone that closes the keyboard).
  After a failed send the cursor now also goes back to the box, with the text
  still in it; before, it was left on the page. After clicking Send the
  cursor returns to the box as before.

## Update 2026-10-17 (Spam Guard catch-up, parts 2 to 4: feat/spam-guard-catch-up-2)

The rest of the openhop-spamguard v5.37 catch-up, written from scratch. No
migration, no new dependency or environment variable. Not tested against a real
OpenHop node or on air.

### Spam Guard
- **Spam, not opinions.** A text you block yourself (Block text, This is spam)
  only stops names Spam Guard does not know: it sits after the known-people
  rule. It needs at least 12 characters, and This is spam is refused for a
  name Spam Guard knows or trusts. Every text block, and a repeater block that
  also stops known people, lasts at most 7 days and cannot be kept for ever.
  The "remember spam texts" setting stops at 7 days.
- **Short automatic lockdown during a big flood.** 12 made-up names through 6
  repeaters within two minutes: only known people get through for 15 minutes.
  On by default; ending it by hand holds it off for a day. Clear automatic
  blocks now leaves your own lockdown alone.
- **Campaign blocks correct themselves** when they catch three known people
  heard from their usual repeater. Known people no longer count as brand-new
  names towards a repeater block.
- **Known people list** on the Protection tab: search, Trust and Forget.
- **Graphs per channel** on the Overview when more than one channel is
  protected.
- **Switch to Protect by itself** after watching (off by default): after a day
  with 10 spam messages it would have stopped, or three quiet days. It waits
  for you after a Not spam on something it would block or when more than 3
  genuine-looking messages were held. Stay in Monitor and Watch again on the
  Overview.
- Attack simulation (stopped / held, host): seed 1 96.9% / 2.2%, seed 2
  97.2% / 1.0%, seed 3 97.4% / 3.0%, seed 7 97.2% / 1.4%, cold start
  97.2% / 1.8%.

## Update 2026-10-17 (Spam Guard catch-up, part 1: feat/spam-guard-catch-up-1)

Catching up with openhop-spamguard v5.12 to v5.37, written from scratch (since
v5.33 SpamGuard is AGPL-3.0; no code or test data is taken from it). No
migration, no new dependency or environment variable. Not tested against a
real OpenHop node or on air.

### Spam Guard
- **Repeat guard.** One name sending the same message more than 3 times in 10
  minutes gets further copies of it held back for an hour (rule names end in
  `(repeat)`). Their first copies and anything else they say still go out;
  others quoting it are not affected. Settings under Duplicate suppression.
- **Newer floods.** A real-looking first name with a random tag (`Marco-7fq2k`)
  counts as made-up, a call sign after a name (`Jan-pd0abc`) does not. Short
  unreadable text from a name Spam Guard does not know counts as made-up too
  (new setting, on by default).
- **Known after three genuine messages** (was one). People already known stay
  known.
- **Keep getting to know regulars.** A fresh start learns known people from the
  chat stored in the last day. A regular caught by a block while heard from
  their usual repeater keeps counting towards known. Regulars saying the same
  greeting never make a spam campaign, and are no evidence of a repeater
  changing identity.
- **Simulated attack test.** A deterministic six-hour chat plus three-hour
  attack, judged by both the host engine and the OpenHop policy port, now gates
  the test suite: at least 90% of spam stopped, at most 3% of regulars held.
  Before this change (cold start): host 93.2% stopped / 3.2% held, OpenHop
  92.3% / 2.9%. After, cold start: host 96.9% / 3.2%, OpenHop 95.7% / 2.9%.
  After, starting from a day of stored chat (what a fresh start now does):
  host 96.9% / 1.4%, OpenHop 95.7% / 1.2%.

## Update 2026-10-16 (Spam Guard on OpenHop: own messages, rule ceiling, fix/openhop-own-sends-rule-cap)

No migration, no new dependency or environment variable. Not tested against a
real OpenHop node.

### Spam Guard
- **Your own messages are never dropped on an OpenHop radio.** OpenHop runs
  what its own companions send (the one RTFM-EV is connected to included)
  through the same policy rules, and does not send a message a rule drops. A
  duplicate, lockdown or text block could therefore stop your own message.
  Every drop rule Spam Guard writes to the node now also says
  `local_transmission` is not true. A node without that field matches the rule
  as before. The host repeater is unchanged. Found while comparing with
  openhop-spamguard v5.28, which made the same change.
- **"Most rules at once" stops at 500** (was 2000). More rules can overload an
  OpenHop node. A higher value saved earlier, in the settings or in a Spam
  Guard profile, is read as 500, so older settings still load.

## Update 2026-10-16 (meshcomod commands in the radio console)

No migration, no new dependency or environment variable.

### Radio console
- **meshcomod's own commands work in the radio console.** On meshcomod, `help`,
  `status`, `mac`, `ota ...`, `wifi ...`, `tcp ...`, `ble ...` and the `ok` /
  `cancel` confirmation answered "Unknown command": the radio's 1.18 command
  line does not have them, they only run for a DM to the Meshcomod contact.
  `POST /radio/cli` now sends those to that contact and returns the DMs it
  answers with (up to 15 s for the first one, `wifi scan` and `ota check` go to
  the network; done 1.5 s after the last). The command and the answer also show
  in the Meshcomod chat. `ota update` / `ota url` return on the first answer:
  the radio may only answer once the flash is done. Other commands (`ver`,
  `get`, `set`, `reboot`, ...) still go to the command line.
- The console offers these commands in its type-ahead only for our own
  meshcomod radio, and asks before `wifi off|apply|clear` and
  `ota update|url|start`.
- `wifi set pwd <pw>` is masked in the logs like `set wifi.pwd`.

## Update 2026-10-16 (network scan, live signal card, feat/lan-discovery-live-signal)

No migration, no new dependency or environment variable. The scan was tried on
a real network; the automated tests run the probes against scripted servers on
loopback.

### Network scan (Tools > Network scan)
- **New page** that finds MeshCore devices on the local network. The server
  checks every address of the IPv4 addresses or networks you enter (local
  network only, at most 1024 per scan); nothing goes over RF. Networks the app
  already knows (the TCP radio and SNMP hosts) are offered.
- **SNMP** (on by default): one GET for the MeshCore name, firmware and uptime
  plus sysName / sysDescr, with the community you enter (never stored or
  returned). Finds observer repeaters, room servers and meshcomod companions;
  other SNMP devices are listed behind "Show other devices".
- **App port** (off by default): the companion protocol on TCP 5000,
  `APP_START` then `DEVICE_QUERY`, for the role (companion, repeater, room
  server, sensor), name, public key, model and firmware of any MeshCore device
  with WiFi app access. Opt-in with a warning because a stock MeshCore WiFi
  companion drops its connected app when a new TCP connection arrives. The
  radio this instance uses over TCP is always left out.
- **Web config** (off by default): one `GET /api/status` on HTTP 80 finds DMC
  observer repeaters and room servers while their config page runs, also with
  SNMP off. No login, nothing changed; only replies with the observer's status
  fields are listed. Matched to the contact on the node id (start of the
  public key), with an "Open web config" link.
- Found devices link to their contact (public key, web config node id, or a
  name only one contact has), and **Set up SNMP** stores the found address on
  that contact.
- API: `GET /api/lan-discovery/suggestions`, `GET`/`POST /api/lan-discovery/scan`,
  `POST /api/lan-discovery/scan/cancel`.

### My Node
- **Live signal card**: the RSSI of every packet of the last 2, 5 or 15
  minutes, coloured by packet type, against the stored noise floor, with last
  (and its SNR), noise floor, peak and margin meters. Uses the live packets the
  page already has and the 60-second noise floor samples.
- The packet type colours moved to `components/mynode/packetTypeColors.ts`
  (unchanged values).

## Update 2026-10-16 (mesh text hardening)

No migration, no new dependency or environment variable. Follows an audit
against the [MeshCore XSS in Home Assistant](https://mxsasha.eu/posts/meshcore-xss-home-assistant/)
write-up: the web UI renders node names and messages as text everywhere, so
these changes harden the places that pass mesh text on to other systems.

### Apprise
- **Mesh text is escaped in markdown bodies.** With "Markdown formatting" on,
  `{text}`, `{sender_name}` and `{channel_name}` get a backslash before
  `` \ ` * _ ~ [ ] < > ``, so a node name or message cannot add raw HTML, links,
  images or emphasis to a notification (Apprise turns markdown into HTML for
  email, Telegram and similar targets). The format string's own markdown is
  untouched. Plain-text mode is unchanged.

### Link previews
- **Only http(s) preview images.** A page's `og:image` / `twitter:image` is
  kept only when it is an absolute `http://` or `https://` address; other
  schemes and relative paths are dropped.

### Home Assistant docs
- `README_HA.md`: the message feed example now warns that names and message
  text arrive unfiltered from the mesh and must be escaped by any card that
  builds HTML from them.

## Update 2026-10-16 (buddy add-on tours, meshcomod command contact, feat/buddy-feature-tours)

No migration, no new dependency or environment variable. Both parts follow the
firmware source of `Elektr0Vodka/meshcomod` `main` 938352fa (the built-in
Meshcomod command contact, the 1.18 command line extras, the receive filter).
Not tested against a real radio: the Meshcomod contact is checked with tests and
a radio-less backend only.

### meshcomod command contact
- **Recognised.** meshcomod lists a built-in "Meshcomod" contact (key prefix
  `MESHCM`) whose chat runs commands on the radio itself. Its chat now says so,
  has buttons that put `help`, `status`, `wifi status` or `ota check` in the
  message box, and asks before `reboot`, `bootloader`/`dfu`, `ota update`,
  `ota start`, `ota url`, `wifi off`, `wifi clear`, `tcp off` and `ble off`.
  The "profile details haven't arrived" banner is gone for it.
- **No stray copy on the radio.** A DM to it no longer loads the contact onto
  the radio first (that stored a real copy of the fake contact), sets no flood
  scope, and is never retried or followed by a path reset; the radio confirms
  it itself. Contact sync never loads, removes or counts it, and never writes
  permission flags to it.
- **Stays local.** Its chat is not sent to MQTT, Home Assistant, webhooks, SQS,
  Apprise or Web Push and raises no notification, sound or buddy line (replies
  still count as unread). Trace, path discovery, telemetry, permission switches,
  route suggestions, sharing and the remote console are hidden for it, and the
  API refuses the mesh actions with 409.

### Desktop buddy
- **Two add-on tours.** Next to the guided walkthrough, the buddy has a
  **MeshCore 1.18 tour** (the command line in Settings > Radio and on My Node,
  another companion's command line in a chat and in its contact info, the
  Remote CLI permission, the sensor dashboard) and a **meshcomod tour** (the
  Meshcomod panel, the CAD button in a chat header, the built-in Meshcomod
  contact whose commands run on the radio, the command line, and the companion
  receive filter with its counters and backup). They start from the User Guide
  and the buddy menu, each keeps its own paused stop, and they only navigate:
  nothing is typed, run or sent.
- **Only what the radio has.** A tour shows once this page load has seen a
  radio with its firmware, and stops for a missing feature, contact or sensor
  are left out. The 1.18 tour opens the companion heard most recently and never
  the Meshcomod contact.
- **Offered once.** The first time a browser sees such a radio, a card offers
  that tour once, also to existing users. One card shows at a time (the
  walkthrough first), and after "Not now" or "Don't ask again" no other card
  follows on that page load.

## Update 2026-10-16 (SNMP for companions, feat/companion-snmp)

No migration. Builds on feat/snmp-added-oids. Companion side: meshcomod's
SNMP agent (Elektr0Vodka/meshcomod main 938352fa, `docs/companion_snmp.md`).
Checked against a real meshcomod companion (v1.18.0.1-pre2, Heltec V4).

### SNMP polling
- **Companions.** The **SNMP (LAN)** card is now on companion contacts too,
  so a meshcomod companion (including your own connected radio, which is a
  companion contact) can be added to the Tools > SNMP list. Its IP address
  or hostname is typed in; **Ask node for its address** stays on repeaters
  and room servers, since it needs a remote admin login.
- **Companion OIDs.** meshcomod's `.9` group (TCP and WebSocket clients,
  contacts, channels) and `.10` group (receive filter on/off and its totals
  per reason, Counter32) are read, shown and charted. What a companion does
  not serve (MQTT bridge, duty cycle, duty gate, repeater filter,
  neighbours) answers noSuchObject and is hidden, except the three original
  MQTT values, which keep showing `-` as before.

## Update 2026-10-16 (SNMP: added observer OIDs, console commands, feat/snmp-added-oids)

No migration (SNMP polls are stored as JSON, new keys just appear). No new
environment variable. Firmware side: Dutch-MeshCore/MeshCore PR #16
(`feature/dmc-observer-dev-snmp-battery`, `MQTT_SNMP.md`). Not tested against
a node running that firmware yet: verified with tests against a scripted SNMP
agent only.

### SNMP polling
- **31 more OIDs.** Battery (mV), MCU temperature, reset reason (code and
  text), TX queue, duplicate flood/direct packets, RX air time, TX duty cycle,
  error flags, NTP clock state, lowest free heap, the duty gate group (`.6`),
  the packet filter group (`.7`: on/dry run, drops per rule, air time saved)
  and the neighbour count (`.8`). The existing 22 OIDs keep their number,
  type and handling.
- **Missing is normal.** Older firmware, room servers (no `.6` / `.7`) and
  other builds answer noSuchObject for what they do not have. That value is
  "not supported": the field and its chart are hidden, nothing is logged and
  the poll still counts as good.
- **Smaller requests.** The table is read in GETs of at most 22 OIDs, the
  original table first. The firmware's SNMP library sends no reply at all
  when a reply does not fit its 1400-byte buffer, so one GET for all 53 OIDs
  would risk a timeout.
- **Host agent unchanged.** RTFM-EV's own SNMP agent still serves only the
  original 22 OIDs; the added ones answer noSuchObject.

### SNMP pages
- **Values.** Battery shows volts, temperature in °C; 0 mV and -127 °C show
  n/a and are never charted. Error flags are decoded into names, reset reason
  codes into ESP-IDF reason names, on/off values into Yes/No.
- **Graphs.** Node page charts for battery, MCU temperature, RX air time,
  duty cycle, TX queue, duplicates, lowest free heap, duty gate layers, filter
  drops per rule (rules that never dropped are left out), filter air time
  saved and neighbours. Counter32 totals are shown as a rate; a value lower
  than the poll before (reboot or `clear stats`) starts over instead of
  drawing a negative rate. There is no 2^32 wrap handling (none existed).
- **Reboots.** Each reboot in the period (uptime went down) is listed with the
  reset reason of the new boot, or "Reason not reported" on older firmware.

### Console command suggestions
- **DMC firmware.** The repeater console type-ahead now has the DMC
  commands: SNMP, duty gate (`dc.gate`), the packet filter (`filter ...`),
  MQTT and broker slots (`mqtt.*`, `mqtt1.*`), WiFi and link, timezone,
  alerts, display, fan, radio watchdog, OTA channels and web config. Each says
  "(DMC)" or "(DMC observer)", since stock firmware does not know them.
- **MeshCore 1.18.** Added `room.post` and `get/set extra.sf`, which the 1.18
  source has but its docs page does not.
- **meshcomod companion.** The companion console has `wifi.apply`, the SNMP
  commands and the receive filter commands. The five radio settings meshcomod
  answers "unsupported" are marked "(not on meshcomod)". `wifi.apply` and
  `wifi.clear` now ask for confirmation, like `set wifi.*`.

### Home Assistant
- **Sensors only when served.** The added SNMP sensors are created once the
  node's newest stored poll served them, so older firmware and room servers
  get no empty sensors. Battery is a voltage sensor, MCU temperature a
  temperature sensor; their "cannot measure" values are not published.

## Update 2026-10-16 (meshcomod companion receive filter, feat/meshcomod-companion-filter)

Migration `_152` (companion_filter_history, companion_filter_backups). No new
dependency or environment variable. Built against meshcomod `main` 2e637c22
(the `filter` CLI from `Feat/companion-receive-filter`). Not tested against a
real radio running the filter yet; the reply parsers are tested against the
firmware source formats.

### Companion command line on meshcomod
- **Console unlocks on meshcomod 1.18.** meshcomod always reports version code
  27, so the command line was blocked for every meshcomod build. The version
  string now decides: `v1.18.0.1` and later get the Settings > Radio and My
  Node command line; older meshcomod stays blocked.

### Companion receive filter (meshcomod)
- **Settings card.** A **Companion receive filter** card in Settings > Radio
  when the connected meshcomod radio answers `filter`: on/off, malformed scan,
  message age limit, blocked path prefixes, sender and text rules (block or
  throttle, with probability). Everything runs on the radio's command line and
  never transmits.
- **Counters and history.** Live hidden counts per reason, per prefix and per
  rule (with throttle passes). The 60 s stats sampler stores the totals; the
  card charts hidden messages per interval for 1h/24h/7d/30d. Radio restarts
  (counters back to zero) are handled. Kept as long as airtime history.
- **Backup and restore.** The filter settings are kept per radio. A plain read
  only creates the first backup, so a radio read after a flash does not wipe
  it; **Restore backup to radio** resets the filter and replays the backup.
- **Clipped replies.** The radio's 158-byte reply limit can cut a long rule
  list; the card and the backup flag it.

## Update 2026-10-15 (MeshCore 1.18 parity, feat/meshcore-1-18-parity)

Migrations `_150` (contacts.remote_cli, messages.cli_permitted) and `_151`
(sensor_push_subscriptions). meshcore_py 2.3.15 to 2.3.16. No new environment
variable. Covers MeshCore firmware v1.18.0 (released 2026-10-15). Not tested
against a real 1.18 radio or sensor yet: everything that transmits (remote
commands, sensor subscribe and renew) is verified with tests only.

### Companion command line (firmware 1.18+)
- **Your own radio.** A command line card in Settings > Radio and on My Node
  runs commands on the connected radio (`CMD_RUN_CLI_COMMAND`): radio
  settings such as `cad`, `int.thresh`, `txdelay`, `direct.txdelay`,
  `agc.reset.interval`, plus `tz.offset`, `name`, `pin`, WiFi settings on
  WiFi builds, `reboot` and `poweroff`. It runs on the radio itself and never
  transmits. On older firmware, meshcomod and OpenHop the card says it needs
  1.18.
- **Other companions.** The same console in a chat contact's info and as a
  toggle in the DM header sends the command over the mesh. The other side only
  answers if it gave you Remote CLI permission; without a reply the console
  says so.
- **Confirm first.** `reboot`, `poweroff`, `shutdown`, `set radio`, `set pin`
  and `set wifi.*` ask for confirmation. The WiFi password and PIN are masked
  in the server log.

### Remote CLI permission
- **Per contact.** A "Remote CLI" switch in a chat contact's info lets that
  contact run commands on your radio (contact flags bit 0x10). Turning it on
  asks first, since the contact can then reboot the radio, change its radio
  settings and read its WiFi password. Kept and re-applied like the telemetry
  permissions.

### Incoming commands
- **Shown, not chat.** A command another companion sends to your radio shows
  in that DM as a dashed line with the command and whether your radio
  answered or ignored it. It raises no unread count, notification, sound or
  Web Push and is never sent to MQTT or other fanout.

### Sensors
- **Sensor dashboard.** A sensor's chat keeps its messages (sensors send
  their alerts as DMs) and gets a collapsible "Sensor login & dashboard"
  panel above it: login, LPP telemetry, min/max/average over 24 hours, access
  list and console. On desktop the sensor's contact info has the same
  dashboard.
- **Live telemetry push.** Pick up to 14 bytes of watched channels with a
  minimum change each and switch push on: the sensor then sends new readings
  by itself, which land in the contact's telemetry history and fanout.
  RTFM-EV renews the subscription before it runs out (the firmware grants
  at most about 18 hours) and retries every 15 minutes after a failure. The
  sensor needs a scope region to push.

### Fixes
- **Transport code 0 is unscoped.** Packets with a first transport code of 0
  no longer count as region-scoped, matching firmware 1.18.
- **Repeater power.** The repeater Node Info pane shows the 1.18 `power`
  reply (battery, USB, solar, external power, charger). The console also
  suggests `power` and `gps diag`.

## Update 2026-10-15 (Spam Guard rule cap, Mesh Trends stored windows, OpenHop rule list, fix/openhop-rule-cap-mesh-trends)

No migration, no new dependency, no new environment variable.

### Spam Guard
- **"Most rules at once" now holds for every rule.** Blocks that let known
  people through (repeater blocks in the recommended "anything passing
  through, except people it knows" mode, link blocks, lockdown, rotation
  blocks) make one rule per protected channel, and those rules were never
  counted against the limit. During an attack on five channels this put 740
  rules on an OpenHop node with the limit at 170, and the node's database
  locked up. These rules now count too: the newest blocks are kept, a block
  that does not fit is left out whole, and the page shows that the limit was
  reached.

### Mesh Trends
- **Live tab, windows from 20m up and custom ranges.** The traffic timeline,
  Unique Sources, Strongest Neighbor, Median RSSI and the three neighbor lists
  now fill in from stored packets, where they stayed empty after 10m. The
  timeline labels show the date once a range is longer than a day. Stored
  windows count each packet once; the live and session windows count every
  time a packet is heard (the note under the window selector says so).

### Mesh Health (Spam & bots)
- **OpenHop rules in order.** The node owner's own rules are listed first in
  name order with numbers counted (1, 2 ... 10, 11), then Spam Guard's rules
  by packets, then the default action. Scramble keeps that order.
- **Copy list.** A button on the OpenHop rules card copies the list as text
  (rule, action, packets, and the number of messages without a recorded
  outcome).

## Update 2026-10-14 (Mesh Trends keeps a restored custom range, fix/packet-stats-custom-restore)

No migration, no new dependency, no new environment variable.

### Mesh Trends
- **Custom range after a refresh.** On the Live tab, a custom range restored
  after a page refresh (or after switching back from the Historical tab) is
  loaded again, instead of showing an empty window until Apply was pressed.
  Mesh Health, Packet History and the SNMP node page were checked and already
  load their restored range.

## Update 2026-10-14 (My Node keeps the restored time window's data, fix/mynode-window-restore)

No migration, no new dependency, no new environment variable.

### My Node
- **Noise floor and battery after a refresh.** With a historical window
  (1h to 1y) selected, a page refresh or the refresh button could replace
  the Noise Floor and Battery charts with the last 24 hours, while the window
  still read 7d or 1y. The page load now only fills those two charts in the
  live 20m window.
- **Custom range after a refresh.** A restored custom range is applied again
  on load, so the charts show that range instead of live data. Apply on a
  custom range now also loads the Noise Floor and Battery charts for it.

## Update 2026-10-14 (Onboarding wizard, plan 32 Phase 6, feat/device-onboarding-wizard)

No migration, no new dependency, no new environment variable. Builds on Phase 3 (USB cable in the browser) and only strings its steps together; nothing new is sent to a device and nothing goes over the radio of this app. Not yet tried on a real device.

### Fleet
- **Onboard a device.** New page Tools > Fleet > Onboard a device
  (`#fleet/onboard`). For a repeater or room server on a USB cable it goes
  through: connect and read; find the asset with the device's public key, or
  create one (label, role and board filled in from the device), keeping the
  device's own key or giving it a new key made in the key vault; store the
  current settings as a "before" snapshot; make the wanted config from a
  template with its variables; preview and apply it exactly as on the asset
  page (every command shown, a confirm, one command at a time with a
  read-back, the private key and radio ticks off every time); read the device
  again and compare; store the result as an "after" snapshot; set the status
  (deployed or in stock) and write an onboarding entry in the asset's log.
  Every step can still be done by hand on the asset's page.
- **A new key.** With a new key the wanted config also holds the asset's own
  private key from the vault (as its vault id, never the value). Applying it
  needs the private key tick; the device takes the new identity after you
  restart it, and the compare step says so. The device's settings from before
  are not stored then, because they belong to its old key.
- **Wanted config with the asset's key.** "Create from a template" can now
  also put the asset's own private key from the vault into the config, or
  make a config that holds only that key. It needs the vault unlocked and a
  private key in it that belongs to the asset's public key.

## Update 2026-10-14 (Device config over a USB cable in the browser, plan 32 Phase 3, feat/device-config-usb-browser)

No migration, no new dependency, no new environment variable. The browser talks to a repeater or room server on a USB cable (Web Serial); the server never opens a port and nothing goes over the radio of this app. Built and tested against recorded replies only: not yet tried on a real device.

### Fleet
- **Read a device on a USB cable.** The Configs block of an asset has a
  "USB cable (this browser)" part. Connect a repeater or room server that is
  plugged into this PC, and Read reads its settings the way the Dutch MeshCore
  toolbox's USB config page does: name, role, firmware, board and public key,
  every CLI variable its firmware has, and the packet filter, region,
  hardware and observer (MQTT) sections where the firmware has them. It
  shows who the device is and whether it is this asset (same public key).
  Store as a snapshot keeps it as a config of the asset, in the toolbox's
  file format; its secrets go to the key vault as with an imported file. An
  asset without a public key can take the device's when you tick it.
- **Apply a stored config.** Pick a config of the asset. The app reads the
  device again and shows every setting that differs, every command it would
  send in order, and what it leaves out and why. Nothing is sent before you
  tick that you checked the commands. Then it sends one command at a time,
  reads the setting back, and stops at the first answer that is not as
  expected. The outcome, with the commands as shown, is written to the
  asset's log (new log kind "Config applied").
- **Separate ticks.** Writing the private key and changing the radio
  (frequency, bandwidth, SF, CR) are left out unless their own tick is on;
  both are off every time. A device with another public key is only applied
  to when the config holds this asset's own private key and that tick is on.
- **Never sent:** `erase`, `reboot`, adverts, anything else outside `ver`,
  `board`, `get`, `set`, `filter` and `region` (and their read and set
  forms). The region tree is not rewritten (that would remove every region
  first); home and default region are. A restart that some settings need is
  left to you, because a node that starts sends an advert.
- **Secrets.** A secret is only written when the key vault is unlocked; it
  is shown as `********` in the commands and never logged. Using vault
  secrets for an apply is in the audit log as `config_apply_planned`.
- **Needs** Chrome or Edge on a desktop, and the app opened as
  `http://localhost:8000` on the PC with the cable (or over HTTPS). The page
  says so otherwise.
- The packet filter's soft rate limit, which the toolbox file does not hold,
  is read from the device and kept when a rate is changed.

## Update 2026-10-14 (Device config: compare with what the node reported, plan 32 Phase 2, feat/device-config-compare-reported)

No migration, no new dependency, no new environment variable. Read-only: this compares with data the app already stored. No node is asked anything and nothing is sent.

### Fleet
- **A config against what its node reported.** An opened config now has a
  "What the node reported" part. It lists the settings where the config
  differs from the newest values the app has stored for the node with the
  asset's public key: the repeater or room panes you opened for it (Node Info,
  Radio Settings, Advert Intervals, Owner Info, Regions) and its SNMP polls.
  Each line shows the value in the config, the reported value, and which pane
  or poll it came from and when that was stored.
- **Which settings.** Name, latitude, longitude, the four radio values
  (frequency, bandwidth, spreading factor, coding rate), TX power, airtime
  factor, repeat, flood max, both advert intervals, owner info and the home
  region. Only settings both sides have are compared. A setting of the config
  that has no stored report is listed as such, so you can see which pane was
  never opened.
- **Same means same on the device.** The toolbox file holds the position with
  5 decimals and the frequency with 3, and the node answers with more, so
  those count as the same within half of that last digit. A line break in the
  owner info is the same as the `|` the CLI shows. The home region is only
  compared with a complete admin dump of the region tree.
- **What it is not.** It does not read the node, so a stored value can be
  older than the node's current setting. A pane read again with unchanged
  values keeps its first date. A companion's file has nothing to compare with,
  and an asset without a public key cannot be matched to a node.

## Update 2026-10-14 (Device config library, plan 32 Phase 1, feat/device-config-library)

Migration `_149`. No new dependency and no new environment variable. Nothing here reaches a device: no serial port, no LAN call, no radio. Reading a config from a device and applying one to it are later phases and are not in this change.

### Fleet
- **Config files per asset.** An asset's page has a Configs block. Import
  stores the config file of a device with that asset: the file the Dutch
  MeshCore toolbox's USB config page saves for a repeater or room server, or
  the version 1 file of Settings > Radio for a companion. Each import is a new
  entry, so the block is also the history. You say whether a file is what the
  device had ("read from the device") or what it should have ("wanted"), and
  can note the role, the firmware version and a label. Those sit beside the
  file, not in it, because the file formats have no place for them.
- **Profiles.** The app picks a profile from the sections a file has: stock
  firmware (`vars` only, with or without a region section), DMC repeater (a
  packet filter section), DMC observer (an MQTT section) or companion. You can
  correct it at import and afterwards. A key the app does not know is kept
  where it is and written back unchanged.
- **A stored config never holds a secret.** The private key, the guest
  password, the Wi-Fi password, the alert key, the SNMP community, the broker
  passwords and tokens and the bridge secret are taken out on import. With the
  key vault unlocked they are stored there, encrypted, and the config keeps a
  reference. With the vault off or locked they are not kept at all, and the
  page says how many were left out and what to do to keep them. Which keys
  are secrets depends on the file, not on the profile, so a wrong profile
  cannot leak one. A text value under an unknown key whose name looks like a
  secret (password, token, psk and the like) is treated as one too.
- **A file of another device is refused.** When the asset has a public key
  and the file's private key belongs to a different one, the import stops and
  stores nothing.
- **View and compare.** "View" shows a config by section. A secret shows as
  "Secret, in the vault" or "Secret, not stored", never as a value. "Compare"
  lists what differs from another config of the same asset. Secrets are
  compared by their vault entry only, and one without a stored value is listed
  as not comparable.
- **Export.** "Export" saves the file again, named the way the toolbox names
  its own export, with nothing of this app in it and the secret keys left out.
  "Export with secrets" appears while the vault is unlocked, asks for a second
  click, puts the stored secrets back and is written to the vault's audit log.
  A file exported with all its secrets is the file that was imported.
- **Templates.** "Save as template" turns a stored config into a template:
  the name, the position and every secret are left out. Tools > Fleet > Config
  templates lists the templates and edits them: the document as JSON, and its
  variables (a name, text, number or yes/no, a default, a description). Write
  `{{name}}` in the document where a variable goes; `{{asset.label}}`,
  `{{asset.org_serial}}` and `{{asset.site_name}}` are always there. "Create
  from a template" on an asset's page fills the variables and stores the
  result as a wanted config. A template never holds a secret value: the server
  refuses one, also as a variable.
- **Deleting.** Deleting a config leaves its secrets in the vault. Deleting an
  asset removes its configs with it (an asset that still has secrets cannot be
  deleted, as before).

## Update 2026-10-14 (Mesh Health "Spam & bots" statistics)

Migration `_148`. No new dependency. Nothing in this change transmits, and no
detection or forwarding rule changes.

### Mesh Health
- **New tab: Spam & bots.** Statistics about channel messages flagged as spam,
  malformed or duplicate, and messages from senders on a bot list, for the
  window chosen in the shared time selector and optionally for one channel.
  It shows totals with their share of channel traffic, a trend chart (counts
  or share), three offender tables (senders, channels, source repeaters) that
  sort, page and export to CSV, and a Filters section: the Spam Guard outcome
  (stopped, would have stopped while nothing was being withheld, as in
  Monitor, let through, held, clean) with a catch rate, which kind of block
  caught a message, your own "This is spam" / "Not spam" answers as
  confirmed, missed and false positives, the cause of malformed messages,
  and packets per OpenHop rule (allow, drop and log only).
- **Two bot numbers.** "Bots" counts the messages in the window whose sender
  is on an enabled bot list today, also messages stored before that sender
  was listed. Next to it is the number flagged when the message arrived,
  which does not move when the lists change.
- **Sharing.** Copy a short text summary, download the whole report as JSON,
  or download a table as CSV. Scramble names replaces sender names, private
  channel names and the names of OpenHop rules you wrote yourself with codes
  in the tab and in every export; public and #name channels keep their name.
  A channel key is never part of an export, and never part of a rule name
  either: Spam Guard names its OpenHop rules after the channel key, so the
  server replaces a key in a rule name with the channel name (public
  channel) or a short one-way id (any other). The summary says "stopped"
  only for messages that were really withheld. A CSV cell that a
  spreadsheet would run as a formula gets a leading quote.
- **Details.** A source repeater is named only from repeater contacts. The
  report loads again after a sender was added to a bot list, and an answer
  for a window or channel that is no longer chosen is dropped. The OpenHop
  rules card says when it is not narrowed by the channel filter. The table
  and trend switches and the Scramble explanation are announced to a screen
  reader.

### Stored per message (migration `_148`)
- `messages.bot`, `malformed_reason`, `spam_outcome`, `spam_block`,
  `spam_enforced` and `spam_label`. The malformed cause is filled in for
  messages already flagged. The others start with this version: older
  messages show as "no recorded outcome". The backfill of the cause runs on
  every start of the migration, so one that was interrupted is finished by
  the next.
- Spam Guard writes the outcome when a message settles (two minutes after it
  arrived), with the same rule as its own hourly counters, so the tab and the
  Spam Guard page agree. A restart inside those two minutes leaves that
  message without an outcome.

### API
- `GET /api/filter-stats?start_ts&end_ts&channel&buckets&limit`. A window
  longer than 92 days is refused (400): every message of the window is read
  into memory, and the tab asks for 30 days at most.

## Update 2026-10-14 (Filter library: Spam Guard profiles, feat/filter-profiles)

Migration `_147` (`filter_profiles`, `filter_profile_in_use`). No new dependency.

### Spam Guard
- **Profiles.** The Settings tab of the Spam Guard page has a Profiles card.
  A profile is a saved set of detection settings (sensitivity and every
  changed setting) plus the mode. "Save current as profile" stores what is in
  force now; Apply puts a profile's values in place by hand. Nothing switches
  on its own.
- **What a profile never holds:** the protected channels and their keys, the
  three exception lists, the pause, and the evidence log settings. Applying a
  profile leaves all of those as they are.
- **You see what changes first.** Apply opens a list of every value that will
  change, old and new. A profile that switches Monitor to Protect says so, and
  the server refuses that switch without the confirmation.
- **In use and modified.** The card shows which profile was applied last. When
  the live settings differ from it (also after "Reset settings"), it says
  "modified" and offers Save to profile and Revert.
- **Share as a file.** Export downloads a profile as JSON
  (`rtfm-ev-filter-profile` version 1, at most 256 KiB); Import file stores one
  as an own copy and never applies it. A file with unknown fields, with
  channels or keys, or with the evidence log settings is refused.
- **Limits:** a name of at most 64 characters, 100 profiles.
- This is the first part of the filter library. Forwarding rule sets, view
  profiles, URL subscriptions and a catalogue are planned and not in this
  change.

### Internals
- The check that refuses first-hop matching on an OpenHop node moved from the
  settings route into `SpamGuardRuntime.refusal`, so the settings form and a
  profile go through the same check.

Not tested on air: the effect of a profile that switches to Protect on an
armed host repeater or on an OpenHop node.

## Update 2026-10-14 (Fleet management, plan 31 Phases 1 to 5, feat/fleet-asset-register)

Migrations `_143` to `_146`. No new dependency. Nothing here uses the radio. New environment variable `MESHCORE_FLEET_VAULT_ENABLED` (default off).

### Fleet (new Tools page)
- **An asset register.** Tools > Fleet lists the devices you keep track of,
  one row each, with what only you know about a device: your own label, the
  organisation serial, the hardware serial, model, role, Wi-Fi and Bluetooth
  MAC address, who it is assigned to, the site, a status and notes. The status
  is in stock, deployed, maintenance, lost, stolen or retired.
- **Linked to the node by its public key.** An asset can carry a node's public
  key. When a contact has that key, the list shows the node's name and last
  seen time, and the asset's page shows its type and position. These come from
  the contact at the moment you look and are not copied into the asset. The
  key is optional, so a device that is still in a box can be registered, and
  the key of a node that was never heard is accepted.
- **Adding.** "Add asset" opens an empty form. "Add my owned nodes" adds every
  node whose owner is this radio and that is not registered yet, as deployed.
  A contact page has a Fleet section with "Add to fleet" and "Open fleet
  record".
- **Finding and exporting.** Search looks through every field, a status list
  narrows the table and the column headings sort it. Export CSV and Export
  JSON save the rows that are shown. A CSV cell that starts like a formula
  gets a leading apostrophe so a spreadsheet does not run it.
- **An asset and its contact are separate records.** Deleting an asset leaves
  the contact alone, and deleting a contact leaves the asset. With more than
  one radio, each radio has its own register, like its contacts.
- **No secrets in the register.** The register itself stores no private key
  and no password. Those go into the key vault below, which is off by default.

### Fleet log (plan 31 Phase 2, migration `_144`)
- **A log per asset.** Add entries for maintenance, failures, placement, a
  change of holder, firmware and notes, each with a time, what happened and
  optionally who did it and details. The list shows the date of the last
  maintenance.
- **Status and holder changes log themselves.** Saving a new status or a new
  "Assigned to" writes a log entry with the old and the new value, together
  with the change.

### Fleet health and "needs attention" (plan 31 Phase 3a, migration `_145`)
- **What the node last reported.** An asset with a public key shows the
  battery voltage and temperature of the newest stored telemetry and the
  firmware version the node last reported (from the repeater's owner pane, an
  SNMP poll, or the connected radio for itself). This is stored data only:
  the page never asks a node anything and adds no RF traffic.
- **Target firmware.** A new field per asset; the list marks a node that
  reports something else.
- **Needs attention.** A warning sign marks lost and stolen assets, and
  deployed ones that were not seen for longer than a limit, have a battery
  reading under a limit, or report a firmware other than the target. One tick
  shows only those. The limits (48 hours and 3.5 volts to start with) are set
  on the Fleet page.
- **Lost or stolen.** The asset page lists the last known positions of the
  node.
- Alerts through integrations (plan 31 Phase 3b) are not part of this change.

### Fleet key vault (plan 31 Phase 4, migration `_146`)
- **Off by default.** Only exists when the server runs with
  `MESHCORE_FLEET_VAULT_ENABLED=true`. Without it the section is hidden and
  the API answers 403.
- **Encrypted secrets per asset.** Private keys, admin and guest passwords,
  Wi-Fi credentials and other secrets, encrypted with a key that is itself
  wrapped under a passphrase you set (XChaCha20-Poly1305 and Argon2id, both
  from PyNaCl, which was already a dependency). The passphrase is never
  stored and cannot be recovered.
- **Unlock sessions.** Unlocking gives the browser tab a session kept in
  memory only. It ends after 15 minutes without use, on Lock, and when the
  server restarts.
- **Values only on request.** Lists show kind, label and date. Reveal returns
  one value and is written to the audit log, as are failed unlocks, exports,
  imports and key generation, each with the address it came from.
- **Safeguards.** A private key must fit the public key of its asset. An
  asset that still has secrets cannot be deleted. A ciphertext copied to
  another asset does not open.
- **Export and import.** An export file holds every secret, encrypted under a
  passphrase chosen for that file. Import stores them with the assets of the
  same public key or organisation serial.
- **Limits you should know.** There are no user accounts behind the vault, it
  needs HTTPS (the page warns, it does not refuse), and while unlocked the key
  is in the server's memory. See README_ADVANCED.md, "Fleet key vault".

### Key generation (plan 31 Phase 5)
- **A new keypair for an asset without a public key.** You can give up to
  four hex characters the public key must start with, and ask that its first
  one or two bytes are not used by any contact or asset, which avoids
  path-hash collisions. The private key goes into the vault, the public key
  onto the asset.
- **Nothing is sent to a radio.** Putting the key on a device is done by hand.
  A "write to the connected radio" button from the plan was left out on
  purpose.

### API
- `GET/POST /api/fleet/assets`, `GET/PATCH/DELETE /api/fleet/assets/{id}`,
  `POST /api/fleet/assets/from-contacts`.
- `GET/POST /api/fleet/assets/{id}/events`,
  `DELETE /api/fleet/assets/{id}/events/{event_id}`,
  `GET/PUT /api/fleet/settings`.
- `GET /api/fleet/vault`, `POST /api/fleet/vault/init|unlock|lock|passphrase`,
  `GET /api/fleet/vault/audit`, `POST /api/fleet/vault/export|import`,
  `GET/POST /api/fleet/assets/{id}/secrets`,
  `POST /api/fleet/secrets/{id}/reveal`, `DELETE /api/fleet/secrets/{id}`,
  `POST /api/fleet/assets/{id}/generate-key`.

## Update 2026-10-13 (Open items from the bot list reviews, fix/bot-list-open-items)

No migration. No new dependency.

### Outbound fetches (bot lists, link previews, map tile cache)
- **Two more address ranges count as not public.** The guard used by the bot
  list fetch, link previews and the map tile cache now also refuses shared
  address space (`100.64.0.0/10`, used by carrier NAT and by overlay networks
  such as Tailscale) and site-local IPv6 (`fec0::/10`). A bot list or a
  linked page on such an address is no longer fetched. The tile cache only
  fetches from its fixed public tile hosts, so nothing changes there in
  practice.
- **A host name that does not exist is no longer called unsafe.** A bot list
  subscription now says "That host name does not exist" for it.
- **Link previews do not trust the other end either.** The page is asked for
  and read uncompressed (a compressed answer gives no preview, since unpacking
  it first could expand a small answer far past the limit), reading stops at
  256 KiB instead of taking the whole body into memory, the whole fetch has a
  12 second deadline (the 6 second timeout is per network operation), and the
  name lookup no longer blocks the server while it waits. A page can only
  name a plain character set for itself (UTF-8, Latin and Windows code pages);
  anything else is read as UTF-8, because some codecs take seconds on a page
  built for them and would hold up the whole server.

### Bot lists
- **A refused entry says why.** A validation error from the server (for
  example a public key that is not 64 hex characters) was shown as
  "[object Object]"; it is now worded as "field: message". This is in the
  shared API error handling, so it holds for every form in the app.
- **Refusals in your language.** "Already subscribed", "20 subscriptions is
  the most", "a list holds at most 1000 names" and the 5000 name limit are
  answered as codes and worded by the UI in English, Dutch and German.
- **One address, one subscription.** Two subscribe requests for the same
  address at the same moment made two lists; the second is now refused. An
  address written with `:443` is the same address as without it (a
  subscription stored with `:443` before this change is not rewritten).
- **A list deleted while it is being refreshed** no longer leaves its names
  behind without a list.
- **Refresh now** shows that it is busy and cannot be started twice.
- **The 5000 name limit also holds** when a "Never a bot" name is taken away
  again (which puts the name back) and when the shipped list grows with an
  update. A shipped list that would pass the limit keeps its previous names
  and shows why, the way a subscription does; it is tried again at the next
  start. Where a list's names are replaced (a refresh, the shipped file,
  saving your own list) the limit now counts the result, so a file that swaps
  names for others is no longer refused at the limit.
- **User Guide:** a Bot lists section, in English, Dutch and German.

## Update 2026-10-13 (Bot lists: block forwards, feat/bot-lists-forward-blocking)

No migration. No new dependency. Off until you switch it on, per list. The
version is now `3.18.0-EV.0.2`.

### Bot lists: block forwards
- **Block forwards** is a switch on every enabled bot list (Settings > Local
  Configuration > Bot lists), off by default. While it is on, this repeater
  does not relay channel messages from the list's names.
- **It works through Spam Guard:** one drop rule per protected channel, ahead
  of your own rules, named `spam:bots:<channel key> (bot list)` on the host
  repeater and `rtfm-spam:bots:<channel key> (bot list)` on an OpenHop node.
  Only while Spam Guard
  is on, in Protect and not paused. On an OpenHop node the names are kept in
  the policy object `@rtfmspam.bot_senders`, and a private channel is only
  included after you agreed to share its key.
- **A status line under the switch** says "Active on N channels", or why it is
  waiting: Spam Guard is off, in Monitor, paused or has no protected channels,
  no name is confirmed yet, the host repeater is not armed, or the rules are
  not on the OpenHop node yet. It follows Spam Guard and the host repeater
  without a reload. The Spam Guard Settings tab has one line with that status
  and the number of names.
- **Block forwards is offered on an enabled list.** A list that is switched
  off blocks nothing; its Block forwards switch can still be switched off.
- **Names a refresh adds wait for you.** A subscription's new names are marked
  in chat at once, but are only forward-blocked after you confirm them: the
  list shows "N new names to review", with Confirm, Confirm all and Not a bot.
  Switching Block forwards on for a subscription first shows its names.
- **Limits:** only this repeater stops relaying; other repeaters still relay
  the message and it still arrives here. Channel text only: a repeater cannot
  read who sent a DM. A bot that changes its name gets past until the list is
  updated, and anyone posting under a listed name is dropped too. "Never a
  bot" takes a name out.
- **Not verified on air:** tested against the host repeater's engine and a
  stand-in for the OpenHop policy API, not on a real node.
- API: `block_forward` on `PATCH /api/bot-lists/{id}`,
  `POST /api/bot-lists/{id}/review` (`{names}`), `forward` in the bot list
  state, `review_count` on a list, `forward_reviewed` on an entry;
  `bot_forward` in the Spam Guard state and `bot_senders` in
  `GET /api/spam-guard/rules`.

### Bot lists: block forwards, follow-ups from the review
- **Two more reasons on the status line:** "the rules could not be applied",
  and on OpenHop "the channel key is not shared with the OpenHop node" where
  it used to say there were no protected channels.
- **OpenHop leaves out names the node would read differently than chat.** The
  node calls the sender of text without a `Name: ` prefix `Unknown`, so a
  listed `Unknown` would have dropped every such text; it is not sent to the
  node. The same goes for a name with a colon or of 50 characters or more,
  which chat never shows as a sender. On the host repeater nothing changes.
- **The review dialog says why** when its names cannot be loaded, instead of
  staying empty, and starts clean for every list.
- **"Show rules"** prints a bot list's names once and refers to them in the
  rules for the other channels.
- **A failed load of the shipped list at startup** no longer holds back the
  other lists: their names are marked and handed to Spam Guard regardless.
- The "N new names to review" button names its list for screen readers.

### Host repeater
- **A radio whose own name has brackets** now recognises its own channel
  messages, so it does not relay them (`own_origin`).
- **`channel_sender` now holds a name with brackets.** A sender such as `[NU]`
  was empty for policy rules, because the channel decoder does not accept `[`
  or `]` in a name. A rule on `channel_sender` (yours, or the bot list rule)
  now sees the name chat shows. `channel_message_body` is unchanged.
- **What else that changes for a bracketed name:** a rule of yours with
  `throttle_key: sender` now keeps one budget per such name (before, they all
  shared one), so it can let more of them through than it did. A bracketed
  name you put in Spam Guard's trusted names is now let through by the
  known-people rule on the host repeater.

## Update 2026-10-13 (Bot lists: subscribe by URL, feat/bot-lists-url)

No migration. No new dependency. Nothing is fetched until you subscribe.

### Bot lists: subscriptions
- **Subscribe to URL** (Settings > Local Configuration > Bot lists) takes the
  `https` address of a bot list file. The dialog first shows what the address
  serves; Subscribe stores it as a read-only list, switched off.
- **Refreshed once a day** (checked every hour) and by **Refresh now**. A
  refresh follows the file by name: names that left the file are removed,
  names that stay are kept, new names are added. A refresh that fails keeps
  the names you have and shows why on the list; it is tried again at the next
  hourly check.
- **What a subscription sends:** a fetch per day to the host you chose (and
  to any host it redirects to), which sees your internet address. A
  subscription that fails is tried again every hour. Nothing about your radio
  or your messages is sent.
- **Guarded fetch:** `https` only, also after a redirect; at most 3 redirects;
  every hop must resolve to a public address and is contacted at exactly that
  address; no credentials in the address. At most 20 subscriptions.
- **The other end is not trusted:** the file is asked for and read
  uncompressed (a compressed answer is refused, since it could expand far past
  the limit), reading stops at 256 KiB, and a whole fetch, name lookup and
  redirects included, gets 20 seconds. An answer nobody planned for (deeply
  nested JSON, a host name the resolver rejects) becomes an error on that one
  list and does not hold up the others.
- A fetch problem is shown as a short reason. Resolved addresses and error
  text are written to the server log (which the debug snapshot includes) and
  nowhere else. The request line with the full address is not logged at all,
  because an address can carry a token; the Settings row shows only the host.
- The list that is stored is fetched again at the moment you subscribe, so it
  can differ from the one just shown if the host changes it in between. It is
  stored switched off either way.
- API: `POST /api/bot-lists/preview-url`, `POST /api/bot-lists/subscribe`,
  `POST /api/bot-lists/{id}/refresh`.

### Not in this change
- Blocking listed bots on the forwarding side. Names a refresh adds are
  already stored as "not yet reviewed" for that later step.
- A subscription cannot be renamed and its address cannot be edited; delete
  it and subscribe again.

## Update 2026-10-13 (Installed app: fixes and additions after a PWA check, fix/pwa-installed-app)

No migration. No new dependency.

### Installed app (PWA)
- **The service worker no longer registers an empty `fetch` handler**
  (`frontend/public/sw.js`). It was there because Chrome once needed one
  before it offered to install the app. Chrome dropped that rule (108 on
  mobile, 112 on desktop) and now logs a warning for an empty handler, as it
  can slow navigation down. Checked in Chrome 155: no installability errors
  and `beforeinstallprompt` still fires, and the warning is gone. The worker
  stays, it carries Web Push. Not checked in other browsers.
- **Fix: "Hide title bar" is no longer offered in the installed desktop app.**
  The manifest listed `window-controls-overlay` first in `display_override`
  (`app/frontend_static.py`), but the frontend has no drag region and does not
  keep clear of the window buttons. With the title bar hidden, Settings,
  Language and the theme button sat under minimise/maximise/close. Seen in an
  installed Chrome 155 window. An existing install drops the overlay by itself
  on the second start after the update.
- **Unread count on the icon of the installed app** (`useAppBadge` in
  `frontend/src/hooks/useFaviconBadge.ts`, Badging API). An installed app has
  no tab, so the count in the tab title and the dot on the favicon were not
  visible there. The icon shows the same count as the tab title, or a dot
  without a figure for a mention or a direct message from a contact that is
  not a favourite. Works on Windows, macOS and iOS; Android has no badge API.
- **Reload app button under Settings > About** (`utils/appReload.ts`). An
  installed app has no reload button, and on a phone pull-to-refresh is off.
- **"The server was updated" prompt** (`useReloadAfterUpdate`). When the
  server reports another version or commit than the page was loaded from, one
  toast with a Reload button appears and stays until answered. Before, an
  installed app that stayed open kept running the old frontend against the new
  backend.
- **Multi-radio: the radios page can be installed, as one app for all radios.**
  `/gateway/site.webmanifest` fell through to `index.html`, so Chrome found no
  manifest there. The gateway now serves one: it opens on the radios page and
  its scope is the gateway root, so going to a radio stays inside the app.
  Installing from inside a workspace still gives an app for that radio only.
  The manifest code moved to `app/web_manifest.py`, which has no database
  imports, so the gateway can use it.
- Checked, no change needed: a sign-in redirect to another address (reverse
  proxy session ran out) stays in the installed app's window in Chrome. Chrome
  shows its own bar with the other site's address, and it goes away when the
  sign-in page sends the browser back.

### Notifications
- **Fix: per-conversation and new-node notifications on phones.** Both called
  `new Notification()`, which throws a TypeError in nearly all mobile
  browsers. The per-conversation switch was saved before the error, so every
  later message for that conversation hit the same error. They now go through
  `showPageNotification` (`frontend/src/utils/pageNotification.ts`): where the
  page may not show a notification, the service worker shows it and opens the
  conversation or contact on click. On desktop nothing changes. Covered by
  tests with a constructor that refuses; not tried on a real phone.

## Update 2026-10-13 (Bot lists: mark and hide known bots, feat/bot-lists)

Migration `_142`. No new dependency. Nothing changes until a list is enabled.

### Bot lists (new)
- **Lists of known bots** under Settings > Local Configuration > Bot lists. An
  entry is an exact sender name, with an optional public key and note. Names
  are matched exactly and case-sensitively, so a person using the same name is
  marked too; "Never a bot" excepts a name on every list.
- **Bot marker.** While a list is enabled, its senders carry a Bot marker in
  chat: by name in channels, by name or public key in DMs.
- **Hide bots** (chat filter menu and Settings, `app_settings.hide_bots`, off
  by default) hides them in chat and keeps them out of unread counts,
  mentions, Web Push, shared locations, team beacons and the Ollama unread
  summary. Search still shows them (the search view has no marker).
- **A name is matched as chat shows it.** The decoder stores a channel
  message without a sender when the name has brackets (`[NU]`), while chat
  still shows the `Sender: ` prefix of its text. Bot lists match that shown
  name, in the browser and in the server-side filter. The same filter serves
  Blocked contacts, so a blocked name with brackets now also stays out of
  unread counts and Web Push; the chat view for Blocked contacts is unchanged.
- **Sharing by file.** Export writes a list as a JSON file
  (`rtfm-ev-bot-list`, version 1); Import file stores such a file as a new
  list of your own, switched off. A file that fails a check is refused whole.
- **One list ships with RTFM-EV** (`app/data/bot_list.json`). It is read-only
  and off until you enable it; your switch survives upgrades. It starts with
  six names heard on the Dutch network: the news feeds `[NU]`, `[NH]`, `[NOS]`
  and `[AT5]` in `#nieuws`, and the automatic responders
  `NL-EIN-PA3JH-HA` and `NL-OV-ENS-NL1CTM-BOT`. The names were taken from
  messages listed on meshcore-analyzer.eu on 2026-10-13.
- **From chat:** a message's actions offer "Add to bot list" and, for a listed
  name, "Not a bot". A list made from that dialog is switched on at once.
  The entry gets the sender's own public key when it is known; in a room that
  is the author, never the room.
- Limits: 256 KiB per file, 1000 names per list, 5000 names over all enabled
  lists.
- API: `GET/POST /api/bot-lists`, `PATCH/DELETE /api/bot-lists/{id}`,
  `GET/PUT/POST /api/bot-lists/{id}/entries`, `POST /api/bot-lists/import`,
  `GET /api/bot-lists/{id}/export`, `PUT /api/bot-lists/exceptions`. WS event
  `bot_lists`.

### Not in this change
- Subscribing to a list by URL, and blocking listed bots on the forwarding
  side. The tables already hold the columns for both.
- A sender matched only by public key, under another name than the list has,
  cannot be excepted from chat; add the listed name under "Never a bot".

## Update 2026-10-13 (Spam Guard: feedback from the third test round, feat/spam-guard-feedback-3)

No migration. No new dependency. Requested by Richard after testing duplicate suppression with short messages.

### Spam Guard: duplicate suppression
- **Fix: after a duplicate block was removed by hand, later repeats of that
  text were no longer caught.** Removing a block holds its key off for 24
  hours, so the same evidence does not put it straight back. For a duplicate
  block that also let every later repeat through. Now the copies seen so far
  are forgiven instead (`Event.released`, `SpamDetector._release`): the next
  message with that text counts as a first copy again, and its repeats are
  held back as usual. The same goes for **Remove all automatic blocks**, which
  held a duplicate block off for as long as it would have lasted. Other blocks
  (campaign, repeater) are still held off for 24 hours.
- **The two lengths go down to 5** (was 10): "Only for messages at least this
  long" (`dedupe_min_chars`) and "Characters matched by a duplicate rule"
  (`text_rule_chars`). The defaults are unchanged (30 and 40 on Balanced).
- **Fix: a low length gave no duplicate rule at all.** A duplicate rule also
  had to pass "Shortest text a rule may match" (`min_rule_chars`, 14 by
  default), a setting of the text rules. A message of 10 to 13 characters
  therefore never got a rule, and with "Characters matched" below 14 hardly
  any message did. A duplicate rule now only goes by its own two lengths.
  When whole words from the middle of the message leave fewer than 5
  characters, the rule takes the characters as they come, so a low setting
  still gives a rule of that length.
- An expired duplicate block starting again with the next message was already
  the case; it now has a test for each of the three "Block repeats from"
  choices.

## Update 2026-10-13 (Frontend build: two Vite notices, fix/vite-build-notices)

Frontend build only. No migration, no new dependency, no change to the app.

### Build
- **`__dirname` in the Vite and Vitest config.** Vite 8 warns on every build and
  test run that `__dirname` is not available to the config loader that becomes
  the default in a later major version. `frontend/vite.config.ts` and
  `frontend/vitest.config.ts` use `import.meta.dirname` instead (Node 20.11 or
  newer; the Dockerfile and CI use Node 24).
- **`<script src="./radio-context.js">` "can't be bundled".** The tag in
  `frontend/index.html` is a classic script on purpose: it has to run before
  the app, and the multi-radio gateway serves its own version. It now carries
  `vite-ignore`, which tells Vite to leave it alone without a notice. Vite
  removes the attribute again, so the built page is the same apart from one
  extra space in that tag. Do not give it `type="module"`: a module script is
  deferred and would run after the inline script that follows it.
- The "Some chunks are larger than 500 kB" notice is unrelated and still there.

## Update 2026-10-12 (Packet History: the deciding policy rule, feat/packet-history-policy-rule)

Migration `_141` (`raw_packets.policy_action`, `raw_packets.policy_rule`). No new dependency. Requested by Richard while testing #305: the rule line of the packet feed should also be there to look up afterwards.

### Packet History
- **The deciding policy rule is stored with the packet and shown in Packet
  History** (OpenHop radio only), as in the packet feed: `Drop rule <name>`
  under the date and time, in red for a drop. The verdict is worked out when
  the packet arrives (`app/services/policy_verdict.py`, unchanged) and written
  to the two new columns. `policy_action` is `allow` / `drop` / `log_only`;
  `policy_rule` is the rule's name, empty for a drop by the default action.
- **Search finds a packet by its rule name**, next to message text, sender and
  channel. A packet without a decrypted message can now match on its rule.
- **New filter "Only packets a policy rule decided"** in Filters, in Packet
  History (asked of the server, `policy_only`) and in the packet feed.
- **CSV export** has two more columns: Policy action and Policy rule.
- What stays as it was: it is an indication, the node decides; nothing is
  shown for a host repeater.
- Limits:
  - Only packets received after this update have a stored rule. Older packets
    are not filled in, because the policy of that moment is not known.
  - A packet heard several times over different paths is stored once. The
    stored rule is that of the first reception. The live feed still shows the
    verdict of each reception, so a later copy can read differently there
    than in Packet History when a rule depends on the path or the signal.
  - The stored rule goes when the packet goes (raw packet retention).

### Packet feed
- **The rule line is still there after a page reload.** The feed is seeded from
  the stored packets (`GET /packets/recent`), which now carry the verdict.

## Update 2026-10-12 (Spam Guard: feedback from the second test round, feat/spam-guard-feedback-2)

Migration `_140` (`messages.duplicate`). No new dependency. Requested by Richard after testing text blocks and duplicate suppression on an OpenHop node.

### Spam Guard: duplicate suppression
- **New setting "Block repeats from".** Duplicate suppression held back the
  same text under *other* names only, and let the first sender re-send. That is
  still the default (`others`). Two more choices: **The same name only**
  (`same`: one name repeating its own message is held back, other names are
  not) and **Everyone** (`everyone`: the first copy passes, every later copy is
  held back, whoever sends it). The rule on the repeater follows:
  `channel_sender not_equals <name>`, `channel_sender equals <name>`, or no
  sender condition. With `same` each name gets its own block. Tunable
  `dedupe_scope` (`app/spam/settings.py`); changing it removes the duplicate
  blocks made so far, because they hold back the wrong people.
- On the host repeater a rule is judged against the very message that made it.
  With `same` and `everyone` the block therefore starts at the first repeat
  there, so the first copy is never stopped. On an OpenHop node the rule is
  written after the first copy (the node has already forwarded it).
- **A caught repeat is marked in the channel.** A message caught by duplicate
  suppression gets a **Duplicate** marker in chat (`messages.duplicate`,
  migration `_140`). It is not a spam flag: Hide spam, unread counts, mentions
  and Web Push are unaffected. **Not spam** on such a message takes the marker
  off again. The Messages tab shows the same marker.

### Spam Guard: what was caught, and where
- **"Caught by" names the channel**: `Caught by: Text "Copy," in channel #test`.
  A channel without a stored name is shown by the first 8 characters of its key.
- **New setting "Treat malformed messages as spam"** (off by default, tunable
  `malformed_signal`). A message the chat filter calls malformed (random
  characters, or a sender clock that was never set, `app/malformed.py`) is
  flagged as spam and counts as a made-up name, which adds to the evidence
  against the repeater it came through. A trusted name and an allowed text are
  left alone. The Messages tab shows a **Malformed** signal whatever the
  setting. The evidence log records it, so a replay follows.

### Packet feed
- **The deciding policy rule is shown on a packet** (OpenHop radio only). Under
  the time a line such as `Drop rule 1- T-flood txt-msg 1byte spam` or
  `Drop rule rtfm-spam:text:7440749b06 (yours)`, in red for a drop; an allow or
  log only rule is shown in the muted colour, and a drop by the default action
  says so. RTFM-EV works this out itself from a copy of the node's policy
  (`app/services/policy_verdict.py`, a port of the evaluation in
  openhop_repeater `repeater/policy_engine.py`); the WS `raw_packet` event
  carries it as `policy: {action, rule}`. **It is an indication, the node
  decides:**
  - the copy is read when Spam Guard syncs its rules, when the policy is opened
    or saved through RTFM-EV, and otherwise at most once a minute while packets
    arrive, so a rule changed on the node itself shows up to a minute late;
  - a rule made because of a packet is not shown on that same packet;
  - a rule on `mode` or `rx_radio_id` cannot be judged from here: no line is
    shown from such a rule on, unless another condition settles it;
  - sender and text are only read for a channel whose secret the policy holds,
    as on the node;
  - it is not stored: no line after a reload or in Packet History;
  - nothing is shown on a host repeater. Its decisions are not in the feed.
- Side effect: with an OpenHop radio and the API configured, RTFM-EV now reads
  `GET /api/policy` from the node about once a minute while packets arrive,
  also when Spam Guard is off.
- **The feed shows the date with the time** (day, month and year in figures, in
  the app's date format).
- **Hide malformed** in the feed's Filters hides packets whose channel message
  is malformed, by the same rule as Hide malformed in chat. Display only. The
  choice is kept in the browser. `GET /packets/recent` and the `raw_packet`
  event carry `malformed`; Packet History has no such toggle.

### Policy editor on the Spam Guard page
- With an OpenHop radio the Spam Guard page has a **Policy** tab: the node's
  policy editor (engine, groups, rules), unchanged. While Spam Guard is
  switched on, Settings > OpenHop leaves its Policy pane out and says where it
  went. With Spam Guard off the pane stays in Settings > OpenHop, so the policy
  is always reachable.

### Spam Guard: settings form
- **Fix: the settings form could keep an edit after a save or "Settings back to
  defaults".** The form only took over the server's answer when that answer
  arrived after the edits were dropped; the other order left the old edit on
  screen with "Unsaved changes" gone. It now follows the server in both orders
  (`SpamSettingsTab`). Found through a test that failed under load.

### Verification
- Backend: detector, rule rendering, runtime, migration and
  `tests/test_policy_verdict.py`. Frontend: Spam Guard page, packet list, feed
  filters, message list, OpenHop settings.
- Seen in a browser on a radio-less scratch backend with a stand-in for the
  node's policy API: both kinds of rule line in the feed, the Duplicate marker
  in chat, the new settings, the Policy tab, the pointer in Settings > OpenHop.
- NOT verified: a real OpenHop node, live RF, the host repeater path on air.

## Update 2026-10-12 (MC-Radar preset: packet page link, feat/mc-radar-packet-link)

Frontend only. No migration, no new dependency, no backend change.

### Settings: Handy Info
- **The MC-Radar analyzer preset has a packet template.**
  `https://mc-radar.woodwar.com/packet/{hash}`
  (`frontend/src/components/settings/handyInfo.ts`). With MC-Radar added as an
  analyzer site, the "Who heard this" block of the packet inspector shows an
  "Open in MC-Radar" link to that packet's page. MC Radar addresses a packet by
  the firmware packet hash (16 hex, lower case), the value RTFM-EV already
  fills in for `{hash}`: checked against
  `https://mc-radar.woodwar.com/packet/2d5694a847b395fb`, whose id equals the
  hash computed from the payload shown on that page.
- Note: a site that was added from the preset before this change keeps its
  empty packet template. Fill it in under Settings > Database > Analyzer sites,
  or remove the site and add it again from Handy Info.

## Update 2026-10-11 (Spam Guard: feedback from the first test round, feat/spam-guard-feedback-1)

No migration, no new dependency. Requested by Richard after testing Spam Guard on an OpenHop node.

### Spam Guard: fewer rules
- **Repeater block for one channel.** "Block something yourself" has a channel
  choice for a repeater block, next to "All protected channels" (the default,
  as before). A block for one channel only renders rules for that channel, and
  the "known people" allow rule is only written for channels a block applies
  to. With three protected channels a default repeater block was 6 rules; for
  one channel it is 2. API: `block_hop` takes an optional `channel`; a channel
  that is not protected is refused with a 400.
- **Fix: no second rule for a text that is already blocked.** A message caught
  by one of your own blocks, a campaign block or a repeater block also got a
  routine duplicate-suppression block, which showed up as a second rule for
  the matched text. A message that an enforced block already stopped no longer
  gets one. A message matched by a block set to observe only still does,
  because that block stops nothing.
- **Rule names say where a block came from.** The name of a rule now ends in
  `(yours)` (made or kept by you, including a lockdown), `(duplicate)` (routine
  duplicate suppression) or `(auto)` (everything else Spam Guard decided). On
  an OpenHop node the name was the only thing to go by, and all of them read
  `rtfm-spam:text:<code>`. Rule ids are unchanged: they are made from the name
  without that ending. Note: after an update the rules on a node are rewritten
  once, because their names changed.

### Spam Guard: clearing and resetting
- **Fix: "Clear automatic blocks" did nothing lasting.** The blocks were
  rebuilt from the same evidence within the same request. They are now held
  off like a block removed by hand: 24 hours, or for a duplicate block as long
  as it would have lasted. "Allow them again" under Settings lifts that.
- **Clear list** on "Possibly genuine, held" and on "Recent messages". Clearing
  the recent messages only empties the list on screen: the messages stay
  evidence for campaigns and duplicates.
- **Remove** on a spam source takes that repeater off the list. New spam
  through it lists it again; the totals on the overview are not changed.
- **Protected channels** is now a list of the protected channels with a remove
  button, plus a search over your other channels to add one, instead of a
  tick box for every channel.
- **Start again** at the bottom of Settings has two separate resets, each
  behind a confirmation. "Forget what was learnt" removes every block (also
  your own), the removed blocks that are held off, the known names and routes,
  the spam sources, the lists and the numbers. "Settings back to defaults"
  goes back to a fresh install: Monitor, the Public channel, Balanced, no
  changed settings, empty exception lists. Neither touches the spam marks
  already set on chat messages.

## Update 2026-10-11 (desktop buddy: guided walkthrough, feat/buddy-guided-walkthrough)

Frontend only. No migration, no new dependency, no backend change.

### Interface: guided walkthrough
- **A buddy shows the app step by step.** 12 stops: welcome, radio status, add
  and search, the conversation list, a chat, the chat header, the map, Tools,
  My Node, Settings, theme and language, the User Guide. At each stop the buddy
  moves next to the part it is about and gestures at it, a frame marks the
  part, and a panel beside the buddy has the text with Back and Next.
  - Nothing is blocked: no backdrop, no focus trap, the frame takes no clicks.
    The app stays usable and the buddy can be dragged aside.
  - A stop opens its page (first channel, Map, My Node, Settings, User Guide).
    It only navigates; it never types, opens a composer or sends.
  - Without a channel the two chat stops are left out (10 stops).
- **Start, pause, end.** Started from a button in the User Guide header, from
  the buddy's click menu, or from a one-time card on a fresh install (Start
  walkthrough / Not now / Don't ask again). Pause remembers the stop; Resume is
  in the User Guide and the buddy menu. End stops it. Escape in the panel
  pauses. A reload during a walkthrough comes back paused, not running.
- **Fresh install** means this browser held no app data when the app first
  loaded with this change. A browser that already had settings is marked as an
  existing user and is never asked. A private window counts as fresh each time.
- **Works without a buddy.** With no buddy switched on (every theme but
  Windows 95 by default), Clippy is summoned for the walkthrough only: it says
  and polls nothing else, and it is removed on pause or end. The buddy
  preference and the "discovered" flag are not touched.
- **With a buddy of your own** its lines are held back during the walkthrough
  and summed up afterwards (the same path as mute), page tips are skipped, the
  click menu stays closed, the buddy returns to where it stood, and the saved
  buddy position is not overwritten.
- **Layouts.** Every stop lists the elements it can point at in order of
  preference and takes the first one on screen, so one table serves the classic
  layout, the Atlas layout, the collapsed sidebar and both phone layouts. On a
  phone the sidebar stops point at the menu button or at the Chats / More tab
  instead of opening the drawer. With nothing to point at, the buddy stays
  where it is and only the text shows.
- **Themes.** The panel and the frame use the theme's own colours and sit at
  the buddy's layer, so CRT scanlines cover them too. With "reduce motion" set
  in the system, the buddy jumps instead of travelling and the frame does not
  pulse.
- English, Dutch and German.

### Internals
- `buddy/buddyMotion.ts`: `playBriefly` and the gesture lookup moved out of
  `BuddyHost.tsx` unchanged in behaviour, plus `glideTo`.
- New `data-buddy-anchor` ids on the sidebar head, list and Tools section, the
  Tools rows, the settings navigation, the chat header, the composer, the map
  buttons, the theme button, the phone menu button and the Atlas tabs. The
  attribute has no effect outside the buddy.
- `main.tsx` imports `buddy/buddyTourBoot` first, ahead of the multi-radio
  `gateway/bootstrap`; it has to read localStorage before any other module
  writes to it. The walkthrough state is one per browser, shared by all radios
  in multi-radio mode.

## Update 2026-10-11 (Multi-radio mode, plan 30 parts A to D)

### Multi-radio mode (new, opt-in, experimental)

- `MESHCORE_MULTI_RADIO=true` starts a gateway that runs the app once per radio and serves each radio under `/r/<key>/`, where `<key>` is the first 12 hex characters of the radio's public key. Each radio has its own database, settings and integrations. Off by default; with the switch off nothing changes.
- New entry point `app.asgi:app` (the Docker image uses it). `app.main:app` still works for single-radio installs.
- Radio list in `data/radios.json`, managed on the radios page at `/gateway/` or through `/gateway/api/radios` (add, edit, remove, start, stop, restart, log).
- The configured radio becomes radio 1 on the first start and keeps its database.
- Workers only accept requests from the gateway (`MESHCORE_WORKER_TOKEN`, set automatically).
- Radio switcher in the top bar (multi-radio mode only): the other radios and a link to the radios page.
- Browser storage: values that belong to one radio (last opened conversation, sidebar new-item markers, recent traces, local label, per-conversation notification and sound choices) are kept per radio. Preferences such as theme, language and map look stay shared. Radio 1 keeps the values it had.
- Notifications from two radios no longer replace each other: the tag carries the radio. With more than one radio a push notification shows the radio name in front of the title.
- Fix: Mesh Health panels and the My Node charts called `/api/...` with an absolute path, which broke them behind a sub-path reverse proxy. They now use the relative path like the rest of the app.
- Shared channel list: a channel (name and key) added in one workspace appears in all of them, including channels a radio picks up on its own. A delete is replayed to the other radios and remembered for a radio that is stopped, so it cannot bring the channel back. Messages, favourite, mute, read state and the per-channel overrides stay per radio.
- Unread across radios: the radio switcher shows a badge with what waits on the other radios, and each radio in its menu shows its own count. The mention/DM sound plays for a new direct message or a first mention on another radio, following that radio's sound setting and per-conversation sound mutes, and stays quiet when that radio has its own tab open.
- The chat popup's window name and its "is a main tab open" check are now per radio, so a popup of one radio no longer reuses the window, or trusts the main tab, of another.

## Update 2026-10-11 (chat window: sort, fold and filter the lists, feat/popout-list-sort-filter)

Frontend only. No migration, no new dependency, no backend change.

### Interface: chat window lists
- **Sort per section.** Channels, Direct and Rooms each have their own order
  picker in the section header: Newest, Oldest, A-Z, Z-A, Most unread, and for
  Direct and Rooms also Nearest and Farthest. The defaults are the orders the
  list had before (Channels A-Z, Direct and Rooms Newest), so nothing moves
  until an order is changed.
  - Public stays the first channel and muted channels stay at the bottom in
    every order.
  - Newest keeps unread chats on top, as before. Oldest is plain time order.
    Chats that never had a message go last in Oldest.
  - Distance is measured from the radio's own position to the contact's
    advertised position, or its manual one when it advertises none. Contacts
    without a position go last, A-Z. While a section is sorted by distance its
    rows show the distance in the chosen unit. Without a valid radio position
    the two distance orders are greyed out; channels have no position and do
    not offer them.
- **Fold a section** by clicking its header. A folded header shows the unread
  total of the rows it hides. Typing in the filter box opens every section for
  as long as there is filter text.
- **Three toggles** under the filter box: Favorites only, Unread only, Hide
  muted channels. The open conversation stays listed whatever is switched on.
  The toggles also apply to filter results.
- **Recent senders** (right-hand list) has its own order (A-Z, Z-A, Last
  spoke, Most messages, Nearest, Farthest) and a button that folds the list to
  a thin strip. Distance works for senders that resolve to a contact with a
  position.
- All of this is saved per browser (`localStorage` key
  `rtfm-popout-list-prefs`), apart from the main sidebar's sort settings, and
  is picked up by other open chat windows. The detached single-chat window has
  no lists and is unchanged.
## Update 2026-10-11 (room servers: resync history, feat/room-history-resync)

One feature found in a review of other forks of upstream (tristandostaler
`0fc7e137`). No migration, no new dependency.

### Room servers: Resync history
- **New button in Room Server Tools** (Show Tools, top right): "Resync
  history". It makes the room server send every post it still holds again, up
  to 32. Use it when posts are missing and Sync Now does not bring them back.
- **Why posts can go missing for good.** A room server only sends posts newer
  than a marker your radio keeps for that room. The radio moves that marker as
  soon as a post arrives over the air, before this app has read it. A post
  that is then lost between radio and app (the radio restarted, or its queue,
  16 messages by default, was full) is never sent again by a normal login:
  the room believes you have it.
- **How the resync works.** The room is removed from the radio and added
  again by the login that follows. The radio starts a newly added room with an
  empty marker, so the room server sends everything it still has.
- **Nothing is duplicated.** Posts already stored are recognized and skipped.
  Your own posts are not sent back by the room server.
- **It costs airtime:** every retained post is transmitted again, one at a
  time. The button therefore needs a second click within 5 seconds, and a
  line under it says what it costs. The posts arrive over the next minutes.
- **Manual only.** Sync Now, the auto-login on opening a room and every other
  login are unchanged and never do this.
- Limit: a post that has already dropped out of the room server's 32 posts is
  gone and cannot be recovered this way.

### Backend
- `POST /api/contacts/{public_key}/room/login` accepts `resync_history`
  (default false; a request with only `password` behaves as before). New
  model `RoomLoginRequest`.
- The firmware behaviour this relies on was checked against
  `meshcore-dev/MeshCore` (`BaseChatMesh.cpp`, the companion and room server
  `MyMesh.cpp`); `app/AGENTS.md` records it.
- Tests: `tests/test_room_routes.py::TestRoomHistoryResync`,
  `frontend/src/test/roomServerPanel.test.tsx`.

### Not taken from tristandostaler
- The background room poller (logs in to rooms on a timer and keeps room
  passwords on the server). Room sync stays manual, as decided earlier.

## Update 2026-10-11 (node clocks from adverts and repeater clock sync, feat/advert-clock-drift-sync)

Two features found in a review of other forks of upstream (tristandostaler
`0e9be199`, `e63abb8d`, `d929000e`; upstream issue 359). Written for this
codebase, with a smaller scope and two extra safeguards. Migration `_139`. No
new dependency. Clock sync is off until you opt a repeater in.

### Node clocks, read from adverts
- **Every advert carries the sender's own time.** It is part of the signed
  advert, so it cannot be changed on the way. The app used to throw it away.
  It is now stored next to the time the advert was heard
  (`advert_events.sender_timestamp`).
- **Contact info shows a Clock row:** "In sync" (within 2 minutes of this
  server), or how far the node runs ahead or behind. A node whose clock was
  never set reads years behind (the firmware starts at 15 May 2024).
- **Nothing is sent to measure this.** The value is as old as the last advert
  heard from the node. Adverts stored before this version have no sender time,
  so the row appears after the next advert.
- A relayed advert is a few seconds old when it arrives, so a correct clock
  reads slightly behind. The 2 minute margin absorbs that.
- Contact freshness (`last_seen`, `last_advert`) still uses this server's
  receive time and is not affected by a node's wrong clock.

### Repeater clock sync (opt-in)
- **New checkbox for a tracked repeater**, in the telemetry history pane of
  its dashboard: "Set this repeater's clock when it runs behind".
- **When it sends:** during a telemetry collection, after the repeater
  answered the status request, and only if its newest advert shows the clock
  more than 2 minutes behind. Then one CLI command `time <now>` is sent and the
  reply is read. This is the case from upstream issue 359: a repeater without
  GPS that rebooted and lost its clock.
- **At most one send per new advert.** An advert heard before the last attempt
  still shows the old clock and is not acted on again, so a repeater that
  never answers is not asked every cycle.
- **The server clock is checked against the mesh first.** The firmware only
  moves a clock forward, so a wrong server time pushed into a repeater cannot
  be undone from here. Before sending, the median clock offset of the other
  nodes heard in the last 24 hours is taken. At least 5 nodes are needed and
  the median must be within 5 minutes. If most of the mesh disagrees with this
  server, or too few nodes were heard, nothing is sent.
- **A repeater that runs ahead is left alone** and noted in the server log.
  `time` cannot set a clock back; only `clkreboot` can, and that is not sent
  automatically.
- **Needs admin permission on the repeater.** The firmware accepts CLI
  commands only from a client it has stored as admin (it keeps that list
  across reboots). Log in once with the admin password. Without it no reply
  comes, which is logged.
- **Each sync is an RF transmission** (one command, one reply).
- Turning telemetry tracking off for a repeater turns its clock sync off too.
- The outcome is in the server log only (set, refused, no reply, or why
  nothing was sent). The Clock row in the contact info updates with the
  repeater's next advert.
- The manual **Sync Clock** button in the repeater dashboard is unchanged.

### Not taken from tristandostaler
- The clock history tables, the per-node statistics page and the drift
  ranking.
- The automatic `clkreboot` for a repeater that runs ahead (it reboots a
  remote repeater on its own).
- The NTP and HTTP check of the server clock. The mesh check above replaces
  it and needs no outside server.
- Sending `time` on every telemetry cycle whether or not it is needed.

### Backend
- Migration `_139`: `advert_events.sender_timestamp` (nullable) and
  `app_settings.clock_sync_repeaters` (JSON list, default empty).
- `POST /api/settings/clock-sync-repeaters/toggle` (400 for a repeater that is
  not tracked). `GET /api/contacts/analytics` gains `clock`
  (`offset_seconds`, `measured_at`, `state`). The tracked-telemetry toggle
  response gains `clock_sync_repeaters`.
- New: `app/services/clock_drift.py` (pure decision logic),
  `send_cli_on_held_radio` in `app/routers/server_control.py`. It puts a
  command on air by the same rules as the console (2026-10-10 entry below):
  the `XX|` reply tag, and an empty command as one space. Tests:
  `tests/test_clock_drift.py`, `tests/test_migrations/test_migration_139.py`,
  `frontend/src/test/repeaterClockSyncToggle.test.tsx`.

## Update 2026-10-11 (tap tooltips and CLI command suggestions, feat/tap-tooltips-cli-autocomplete)

Two interface features found in a review of other forks of upstream. Frontend
only: no backend change, no migration, no new dependency.

### Interface: explanations on touch screens (tristandostaler `8c57cb46`)
- **Tap to read a tooltip.** Most explanations in the app are native `title`
  tooltips, which a touch screen never shows. Tapping an element that has one
  now shows the text in a small bubble above it (below when there is no room).
- **Closes on:** a second tap on the same element, a tap anywhere else,
  scrolling, resizing, Escape, or a change of view.
- **Touch and pen only.** A mouse keeps the browser's own hover tooltip and
  gets nothing extra.
- **Buttons, links, inputs and other controls are left alone:** tapping those
  does what they are for. A titled element that reacts to a click without
  being marked as a control still does its own thing and shows the bubble too.
- One listener on the document (`TapTooltipLayer`, mounted in `main.tsx`, so
  the chat window has it as well). `data-no-tap-tooltip` on an element opts
  its subtree out.
- Not taken from the fork: the bubble on a mouse click and on a long press.
  This app has no long-press menu for the bubble to compete with.

### Repeater console: command suggestions (wchaney817 `3011b25f`, `08f4943c`)
- **Type-ahead in the repeater and room console.** While you type, matching
  commands are listed with their parameters and a one-line description. The
  firmware has no `help` command.
- **Keys:** Tab completes the first (or highlighted) suggestion, the arrow
  keys move through the list, Enter fills in the highlighted one, Escape hides
  the list until the text changes. A click fills one in as well.
- **A suggestion only fills the input.** Nothing is sent until you press Send,
  or Enter with nothing highlighted.
- **A line that starts with a space gets no suggestions.** The console sends a
  line as typed (2026-10-10 entry below) and the firmware's `region load`
  reads the leading spaces as the nesting depth of a region name; a completion
  would replace them. An empty line is still sent as before.
- **History recall is unchanged:** with an empty input the arrow keys recall
  sent commands, and the list stays hidden while you step through them.
- **The table is the stock MeshCore CLI** (143 commands). Checked on
  2026-10-10 against `meshcore-dev/MeshCore`: 140 are in
  `docs/cli_commands.md`, the `io` GPIO commands are in the sensor example
  source, and the "serial only" marks match the `sender_timestamp == 0` gates
  in `CommonCLI.cpp`.
- Two corrections to the fork's table: `region def` completed to
  `region def ...]`, and the bare `region` dump was marked serial only, which
  the docs limit to firmware before 1.12.0.
- **Limits:** descriptions are English only. Commands that exist only in DMC
  repeater, DMC MQTT or observer firmware are not in the table; the CLI docs
  link in the console header covers those. Commands marked "serial only" are
  listed for reference and do not work over RF.
- Not taken from the fork: `README_CLI.md` (a 1270-line CLI reference).

## Update 2026-10-11 (known channels list, region search, route timeouts, feat/channel-list-region-search-timeouts)

Three small features found in a review of other forks of upstream. No
migration, no new dependency.

### Channel finder: Known channels (MCCL) list
- **A fourth list under Wordlists:** "Known channels (MCCL)", next to English,
  Dutch and your uploads. It holds the 2560 hashtag channel names of the
  [MCCL](https://github.com/Elektr0Vodka/MCCL) list
  (`list_nl/channel-rainbow.json` at `eff8c3b8`, 2026-10-10). Of those names
  1872 are not in the Dutch list and 1423 are in neither bundled list.
- **Any combination can be on.** Each list has its own checkbox, as before.
  With only the known channels on, a dictionary pass tries 2560 names
  instead of several hundred thousand.
- **On by default,** also for a browser that already saved a selection
  without it. English stays on and Dutch stays off by default.
- The file is `frontend/public/wordlists/known-channels.txt`, a snapshot. It
  does not update itself; rebuild it with `scripts/build_mccl_wordlist.py`
  (same normalizer as uploads). For a live list, the registry sync URL in
  Settings > Database already reads the same MCCL file, and "Sync from
  channels" adds those names to the finder.

### Search: `region:` operator
- `region:<name>` next to `user:` and `channel:`. The name is compared
  without case and without a leading `#`, so `region:nl-gr` and
  `region:#NL-GR` find the same messages.
- `region:none` finds messages sent without a region (no transport code).
  `region:unknown` finds messages with a region this app could not name (a
  transport code that matched no entry in known regions). These are the same
  three states the region badge under a message shows.
- Several `region:` terms are combined with OR, and with the other operators
  and free text with AND. A region literally named `none` or `unknown` cannot
  be searched by name.
- Limit: a message stored before region tagging existed has no transport code
  and so counts as `none` until the region backfill has run.

### Repeater, room and telemetry requests: waits scale with the route (f3sty `5267f857`, `891a452f`)
- **A contact on a known route gets more time to answer:** the wait used so
  far plus 5 seconds per radio hop, capped at 30 seconds. A route through two
  repeaters is three hops, so a status request waits 25 seconds instead of 10.
  A contact reached by flood keeps the old wait, because a flood has no known
  hop count.
- **Login floods less eagerly.** A login that gets no answer on its route
  resets the path and repeats as a flood. The first attempt now waits 10 to 30
  seconds depending on the route instead of 5, so a slow answer over several
  hops no longer triggers the flood. The flood retry itself still waits 5
  seconds.
- Applies to: repeater and room login (first attempt), status, LPP telemetry,
  neighbours, ACL, regions, owner info, CLI commands and the batched CLI
  reads, path discovery, on-demand contact telemetry, and the scheduled
  telemetry collector.
- **Side effect:** an unreachable contact on a long route now holds the radio
  for up to 30 seconds per request instead of 10, and the telemetry collector
  takes longer per unreachable repeater.
- **Not scaled:** a console line that is empty or starts with a space (a
  `region load` line, 2026-10-10 entry below). The firmware answers none of
  those, so each one waits out the whole timeout, and that stays 20 seconds.
- Not taken from those two f3sty commits: the higher base login wait (5 to 10
  seconds, also for the flood retry), and the trace timeout changes. f3sty's
  telemetry minute (`ccf98498`) is a separate change, in the 2026-10-10 entry
  below.
- New: `app/services/route_timeout.py`. Tests: `tests/test_route_timeout.py`,
  `tests/test_repeater_routes.py::TestRouteScaledTimeouts`.

## Update 2026-10-11 (packet inspector: who heard this, feat/packet-who-heard)

One feature found in a review of other forks of upstream (wchaney817
`37b82ce1`, which asks a CoreScope instance in North Texas). Rewritten for the
EU analyzer this fork already uses. No migration, no new dependency.

### Packet inspector: Who heard this
- **New section in every packet breakdown** (Packet Feed, Packet History, the
  packet behind a message, Analyze Packet). It shows the **packet hash**: the
  firmware's own hash, which leaves the path out, so every relayed copy of one
  packet has the same hash.
- **Links to the packet's page** on each analyzer site that has a packet
  address (Settings > Database). That setting existed, but no screen used it:
  the **Look up sender on** buttons in the same breakdown (2026-10-10) open
  the sender's node page, not the packet.
- **The Ask button** (it names the host) asks the analyzer which of its observers received this
  packet and lists them, oldest first: name, region, time (with the delay
  after the first reception), RSSI and SNR, plus the number of receptions and
  of distinct observers. Compare that with your own reception to see where a
  packet did and did not arrive.
- **The host** is that of the external map source (Settings > Database,
  `external_map_sync_url`; `meshcore-analyzer.eu` by default), the same one
  the route check for suggested DM routes uses.
- **Privacy:** opening the inspector sends nothing outside your server. The
  analyzer is asked only when you press the button, and it gets the packet
  hash, not the packet. The section says so and names the host.
- **Limits:** the analyzer only knows what its own MQTT observers heard, so
  "has not seen this packet" does not mean nobody heard it. At most 500
  receptions are listed (a note says when there are more). The hash is the
  EU analyzer's too (checked on 200 live packets on 2026-10-10); another
  analyzer site may use a different hash, in which case its link finds
  nothing.

### Backend
- `POST /api/packets/who-heard` (`{data, lookup}`): takes raw hex so a pasted
  packet works as well. `lookup` false only hashes and builds the links;
  `lookup` true also calls `GET {host}/api/packets/{hash}`. 400 for data that
  is not a packet, 502 when the analyzer cannot be reached or answers
  unusably.
- New: `app/services/analyzer_packet_lookup.py`. Tests:
  `tests/test_packet_who_heard.py` (including our hash against a real
  analyzer packet), `frontend/src/test/packetWhoHeard.test.tsx`.

## Update 2026-10-10 (community bug fixes and enhancements, fix/community-bugfixes-enhancements)

Seven fixes found by reviewing the open upstream issues and the forks that are
ahead of upstream (`tristandostaler`, `wchaney817`, `f3sty`), plus fork issue
#263. Each is written for this tree with a test that failed first; no fork code
is copied as is. Migration `_138`. No new dependency.

### Rooms
- **Room chat shows again when you come back to a logged-in room**
  (tristandostaler `f52d4463`, upstream issue 301 item 4). The conversation
  pane reset its login gate from an effect. That effect ran after the
  remounted room panel had reported its cached login, so the chat and the
  composer stayed hidden until a page reload. The gate is now reset during
  render.
- **A confirmed room login fetches the messages already waiting**
  (tristandostaler `70d133dc`). The room server pushes the posts since the last
  sync as soon as it accepts the login. Auto-fetch is stopped for the duration
  of the login and `meshcore` does not look at the queue when it starts again,
  so a post that arrived in that window stayed on the radio until the next
  message or the hourly audit. `POST /api/contacts/{key}/room/login` now asks
  the radio once after an authenticated login. This talks to the own radio
  only, nothing more goes on air. Not done after a refused or unconfirmed
  login.

### Repeaters
- **The "login not confirmed" warning goes away once the login has proved
  itself** (wchaney817 `63cc1c5a`, upstream issue 326). A pane fetch or a
  console command that the repeater answered marks the last login attempt as
  confirmed and clears the error. A failed fetch leaves the warning in place.
- **The console sends a line exactly as typed** (tristandostaler `ba60f996`,
  `de03b643`). Leading spaces were trimmed and an empty line could not be
  sent, so the firmware's interactive `region load` could not be used: it
  reads the leading spaces as the nesting depth and a blank line as the end
  (`MyMesh::handleCommand`, simple_repeater and simple_room_server). Now:
  - the Send button is active on an empty input and the history shows
    leading spaces; empty lines are left out of the arrow-up recall;
  - the API accepts an empty command (`CommandRequest.command`);
  - an empty command goes on air as one space, because the companion firmware
    refuses a text frame without a text byte (`CMD_SEND_TXT_MSG` needs
    `len >= 14`) and the repeater counts a line of spaces as blank
    (`StrHelper::isBlank`). tristandostaler sends a NUL byte here; a space is
    used because the blank check for it is in the firmware source;
  - a line that starts with a space gets no `XX|` reply tag. The firmware
    strips no tag while a load is running, so a tagged line would count as
    depth 0 and be dropped.
  - Not tried on a repeater. The firmware sends no reply to a load line, so
    each one waits out the normal reply timeout before the next can be sent.

### Telemetry
- **Scheduled telemetry no longer runs at the top of the hour** (f3sty
  `ccf98498`, extended). Every instance woke at minute 0 UTC, so all their
  requests went on air at the same moment. The scheduler now wakes once per
  hour at a minute of its own.
- **That minute can be set**: Settings > Radio & App > Tracked Repeater
  Telemetry > **Minute of the hour**. **Automatic** (the default) takes it
  from the connected radio's public key (first two bytes modulo 60), so it is
  the same after a restart and differs between radios; while no radio is
  connected it is 0. Or pick `:00` to `:59`, so nodes near each other can be
  given different minutes. `app_settings.telemetry_schedule_minute`
  (migration `_138`, `-1` = automatic), `PATCH /api/settings`, and
  `schedule_minute` / `schedule_minute_auto` on the telemetry schedule.
- The hour gate is evaluated at most once per UTC hour, so moving the minute
  later within an hour does not run a second cycle. A changed minute applies
  from the next wake. The interval and the 24 checks per day ceiling are
  unchanged; which hours run is still counted in UTC.
- The "Next run at" line now shows that minute; its suffix reads "(hours
  counted in UTC)" in place of "(UTC top of hour)".

### Behind a reverse proxy
- **A run-out sign-in session is noticed** (wchaney817 `d33c90ba`, upstream
  issue 346). When a proxy in front of the app (Authelia, oauth2-proxy)
  answers with `401`, or with a `403` that is not the backend's own, the app
  goes to the address under Settings > Local Configuration > **Sign-in
  Redirect**, or reloads the page when that is empty. Before, it kept showing
  stale data while every request failed.
  - The backend's own `403` (private key export while disabled) is a JSON
    answer with `detail` and does not trigger it.
  - The WebSocket hides the status of a refused handshake, so after three
    failed connections in a row `/api/health` is asked over HTTP.
  - At most one automatic redirect per minute (`sessionStorage`), so a reload
    that does not bring the session back cannot loop.
  - Only a path on the same site or an `http(s)` address is accepted.
    `frontend/src/utils/authRedirect.ts`; the prefetch script in `index.html`
    repeats the check for the first requests of a page load.
  - The address is checked again at the moment it is used, not only when it
    is saved, and the navigation target is rebuilt from the parsed parts
    behind a literal `http://` or `https://`. A value put into browser storage
    by other means (`javascript:`, `data:`, `//other-site`) leads to a plain
    reload. Found by CodeQL (`js/xss-through-dom`) on the pull request: the
    first version passed the stored value to the navigation as it was.
  - The query and the fragment of the address are percent-encoded once more
    before use (`encodeURI`, plus the single quote). Escapes that are already
    there are kept, so `?rd=https%3A%2F%2Fapp%2F` stays as it is; square
    brackets, quotes and angle brackets become `%5B`, `%27`, `%3C` and so on.
    CodeQL kept flagging those two parts after the scheme was fixed. Behind a
    fixed `http(s)` scheme they cannot run script, so this changes what the
    scanner can prove more than what a browser would do.
  - Not tried behind a real proxy: tests only.

### Interface
- **A dialog taller than the screen can be scrolled** (tristandostaler
  `233c088b`). `DialogContent` is centred by a translate and had no height
  cap, so a tall dialog ran off both edges and its close button out of reach.
  It now caps at the viewport and scrolls. Dialogs that already cap
  themselves and scroll an inner region keep their own classes.
- **Analyzer look-up in two more places** (issue #263, plan 04 steps 3 and 4):
  - Chat header of a contact: a look-up icon, shown when at least one
    analyzer is configured. One site opens directly; with several it opens
    the contact info pane, which lists them. Disabled for a contact known by
    key prefix only.
  - Packet detail: **Look up sender on** a site, one button per analyzer,
    only when the packet resolved to a full sender key
    (`decrypted_info.contact_key`). Wired for the live packet feed.
  - Links open in a new tab with `noopener,noreferrer`. The public key is
    sent to that external site, which the tooltip says.

### Noticed, not changed
- Any operation that suspends auto-fetch (repeater login, telemetry, CLI) has
  the same gap as the room login had: `start_auto_message_fetching` only
  subscribes, it does not check the queue. Only the room login is changed
  here.
- Some locale strings use `{{name}}` where the translator takes `{name}`
  (`repeater_owner_info_conflict`, `openhop_config_mode_saved`), which leaves
  a pair of braces around the value.

## Update 2026-10-09 (Spam Guard: channel spam protection, feat/spam-guard-completion)

Migration `_137`. No new dependency. Off by default.

Behaviour is modelled on [openhop-spamguard](https://github.com/flackrat/openhop-spamguard)
v5.11.3 (features, default numbers and worked examples). The code is written
from scratch for this codebase; no SpamGuard source is copied.

### Spam Guard (new)
- **Detects channel spam behaviour, never people or opinions:** the same or a
  similar text under several made-up, disguised or brand-new names (also with
  words added, look-alike letters, leetspeak or emoji tricks), floods of
  copies, repeaters that spam enters the mesh through, and a spammer whose
  repeater keeps changing its identity. Every automatic block expires.
- **Monitor and Protect.** It starts in Monitor, where spam is detected and
  shown but nothing is blocked. In Protect the host repeater does not forward
  what a block catches. Three sensitivity presets (relaxed, balanced, strict)
  plus every tunable with a note on its side effects. On an OpenHop radio
  Protect writes the rules into the node's policy (see below).
- **Known people.** Names seen sending genuine messages pass the blocks that
  hold people (a spam repeater, links from unknown names, a lockdown).
  **Lockdown** lets only known names through for 30 minutes to 2 hours.
  Messages from normal-looking names that were held are listed under
  "Possibly genuine, held" with **Let through**.
- **No "block this sender by name".** A repeater is shared, such a block is
  invisible downstream, and names can be copied.
- **Chat:** flagged messages carry a Spam marker, earlier copies of a campaign
  are flagged after the fact, and each incoming channel message has **This is
  spam** / **Not spam**. The chat filter menu and Settings offer **Hide
  spam**, which also keeps flagged messages out of unread counts, mentions,
  Web Push and the Ollama unread summary (`messages.spam`,
  `app_settings.hide_spam`).
- **Spam Guard page** in the sidebar Tools, listed only while the feature is
  on: Overview (mode, health, numbers and charts for 24 hours, 7 days and hour
  of day), Protection (blocks, held messages, lockdown, block a repeater or a
  text yourself), Messages (what it read and the signals it saw), Spam sources
  (first-hop repeaters in a table and on the map, with every contact that fits
  a short route code listed rather than guessed) and Settings (protected
  channels, tunables, exceptions, the rendered forwarding rules).
- **Settings > Local Configuration > Spam protection** has the master switch
  (`app_settings.spam_guard_enabled`) and Hide spam. The host repeater and
  OpenHop settings show a one line status.
- **OpenHop radio:** an OpenHop node forwards on its own, so in Protect the
  blocks are synced into its policy through its API
  (`services/spam_backend_openhop.py`). RTFM-EV reads `/api/policy`, keeps
  every rule that is not its own and writes its rules before and after them,
  named `rtfm-spam:...` with integer ids, plus the known-people object
  `@rtfmspam.known_senders`. Your rules, other objects, groups and
  `default_action` are passed through as read.
  - Written only on a change and at most every 2 seconds. The node is read
    again every 60 seconds and rules that are missing or altered are put
    back; Health counts those repairs and shows the sync state.
  - Needs the API URL and token under OpenHop management. Switches the
    node's policy engine on when there are rules to write, and never off.
  - Monitor and Pause write no rules and remove the ones that are there.
    Rules are also removed when Spam Guard is switched off, when another
    radio connects and when RTFM-EV shuts down, because an OpenHop rule
    does not expire by itself. A dropped link to the node does not remove
    them; blocks that end in the meantime are still taken off the node.
  - **Nothing is written to a node that has `spamguard:` rules** (a real
    SpamGuard runs there); rules written earlier are taken out and Health
    says why.
  - **A private channel's key stays here until you agree.** OpenHop needs
    the channel key inside a rule to read sender and text. For Public and
    hashtag channels that key is public. For a private channel the Settings
    tab asks, per channel, before the key is copied into the node's
    `policy.yaml` (`share_key` in the settings); until then that channel
    is left out of the rules and Health says so.
  - `/api/policy_validate` is not used as a gate: read from the OpenHop
    source, it only normalises the four top-level keys and cannot reject a
    rule. Rule ids are untyped on the node; ours are integers.
- **Host repeater:** blocks become managed policy rules evaluated around your
  own rules (`evaluate_layers` in `host_repeater_policy.py`). They are held in
  memory, never written into your stored policy, and are also evaluated while
  your own policy engine is off. A repeater block can match on the first hop
  ("starts at this repeater"), which OpenHop rules cannot express.
- API: `GET /api/spam-guard`, `PUT /api/spam-guard/settings` (versioned, 409
  when stale), `POST /api/spam-guard/action`, `GET /api/spam-guard/rules`,
  `GET /api/spam-guard/health` (503 when something is wrong). WS events
  `spam_guard` and `message_spam`. Health names what is wrong as codes only;
  the error text, which can quote a stored value or a node URL, goes to the
  server log.

### Spam Guard: evidence log, export and replay
- **Evidence log** (Settings tab, off by default): while it is on, every
  message Spam Guard analyses is kept with what it made of it (route, name
  signals, known or not, the block that caught it), and so is every This is
  spam / Not spam answer. Kept for 1 to 30 days (`evidence_days`, default 7)
  and deleted by the retention pruner. A record never holds a channel key,
  only a short one-way id of it.
- **Download** as JSON Lines: `GET /api/spam-guard/evidence?days=&scramble=`.
  A scrambled download replaces every sender name and `@[name]` mention with
  a code that is the same within that file and different in the next one,
  and leaves out the channel names. A name typed into a message as plain
  text cannot be recognised and stays.
- **Replay** (`POST /api/spam-guard/replay`): runs the stored log, or an
  uploaded evidence file, through a fresh detector with the settings in the
  form (unsaved changes included) and shows what would have been stopped on
  arrival next to what was stopped at the time, and for the messages you
  labelled: caught, flagged afterwards, missed, let through, wrongly held.
  Nothing is stored or changed. A replay starts cold, like a fresh install,
  and leaves out blocks and exceptions made by hand. At most 20000 messages
  per replay; measured cost is 6 to 8 ms per message on a busy synthetic
  channel.
- A scrambled file still replays properly: the look of each name (its score
  and whether it was disguised) is recorded, and the replay uses that
  instead of judging the codes. Trusted names do not apply to such a file.
- Detector: the shared text of a running campaign is now worked out once
  per set of copies instead of on every message.
- Channel messages the radio hands over without their raw packet (the
  `CHANNEL_MSG_RECV` fallback, for example messages it queued while RTFM-EV
  was away) are now analysed too: they are flagged in chat, count towards
  campaigns and known people, and go into the evidence log. They come
  without hop hashes, so they count as heard directly and never lead to a
  repeater block. They are timed at the moment they are pulled from the
  radio, which can be later than when they were sent.

### Differences from openhop-spamguard (deliberate)
- **Monitor writes no rules.** SpamGuard writes `log_only` rules in Monitor
  mode. Both OpenHop and the host engine stop at the first matching rule, so a
  `log_only` rule ahead of your rules would let through a packet one of your
  `drop` rules should stop.
- **Rotation blocks let known people through and are evaluated last.** In
  SpamGuard's order a rotation allow exception lets an unknown name past a
  lockdown.
- Sender history is pruned by last seen, not first seen, so a regular does not
  count as brand new again every 24 hours.

### Not in this change
- If RTFM-EV stops without a clean shutdown, or cannot reach the node's API,
  rules already on an OpenHop node stay there until it reaches the node
  again. They can be removed by hand in the node's policy editor (names
  starting with `rtfm-spam:`).
- RTFM-EV's own OpenHop policy editor lists the `rtfm-spam:` rules next to
  yours; a change made to them there is undone at the next check.
- Not tested on live RF. The OpenHop sync is tested against a fake of the
  node's policy API written from the OpenHop source, not against a real node.

## Update 2026-10-10 (community fork follow-ups, fix/community-fork-followups)

Four follow-ups to the community fork work (#288, #289). No migration, no new
dependency.

### Unread summaries (Ollama)
- **The newest messages are summarized.** With more than 100 unread, the
  oldest 100 after the read boundary were sent and the newest left out. Now the
  newest 100 are sent, still in time order.
- **The hop-size filter applies.** Messages hidden by "Hide by hop size" were
  still summarized. The summary now covers what the chat shows: no blocked
  senders, no hop-hidden messages, no malformed-flagged ones when that filter
  is on. The malformed filter also moved into the query, so it no longer eats
  into the 100.
- **The same question is not asked twice.** A summary was requested on every
  channel open. The last finished summary per channel is kept in memory and
  returned while the server URL, model, channel name and messages are the same
  (a second tab, a remount, "mark unread" and reopening). Two requests for one
  channel at the same time share one call to the model. A failed attempt is not
  kept. The cache is lost on restart.

### Messaging
- **Over-long text is refused by the server too.** The composer already blocked
  it; an API client could still send it. `POST /api/messages/direct` and
  `/channel` now answer 422 before anything reaches the radio when the text is
  over the firmware's 160 bytes (`MAX_TEXT_LEN`), for a channel counted
  together with the `"<radio name>: "` the radio puts in front. Over that
  limit the radio refuses a DM and cuts a channel message short without saying
  so. The composer's own limit (156) is unchanged and lower.

### Frontend
- **Two React hook dependency warnings fixed** (MESHRIK `5e1a0c89`): the Home
  Assistant MQTT editor made a new empty array for its tracked contacts and
  repeaters on every render, and the realtime handlers did not list
  `channelsRef`. Lint is down from four warnings to two.

## Update 2026-10-10 (Handy Info: Awesome MeshCore link, feat/handy-info-awesome-meshcore)

### Settings > Handy Info: Links (frontend)
- Added `https://github.com/samuk/awesome-meshcore` (a curated list of
  MeshCore resources) as a built-in link under **Community sites**, listed
  last in that group (id `link-awesome-meshcore`, label `Awesome MeshCore`).
  It shows up for existing users as well, including those who have
  customized the list, and can be hidden, edited or flagged for the
  Knowledge base like any other built-in. No backend change, no migration.
- Tests: `frontend/src/test/settingsHandyInfoSection.test.tsx`.

## Update 2026-10-09 (dependency updates, chore/dependency-updates)

Every dependency in the repo moved to its newest release that the rest of the
toolchain supports. No migration, no feature change. Screens are meant to look
exactly as before; see "Tailwind 4" for how that was checked.

### Backend (`pyproject.toml`, `uv.lock`)
- `uv lock --upgrade`: 58 packages. Largest steps: FastAPI 0.136 to 0.143,
  Starlette 1.3 to 1.7, uvicorn 0.40 to 0.54, pydantic 2.12 to 2.14,
  websockets 15 to 17, cryptography 48 to 50, apprise 1.9 to 2.0,
  pydantic-settings 2.12 to 2.15, urllib3 2.7 to 2.8, oauthlib 3 to 4,
  boto3 1.42 to 1.43, bleak 2 to 3, dbus-fast 3 to 5.
- `meshcore` pin 2.3.14 to 2.3.15. Tests pass; not tried on a radio.
- Tooling: ruff 0.14 to 0.16, pyright 1.1.408 to 1.1.414, pytest 9.0 to 9.1.
  ruff 0.16 also formats Python code blocks in Markdown under `app/`, which
  reformatted two blocks in `app/fanout/AGENTS_fanout.md`.

### Frontend (`frontend/package.json`)
- **React 18 to 19.** One type fix (`RefObject<HTMLDivElement | null>` in
  `useChartZoom`); no runtime change needed.
- **TypeScript 5.9 to 6.0.** Not 7.0: `typescript-eslint` (8.71.1, also its
  canary) supports `<6.1.0` and stops with "does not support TS 7.0", and lint
  is a CI gate. TypeScript 6 checks side-effect imports, so stylesheet imports
  are declared in `src/types/vite-css.d.ts`.
- **Tailwind CSS 3.4 to 4.3** (see below).
- **ESLint 9 to 10**, `eslint-plugin-react-hooks` 5 to 7, `typescript-eslint`
  8.56 to 8.71. The hooks plugin's `recommended` preset now includes the React
  Compiler rules (209 findings in code not written for the compiler), so
  `eslint.config.js` names the two classic rules instead. ESLint 10's new
  `no-useless-assignment` and `no-unassigned-vars` flagged four lines, fixed in
  `novaRecolor.ts` and `rawPacketInspector.ts`.
- **Vitest 4 to 5**, jsdom 25 to 30, `@testing-library/jest-dom` 6 to 7,
  Prettier 3.8 to 3.9 (eight files reformatted).
- lucide-react 0.562 to 1.54, three 0.182 to 0.186, maplibre-gl 6.10 to 6.13,
  recharts 3.8 to 3.10, Vite 8.1 to 8.3, the Radix packages, and the rest of
  the minor and patch updates. `autoprefixer` is gone (Tailwind 4 prefixes).
- jsdom 30 asks for Node 22.22.2+, 24.15+ or 26+ to run the tests. Building is
  unchanged.

### Tailwind 4
- Migrated with the official upgrade tool, then corrected by hand: the tool
  also renames words that are not class names. It turned the host repeater mode
  value `'shadow'` into `'shadow-sm'` (in `types.ts`, `api.ts`, the hook and
  the settings screen) and `variant="outline"` into `"outline-solid"`. Those
  lines were restored by hand; `tsc` and the tests confirm none is left.
- Configuration moved from `tailwind.config.js` (removed) into `@theme` in
  `src/index.css`. PostCSS uses `@tailwindcss/postcss`.
- Rules added so the result matches Tailwind 3, each one explained where it
  stands in `index.css`:
  - `themes.css`, `styles.css` and `popout.css` are imported through
    `src/app-layers.css` into Tailwind's `utilities` cascade layer. Unlayered
    they would beat every utility regardless of specificity.
  - The universal `* { margin: 0; padding: 0 }` reset moved from `styles.css`
    to `@layer base`. Left after the utilities it cancelled every `space-y-*`.
  - `space-x-*` / `space-y-*` keep their Tailwind 3 behaviour (margin on the
    start of each child but the first, at class specificity). Tailwind 4's
    end margin does nothing on an inline child, which removed the gap under
    `<span>` and `<label>` headings. The responsive `sm:space-x-*` classes on
    the dialog and sheet footers have their own rule; without it the footer
    buttons touched. `src/test/tailwindCompat.test.ts` fails when a `space-*`
    class is used that has no rule.
  - `hover:` applies on `:hover` everywhere, not only on hover-capable
    pointers; buttons keep `cursor: pointer`; the text-size utilities keep
    absolute line-heights; the 36 default-palette shades the app uses keep
    their Tailwind 3 sRGB values (Tailwind 4 redefined the palette in OKLCH).
- Check: computed styles (43 properties) and positions of every element were
  compared between the build before and after the migration, on a scratch
  backend with a copy of the live database. Ten screens in the default theme
  (channel chat, Mesh Health, Packet Feed, SNMP, Channel Registry, My Node,
  Mesh Discovery, Message Search, Mesh Trends, Settings) and the channel chat
  in Light, CRT Green, MCEU Light, Windows 95 and DarkDutch: no style
  difference except `divide-y`, whose 1px line now belongs to the row above
  instead of the row below (same pixels).
- Second check, after the merge with main (MCEU layout), same method at
  1440x900. Default theme and MCEU Dark: the map and its five panels, the
  visualizer, channel chat, a DM, contact info, New Conversation, the theme
  dialog, Customize sidebar, Channel Import / Export, the command palette,
  Local and Database settings and Packet History. Light, Windows 95, CRT
  Green and MCEU Light: eight of those. MCEU Light at phone width: six. The
  generated class names of both builds were compared as well. Found and fixed:
  - Dialog and sheet footer buttons lost their 8px gap (`sm:space-x-2`, see
    above).
  - `bg-black/10` on the corrupt-message avatar got no CSS: Tailwind 4 reads
    class names as whole tokens and this one was written directly against a
    `${` in a template string. `ContactAvatar` uses `cn()` now; the same test
    file fails on a class glued to a placeholder.
  - `h-4.5 w-4.5` on 22 icons in the contact and channel info panes is not a
    Tailwind 3 class, so those icons had lucide's default 24px. Tailwind 4
    accepts the class and would shrink them to 18px. They are `h-6 w-6` now,
    the size they had.
  With those fixed no element differs in position. Left over, all equivalent:
  `translate` instead of a `transform` matrix, `outline-style: none` instead
  of a transparent outline, ring shadows without the zero-width offset shadow,
  and a transparent background on native range, checkbox and radio inputs
  (Tailwind 3 left the browser's field colour, which Chrome does not paint
  under a native control; not confirmed by pixels, the browser pane was
  hidden). The map and visualizer canvases are WebGL and were not compared
  pixel by pixel. Not covered: repeater dashboards (need a radio login).
- Third check, after the merge with the community fixes and features (#288,
  #289), in the default theme and MCEU Light, on a scratch backend with a
  stand-in Ollama server: the unread summary banner, the unread-summary
  settings block, the region dialog for a contact and for a channel, the last
  chat rows with the unconfirmed-send mark, plus chat, DM, contact info, map,
  New Conversation and Local settings again. No element differs in position
  or style. The code those two pull requests added needed no class renames.
- Tailwind 4 needs Safari 16.4, Chrome 111 or Firefox 128 and newer.

### Build and CI
- Dockerfile: uv image 0.6 to 0.13. Node 24 and Python 3.14 stay: Node 26 is
  not LTS yet and Python 3.15 is a release candidate.
- GitHub Actions: checkout v7, setup-node v7, setup-python v7, setup-uv
  v10.3.0 (no moving major tag exists after v7), codeql-action v4, docker
  build-push v7, metadata v6, login v4, setup-buildx v4, deploy-aur v4.2.0.
  The quality and CodeQL workflows passed on the pull request with the new
  versions. The Docker ones first run on the push to `main` and the AUR one on
  a release; the inputs the workflows pass were checked against each action's
  `action.yml` at the new tag and all still exist.
- `tests/e2e`: Playwright 1.58 to 1.64. Playwright 1.64 loads the config and
  lists all 51 tests in 27 files. The suite was not run: its global setup
  requires a connected radio and the specs transmit.
- `LICENSES.md` regenerated with `scripts/build/collect_licenses.sh`. The
  committed file was out of date and still listed removed packages (leaflet,
  react-leaflet, CodeMirror). On Windows the script needs
  `PYTHONUTF8=1`, otherwise the Python half is written in the console code
  page and names with accents break.

## Update 2026-10-10 (community fork features, feat/community-fork-features)

Three features, stacked on the community fork fixes below. Two migrations
(`_135`, `_136`), no new dependency.

### Room servers: auto-login on open and Sync Now (issue #262)
- Re-applies the fork's own earlier work (`f854c671`, never merged; the same
  idea is in the `statico/remoteterm-meshcore` fork as `b027b731`).
- **Sync Now** button next to Show Tools once logged in to a room. It sends the
  room login again, which the firmware answers with recent messages. Disabled
  while a login is running.
- **Auto-login on open** in the room chat (the surface mobile uses): when a
  password is remembered for that room, one login is sent on opening it. It
  fires at most once per open and never retries after a failure, so a room
  server that is down does not cause repeated logins.
- A login is an RF transmission. The panel therefore only auto-logs in where it
  is asked to (`autoLogin` prop, set by the room chat). The desktop full-page
  contact view embeds the same panel and does not auto-login; Sync Now works
  there after a manual login.
- `useRememberedServerPassword` also returns `storedPassword` (the value read
  from storage, unchanged while typing), which the one-shot auto-login keys on.

### Per-contact region for direct messages (statico `88f05cf7`)
- The globe in the chat header now also works in a contact conversation, with
  the same three choices a channel has: scope direct messages to a region,
  always send unscoped (ignore the global region), or use the global setting.
- It only has an effect when the DM is flood-routed. A send over a known path
  carries no region; the dialog says so.
- The override is applied to the radio right before the send and the saved
  global region is restored after it, also when the send fails, with three
  restore attempts. The background DM retries use it too. As for channels in
  this fork, an explicit override is always sent to the radio, also when it
  equals the saved global region, because the radio's live scope cannot be
  read back.
- Backend: `contacts.flood_scope_override` (migration `_135`),
  `POST /api/contacts/{public_key}/flood-scope-override`, shared
  `parse_override_input` / `resolve_override_scope` in `app/region_scope.py`
  and `temporary_flood_scope` in `app/services/flood_scope.py`. The channel
  send path is unchanged.
- Not tried on a radio: tests and a scratch backend only.

### Unread channel summaries through Ollama (statico `cabff2e4`, `e8da9b43`)
- Opening a channel that has unread messages can show a short summary above
  the messages, written by a model on an Ollama server you run. It can be
  dismissed. Off by default and inert until a model is named.
- Settings > Radio & App > Unread Channel Summaries: a switch, the Ollama
  server URL and the model name. The RTFM-EV server calls Ollama, so the URL
  must be reachable from the server. **When it is on, the unread text of the
  channel you open is sent to that server.** Nothing is sent otherwise.
- Up to 100 messages from the read boundary on. Blocked senders are left out,
  and so are messages flagged as malformed when "Hide malformed messages" is
  on. The URL is validated on save (http or https with a host). A failure to
  reach Ollama shows nothing in the UI and is logged without returning the URL
  or the upstream error to the browser.
- Backend: `app_settings.ollama_enabled`, `ollama_base_url`, `ollama_model`
  (migration `_136`), `POST /api/channels/{key}/summarize-unread?after=`,
  `app/services/ollama_summary.py`. No new dependency (uses `httpx`).
- Two defects in the statico version were found by running it and are fixed
  here: stored channel text already starts with `Sender: `, so the prompt said
  every name twice; and the banner shared its React key with the message list,
  which sent several summary requests per channel open and left a stale copy
  on screen. One open now produces one request.
- Checked against a stand-in Ollama server on a scratch backend, not against a
  real model.

## Update 2026-10-09 (community fork fixes, fix/community-fork-fixes)

Bug fixes taken from the `Bjorkan/MESHRIK` fork of upstream (22 commits ahead
of `33b3b8d`, reviewed at `5e1a0c89`), ported by hand onto this tree. Two
migrations (`_133`, `_134`), no new dependency. The open upstream pull requests
and issues were checked as well: the fixes they carry (companion repeat mode
#362/#363, repeater CLI autocapitalise #349/#350, 422 for mesh timeouts #345)
were already in this fork, so nothing from upstream needed porting.

### Messaging
- **Draft no longer follows you to another conversation** (MESHRIK `11e99e6a`).
  Text typed but not sent stayed in the composer after switching conversation,
  so it could be sent to the wrong channel or contact. The composer is now
  recreated per conversation.
- **Enter during IME composition no longer sends** (MESHRIK `8f173d15`).
  Confirming a candidate with Enter (Japanese, Chinese, Korean input) sent the
  half-composed message.
- **Channel resend after a radio rename** (MESHRIK `f2037aa3`). A resend
  stripped the sender prefix only when it matched the current radio name, so a
  message sent under an earlier name went on air as `New: Old: text`. The
  prefix is now taken from the stored `sender_name` first. A resend with a new
  timestamp stores the row under the current name. Applies to the manual
  resend and to the echo watchdog.
- **A send the radio never answered is kept, not deleted** (MESHRIK
  `85b71197`). When the radio gave no response to a send command the stored row
  was removed, although the packet may have gone out. Such a message now stays
  with `send_status = 'unknown'` and shows a warning mark; hearing it echoed
  (or an ACK) turns it into a normal delivered message. The API still answers
  422 with the same text, so the composer keeps the draft and the toast is
  unchanged. Migration `_134` adds `messages.send_status`
  (`pending`, `confirmed`, `unknown`; existing rows `confirmed`).
- **Messages deleted on the server leave the open conversation** (MESHRIK
  `ac58e0d9`). The background reconcile only added and updated, so a message
  deleted elsewhere stayed on screen until a reload. Only messages inside the
  fetched range are removed; older pages loaded by scrolling and messages that
  arrived during the fetch stay.
- **Reconcile compares every scalar field** (MESHRIK `257f3ed0`, in part). A
  change to sender, region, transport code, signature, text type or channel
  name was not picked up. Paths are still compared by count, not per path as
  in MESHRIK: the server only ever appends to a message's path list
  (`MessageRepository.add_path`, `json_insert(..., '$[#]', ...)`, the single
  runtime writer), so for one message an equal count means equal content and
  a per-path comparison can find nothing extra.
- **A message over the byte limit is not sent** (MESHRIK `68734cc4`, with a
  different threshold). The composer warned "likely truncated by radio" and
  sent anyway. What the firmware does (`BaseChatMesh.cpp`, `MAX_TEXT_LEN` 160):
  a channel message is cut to 160 bytes including the `Name: ` prefix and the
  radio answers OK, so the stored text differs from what went on air, its echo
  matches no stored row (echo matching is on exact text and timestamp) and
  shows up as a second, incoming message while the original never gets an
  echo count; a cut in the middle of a multi-byte character leaves invalid
  UTF-8. A DM above 160 bytes is refused with `ERR_CODE_TABLE_FULL`. Send is
  now disabled, and Enter does nothing, while the text is over the limit the
  counter shows (156 bytes for a DM, 156 minus name and separator for a
  channel); the hint reads "too long to send, shorten it". A message that
  exactly fills the limit is still sent (MESHRIK blocks that one too). The
  "likely truncated by radio" state is gone. Raw packets are not limited.

### Read state
- **Same-second arrivals stay unread** (MESHRIK `202e0f65`). `last_read_at`
  has one-second resolution, so a message arriving in the second a conversation
  was marked read never counted as unread. Migration `_133` adds
  `last_read_message_id` to `contacts` and `channels`; a message is unread when
  it is newer than `last_read_at`, or from that second with a higher id.
  Existing rows are seeded so nothing old turns unread.
- **A late unread answer no longer overwrites newer state** (MESHRIK
  `3d6ec6f0`, reworked). `/api/read-state/unreads` is a snapshot, and it can
  take seconds here (0.6 s to 16 s measured on the live instance). Two cases
  were wrong: an older answer arriving after a newer one replaced it, and an
  answer taken before a live message arrived dropped that message's count
  again. Now only the newest request may apply its result, and when live
  state changed during a request it is fetched again, at most three attempts,
  the last of which is applied regardless. MESHRIK discards such a snapshot
  without fetching again; with no retry a message arriving during the fetch
  would leave every badge from that snapshot missing until the next refresh.
- **Reads in the open conversation are saved** (MESHRIK `6f0b1d7b`). A message
  arriving in the conversation on screen was shown as read but the server only
  learned that at the next navigation or refresh, so another browser showed it
  unread. The client now reports the newest message shown (250 ms debounce,
  flushed on leaving) via `mark-read?message_id=`, which only moves forward.
  Skipped while the conversation is held unread by "mark unread from here".

### Contacts
- **Radio refusing a contact removal is reported** (MESHRIK `5f29c84a`). Delete
  and bulk delete ignored the radio's answer, so a contact the radio kept came
  back at the next sync without explanation. Both endpoints now return what the
  radio did and the UI shows a warning. One failing removal no longer skips the
  rest of a bulk delete. When a removal raises, the bulk response says
  `Radio removal failed` and the exception text goes to the log only (CodeQL
  `py/stack-trace-exposure` on the pull request).
- **Bulk delete with a key listed twice** counted and processed that contact
  twice (MESHRIK `5f24e2dc`).

### Interface
- **Search "Searching..." indicator** disappeared when an older, aborted
  request finished while a newer one was still running (MESHRIK `3f8bae66`).
- **Notification click** now waits for the tab to be focused and navigated
  before the service worker may be stopped (MESHRIK `2753d6fb`).

### Not taken from MESHRIK
- `5e1a0c89`, `1a7883da`, `f85304a3`, `50d20b94`, `44778327`: lint tidy-up,
  lazy loading (already present), PWA manifest and rebranding.

## Update 2026-10-09 (MCEU themes: page heads and cards, feat/mceu-layout)

No migration, no backend change, no new dependency, no new strings. CSS only.
Fourth of four layout parts for the MCEU themes.

### Interface: page heads and cards under the MCEU themes
- **Page head:** the title of every page (tools, settings, map, search and
  the chat header) is set in the display font at heading size (22px, 19px on
  phones), and the rule under the head is gone.
- **Cards:** a bordered, rounded panel that sits directly on the page
  ground is a raised surface, in both themes. That covers the stat tiles
  (Mesh Health's counters, for example) and the plain bordered panels.
  Panels with their own tint, selected state or hover fill keep it, and so
  do the wells inside a card.

### Not included
- The analyzer's one-line lead under each title and its reordered page
  actions. A lead needs new copy for about 15 pages in three languages, and
  no page here has a shared head component to put it in.
- Pages that build their tiles differently (Mesh Trends uses filled wells)
  look as before.
- On phones a two-word title can wrap next to a page's tabs (seen on Mesh
  Health), where the smaller title used to fit on one line.

## Update 2026-10-09 (MCEU themes: chat messages as cards, feat/mceu-layout)

No migration, no backend change, no new dependency, no new strings. Third of
four layout parts for the MCEU themes.

### Interface: chat messages as cards under the MCEU themes
- With **MCEU Light** or **MCEU Dark**, a chat message is a card instead of
  a bubble, after the analyzer's channel page: avatar, sender name in the
  accent colour and the time on top, the text below, then a row of chips.
- The chips are what the bubble showed inline: the hop count (a route icon
  and the number, still a click to the path view), **Direct**, the region or
  **Unscoped** / **Scoped**, and on your own messages the delivery mark.
- Every card has its own header; messages from the same sender are not
  grouped. Your own cards stay on the left and differ by their tint.
- React, reply, mark unread and delete sit at the right of the header.
- Cards are capped at a reading width on wide windows and fill the width on
  phones. Other themes keep the bubbles, and the chat window keeps its own
  choice of lines or bubbles.

### Not included
- The analyzer's observer count, SNR chip and "Open packet" chip: this app
  shows those through the path view and the packet analyzer, not per message.

## Update 2026-10-09 (MCEU themes: phone tab bar, feat/mceu-layout)

No migration, no backend change, no new dependency. Second of four layout
parts for the MCEU themes.

### Interface: bottom tab bar on phones under the MCEU themes
- On a phone-width window (768px and narrower) with **MCEU Light** or **MCEU
  Dark**, a bottom tab bar replaces the menu button: **Chats**, **Map**,
  **My Node** and **More**. The tab of the page on screen is lit.
- **Chats** opens the drawer with the conversation sections (favorites,
  channels, contacts and the rest, in your order). **More** opens it with the
  tools, followed by Settings, Chat window, language and theme. **Map** and
  **My Node** go straight to their page.
- The top bar on phones keeps the app name and the radio state (status dot,
  battery, Reconnect). Settings, chat window, language and theme moved behind
  More, so the bar no longer runs out of room.
- Swiping in from the left edge still opens the drawer, on the Chats half.
- Other themes and desktop are unchanged.

### Fixed
- Opening a conversation or page while Settings was open could land on the
  conversation that was open before Settings instead: closing Settings steps
  back in browser history and the router re-selected that entry afterwards.
  Seen with the new tab bar; the desktop buddy's click-to-open goes through
  the same code. The selection now waits for that history step.

### Not included
- "Add Channel/Contact" and the sidebar search still show at the top of the
  More half of the drawer.
- A buddy mention opened from the Settings page (jump to a message) uses a
  separate path that was not changed or checked.

## Update 2026-10-09 (MCEU themes: desktop shell, feat/mceu-layout)

No migration, no backend change, no new dependency. First of four layout
parts for the MCEU themes; the phone tab bar, chat cards and page headers are
not in this change.

### Interface: the analyzer's shell under the MCEU themes (desktop)
- With **MCEU Light** or **MCEU Dark** active on a desktop-width window, the
  app takes the shell of the EU MeshCore Analyzer design. Every other theme
  is unchanged. Phones (768px and narrower) got their own part, see above.
- **Sidebar head:** the app name and logo, and a **Search anything** button
  that opens the command palette (also Ctrl+K / Cmd+K).
- **Sidebar foot:** Settings (it reads **Back to Chat** while settings are
  open), Chat window, the language switcher (its menu opens upwards) and the
  theme dialog. The update dot sits on the Settings row.
- **Top bar:** a slim bar above the page with only radio state: the packet
  sparkline, a status pill, battery, node name and key, and Reconnect.
- The sidebar keeps its content, your custom order and hidden items. Collapsed
  to the rail, head and foot shrink to icons; the language switcher is left
  out there (it is in Settings and in the expanded sidebar).
- The theme dialog now stays open when a pick changes the layout, in both
  directions.

### Internals
- A theme asks for a layout with `layout` on its entry in `utils/theme.ts`;
  `useThemeLayout()` reads it. `AppShell` is the only place that branches on
  it. `<main>` is not moved between layouts, so the open page is not
  remounted on a theme switch.
- `StatusBar` gets `variant="topbar"`; the brand and the theme dialog moved
  to `components/shell/` so both layouts share them. New string
  `nav_search_anything` in English, Dutch and German.
## Update 2026-10-09 (Frontend test flakes: waits under load, fix/frontend-wait-flakes)

### Tests: `toggles settings page mode and syncs selected section into SettingsModal` (frontend)
- `src/test/appFavorites.test.tsx` could fail in a full `npm run test:run`
  with `Unable to find an element by: [data-testid="settings-modal-section"]`
  (2 of 6 full runs on a 16-core Windows machine) while passing every time on
  its own. `SettingsModal` is `React.lazy` in `AppShell`: the click commits
  the settings view with its Suspense fallback, and the modal arrives in a
  later render outside `act()`. The test gave that render `waitFor`'s default
  1 s. Measured with timed copies of the test inside the full suite, the wait
  took 166 ms to 5.1 s and passed 1 s in 6 of 18 samples (208 ms on its own).
  The import of the mocked module itself took 0 ms, so that is not the slow
  part. A copy of the test with the module made 1.5 s slow to load fails with
  the same error.
- The test now waits for the modal by its test id with a 10 s allowance and
  checks the "Back to Chat" button once afterwards, not on every poll. With
  that, the same measurement gave 27 ms to 1.2 s over 18 samples (one still
  past 1 s, which is why the allowance stays), the slow-module copy passes,
  and the test passed in three full runs. Code unchanged: lazy loading the
  settings page is intended.

### Tests: waits get 5 s by default (frontend)
- `src/test/setup.ts` now sets Testing Library's `asyncUtilTimeout` to 5 s for
  every test file (`waitFor`, `findBy*`); it was the library default of 1 s.
  Two files already set this value for themselves (`appStartupHash.test.tsx`,
  `appChatPopout.test.tsx`), for the same reason. `testSetup.test.ts` guards
  the setting.
- Why suite-wide: the settings test above was not the only one. The emoji
  picker test `every button in the picker is a non-submit button` in
  `messageInput.test.tsx` failed the same way once (at 1.2 s). With every
  wait timed over three full runs, waits that needed an asynchronous render
  took 500 ms or more 13 times, in 10 tests across 7 files, and passed 1 s
  twice (1027 ms in `messageInput`, 1095 ms in `appFavorites`). The emoji
  picker waits take 300 to 730 ms even with only two other files running.
- What it costs: a wait that really fails now takes 5 s to report, not 1 s.
  No passing test gets slower: over five full runs with a 15 s allowance not
  one wait failed, so no test relies on a wait timing out.
- Not chosen: fewer test workers. With 8 workers (16 is the default on this
  16-thread machine) two full runs took 191 s and 215 s, against 112 to 174 s
  for most runs that day, and a single test still ran 10.6 s. It also does not
  help when the load comes from outside the test run.
- Verified: a wait that needs 1.5 s fails before the change and passes after
  it, and three full runs passed, 2849 of 2849 each, with the machine at 83
  to 97% CPU from other work before each run.
- Not fixed: whole tests reaching the 20 s `testTimeout`. Seen in two of the
  day's full runs (two tests in `mapView.test.tsx`, one in
  `hostRepeaterSettings.test.tsx`), both in runs that took over 215 s because
  the machine was busy with other work. With other processes holding the
  CPU at 88 to 100% (sampled around that run), one `hostRepeaterSettings`
  test reached 20 s with the file run on its own. That is a different limit
  from the one changed here.

## Update 2026-10-09 (MCEU themes, feat/mceu-theme)

No migration, no backend change, no new dependency. Five font files added
(160 KB, SIL Open Font License).

### Interface: MCEU Light and MCEU Dark themes
- Two new entries in the theme picker, **MCEU Light** and **MCEU Dark**
  (`mceu-light`, `mceu-dark`), after the look of the EU MeshCore Analyzer's
  new design ("Atlas"). The colours are that design's own tokens
  (`web/next/css/atlas.css` in EU-Meshcore-Analyzer): warm paper ground with
  white cards and a blue accent in the light theme, near-black ground with
  a lighter blue in the dark one.
- Text colours use the base token where it reaches 4.5:1 on the ground and
  the token's darker or lighter "ink" variant where it does not (warning and
  success in the light theme; warning, success and destructive in the dark
  one). Five values have no Atlas token and are derived: the scrollbar thumb
  (light), its hover (dark), the dark error toast border, the dark overlay
  and the dark float shadow.
- Shapes, shared by both themes: the sidebar and top bar sit on the ground
  and only cards are raised; sidebar rows are inset pills and the open one is
  a card with a hairline ring; cards and dialogs get a 20px radius, controls
  12px and 10px; menus and popovers get the Atlas float shadow; fields and
  outline buttons are surfaces; message bubbles get a 16px radius, incoming
  as a bordered surface and outgoing in the soft accent.
- Fonts: Bricolage Grotesque on headings, Figtree for text and JetBrains Mono
  for monospace, the same Latin and Latin Extended subsets the analyzer
  serves, in `frontend/public/fonts`. The browser fetches them only while an
  MCEU theme is active.
- Outgoing bubbles use the soft accent with normal text, not the solid accent
  with white text of the Atlas chat mockup: links and muted text inside a
  bubble take their colour from the theme and would not be readable on the
  solid accent.

### Not included
- The Atlas page layout (six-area sidebar, page headers, phone tab bar). The
  themes restyle the existing screens; no component changed.
- An entry that follows the OS light/dark setting. The existing "OS
  Light/Dark Mode" entry still switches between Light and Original.
- Atlas's orange "live" colour is not used: no state in this app maps to it.

## Update 2026-10-09 (desktop buddy: unacknowledged DMs, integrations and SNMP, feat/buddy-expression-quiet)

No migration, no backend change, no new dependency.

### Interface: desktop buddy (three more things to tell)
- **A direct message of yours got no acknowledgement.** Said when the radio
  gave up on a DM (WS `message_failed`) in a chat that is not on screen; the
  chat on screen already shows the failed mark. Click to open the chat. A
  message this browser has not loaded (sent from another device) is not
  announced. It falls under the "Direct messages and mentions" switch.
- **An integration has lost its connection.** Any enabled integration under
  MQTT & Automation that has been disconnected or in error for a minute
  without a break (`health.fanout_statuses`). Said once, and again only after
  it was connected in between. Click to open MQTT & Automation.
- **An SNMP node stopped answering.** Nodes with polling switched on whose
  last poll failed. The buddy reads the stored results every 5 minutes
  (`GET /api/snmp/nodes`); it never polls a node or starts a discovery itself.
  Click to open the node's SNMP page, or the overview when there are several.
- New switch **Integrations and SNMP** under "Tell me about" (seven in
  total). While it is off the buddy does not ask for the SNMP nodes at all.
- The warned state is stored per browser (`rtfm-buddy-services-warned`), so a
  reload does not repeat a warning, and it is forgotten when the integration
  or node is removed.

### Not included
- Favourite nodes going silent, radio queue or noise floor warnings, backup
  failures, host repeater events, power outages and prefix collisions are not
  announced: they need thresholds or data that have not been decided or
  checked yet.

## Update 2026-10-09 (desktop buddy: click menu, feat/buddy-expression-quiet)

No migration, no backend change, no new dependency.

### Interface: desktop buddy (click menu)
- A single click on the buddy opens a small menu next to it. The double-click
  trick, dragging and the right-click goodbye are unchanged: the menu waits
  for the double-click window (250 ms), and a press that ended somewhere else
  was a drag.
- **What did I miss?** lists the last 20 lines the buddy said or kept back
  while it was quiet, newest first, with the time. A line that has something
  to open (a contact, a mention, a settings page) opens it on click. The list
  lives in memory and is empty after a reload.
- **Help for this page** opens the User Guide at the section for the page on
  screen (Messaging, Contacts and nodes, Map, Tools or Settings). The guide
  stays one page (`#manual`); the section travels through the new
  `utils/manualNavigation.ts`, so the URL hash does not change. Pages without
  a section do not show the item.
- **Mute** for 15 minutes, 1 hour or until reload, or **End mute** while one
  is running. **Choose another buddy** opens Settings > Local Configuration.
  **Hide until reload** does what a right-click does.
- The summary line after a quiet period now ends with "Click to see them."
  and opens the list.
- The menu closes on Escape, a click elsewhere, a click on the buddy, and
  when the buddy starts to speak. Nothing in it transmits: every item
  navigates or changes a browser-local setting.

## Update 2026-10-09 (desktop buddy: expression, switches and quiet periods, feat/buddy-expression-quiet)

No migration, no backend change, no new dependency.

### Interface: desktop buddy (expression)
- The buddy plays a fitting animation before each line: attention for a DM or
  mention, a cheer for a new node or a reconnected radio, an alert for a lost
  radio or a low battery, an announcement for an update, an explanation for a
  page tip. Characters differ in what they have, so each mood is a chain and
  the first animation the character knows is played (`buddy/buddyMood.ts`). A
  character with none of them (Gourdy) just speaks, as before.
- When the thing a line is about is on screen, the buddy gestures toward it
  while it talks: the sender's or channel's row in the sidebar, the radio
  status, the battery indicator, the Settings button (for an update). These
  elements carry a `data-buddy-anchor` attribute (`buddy/buddyAnchors.ts`); the
  lookup happens when the line is said, and an element that is absent or off
  screen means no gesture. `clippyjs` reduces a point to one of four
  directions, so this is a direction, not a precise pointer.
- An animation before a line is told to wrap up after 3 seconds (a gesture
  after 2) and gets 1.5 seconds for its exit frames. A running idle animation
  gets up to 4 seconds to hand over first, so the mood animation is not cut to
  a few frames when two lines follow each other.

### Interface: desktop buddy (switches, mute, quiet hours)
- Settings > Local Configuration, below the buddy picker: **Tell me about**
  (six switches: direct messages and mentions, new nodes, radio connection,
  low batteries, updates, page tips), **Mute** (15 minutes, 1 hour, until
  reload, end now) and **Quiet hours** (daily from and to in the browser's
  local time; the range may wrap midnight). The header theme dialog keeps only
  the picker and the battery threshold.
- While the buddy is quiet nothing gets through. When the quiet period ends it
  says one line with what it kept back, counted per topic ("While I was quiet:
  2 messages, 3 new nodes."). Page tips are not kept; they are given on a later
  visit instead. The app's own toasts are unaffected.
- A low battery warning is no longer repeated after a reload: the warned state
  is stored per browser (`rtfm-buddy-battery-warned`) with the same re-arm rule
  (threshold + 5 points). Nodes without telemetry in the last 24 hours are
  forgotten, so they warn afresh when they report again.
- New per-browser keys: `rtfm-buddy-groups-off`, `rtfm-buddy-mute-until`,
  `rtfm-buddy-quiet-hours`, `rtfm-buddy-battery-warned`.

### Interface: desktop buddy (internals)
- New `buddy/buddyCatalog.ts`: one table of line kinds (group and mood) and one
  builder per kind. Battery, update and tip lines used to be built inline in
  `BuddyHost.tsx`; all lines now go through the same `say(line)`. Adding a kind
  is a table row, a builder and a trigger.
- New `buddy/buddyQuiet.ts` (quiet rules and the held-back counter) and
  `buddy/buddyHistory.ts` (the last 20 lines, in memory; nothing reads it yet).
- The buddy relies on more `clippyjs` 0.1.0 private members
  (`_playInternal`, `_getDirection`, `_animator.exitAnimation`,
  `_animator.currentAnimationName`). Each call is guarded: a missing member
  costs the animation, not the line. `frontend/AGENTS.md` now lists all of
  them under "Desktop buddy".

## Update 2026-10-09 (26 more desktop buddies, feat/buddy-acs-characters)

No migration.

### Interface: desktop buddy (26 more characters)
- The **Desktop buddy** picker lists 26 more characters after the 10
  `clippyjs` agents: the Office assistant Mother Nature, the Windows XP
  search assistants Courtney and Earl, the
  Microsoft Agent characters Birdie, Cami, Charlie, E-Man, E-Woman, Electra,
  Gar, Hanz, Milton, Oscar, Plany, Santa, VRGirl, Wabbit and WartNose, and
  from the older Agent 1.5 format Al, Checkmate, Gourdy, Max, Ozzar, Sharky,
  Spaceman and Totem.
- They were converted from Microsoft Agent `.acs` files with the new
  converter below and live in `frontend/src/buddy/custom/<id>/` (`agent.json`
  + `map.png`, 17 MB in total). Each is its own lazy chunk and its sprite
  sheet a separate asset file, so a browser downloads only the buddy it
  picked. The characters and sprite sheets are Microsoft's and third parties'
  artwork, not ours.
- `frontend/.prettierignore` (new) skips the generated `agent.json` files.

### Interface: desktop buddy (tooling)
- New `scripts/buddy/acs_to_clippy.py` (standard library only): converts a
  Microsoft Agent 2.0 character file (`.acs`) into the `agent.json` and
  `map.png` that `clippyjs` reads, so more buddies can be added next to the 10
  the library ships. `--info` lists what a file contains, `--preview` writes a
  self-contained page to play every animation. It also adds what `clippyjs`
  needs and Agent files leave to their states: exact `Show`, `Hide` and
  `Idle...` names, and return animations appended to the animations that name
  one. Mouth overlays are dropped.
- The converter also reads the older Agent 1.5 files (OLE compound files with
  a `char.acf` stream and one `.aaf` stream per animation; versions 1.30 and
  1.31). That layout is not documented anywhere we found; it was worked out
  from nine real files and is written down next to the reader. A stream is
  only accepted when it is read to its last byte, and a damaged animation
  stream costs that one animation (Ozzar ships with 104 of its 106).
- New `scripts/buddy/compare_with_clippyjs.mjs`: compares a conversion with the
  same character as shipped by `clippyjs`. On real files, Clippit, F1, Links
  and Rover come out identical (0 field and 0 pixel differences); Genius and
  Rocky differ in 1 and 97 frames, exactly where the file gives an image an
  offset that the `clippyjs` data dropped. See `scripts/buddy/README.md` for
  the format mapping and what is and is not verified. Tests:
  `tests/test_acs_to_clippy.py` (synthetic files, no third-party artwork).
- New `frontend/src/buddy/customAgents.ts`: registry for converted buddies.
  An entry adds the buddy to the picker after the `clippyjs` ones and loads it
  as its own lazy chunk. `BUDDY_AGENT_IDS` and `BUDDY_AGENT_NAMES` in
  `buddy/agents.ts` now merge both sources.
## Update 2026-10-08 (SNMP node page with graphs, feat/snmp-node-page)

### Tools: SNMP node page (frontend)
- A row on the SNMP page now opens a full page for that node
  (`#snmp/<public key>`), in the style of My Node. It replaces the in-place
  expand: the arrow in front of a row, or a click anywhere on the row, opens
  the page. The node name still opens the contact page and **Poll now** still
  polls.
- Header: back to all SNMP nodes, name, type, status, address, last good
  poll, schedule, the last error when the node is failing, **Open contact
  page** and **Poll now**.
- Time range selector as on My Node (20 m up to 30 d and **Custom** with a
  start and an end), remembered per browser.
- Tiles with the newest values (uptime, firmware version, free heap, WiFi
  RSSI, noise floor, connected MQTT slots) and the number of reboots in the
  period (counted from drops in the uptime).
- Graphs of the stored polls, grouped as the values are, each with wheel
  zoom, drag pan and hover values: uptime, packets received and sent,
  received and sent by route (flood, direct), receive errors, air time,
  noise floor, last RSSI, last SNR, connected MQTT slots, packet queue depth,
  skipped publishes, memory (free heap, largest free block, free internal
  RAM), free PSRAM (only when the node reports any) and WiFi RSSI.
- **Counters: Rates / Totals.** Packets, errors, air time and skipped
  publishes are counters that only go up since the node started. **Rates**
  (default) shows the increase between two polls, per minute, and air time
  as a percentage of the time. An interval with a reboot is left out, so a
  restart does not draw a negative spike. **Totals** shows the counter
  itself. The choice is remembered per browser.
- All 22 values of the newest poll, grouped, at the bottom.
- **Auto refresh** and **Refresh** work as on the overview and share its
  setting. They re-read stored data and never poll the node.
- Nothing on this page transmits over RF.

### Tool pages no longer load chat messages (frontend)
- Opening a page that is not a chat sent a needless
  `GET /api/messages?type=PRIV&conversation_key=<page>` in the background:
  My Node, Mesh Health, Mesh Trends, Mesh Discovery, SNMP, Analyze Packet,
  Packet History, Knowledge base, Channel Registry and the link detail page.
  The message loader listed the pages that are not a chat, and new pages
  were not added to it. It now lists what is a chat instead: a contact, a
  channel, and the contact page (so the messages are ready when you open the
  chat from there).
- A page can share its id with a chat: the SNMP page of a node and that
  contact. Going between the two now counts as a switch, so the chat loads
  its messages after a visit to the node's SNMP page and nothing of the chat
  lingers on the SNMP page.

### SNMP history period (backend)
- `GET /api/contacts/{public_key}/snmp/history` takes optional `start` and
  `end` (Unix seconds). With `start` it returns the polls from `start` up to
  `end` (now when `end` is left out) and ignores `hours`. `end` without
  `start`, or an `end` that is not after `start`, is a 400. Without `start`
  nothing changes: the last `hours`, default 24. Read-only, no migration.
- Checked in a browser against net-snmp 5.9.4 agents on loopback with eight
  hours of generated history that includes two reboots.

## Update 2026-10-08 (SNMP page under Tools, feat/snmp-tools-page)

Builds on the SNMP polling of `feat/snmp-observer-support` (#277). No
migration.

### Tools: SNMP page (frontend)
- New **SNMP** entry in the sidebar Tools section (`#snmp`). It lists every
  node that has SNMP set up on its contact page, one row per node: status,
  name, address, schedule, last good poll, last error, and the main values
  side by side (firmware version, uptime, free heap, largest free block,
  connected MQTT slots, packet queue depth, WiFi RSSI, noise floor, receive
  errors, last RSSI and last SNR).
- A node whose last poll failed is marked **Failing**, gets a red row and
  shows the error. Failing nodes are listed first by default. Their values
  are those of the last good poll, shown dimmed.
- Every column header sorts the table; a second click reverses the order.
  Nodes without a value for that column stay at the bottom.
- The arrow in front of a row opens the full data of that node in place: all
  22 values grouped (system, radio, MQTT, memory, network) and the history
  chart with its value and range pickers. Several nodes can be open at once.
  Opening a row polls nothing; it shows the newest stored poll.
- **Poll now** per node and **Poll all now**, which polls the nodes one after
  the other in the order shown. Both use the existing per contact poll over
  UDP on the LAN. Nothing on this page transmits over RF; "Ask node for its
  address" stays on the contact page.
- **Auto refresh** (off, 10 s, 30 s or 60 s; default 30 s, remembered per
  browser) re-reads the stored data so scheduled polls show up. It does not
  poll the nodes: how often a node is polled is still its own schedule in
  minutes. **Refresh** reloads right away.
- The node name opens that contact's page. With no node set up, the page
  explains how to set SNMP up there.
- The per contact **SNMP (LAN)** card behaves as before. Its value list and
  time format moved into shared helpers (`SnmpValueGroups`,
  `formatSnmpTime`) that the page uses too.

### SNMP overview (backend)
- New read-only endpoint `GET /api/snmp/nodes`: every contact with SNMP
  settings, with its name, type, host, port, schedule, last good poll, last
  error and the newest stored poll (`latest`, null when none is stored). It
  reads the database only: no poll, no radio access.
- The community is not in the response, only `community_is_default`, as on
  the per contact config endpoint. The query behind it
  (`ContactSnmpRepository.list_overview`) does not select the community.
- Checked in a browser against two net-snmp 5.9.4 agents on loopback, one
  node with a wrong community. Not tested against a real observer node.

## Update 2026-10-08 (SNMP for observer firmware 3/3: RTFM-EV as SNMP agent, feat/snmp-observer-support)

### Settings: SNMP agent (frontend)
- **Settings > Radio-App Management > SNMP agent** (off by default). When on,
  a monitoring system such as LibreNMS or Zabbix can poll this node over
  SNMP. Settings: on/off, UDP port (default 161) and community (default
  `public`). The card shows whether the listener is running, how many
  requests it answered and how many it refused for a wrong community, or why
  it could not start.

### SNMP agent (backend)
- RTFM-EV answers SNMPv2c GET, GETNEXT and GETBULK with the same 22 OIDs as
  the observer firmware (`1.3.6.1.4.1.99999`, see `app/snmp/mib.py`), so one
  monitoring template fits a firmware node and this host. Read-only: a SET is
  refused with `notWritable`. A wrong community, SNMPv1 or a malformed
  request gets no answer.
- Where the values come from:
  - system and radio: the connected radio's name, firmware version and the
    60 second stats sample (uptime, packet counters, noise floor, RSSI, SNR,
    air time). Before the first sample, or with no radio, they are 0 or
    empty.
  - mqtt: connected slots is the number of connected MQTT integrations.
    Queue depth and skipped publishes are always 0 (this app has neither).
  - memory: the host's available memory from `/proc/meminfo`, not a heap.
    The OIDs are 32-bit integers, so values stop at 2147483647 (2 GiB). On a
    host without `/proc/meminfo` they are 0. PSRAM is always 0.
  - network: WiFi RSSI is always `-127`, the firmware's own value for "no
    RSSI".
- New endpoints `GET` / `PUT /api/snmp-agent`. New table `snmp_agent`
  (migration `_132`, one row). The listener binds `0.0.0.0` on the chosen
  port. It never uses the radio.
- Docker: publish the UDP port as well, for example `- "161:161/udp"` under
  `ports:` (the line is in `docker-compose.example.yml`, commented out).
  Outside Docker, a port below 1024 needs root; the card shows the bind
  error if the port cannot be opened.
- Security: SNMPv2c has no encryption and the community is the only check.
  Anyone who can reach the port and knows the community can read these
  values. Leave it off unless you use it, and set your own community.
- Checked against net-snmp 5.9.4 (`snmpget`, `snmpwalk`, `snmpbulkwalk`,
  `snmpset`). Not tested with LibreNMS or Zabbix.

## Update 2026-10-08 (SNMP for observer firmware 2/3: polling of observer nodes, feat/snmp-observer-support)

### Contacts: SNMP (LAN) card (frontend)
- Repeater and room server contact pages have a new **SNMP (LAN)** card in
  "Your data & telemetry". It polls the SNMP agent of the DMC observer and
  agessaman observer firmware over your network. It works without a repeater
  login, because nothing goes over RF.
- Set up: host or IP address, port (default 161) and community. **Poll now**
  reads all 22 values the firmware serves and shows them grouped (system,
  radio, MQTT, memory, network) with units. A failed poll shows the reason
  and keeps the time of the last good poll.
- **Ask node for its address** fills in the IP the node reports. It sends one
  CLI command (`get wifi.status`) over RF, so it asks for a second click
  first, and it needs an admin login on the node. Nothing is saved until you
  save the form.
- The community is write-only in the UI: it is never sent back to the
  browser. Leaving the field empty on an edit keeps the stored one.
- **Poll on a schedule** (off by default) with an interval per contact
  (1 to 1440 minutes, default 5). The server polls in the background; the
  card shows "Scheduled every N min" and the last good poll or failure.
- **History**: every good poll, scheduled or manual, is stored. The card has
  a chart with a value picker (any of the numeric values) and a range picker
  (24 hours, 7 days, 30 days), with the usual zoom and pan.

### Home Assistant: SNMP sensors (backend)
- A repeater that the HA MQTT integration tracks and that has SNMP set up
  gets 22 extra sensors on its existing HA device (`SNMP Free Heap`, `SNMP
  WiFi RSSI`, `SNMP MQTT Connected Slots` and so on). They use their own
  state topic, `<prefix>/<node_id>/snmp`, so the telemetry sensors are not
  touched.
- Every good poll, scheduled or manual, is published. Values the node did not
  serve are left out of the payload. The newest stored poll is replayed when
  discovery is published, so the sensors fill in right away.
- With scheduled polling on, the sensors go unavailable after three missed
  polls (at least 10 minutes). A node that is only polled by hand has no
  expiry. Removing the SNMP settings removes the sensors from HA.
- The address and the community are never published.
- New fanout hook `on_snmp` (`broadcast_snmp`), dispatched to all modules;
  only the HA MQTT module uses it.
- Room servers cannot be picked as tracked repeaters, so their SNMP values
  are not published to HA.

### SNMP (backend)
- New package `app/snmp/`: a small SNMPv2c implementation written for this
  (BER codec, message framing, the MeshCore OID table, an async UDP GET
  client). Read-only, no SNMPv1 or v3, no new dependency. Checked against
  net-snmp 5.9.4 (`snmpd`, `snmpget`, `snmpwalk`).
- New endpoints under `/api/contacts/{key}/snmp/`: `config` (GET, PUT,
  DELETE), `poll` (POST) and `discover-address` (POST, the only one that
  uses the radio).
- New table `contact_snmp` (migration `_130`): host, port, community and the
  outcome of the last polls. It is separate from `contacts` so the community
  never rides along in contact payloads, WebSocket events or fanout. It is
  stored in plain text and is part of database backups.
- New table `snmp_history` and column `contact_snmp.poll_interval_minutes`
  (migration `_131`). `GET /api/contacts/{key}/snmp/history?hours=` returns
  the stored polls, thinned to at most 1500 rows for long ranges.
- Scheduler (`app/services/snmp_poll.py`): checks every 30 seconds, polls a
  contact when its interval has passed since its last attempt (good or
  failed), at most 4 polls at a time. A failed poll stores no history row.
- Stored polls are pruned by age with the existing **telemetry** retention
  setting (default 30 days) and are counted in its row in Settings >
  Database. The per-node row cap of that setting does not apply to them.
- Size, for planning: one stored poll is about 0.4 kB, so a node polled every
  5 minutes adds roughly 115 kB per day.
- The server needs to reach the node on UDP (default port 161). SNMP is off
  by default on the firmware; turn it on with the settings editor's
  Observer firmware group or `set snmp on`, then reboot the node.
- Not verified against a real node yet: tested against net-snmp serving the
  same OIDs.

## Update 2026-10-08 (SNMP for observer firmware 1/3: on/off in the repeater settings editor, feat/snmp-observer-support)

### Repeater dashboard: Observer firmware group (frontend)
- The Settings Editor has a new **Observer firmware** group with one row,
  **SNMP agent** (on/off). It maps to the `snmp` CLI key of the DMC observer
  and agessaman observer firmware.
- The group has its own **Read** button and is not part of "Read current
  values", so a repeater on stock firmware is never asked for a key it does
  not know. The row's Edit button stays locked until the repeater has reported
  `on` or `off`. A repeater that does not know the key shows `-` and stays
  locked.
- The change is saved by the firmware and applies after a reboot. The result
  dialog says so; the editor does not reboot the repeater.
- Limits: the SNMP agent only runs on firmware builds compiled with SNMP. An
  observer build without it still accepts and stores the flag, and the CLI
  cannot tell the two apart. The community string is not shown or changed
  here (firmware default `public`).

### Repeaters (backend)
- `snmp` (`on` / `off`, reboot required) is on the settings allow-list
  (`app/services/repeater_settings.py`), flagged as an observer-only key.
  Only the exact words `on` and `off` are accepted, because the firmware
  treats any value starting with `on` as on.
- `POST /api/contacts/{key}/repeater/settings/read` without a key list now
  reads every non-observer key (`default_read_keys()`); observer keys are read
  only when named. The 21 existing keys are read as before. No migration.
- `snmp.community` is deliberately not on the allow-list.

## Update 2026-10-08 (Manual MeshCore TEAM beacon from the chat, feat/team-beacon-chat-button)

### Chat: Share location (frontend)
- On a private channel the Share location menu (map pin in the chat header)
  has a **TEAM beacon (#TEL:)** group with two entries: **Beacon: my radio
  location** (only when the radio has a position) and **Beacon: my current
  GPS** (browser geolocation). The map picker's Format select has a third
  option, **MeshCore TEAM beacon (#TEL:)**; with it chosen the label field is
  hidden, because `#TEL:` carries a position only.
- Each entry only writes the `#TEL:` text into the composer. Nothing is
  transmitted until you press Send, the same as the marker and TEAM waypoint
  entries. The periodic beacon (Settings, off by default) is unchanged.
- Not offered on the Public channel, hashtag channels or direct messages, the
  same rule as the TEAM waypoint and the periodic beacon.
- The text is built by `buildTeamTelemetryPayload` in
  `frontend/src/utils/teamPayloads.ts`, a mirror of the backend
  `encode_telemetry`: 11 bytes, unpadded Base64, phone battery unknown,
  forwarding status 1. The radio battery byte comes from the latest radio
  stats (`health.radio_stats.battery_mv`) when there is a reading, otherwise
  it is sent as unknown.
- Limits: TEAM only reads a `#TEL:` that is the whole message, so text typed
  before or after it in the composer makes it an ordinary message. The picker
  and GPS entries send whatever position you choose, not necessarily the
  radio's. Not tested against a real MeshCore TEAM client.
- No backend change, no migration.
- Tests: `frontend/src/test/teamPayloads.test.ts` (same strings as the Python
  encoder), `chatHeaderLocation.test.tsx`, `locationPickerModal.test.tsx`,
  `useConversationActions.test.ts`.
- Docs: `README.md`, `frontend/AGENTS.md`, `docs/sources-of-truth.md`,
  `docs/parity-audit.md`.

## Update 2026-10-08 (Handy Info: meshcore-info.eu link, feat/handy-info-meshcore-info-eu)

### Settings > Handy Info: Links (frontend)
- Added `https://meshcore-info.eu/` as a built-in link under **Community
  sites**, listed after MeshCore.io (id `link-meshcore-info-eu`, label
  `meshcore-info.eu`). It shows up for existing users as well, including
  those who have customized the list, and can be hidden, edited or flagged
  for the Knowledge base like any other built-in. No backend change, no
  migration.

## Update 2026-10-07 (OpenHop policy operators match the OpenHop editor, fix/openhop-policy-operators)

### OpenHop: Policy rules (frontend)
- Reported by Richard (2026-10-06): OpenHop's rule editor offers **Greater or
  Equal** and **Less or Equal** on `payload_length`, `hop_count`, `rssi` and
  `snr`. RTFM-EV already offered both there (since the 2026-10-01 update),
  but also on every other numeric field.
- The operator list per field now matches OpenHop's own editor
  (`openhop-dev/openhop_repeater`, branch `dev`, 2026-10-06):
  `route_type`, `payload_type`, `path_hash_size`, `transport_code_0` and
  `transport_code_1` offer `equals`, `not_equals`, `greater_than` and
  `less_than` only. The four fields above keep all six.
- `channel_hash` offers `equals`, `not_equals` and `in` (`contains` and
  `intersects` removed). `channel_message_body`, `channel_sender` and
  `payload_hex` offer `contains`, `starts_with`, `ends_with`, `equals` and
  `not_equals` (`in` removed), in that order: switching a condition to one
  of these fields now falls back to `contains` instead of `equals`, as in
  OpenHop's editor.
- An existing rule that uses a removed operator on one of those fields is
  not changed: the operator stays selected and selectable in the editor,
  and both engines still evaluate it. It is only no longer offered for new
  conditions on those fields.
- The Settings > Host repeater policy editor shares the builder, so the
  same fields follow the same lists there; its `matches` operator on the
  text fields is kept. No backend change, no migration.
- Tests: `frontend/src/test/openHopConditionBuilder.test.tsx`.
- Docs: `frontend/AGENTS.md`.

## Update 2026-10-05 (Remove a radio, feat/radio-removal)

### Settings > Radio > Radios: remove a radio (backend + frontend)
- Requested by Richard (2026-10-04): a radio in the Radios list could not be
  removed, so a radio that connected once for a test stayed listed forever.
- Every radio except the current one now has a **Remove radio** button. It
  opens a confirmation with one checkbox, off by default: "Also delete this
  radio's battery, noise floor and airtime history". Unticked, the samples are
  kept without a radio (they show as "Before radio tracking" in the My Node
  radio picker). Ticked, they are deleted and cannot be restored.
- The current radio cannot be removed (`409`): it would be registered again
  as a new radio on the next connect.
- A replacement link that pointed at the removed radio is cleared, so the
  older radio stands alone again. Contacts, messages and packets are not
  touched. A removed radio that connects again is treated as a new radio.
- New endpoint `DELETE /api/radio-identities/{id}?delete_stats=false`
  (`RadioIdentityRepository.delete`, one transaction, followed by a
  `health` broadcast). No migration.
- Tests: `tests/test_radio_identities.py` (`TestDelete`),
  `tests/test_radio_identity_api.py`, frontend
  `radioIdentitiesSettings.test.tsx` and `api.radioIdentity.test.ts`.
- Docs: `app/AGENTS.md`, `frontend/AGENTS.md`, in-app manual (EN/NL/DE).

## Update 2026-10-05 (Malformed message filter, feat/malformed-message-filter)

### Chat: "Hide malformed" filter for generated channel spam (backend + frontend)
- New **Hide malformed** checkbox in the chat filter popover, below the hop
  size and "Hide unscoped" filters. Off by default. When on, incoming channel
  messages flagged as malformed are hidden in chat and left out of unread
  counts, mention flags, the unread divider, conversation recency, in-app
  notifications and sounds, and Web Push. Your own messages always stay
  visible. Nothing is deleted: turning the filter off shows them again.
- Background: on 2026-10-05 a sender flooded `Public`, `#public`, `#nl` and
  `#nl-public` (region `nl`) with messages of random code points from mixed
  Unicode blocks under a new random sender name each time, at normal 2-byte
  hop width, so the hop size filter did not help. Every one of them carried a
  sender timestamp counted from the MeshCore default clock (15 May 2024).
- A message is flagged when it arrives, at the decrypt step of raw packet
  ingest (`app/malformed.py`), by either rule:
  - Text: the body has no ASCII letter or digit and contains an invalid code
    point (a noncharacter, or planes 4 to 16 outside the tag block), letters
    from two or more script families, or letters next to box-drawing
    characters. Emoji-only, punctuation-only and single-script messages are
    not flagged. Japanese kana with kanji counts as one family.
  - Clock: the sender timestamp is within 30 days after the MeshCore default
    RTC epoch (1715770351) and the message arrives more than a week after it.
    This also flags a real user whose node booted without a clock sync.
- Measured on the live database before the change (7852 incoming channel
  messages): both rules matched all 59 stored spam messages; the text rule
  matched no other message and neither did the clock rule.
- The raw packet header alone cannot identify this spam (same route type, hop
  width, hop counts and relays as normal traffic), so channels the app has no
  key for are not covered.
- The flag is stored (`messages.malformed`, migration `_129`, which also
  backfills existing incoming channel text) and sent with every message
  (`malformed: true`). The filter is the server setting
  `app_settings.hide_malformed`, so it is shared by all browsers.
- Not changed: a channel packet whose decrypted text is not valid UTF-8 was
  already dropped by the decoder and never became a message. In the same
  burst that was 117 more packets on the four channels.

## Update 2026-10-05 (Flood scope lost after a radio reboot, fix/flood-scope-after-radio-reboot)

### Radio connection: set the radio up again after a silent reconnect (backend)
- Fixed: after the radio rebooted, channel messages went out with the radio's
  own stored default scope (for example `nl-nh`) instead of the app's
  "Flood Scope / Region" (for example `nl`), until the server was restarted or
  the scope was saved again. A per-channel regional override equal to the
  global scope did not help, because the app only sent a scope command when
  the override differed from the global scope.
- Cause: the scope the app sets (`CMD_SET_FLOOD_SCOPE`) lives in radio RAM and
  is gone after a reboot. meshcore reconnects a dropped transport by itself
  within about a second, which the 5 s connection monitor usually does not
  see, so post-connect setup (which applies the scope) never ran again.
- `RadioManager.connect()` now subscribes to the library's `CONNECTED` event
  and flags a reconnect (`library_reconnect_pending`); the connection monitor
  then re-runs post-connect setup, the same as after a drop it did see. Setup
  clears the flag when it starts, so a reconnect during setup triggers one
  more run.
- Side effect: every library-level reconnect now runs the full post-connect
  setup (time sync, flood scope, contact/channel sync, and the startup advert
  when that is enabled and not throttled), where it used to do nothing.

### Channels: a regional override is always sent to the radio (backend)
- A channel's regional override (and a per-send `flood_scope_override`) is now
  applied on every send, also when it equals the global "Flood Scope / Region".
  Before, an override equal to the global scope sent no scope command, on the
  assumption that the radio was already on that scope. The radio's live scope
  cannot be read back and can drift from the saved setting, so that assumption
  does not hold.
- After the send the radio is set back to the global scope, as before. That
  also puts a drifted radio back on the global scope.
- Cost: two extra local radio commands (apply, restore) per send on a channel
  whose override equals the global scope. Nothing extra goes on air. Channels
  without an override still send no scope command.

## Update 2026-10-04 (mIRC style chat window, feat/mirc-chat-popup)

### Interface: chat-only popup window (frontend + backend)
- New **Chat window** button in the top bar. It opens the app in a separate
  popup (`?popout=chat`) that only does messaging: a conversation list
  (Channels, Direct, Rooms, with unread counts and a filter), the chat, and the
  recent senders of the open chat. It works without the main tab.
- The popup is the same app with a different shell (`popout/ChatPopoutShell`),
  so the chat itself (`ChatHeader`, `MessageList`, `MessageInput`, room login,
  contact and channel info, New conversation, Search) is the same code as in
  the main app. It does not mount the sidebar, status bar, desktop buddy,
  command palette, channel finder or settings, and it skips the packet seed
  (`GET /api/packets/recent`).
- Views that are not a chat (map, Channel Registry, repeater dashboards,
  Settings) open in the main app instead. Known limit: "Edit in Channel
  Registry" from the popup opens the registry, not that channel's edit form.
- **Detach** opens one conversation in a small window of its own
  (`?popout=single`).
- Message layout is switchable per browser: **Lines** (`[time] <Name> text`,
  the popup default) or the regular **Bubbles**. Both layouts are built from the
  same row pieces in `MessageList` (body, hop / direct / scope badges, delivery
  status, URL preview, row actions), selected through `MessageLayoutContext`.
  The main app always uses bubbles.
- Skins, per browser: **mIRC** (default), **mIRC dark**, or **App theme**
  (follows the theme saved in the main app, also when it changes while the
  popup is open). The two mIRC skins are popup-only and are applied without
  saving, so the main app's theme is not changed.
- While a main tab is open the popup leaves the mention sound, browser
  notifications and new-node notifications to that tab (`BroadcastChannel`
  presence in `popout/mainPresence.ts`), so they do not fire twice. If the main
  tab dies without unloading, the popup takes over after one unanswered probe.

### WebSocket: per-connection event profile (backend)
- `WS /api/ws?events=chat` opts a connection out of `raw_packet` and
  `host_repeater` events (`EVENT_PROFILES` in `app/websocket.py`). The chat
  popup uses it. Without the parameter, or with an unknown value, the full
  stream is sent as before.

### Not measured
- No CPU or memory figures are claimed for the popup. What is verified is what
  it leaves out: the views listed above, the packet seed request and the raw
  packet events.

## Update 2026-10-03 (MeshCore TEAM support, feat/meshcore-team-support)

### Chat: MeshCore TEAM and signalk-meshcore payloads (backend + frontend)
- Channel messages sent by MeshCore TEAM (tmacinc/MeshCore-TEAM) and
  signalk-meshcore (Banzarykey/signalk-meshcore) are now parsed.
  - `#TEL:` position beacon (11 bytes, Base64, padded or not): position,
    radio battery, phone battery, forwarding status, autonomous flag.
  - `#T:` topology beacon: position, batteries, known node count and how many
    of them the sender hears directly (the neighbour bitmap itself is not
    resolved to nodes).
  - `#WAY:` waypoints and routes, with the `@C:` colour prefix and multi-part
    routes continued in `#WRC:` messages.
  - `#CAP:` capability adverts (v1 and v2) and `#CAP:R:` advert requests.
- A `#TEL:` with forwarding status 0 is treated as signalk-meshcore (TEAM
  never sends 0 there): its phone byte is read as a percentage instead of a
  voltage.
- In chat these render as cards instead of raw text. Beacons and waypoints use
  the existing location card, so they get the inline map preview when that
  preference is on. The cards are always on: they load nothing from outside,
  so they do not depend on the "Render MeshCore Open GIFs & Reactions"
  preference. They stay normal messages for unread counts and notifications.
- Parsers: `app/team_payloads.py` and `frontend/src/utils/teamPayloads.ts`
  (mirrored, same test vectors).

### Map: Beacons overlay (backend + frontend)
- New overlay **Beacons** (Map > Overlays, off by default): each sender's
  newest beacon as a pin, waypoints as pins in a second colour, and routes as
  lines in the colour TEAM sent. **Trails** draws every beacon of a sender in
  the map's time window as a dashed track. Pin popups show sender, channel,
  time, position, batteries, distance, hops and **Open in chat**.
- Pins carry an icon by type. Beacons: a boat for signalk-meshcore senders, a
  radio for autonomous TEAM radios, a person for TEAM phone users (the chat
  cards and popups use the same icons). Waypoints: TEAM's own type icon
  (camp, meetup, danger, game area, deer stand, water, vehicle, route,
  custom). The `#TEL:` payload has no vessel or AIS type, so that cannot be
  detected: see the vessel type below.
- New endpoint `GET /api/messages/beacons` (`since`, `until`,
  `latest_per_sender`, `sender_key`): beacons and waypoints from followed
  channels, derived from stored messages. Multi-part routes are
  reassembled per sender, channel and mesh id; an incomplete route gets a pin
  but no line. Beacons without a GPS fix are left out. Blocked senders are
  skipped. Local view only, never forwarded.

### Contacts: beacon history (frontend)
- The contact info pane and page show a **Beacon history** section (time,
  position, status, channel, **Open in chat**) for nodes that sent TEAM
  beacons in a followed channel. Nodes that never sent one do not get the
  section.
- New per-contact **Vessel type** (contact info, next to the power source):
  sailing vessel, motor boat, fishing vessel, cargo ship, passenger ship, tug,
  search and rescue, other. Set by hand; it replaces the sender-kind icon of
  that contact's beacons on the map, in popups and on chat cards. Stored in
  `contacts.vessel_type` through `POST /api/contacts/{key}/annotations`.

### Sending: TEAM waypoints and an optional position beacon (backend + frontend)
- **Share location > Pick on map** offers a second format in private channels:
  **MeshCore TEAM waypoint**, with a waypoint type. It puts a
  `#WAY:<meshId>|<name>|<lat>|<lon>||<TYPE>|` message in the composer; you
  still send it yourself. Not offered on the Public channel, hashtag channels
  or DMs. Routes are not sent.
- **Settings > Radio-App Management > MeshCore TEAM beacon**: a master toggle
  (off by default), a private channel and an interval (60 to 3600 s, default
  240). When on, the radio's own advertised position is sent as a TEAM
  `#TEL:` message on that channel through the normal channel send path, with
  the radio battery when known. Nothing is sent without a connected radio and
  a set position. The Public channel and hashtag channels are refused, both
  when saving and again before every send. The default interval stays under
  the 5 minutes after which TEAM treats a node as stale. `#T:` and `#CAP:`
  are not sent.
- Setting: `team_beacon` (`enabled`, `channel_key`, `interval_seconds`) in
  `GET` / `PATCH /api/settings`. Service: `app/services/team_beacon_sender.py`.
- Migration `_128` adds `contacts.vessel_type` and `app_settings.team_beacon`.
- Not verified on air: the sender is tested with a mocked send only.

## Update 2026-10-03 (suggested DM routes for companions, feat/contact-route-suggestions)

### Contacts: suggested routes (backend + frontend)
- The contact pane of a companion now lists **Suggested routes**: the paths
  the contact was heard on (adverts and incoming direct messages), reversed
  for sending and ranked by freshness, times heard, hop count and past DM
  delivery on that route. New endpoint
  `GET /api/contacts/{public_key}/route-suggestions`
  (`app/services/route_suggestions.py`). No migration.
- Suggest only. Nothing changes how a DM is routed until you press **Use**,
  which sets that route as the existing routing override. The final DM
  retry still floods.
- **Check with analyzer** (optional, per click) asks the analyzer behind the
  external map sync URL whether it has seen the hop links
  (`/api/paths/inspect`) and the link between the last hop and the contact
  (`/api/nodes/{pubkey}/reach`). This sends the contact's public key and the
  hop IDs to that host; the pane names the host. The analyzer only
  validates: it never changes the ranking and never adds a route RTFM-EV did
  not hear itself (`app/services/analyzer_path_check.py`).
- Not included: channel messages as a path source (their sender is matched
  by name), automatic route selection, and the kiekr API (not open to third
  party clients).

## Update 2026-10-02 (Python bot system removed, remove-bot-functionality)

### Integrations: bots removed (backend + frontend)
- The upstream Python bot system is gone: the `bot` fanout type, its code
  executor (`app/fanout/bot_exec.py`, `app/fanout/bot.py`), the bot code
  editor and the "Python Bot" option in Settings > Integrations. Creating a
  `bot` integration through `/api/fanout` now returns 400 (unknown type).
- Migration `_127` deletes existing `fanout_configs` rows with
  `type = 'bot'`. Their bot code is not kept; a pre-upgrade backup still has
  it.
- `MESHCORE_DISABLE_BOTS` is removed (a leftover value in an env file is
  ignored), as are `POST /api/fanout/bots/disable-until-restart`, the
  `bots_disabled` / `bots_disabled_source` health fields, the
  `disable_bots` debug field and the startup "Unprotected bot execution"
  warning modal.
- The service and Docker installers no longer ask about bots. The service
  installer now always offers HTTP Basic Auth (default No); before, it only
  asked when bots were enabled.
- The code editor dependencies (`@uiw/react-codemirror`,
  `@codemirror/lang-python`, `@codemirror/theme-one-dark`) were only used by
  the bot editor and are dropped.

## Update 2026-10-02 (Advert panel on Mesh Discovery, feat/mesh-discovery-advert-panel)

### Tools (frontend)
- **Tools > Mesh Discovery has an Advert panel** at the top with two
  buttons: **Direct (0 hop)** (zero-hop advert, only nodes in direct radio
  range) and **Flood advert** (forwarded by repeaters). They send the same
  adverts as Settings > Radio > Send Advertisement, which is unchanged, and
  are disabled while the radio is disconnected or an advert is being sent.
  No backend change.

## Update 2026-10-01 (OpenHop policy editor: all fields + typed values, policy-filtering-options)

### OpenHop: Policy rules
- The rule editor now offers every field the OpenHop policy engine evaluates:
  `route_type`, `payload_type`, `payload_length`, `path_hash_size`,
  `hop_count`, `rssi`, `snr`, `mode` and `local_transmission` were missing
  next to the channel / path / transport / payload hex fields.
- Fix: numeric and boolean values are saved as JSON numbers and booleans.
  OpenHop compares values without type conversion, so a rule saved from
  RTFM-EV with `"0"` never matched a route type of `0`, and editing a rule
  made on the node turned its numbers into text.
- Each field only offers the operators that apply to it (`intersects` and
  `ends_with` added). Pickers for route type, payload type (now with
  `15 RAW_CUSTOM`), path hash size (1/2/3 bytes), mode (`forward` /
  `monitor` / `no_tx`) and true/false fields.
- Rule summaries show names next to numbers (`route_type equals 0
  TRANSPORT_FLOOD`).
- Rule layout follows OpenHop's own editor: **Match logic** (Match all (AND)
  / Match any (OR)) sits next to **Action** and applies to every condition
  below it. A new rule starts as Match all with one row; there is no
  "Single condition" mode and no per-row match selector any more, and
  **Add condition** is always visible. Conditions can be removed and moved
  up or down. A hint under `channel_message_body` advises putting
  `channel_decryptable` or `channel_hash` above it.
- A rule whose rows are all empty is saved without conditions (`{}`, never
  matches) instead of `all: []`, which OpenHop treats as match-everything.
  Nested groups from older or hand-written rules are still shown; for the
  OpenHop API they carry a warning, because OpenHop does not evaluate them
  (such a group always counts as matched).
- The Settings > Host repeater policy editor shares the builder and gets
  the same layout, pickers, per-field operators and typed values.

## Update 2026-10-01 (meshcore 2.3.14 dependency bump, #261)

### Dependencies
- Bump `meshcore` 2.3.9.1 -> 2.3.14 (`pyproject.toml`, `uv.lock`). Upstream
  changes in that range:
  - 2.3.10: duplicate of an undecryptable channel frame no longer raises
    `KeyError` in the parser; ADVERT_PATH path parsed by length instead of
    stripping zero bytes; serial port fds closed on connect timeout; BLE
    reconnect tears down the stale client (no duplicate notifications); the
    library no longer configures the root logger or forces its own level.
  - 2.3.11: serial connect asserts DTR (same as before) and, if the radio does
    not answer, retries once with DTR inverted. `APP_START` on connect and on
    auto-reconnect now times out after 2 s instead of the 15 s default.
  - 2.3.12-2.3.13: `send_msg_with_retry` rework (fixed timestamp across
    attempts, accepts a late ACK for any attempt). RTFM does not call it; its
    own DM retry loop already behaves this way.
  - 2.3.14: `send_cmd` honours an explicit `dst_type` and no longer raises on a
    bare pubkey string (it assumes a repeater). RTFM keeps passing a
    `{public_key, type}` destination.

### Logging
- The `meshcore` logger is now capped at INFO in `setup_logging`. Up to 2.3.9.1
  the library forced INFO on every connect; from 2.3.10 it inherits
  `LOG_LEVEL`, and at DEBUG it would log the radio's private key export and
  channel secrets as hex to stdout and the debug log buffer.

## Update 2026-10-01 (Windows 95 desktop buddy, clippy-win95-buddy)

### Interface: desktop buddy (Windows 95 theme, then any theme)
- New **Desktop buddy** picker under Settings > Local Configuration (below the
  theme picker) and in the header theme dialog: Off or one of the 10 `clippyjs` agents (Clippy, Merlin, Bonzi,
  F1, Genie, Genius, Links, Peedy, Rocky, Rover). Under Windows 95 Clippy is on
  by default until the user picks another buddy or Off (stored as `off`).
  Other themes only offer the picker once this browser has used Windows 95
  (`rtfm-buddy-discovered`) and default to Off; an explicit choice applies to
  every theme. Per-browser settings (localStorage), like the theme.
- Mounted in `AppShell` next to the Channel Finder, so it stays on screen while
  navigating. It announces new nodes (the existing batched `new_node` WS
  event), DMs and @mentions outside the open conversation, radio
  disconnect/reconnect/pause, an RTFM-EV update and an OpenHop firmware update
  (only when OpenHop management is configured), plus a short tip the first
  time each page is opened in a session.
- Battery warnings with a configurable threshold (default 20%): own radio from
  health `battery_mv`, nodes from `GET /contacts/telemetry/latest` (polled every
  10 minutes while the buddy is shown; telemetry older than 24 h and nodes set
  to mains power are skipped). Warns once per drop, re-arms 5 points above the
  threshold.
- Click the balloon to open what it is about (node, DM, mention, My Node,
  settings page). Drag to move (position saved per browser), double-click for
  an animation, right-click to dismiss until reload; idle animations every few
  minutes.
- CRT themes: the buddy and its balloon sit just below the scanline and
  vignette overlays (z-index 9996, still above every app layer), so scanlines,
  curvature and flicker cover them; under a CRT theme they are recoloured to the
  phosphor (CSS filter in `themes.css`), and the glow effect adds a phosphor
  halo.
- New dependency `clippyjs` ^0.1.0 (MIT library; characters and sprite sheets
  are Microsoft's). Each agent is a lazy chunk (0.9 to 2.5 MB), only fetched
  when picked; sounds are never loaded. No backend change, no migration.

## Update 2026-09-30 (Power Outage tab: sorting + pagination, power-tab-sorting-pagination)

### Mesh Health: Power Outage table
- Column headers (Node, Role, Power, In outage, Island, Last heard) sort the
  node table; click again to flip the direction. Default stays island order
  (nodes without an island last).
- Paginated with a **Show max rows** selector (10 / 25 / 50 / 100 / All). It
  shares the existing `mesh_health_page_size` setting with the Adverts table,
  so changing it on one tab changes both. No migration.
- A floating go-to-top button appears after scrolling down the Power Outage
  tab.

## Update 2026-09-30 (Registry edit shortcut + Knowledge base, feat/registry-edit-knowledge-base)

### Channels: edit in Channel Registry
- New **Edit in Channel Registry** action in the channel header (registry icon)
  and in the channel info panel. It opens Tools > Channel Registry with that
  channel's edit dialog already open; a channel missing from the registry is
  added first. The registry itself stays browser-local.

### Tools: Knowledge base
- New **Tools > Knowledge base** view: your own handy links, grouped by the
  Handy Info categories. **Add link** creates a custom link that is shown there;
  removing a link only takes it out of the Knowledge base (it stays in Handy
  Info).
- Settings > Handy Info > Links: a book icon on every link (built-in or custom)
  adds it to or removes it from the Knowledge base.
- Stored as a `kb` flag in the existing `handy_info` settings overlay (built-in
  override or custom entry; links only). No migration. Editing a link keeps
  its flag.

## Update 2026-09-30 (Power source: DTIS nodes + per-contact override, power-source-contact-override)

### Contacts: power source override
- New **Power source** dropdown in the contact info annotations (next to
  Battery chemistry): Auto (shows what the name gives) / Mains / Battery /
  Solar / Solar + battery / Unknown. Stored in `contacts.power_source`
  (migration `_126`, nullable, NULL = auto) via
  `POST /api/contacts/{key}/annotations`; 422 on any other value.
- Precedence (`resolvePowerSource` in `frontend/src/utils/powerSource.ts`):
  manual override, then DTIS name prefix, then the power icons in the name.
  Used by the map Power source filter and the Mesh Health Power Outage tab.

### Power source detection: DTIS nodes
- Nodes whose name starts with `DTIS |` (case-insensitive) run on a P1 Pro with
  solar and are classified as **Solar + battery**, over any icon in the name.
- Unknown keeps its own label and still counts as going dark, like Mains.
  Help text and User Guide (EN/NL/DE) updated.

## Update 2026-09-30 (Host repeater DMC filter + MQTT sync with dmc-observer-dev, feat/host-repeater-dmc-filter-sync)

### Host repeater: DMC packet filter
- The filter follows DMC `dmc-observer-dev` (`923fc428`): new **dry-run**
  (count drops, still forward), **per-node advert window** (each origin's flood
  advert once per 0-720 h, 256-entry cache), **blocked path prefixes** (up to 8,
  1-4 bytes, whole-entry match), **sender and text rules** (up to 8 each; block,
  throttle one match per N s, or decide a share of matches; first rule that
  decides drops) read on Public plus up to 4 watched `#` channels, and a
  **message age limit** (1-10080 min). The malformed scan's +-1 week check and
  the age limit are skipped while the clock reads before 2026, like the firmware.
- Check order is the firmware's (hash, path, hops, advert window, group-text
  checks, rate limit), except that group-text content drops still never consume
  the GRP_TXT rate budget (existing deliberate deviation).
- New per-reason filter counters (per-type hops / rate, hash size split, malformed
  reasons, per channel / prefix / rule drops and throttle passes, top sources,
  saved airtime, dry-run hits) in the stats pane and `stats.filter`. No migration:
  the settings document gains fields with defaults.

### Host repeater: neighbours
- The host repeater keeps a neighbours table like a DMC observer repeater:
  signed zero-hop repeater adverts and discover replies, max 50.
- New opt-in **Neighbour poll** (Settings > Host repeater), 12-336 h, default
  24 h. It **transmits**: one zero-hop repeater discover (60 s listen), then per
  neighbour an anon regions request sent zero-hop. Runs while the host repeater
  is shadow or armed on a connected non-OpenHop radio; the first poll waits 2
  minutes. The radio contact used for a request is restored (or removed) after.

### Community MQTT
- New opt-in `filter` topic (`publish_filter`, 60-600 s, default 60 s): the host
  repeater's filter counters, per-type config and live `region_gate`, in the
  observer `MQTTFilterStatsJson` shape. `dryrun` is true unless the host repeater
  is armed; `host_repeater.state` says which.
- New opt-in own `neighbors` topic (`publish_own_neighbors`), sent once per
  completed neighbour poll with `self.scopes` / `default_scope`.
- Both only publish while the host repeater is shadow or armed.
- `config` topic: adds `boot_id`, `radio.rx_delay` / `tx_delay_factor` /
  `direct_tx_delay_factor` (host repeater timing), `mqtt.filter_interval`,
  `mqtt.own_neighbors` and `mqtt.neighbors_interval` (while the poll is on).
- Docs: README host repeater section, `app/AGENTS.md`,
  `app/fanout/AGENTS_fanout.md`, `frontend/AGENTS.md`, `docs/parity-audit.md`,
  `docs/sources-of-truth.md`.

## Update 2026-09-30 (SQLite reader pool + traffic-links index, perf/sqlite-reader-pool)

### Backend: database concurrency
- Reads no longer queue behind writes. `Database.readonly()` now hands out one
  of three read-only reader connections (WAL, `PRAGMA query_only`, LIFO pool so
  sequential reads reuse a warm cache) instead of sharing the single writer
  connection under its lock. `tx()` is unchanged. A slow analytics read no
  longer stalls packet ingest or other writes: on a copy of a live database,
  a contact mark-read during two looping `traffic-links` requests went from a
  13 s median (31 s max) to 50 ms. Each reader has a 64 MB page cache, so
  SQLite cache memory can grow by up to 192 MB under concurrent reads.
  `:memory:` databases (tests) keep the single connection and switch
  `query_only` on during reads, so a write inside `readonly()` fails in tests.

### Backend: traffic-links index
- Migration `_125` adds a covering index `ix_link_edge_events_group`
  (`a_pubkey, b_pubkey, hop_width, ts, raw_packet_id, confidence`), so the
  map's All-traffic link aggregation reads only the index. On a 226k-row
  `link_edge_events` the query went from about 2.7 s to 0.2 s warm. Costs about
  35 MB of disk at that size; building it took 23 s once at startup.

## Update 2026-09-30 (Relay reception without the 5000-copy cap, hourly history and per-relay details, feat/relay-reception-history)

### Mesh Health: Relay reception covers the whole window (backend, frontend)
- The tab loaded at most the newest 5000 received copies, so windows of about
  6 h and longer showed a capped "Copies received" and a per-relay summary
  built from part of the window. The summary and totals are now SQL
  aggregates over every copy in the window (`GET /api/packets/relay-reception`).
- "Packets via 2+ relays" now counts the whole window (it counted only the
  packets shown in the table) and a new "Packets" tile shows all packets.
- The per-packet table pages through the window: rows per page 25/50/100/200
  (remembered per browser) with previous/next (`limit` 1-200 + `offset`,
  `packet_total`).
- The per-relay table gains **First** (packets whose first copy came via that
  relay, with its share) and **Only via** (packets heard only via that relay),
  both sortable.

### Mesh Health: per-relay details (backend, frontend)
- Each relay row expands (arrow before the name) into its history for the
  window: copies, packets (share of all packets), first arrivals, packets
  heard only via it, average/best SNR and RSSI, an activity chart (copies and
  first arrivals) and a signal chart (average SNR and RSSI) over time, packet
  types, hop counts and the 25 newest copies with a "first" marker and the
  number of relays that delivered that packet.
- New endpoint `GET /api/packets/relay-reception/relay?start_ts&end_ts&relay=<hash>`
  (repeatable; `relay=` for copies heard from the origin).

### Mesh Health: long-term relay history (backend, settings)
- Stored copies are still pruned after 2 days by default. Before each
  retention prune, every complete hour is folded into a new hourly per-relay
  table (`relay_reception_hourly`, migration `_124`), so windows longer than
  the stored copies (7d, 14d, 30d) show per-relay totals and charts. The tab
  notes from when the stored copies start; the per-packet table, packet types,
  hop counts and recent copies cover stored copies only. If the rollup fails,
  the prune of stored copies is skipped for that run.
- New retention setting **Relay history, hourly (Mesh Health)**
  (`relay_history_retention_days`, default 365, `0` keeps forever) under
  Settings > Data retention.
- Docs: User Guide (EN/NL/DE) Mesh Health section, `app/AGENTS.md`,
  `frontend/AGENTS.md`.

## Update 2026-09-30 (Guessed locations at every zoom + labels, fix/guessed-locations-no-min-zoom)

### Map: guessed locations
- Guessed-location markers no longer have a minimum zoom; they draw at every
  zoom level like real node markers (removes the zoom 8 limit from #252).
- Guessed markers now get a name / ID-tag label that follows the map's Labels
  setting (off / name / ID tag) and shows from the same zoom as real node
  labels (`LABEL_MIN_ZOOM`, 11). The label layer sits below the real node
  labels, so a real node's label wins a collision. Help text, User Guide
  (EN/NL/DE) and `frontend/AGENTS.md` updated.

## Update 2026-09-30 (Power source filter + Power Outage tab, power-source-filtering-resiliency)

### Map: power source filter
- New **Power source** section in the map Filters panel: show or hide nodes by
  the power icon in their name (⚡/🔌 mains, 🔋 battery, ☀️/🌞/🔆 or the word
  "solar" for solar, solar + battery, no icon = Unknown). Classification
  mirrors EU-Meshcore-Analyzer (`frontend/src/utils/powerSource.ts`). Choice
  persists in `remoteterm-map-hidden-power`; the focused node is exempt.

### Mesh Health: Power Outage tab
- New **Power Outage** tab (`MeshPowerOutagePanel`) showing which nodes would
  stay online when the grid goes down: Battery/Solar/Solar+battery survive,
  Mains/Unknown go dark. Stat tiles, power source mix, and surviving
  "islands" (connected components over heard advert-path links where both ends
  survive, `frontend/src/utils/powerResilience.ts`) with a per-node table
  (status filter, open node, show on map). Scope: repeaters + rooms or all
  nodes; heard within 24h/7d/30d/all. Frontend only, no migration.

## Update 2026-09-30 (Guessed locations visible from farther out, fix/guessed-locations-min-zoom)

### Map: guessed locations
- Guessed-location markers now draw from zoom 8 instead of zoom 12
  (`GUESSED_LOCATIONS_MIN_ZOOM` in `frontend/src/map/layers/guessedLocationsLayer.ts`),
  so estimated node positions are visible from a regional view. Help text,
  User Guide (EN/NL/DE) and `frontend/AGENTS.md` updated to match.

## Update 2026-09-29 (README rewritten for the fork + docs site, feat/readme-fork-refresh)

### Docs: GitHub Pages documentation site
- New documentation site on GitHub Pages: the README (landing page),
  `README_ADVANCED.md`, `README_HA.md` and the in-app User Guide (EN/NL/DE) are
  built from the repository markdown by `.github/workflows/pages.yml`
  (`scripts/build/stage_pages_site.py` + the `pages/` shell, official Pages
  actions) on pushes to main that touch those sources. No generated HTML is
  committed and internal `docs/` material is not published. Other relative
  links point to the files on GitHub. Needs Settings > Pages > Source set to
  "GitHub Actions" once.

### Docs: README.md
- `README.md` rewritten as the README of RTFM-EV (a fork of RemoteTerm for
  MeshCore): what it is, what the fork adds, a feature overview grouped by
  area, requirements, quick start (source and Docker), a configuration table
  of the main `MESHCORE_*` variables, security notes, meshcomod / OpenHop /
  host repeater summaries, and links to the in-app User Guide,
  `README_ADVANCED.md`, `README_HA.md`, this changelog, `docs/` and
  `CONTRIBUTING.md`. Per-screen detail now lives in the User Guide.
- Removed the Arch Linux (AUR) install path: the `rtfm-ev` AUR package it
  named does not exist (the AUR RPC lists only upstream's
  `remoteterm-meshcore`), and the fork has not published a release.
- The prebuilt-frontend tip now says it needs a fork release carrying a
  prebuilt frontend asset, which does not exist yet.
- Dropped the "planned" roadmap items that have since shipped (device history,
  multi-radio identity) and a stray sentence fragment.
- Node requirement updated to what the frontend toolchain needs (Vite 8:
  Node 20.19+ or 22.12+).

## Update 2026-09-29 (Coordinate format everywhere, fix/coordinate-format-everywhere)

### Settings > Local > Coordinate format (frontend)
- The chosen format (decimal, degrees/minutes/seconds, MGRS) now also applies
  to positions that still showed fixed decimals: the contact/repeater status
  line under the name, the Path modal node coordinates, My Node (header and
  Location row), the Mesh Health prefix-collision node list, the repeater
  Node Info Lat/Lon row and the Community Map geofence-center note. Decimal
  mode keeps each spot's previous precision; the repeater Node Info row keeps
  the raw values the repeater returned. Reported by Richard on Discord.

## Update 2026-09-29 (In-app User Guide, feat/user-guide-manual)

### Tools: User Guide page (frontend)
- New "User Guide" entry in the sidebar Tools section, also reachable at
  `#manual`. It covers getting started, the layout, messaging, contacts and
  nodes, the map, every Tools view, every Settings section, integrations,
  backup/restore/retention and troubleshooting.
- Covers swapping radios (#248): the different-radio prompt, the one-time
  history question, Settings > Radio > Radios, the My Node radio picker and
  owned nodes carried over from a replaced radio.
- Full text in English, Dutch and German (`frontend/src/content/manual/`),
  following the interface language with English as fallback. UI labels in the
  NL/DE text match the NL/DE catalogs.
- A table of contents scrolls to each section without changing the URL hash;
  on narrow screens it folds into a "Contents" panel above the text.
- Rendered by a small built-in markdown subset parser to React elements (no new
  dependency, no HTML injection). Tests check that all three locales keep the
  same ordered section ids and contain no em dash.
- The User Guide view no longer triggers a message fetch (added to the
  non-message conversation types).

## Update 2026-09-29 (Radio identity registry, plan 18 Phase 1, feat/multi-radio-identity-history)

### Radio: remember which radio fed the install (backend + frontend)
- New `radio_identities` registry (migration `_123`): every radio that has fed
  this install, recorded at connect from the radio's own key.
- Battery, noise floor and airtime samples now record which radio measured
  them (`radio_identity_id`). Swapping the radio no longer blends two devices
  into one series, and airtime no longer spikes across a swap. A sample from a
  swapped radio that is not registered yet is skipped.
- Existing samples: on the first connect after the upgrade they are assigned
  to the connected radio when every own key found in the history (outgoing
  channel messages, 0-hop signal samples) is that radio's. Otherwise the app
  asks once whether the history belongs to this radio.
- A different radio connecting raises a prompt: new radio, or a replacement
  for an earlier one with what it inherits (battery/noise/airtime history,
  owned nodes, the note). Carry-over is applied when reading; nothing is moved
  or deleted. "Decide later" hides it for the browser session; the radio keeps
  working meanwhile.
- Settings > Radio > Radios lists every radio (also without a connected
  radio): answer a pending radio, change or undo a replacement link, add a note.
- My Node battery, noise floor and airtime charts show the current radio plus
  what it inherits; a radio picker appears once there is more than one radio or
  history from before radio tracking.
- The sidebar Owned section also lists nodes owned by a replaced radio when
  the link carries "Owned nodes".
- API: `/api/radio-identities` (list, confirm-new, replace, legacy-history,
  link edit/undo, notes); `radio_id` / `unassigned` filters on the
  `/api/statistics` battery, noise-floor and airtime endpoints; `health` carries
  `radio_identity`. Observed mesh data (contacts, packets, messages) stays
  global. Nothing is transmitted.

## Update 2026-09-29 (Loadouts: contacts + disconnect prompt, plan 08 slices 2-3, feat/loadouts-contacts-disconnect)

### Radio: loadouts hold contacts too (backend + frontend)
- Channel sets are now called "Loadouts" in the UI (Settings > Radio-App
  Management > Loadouts). API paths and storage keep the `channel-sets` name.
- A loadout can hold contacts as well as channels (or only contacts). The
  editor lists contacts with a full public key, filterable, selected first.
- Loading a loadout adds its contacts to the radio after its channels.
  Additive: contacts already on the radio are reported as such and nothing is
  removed. A full contact table fails that contact and the rest
  (`table_full`); a contact deleted since saving fails as `unknown_contact`,
  one set to App only as `excluded`.
- Contacts a loadout put on the radio (or found there) stay protected until
  the next reconnect: they join the first residency tier after pinned contacts
  (reason "loadout" in the contact's radio residency), so a full sync does not
  remove them. Protection is in memory only and adds up over several loads.
- `POST/PATCH /api/channel-sets` take `contact_keys`; apply returns
  `contact_items`, and the totals cover channels and contacts. No migration.

### Radio: offer a loadout before disconnecting (frontend)
- Settings > Radio > Disconnect, while the radio is connected and at least one
  loadout exists: a dialog to pick a loadout and "Load and disconnect",
  "Disconnect without loading", or Cancel. When anything fails to load, the
  per-item results are shown and the radio stays connected until you choose
  "Disconnect anyway". Without loadouts, Disconnect works as before.

## Update 2026-09-29 (OpenHop receive-error graph, fix/openhop-crc-rx-errors)

### My Node: receive-error graph on OpenHop nodes (backend)
- With the OpenHop API configured, `GET /api/statistics/airtime/range` now
  fills `rx_errors` from OpenHop's radio CRC error history
  (`/api/crc_error_history`), bucketed like OpenHop's airtime buckets, so the
  My Node "Receive errors" card shows on OpenHop nodes. If that call fails the
  airtime chart still loads and the card stays hidden.
- OpenHop's companion `STATS_PACKETS` frame puts the repeater's dropped-packet
  count in the `recv_errors` slot, not radio CRC errors. The sampler no longer
  stores that value for OpenHop nodes (`airtime_history.recv_errors` is NULL),
  so without the OpenHop API the card is hidden instead of showing drops as
  receive errors. Rows stored before this change are left as they are.
- New `OpenHopClient.crc_error_history`. No migration.

## Update 2026-09-29 (Richard's Discord requests, feat/richard-requests-2026-09-29)

### Sidebar: sort a custom group by recent activity (frontend + backend)
- Each user-created sidebar group has its own sort toggle (A-Z / recent),
  the same control as the Favorites sub-groups. On "recent", channels and
  contacts in the group are interleaved with the most recently active one on
  top.
- Stored per group as `sort_order` (`alpha` default, `recent`) inside the
  existing `app_settings.contact_groups` JSON. No migration; groups saved
  before this keep A-Z.

### Security: bots are off by default in this fork (backend)
- `MESHCORE_DISABLE_BOTS` now defaults to `true` (upstream: `false`). The bot
  system cannot run or be configured unless the server is started with
  `MESHCORE_DISABLE_BOTS=false`, so the startup security warning no longer
  appears on a default install.
- Existing bot integrations stop running after upgrade until
  `MESHCORE_DISABLE_BOTS=false` is set. Settings > Integrations says how to
  re-enable them.

### Map: "Equal node sizes" toggle (frontend)
- Map settings > node size: a checkbox that draws companions, rooms and
  sensors at the repeater size, on both the flat and neon node layers. Off by
  default (repeaters stay larger); remembered per browser.

## Update 2026-09-26 (Channel sets, plan 08 slice 1, feat/channel-sets)

### Channels: load a saved channel set onto the radio (backend + frontend)
- Settings > Radio-App Management > Channel sets: save named groups of
  channels and load one onto the radio's channel slots with "Load onto
  radio", for example before taking the radio away from the server.
- Loading is additive: the radio's slots are read first, channels already on
  the radio are left as they are, every other set channel goes into an empty
  slot, and no channel is ever evicted. Each channel reports loaded (slot),
  already on the radio (slot), or not loaded (no free slot, or the radio
  refused it); one failure does not stop the rest.
- On TCP radios (and with `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE`) slot 0
  is left alone, because every channel send writes its channel there first.
- A point-in-time load: the next reconnect or full periodic sync offloads the
  radio's channel slots again, as for every channel. Nothing is transmitted.
- `GET/POST /api/channel-sets`, `PATCH/DELETE /api/channel-sets/{id}`,
  `POST /api/channel-sets/{id}/apply`; sets stored in
  `app_settings.channel_sets` (migration `_122`).
- Contacts in sets (slice 2) and a load-before-disconnect prompt (slice 3)
  are not built.

## Update 2026-09-26 (Docs reconciled through #242, fix/docs-reconcile-236-242)

### Documentation
- **`docs/parity-audit.md`:** status reconciled to `c0985781` (#242). No §7
  item changed; the later merges (#237-#242) are docs, plan work outside the
  audit's reference sets, tester fixes and a test fix, and are listed in the
  status.
- Refreshed the commit counts in this changelog's header.

## Update 2026-09-26 (Backend test flake: radio operation lock bound to an old event loop, fix/send-messages-lock-loop-flake)

### Tests: fresh radio operation lock per test (backend)
- `test_concurrent_sends_to_same_channel_both_succeed` failed intermittently
  in CI (main push run for #240 and the #241 PR run) with "Lock ... is bound
  to a different event loop". `radio_manager._operation_lock` is a
  module-global `asyncio.Lock`; it binds to the event loop of its first
  contended acquire, and a lock left bound by an earlier test on the same
  xdist worker broke the next test's concurrent sends. The per-file
  save/restore fixtures only put that same lock back. `tests/conftest.py`
  now resets it to `None` around every test (the app creates it lazily).
  Test-only change.

## Update 2026-09-26 (Relay signal map overlay, plan 21 S2, feat/relay-snr-map-layer)

### Map: relay signal rings (frontend)
- New map overlay (Overlays > Relay signal, off by default, remembered per
  browser): a ring around each relay that passed flooded packets to your
  radio in the map's time window, coloured by the average SNR your radio
  measured on those copies (the amber -> blue -> green ramp of the live
  packet arcs) and sized by the number of copies, with a "+5.3 dB · 8×"
  label. The rings sit under the node circles and do not take clicks, so
  node popups work as before. The panel counts the relays drawn and those
  left out (no unique node or no known position).
- Data is the per-relay summary of `GET /api/packets/relay-reception` (Mesh
  Health > Relay reception), joined in the browser with the map's contacts
  (manual locations and map filters applied); refreshed every minute for
  open-ended windows. No backend change. This is the fixed-station form of
  plan 21 S2 (signal by relay position); an SNR-over-GPS track needs a moving
  radio and is not built.

## Update 2026-09-26 (Soft links in the visualizer and path modal, plan 16, feat/soft-links-visualizer-pathmodal)

### Packet visualizer and path modal: name linked hop prefixes (frontend)
- A hop prefix the user linked to a node in Settings > Radio-App
  Management (the partial node soft links from #152) now shows that node
  where the prefix alone was ambiguous or unknown. In the packet visualizer
  the node is labelled with the linked name and the tooltip reads
  "Probably: <name>", with the other local matches under "Other possible";
  the link wins over the advert-path guess because it was reviewed, and the
  node stays marked ambiguous. In the path modal ("Show paths") such a hop
  reads "Linked to <name> (soft link)" instead of `<UNKNOWN>`, or above the
  list of ambiguous matches.
- The links come from `GET /api/partial-resolutions` (a DB read), loaded
  when the visualizer mounts or the path modal opens
  (`hooks/useSoftResolutions.ts`). Names resolved for unnamed full-key
  contacts (#226) already reached both views through the contact list.

## Update 2026-09-26 (Tester fixes: hop-size filter, map focus, soft links, fix/richard-hop-filter-map-focus)

### Chat: "Hide by hop size" filter applies everywhere (backend + frontend)
- The filter moved from browser localStorage to the server setting
  `app_settings.hidden_hop_widths` (migration `_121`, JSON list of 1/2/3,
  default empty). A local choice from before this change is carried to the
  server once on first load (only when the server has none), then the old key
  is removed.
- Opening a channel no longer shows a hidden message just because it is the
  first unread one: the unread divider moves to the first visible unread
  message, or disappears when every unread message is hidden. Same for the
  "Hide unscoped" filter.
- Hidden messages no longer count as new: `/read-state/unreads` excludes them
  from counts, mention flags, the unread boundary and last message times
  (like blocked senders), live WebSocket messages hidden by the filter raise
  no unread count, notification, sound or mention ticker (like a muted
  channel), and Web Push skips them. Unread counts are re-fetched after the
  filter changes. "Hide unscoped" stays a per-browser view filter.

### Map: "view on map" centres on the requested node (frontend)
- The map's one-time initial camera fit read the contacts of its first
  render, so a focus link opened before contacts loaded, or a new focus on an
  already open map, left the camera on the home view or the previous
  location. The map now centres once per focus key as soon as the node is
  known (advertised or manual location), and skips the delayed geolocate
  fallback while a focus is pending.

### Settings: remove applied soft links (frontend)
- Radio-App Management -> "Sync partial node info" lists the soft links
  applied earlier (collapsed, with count) with a remove button per row.
  Removing clears only the link; a contact it created or merged stays.

## Update 2026-09-26 (Room ACL history + device history retention, plan 14, feat/room-config-history-retention)

### Room server dashboard: ACL history (backend + frontend)
- Fetching a room server's ACL now also stores an `acl` snapshot in
  `device_config_history`: who has which permission, sorted by key prefix,
  without the locally resolved names, so a reordered list or a contact that
  gained a name is not a change. An empty list (no answer) is not stored.
  Room status and LPP telemetry were already kept in telemetry history.
- New `GET /api/contacts/{key}/room/config-history`. The room tools show the
  same "History" block as the repeater dashboard, full width, re-read after
  an ACL fetch (DB only, nothing sent to the room server).

### Data retention: device history (backend + frontend)
- New `device_history_retention_days` (migration `_120`, default 0 = keep
  forever, the behavior so far): one age limit for the pane snapshots
  (`device_config_history`) and the contact positions
  (`contact_location_history`, aged by when a position was last reported,
  so a node still sending it keeps it). Settings > Database > Data retention
  gains a "Device history" row with the row count of both tables; the
  retention stats endpoint lists them as `device_config` and
  `contact_locations`.

## Update 2026-09-25 (Parity L4 closed, fix/parity-l4-auto-discovery-closeout)

### Documentation
- **`docs/parity-audit.md`:** the last open §7 item, the L4 auto contact
  discovery confirmation, is closed by inspection. RTFM-EV discovers
  contacts automatically (every advert heard, plus the radio's own
  auto-add), "Block Discovery of New Node Types" skips new contacts per
  type, and new-node notifications are opt-in per type. There is no
  confirm-before-add queue, by design. The §5 row moves from Unverified to
  Present and L4 to DONE. No code change.

## Update 2026-09-25 (Live verification of #230-#234, fix/config-history-partial-timeout)

### Repeater dashboard: a partly answered pane fetch is not a config change (backend)
- When only some CLI commands of a pane timed out (live: `get lat` on
  NL-DHR-TDP-EV while name and lon answered), the response was stored in
  `device_config_history` with that field empty, so the History block
  showed "lat 52.95 -> -" and then "- -> 52.95" on the next full fetch.
  `DeviceConfigHistoryRepository.record` now keeps the latest snapshot's
  value for a field that came back empty, so such a fetch adds nothing
  unless another field really changed. A field that never answered stays
  empty. The pane itself still shows what came back. Snapshots already
  stored are left as they are.

## Update 2026-09-25 (Docs reconciled through #234, fix/docs-reconcile-224-231)

### Documentation
- **`docs/parity-audit.md`:** status reconciled to `34ffcb0f` (#234). No §7
  item changed after #220; the later merges (#221, #224-#228, #230-#234) are
  plan work outside the audit's reference sets and are listed in the status.
- **`app/AGENTS.md`:** tree gains `services/relay_reception.py`,
  `services/analyzer_resolution.py`, the new repository stores
  (`packet_receptions`, `device_config_history`, `analyzer_names`, location
  history in `contacts`) and the tests `test_relay_reception.py`,
  `test_device_history.py`, `test_analyzer_resolution.py`.
- **`frontend/AGENTS.md`:** tree gains `MeshRelayReceptionPanel.tsx`.
- **`docs/sources-of-truth.md`:** Cornmeister's node API as the name
  resolution preset, and the `public` channel naming of the
  meshcore-analyzer.eu sites.
- Refreshed the commit counts in this changelog's header.

## Update 2026-09-25 (Device history view, plan 14 second slice, feat/device-history-view)

### Repeater dashboard and contact info: read-only history (frontend)
- The repeater dashboard gains a "History" block (full width, below the
  telemetry history): the stored pane snapshots from
  `GET /api/contacts/{key}/repeater/config-history`, grouped by pane (Node
  Info, Radio Settings, Advert Intervals, Owner Info, Regions), newest
  first, each showing the fields that changed against the previous snapshot
  (old value struck through, new value) or, for the oldest, all stored
  fields. Five per pane, then "Show all". It re-reads after a pane fetch
  completes and has its own refresh; both are database reads, nothing is
  sent to the repeater.
- The contact info page (Network region) gains "Positions": the positions
  the contact advertised, from `GET /api/contacts/{key}/location-history`,
  newest first, in the coordinate format set under Settings, with first and
  last seen. Hidden until at least one position is stored.
- No new endpoints. New i18n keys (EN/NL/DE) `repeater_config_history_*`,
  `contact_positions_heading`, `contact_positions_note`.

## Update 2026-09-25 (Host repeater policy rules: regex, prob, throttle, saved airtime; feat/host-repeater-filter-rules)

### Host repeater: rule engine parity with the jhuebert/MeshCore repeater filter (backend)
- Policy rule fields `channel_name` (the channel RTFM-EV decrypted the packet
  with, via `RxFacts.channel_name`), `region` (`unscoped` for plain floods, the
  resolved region name for scoped ones, none for direct packets), `path_first`,
  `path_last` and `path_string` (`10>a1>b2`), so rules can isolate one upstream
  relay or combine a channel with a region the way `FILTER.md` recipes do.
- New `matches` operator: a Python regular expression searched in the field
  (`^`/`$` anchors, `(?i)` for case-insensitive). Patterns are validated and
  capped at 128 characters when the settings are saved, and compiled through a
  bounded cache.
- Per-rule gates in `then`: `prob` (1-100, the rule decides only that share of
  its matches; the roll is deterministic per rule and packet hash) and
  `throttle_seconds` (one matching packet per window slips past, the rest get
  the action) with `throttle_key` (`rule`, `sender`, `channel`, `path_first`;
  the firmware only has the per-rule budget). A rule that steps aside is
  skipped like a non-match, so the next rule decides. Throttle state lives in
  `PolicyState` inside the engine and resets with the seen table.
- Stats: `policy_passes` per rule, and saved airtime (estimated time-on-air of
  the frame we would have re-sent) for policy drops, DMC filter drops and the
  advert limiter, as `airtime.saved_total_ms`, `saved_airtime_by_reason` and
  `saved_airtime_by_rule`, in session and lifetime totals.
  (`app/services/host_repeater_settings.py`, `host_repeater_policy.py`,
  `host_repeater_engine.py`, `host_repeater.py`; tests
  `tests/test_host_repeater_rules.py`)

### Host repeater: rule editor and stats (frontend)
- The rule form (host repeater only) gains **Match probability**, **Throttle
  (seconds)** and **Throttle budget**; blank inputs are omitted so existing
  rules keep their shape. The OpenHop API rule form is unchanged.
- The rule list shows `prob` / `throttle` badges and, from the stats poll, each
  rule's hits, throttle passes and saved airtime. `payload_type` conditions get
  a type-name picker. The stats pane shows the saved airtime total in the
  session and lifetime blocks. EN/NL/DE strings.
  (`OpenHopRuleForm.tsx`, `OpenHopPolicyRules.tsx`,
  `OpenHopConditionBuilder.tsx`, `HostRepeaterSettings.tsx`,
  `HostRepeaterStatsPane.tsx`, `types.ts`; tests
  `src/test/hostRepeaterPolicyRules.test.tsx`)

## Update 2026-09-25 (Relay reception refreshes live, plan 21 S1 Phase 3, feat/relay-reception-live-ws)

### Mesh Health: Relay reception updates as packets arrive (backend, frontend)
- The `raw_packet` WebSocket event gains `relay_reception` (true when the
  copy was stored in `packet_receptions`, i.e. flood-routed) and
  `last_hop_hex` (the delivering relay, null = heard from the origin).
  `record_packet_reception` returns what it stored so the processor can
  fill both.
- The Relay reception tab re-fetches when such a copy arrives, at most once
  every 3 s, on the short windows (30m/1h) that the header marks as
  auto-refresh; a 30 s poll is the fallback when the stream is quiet or a
  WebSocket event was missed. The tab had no polling before (only Adverts
  and Requests did). Longer windows stay manual (Refresh button).

## Update 2026-09-25 (Analyzer channel links: lowercase Public, fix/analyzer-public-channel-name)

### Analyzer links: the default Public channel is `public` on meshcore-analyzer.eu sites (frontend)
- The meshcore-analyzer.eu software (Cornmeister, Meshcore-analyzer.eu,
  MeshCoreNetz, MeshDresden; channel pages at `#channels?channel={name}`)
  lists the default Public channel as `public` (checked against each site's
  `/api/channels`), so "Open channel on ..." and the reaction-target link
  for Public opened an empty channel page there. `buildChannelLookupUrl`
  now substitutes `public` for the default Public channel (key
  `8B3387E9...`) on templates of that shape. Other analyzers (on8ar's
  CoreScope lists `Public`) and the separate `#public` hashtag channel are
  unchanged.

## Update 2026-09-25 (Fixes from the live check of #224-#228, fix/verify-224-228-findings)

### Mesh Health: one relay, one row across path hash widths (backend, frontend)
- The Relay reception summary grouped relays by the raw last-hop hash, so a
  relay heard on packets with 2-byte and 3-byte path hashes (`6942` and
  `694203`) showed up as two rows and two pivot columns, and a packet's cell
  for the wider hash fell into "+n more" instead of that relay's column.
  `aggregate_relay_receptions` takes a `relay_identity` key; the endpoint
  merges hashes that resolve to the same unique contact (labelled with the
  longest hash seen) and the panel matches cells to columns by resolved key.
  Unresolved and colliding hashes stay separate.

### Repeater dashboard: an unanswered pane fetch is not a config snapshot (backend)
- A pane fetch that timed out (every field empty, e.g. "No CLI response")
  was stored in `device_config_history` as a snapshot, which records a fake
  change now and another when the repeater answers again. Such responses
  are skipped. Snapshots already stored are left as they are.

### Handy Info: name resolution on analyzers applied before plan 16 (frontend)
- An analyzer applied before its preset gained a node API template (for
  example Cornmeister applied before #226), or whose entry was edited to add
  one afterwards, kept a site without the template, so the Configure tab
  showed "No node API template" and no checkbox. The checkbox now also
  appears when the Handy Info entry carries the template, and enabling it
  copies the template onto the applied site.

## Update 2026-09-25 (Contact location and repeater config history, plan 14, feat/device-history)

### Persistence: location history and repeater pane snapshots (backend)
- New `contact_location_history` (migration `_119`): every distinct position
  a contact advertises, rounded to 4 decimals (about 11 m, so GPS jitter
  collapses into one row; missing and (0, 0) positions are ignored), with
  first/last seen, the same shape as name history. Captured from advert
  ingest and contact-card import. Read with
  `GET /api/contacts/{key}/location-history`.
- New `device_config_history` (same migration): snapshots of the repeater
  dashboard panes (node info, radio settings, advert intervals, owner info,
  regions) stored as JSON when a fetched pane differs from the last stored
  one (the repeater clock, local owner-info bookkeeping, the guest password
  and the raw regions dump are excluded from the comparison and the
  snapshot), at most 200 per contact and kind. Read with
  `GET /api/contacts/{key}/repeater/config-history?kind=`. Room-server
  panes and a history UI are deferred. Decisions: 4-decimal rounding, rooms
  deferred, cap 200 (2026-09-25).

## Update 2026-09-25 (Relay reception comparison, plan 21 S1, feat/relay-reception)

### Mesh Health: per-relay reception of the same flooded packet (backend, frontend)
- New `packet_receptions` table (migration `_118`): one row per received
  copy of a flood-routed packet (`raw_packets` keeps one row per payload, so
  copies via other relays were invisible until now), with the delivering
  relay (last path hop, `path_utils.last_hop_hex`), SNR/RSSI, route, hop
  count and hash width. Written by `record_packet_reception` right after the
  raw-packet dedup; direct-routed packets are skipped (their path is popped
  hop by hop, plan 21 Q3). Retention setting
  `packet_reception_retention_days` (default 2 = 48 h, 0 keeps forever) in
  Settings > Database > Data retention, pruned with the other classes.
- `GET /api/packets/relay-reception?start_ts&end_ts&limit`: packets x relays
  with best/last SNR and RSSI per cell, copies, a decrypted preview when the
  packet became a message, and a per-relay summary (receptions, packets, best
  and average SNR, last seen). Relay hashes resolve to a contact only on a
  unique full-key match; a collision shows the raw hash with a "?" marker.
- Mesh Health gains a "Relay reception" tab (window-scoped like Adverts and
  Requests): stat tiles, the pivot table (up to 8 relay columns, extra relays
  folded), and the sortable relay summary. i18n EN/NL/DE. Decisions: new
  table (Q1), floods and transport floods only (Q2/Q3), 48 h default (Q4).

## Update 2026-09-25 (Analyzer name resolution for unnamed contacts, plan 16 case (a), feat/analyzer-name-resolution)

### Contacts: resolve a name for a full public key without one (backend, frontend)
- A contact RTFM-EV knows only by its full public key (an unknown sender, a
  key pasted into a DM) can now get its name from an analyzer: the contact
  info pane gains "Resolve name from analyzer", Settings > Radio-App
  Management gains "Resolve unnamed contacts" (newest first, up to 100).
  Order: the locally synced external map directory (no network), then the
  new `analyzer_resolved_names` cache (migration `_117`; a found name is
  reused for 7 days, a miss for 1 day), then the analyzer sites that opted
  in. A found name is applied only when the contact has none, goes through
  the normal name-history/reconcile path and is broadcast live. Endpoints
  `POST /api/contacts/{key}/resolve-name?force=` and
  `POST /api/contacts/resolve-names`.
- Per-site opt-in: `AnalyzerSite` gains `node_api_url_template` (a JSON
  node endpoint with `{pubkey}`, e.g. cornmeister's
  `/api/nodes/{pubkey}/detail`, now part of the Cornmeister preset) and
  `resolution_enabled` (default off; cannot be on without a template). The
  Handy Info Configure tab shows a "Name resolution" checkbox on an applied
  analyzer that has such a template; enabling it asks for confirmation and
  states what is sent (the one public key per lookup). Handy Info entries
  (built-in overrides and custom analyzers) carry the API template too.
  Case (b) (asking an analyzer about short hop hashes) is not built.
  New i18n keys (EN/NL/DE) for the button, toasts, settings field and
  confirmation.

## Update 2026-09-25 (Owned sidebar section, plan 17 Phase 3, feat/sidebar-owned-section)

### Sidebar: "Owned" section for the nodes your radio owns (frontend)
- New `owned` sidebar section listing the contacts whose owner key (the
  "Owner key" field in the contact info pane, `contacts.owner_key`, PR #104)
  equals the connected radio's own public key (case-insensitive), grouped by
  type (companions, sensors, repeaters, room servers) like the Contacts "All"
  view. The section only renders when at least one such contact exists; it
  takes part in the Customize panel like the built-in sections (reorder, hide,
  collapse; `owned` is appended to an already stored section order), shows the
  usual unread/new counters and the per-section clear button. Rows keep the
  Contacts sort orders. Owner source decision: the radio's own key (App passes
  `config.public_key` as `ownPublicKey`); no migration.
- `POST /api/contacts/{key}/annotations` now also accepts the connected radio's
  own public key as `owner_key` (it is not a contact row, so it was rejected
  with 422 before); the contact info pane's Owner field gains a "Use my
  radio's key" button and shows "Your radio" for that value. New i18n keys
  `nav_owned_heading`, `contact_owner_own_radio`,
  `contact_owner_use_own_radio`, `contact_owner_use_own_radio_hint` (and the
  reworded `contact_owner_unknown`) in EN/NL/DE.


## Update 2026-09-25 (GRP_DATA placeholder rows kept out of fanout, feat/grp-data-fanout-suppress)

### Fanout: channel data placeholders are not forwarded unless opted in (backend, frontend)
- The "Image (not supported)" / "Data (not supported)" placeholder rows stored
  for meshcore-open channel data (`GRP_DATA`) packets (PR #214) were broadcast
  to fanout like any channel message, so bots, private/HA MQTT, webhooks,
  Apprise and SQS received rows that carry chunk metadata rather than a
  message. `FanoutManager` now drops messages with `txt_type` 0x40 unless the
  integration's scope carries `"data_placeholders": "all"`; the message
  filter still applies on top. New scope key validated by `_enforce_scope`
  (`'all'` | `'none'`, missing = `'none'`) for webhook, Apprise, HA MQTT,
  private MQTT and SQS, exposed as a "Forward channel data placeholders"
  checkbox in the scope editor (EN/NL/DE). Bots, community MQTT and the map
  upload keep their fixed scope and never receive them. WebSocket clients
  (the chat view) and web push are unchanged.


## Update 2026-09-25 (Backend test flake: tile cache concurrent fetch, fix/tile-cache-test-flake)

### Tests: deterministic `test_concurrent_requests_share_one_fetch` (backend)
- `tests/test_tile_cache.py::TestCacheLookup::test_concurrent_requests_share_one_fetch`
  could fail under xdist with `assert 2 == 1`. `TileCache.get` reads the cache
  directory through `asyncio.to_thread` before it registers the shared
  in-flight refresh; the test released its gate after one `asyncio.sleep(0)`,
  so on a busy thread pool a caller's miss result could be delivered only
  after another caller's refresh had completed and stored the tile, and that
  caller fetched again (mechanism reproduced with a scratch test that delays
  the miss result). The test now runs the thread hops inline via
  `monkeypatch` so every caller reaches the shared task within one loop
  iteration. Code unchanged: the extra upstream fetch in that window is
  redundant, not incorrect. The three other flakes reported for the same suite
  (`test_retention_repository::test_stats_covers_every_class`,
  `test_advert_events::TestLatestRawAdverts::test_returns_raw_packet_for_latest_transmission`,
  `test_radio_sync::TestSyncAndOffloadAll::test_add_contact_decodes_legacy_packed_path_len`)
  did not reproduce at `b9a4a1b0` (ten clean full runs, an eight-round loop of
  the affected files, and a 218-file order-dependency search); left as is.

## Update 2026-09-25 (Noise-floor overlay on the My Node RSSI chart, plan 21 S4, feat/mynode-noise-floor-overlay)

### My Node: noise floor laid over the RSSI chart (frontend)
- The RSSI card now draws the radio's polled noise floor (the existing
  `noise_floor_samples`, one reading a minute, carried forward per bin) as a
  dashed line on the same dBm axis, and shades an estimated noise floor
  (mean RSSI minus mean SNR per bin) from the chart floor up, so the unshaded
  gap below the RSSI line is the SNR margin. The y-axis widens to include
  both. Hovering a bin adds `NF` / `est. NF` values to the tooltip; a legend
  line under the chart explains the two marks. The separate Noise Floor card
  and the SNR card are unchanged. Plan [21] S4 wording says "on the SNR chart";
  the overlay lives on the RSSI chart because that is the only dBm axis
  (the polled floor and `RSSI - SNR` are dBm, SNR is dB). Sample rate stays
  60 s (plan [21] Q5 default). `LineChart` gains optional `overlay` / `band`
  props; helpers `noiseFloorPerBin` / `estimatedNoiseFloorPerBin` in
  `MyNodeView.tsx`. New i18n keys `node_tooltip_noise_est`,
  `node_chart_rssi_noise_legend` in EN/NL/DE.

## Update 2026-09-25 (Inline contact sharing, parity audit L4 / upstream #347, feat/inline-contact-share)

### Chat: inline `<pubkey:type:Name>` contact sharing (frontend)
- A message containing the official app's share form
  `<64-hex pubkey:type:Name>` (type 1 client, 2 repeater, 3 room, 4 sensor)
  now renders as a contact chip instead of raw text: name, type and short key
  with an **Add contact** button for an unknown key (adds the contact with the
  shared name and type through the existing create-contact flow; a local
  radio command, nothing is transmitted), or a button that opens the contact
  when you already have it. The tag is always parsed (it is an explicit form,
  not a heuristic) and takes precedence over the bare public-key scanner.
- **Copy share tag** next to the `meshcore://` link in contact info and under
  your own key in Settings > Radio copies the tag to paste into a message.
- Parity audit L4: inline contact sharing done; auto contact discovery
  confirmation still open. New i18n keys `chat_contact_share_*`,
  `contact_share_tag_*` in EN/NL/DE.
## Update 2026-09-25 (Triangulation link-out, plan 13 last item, feat/map-triangulate-link)

### Map + contact info: triangulate a node on the DMC triangulator (frontend)
- The last open item of plan [13] (map overhaul) ships as the plan's
  recommended option (a), a deep link: **Triangulate** in the map node popup
  and **Triangulate on triangulator.dutchmeshcore.nl** in the contact info
  identity section open `https://triangulator.dutchmeshcore.nl/?prefixes=<first
  6 hex of the key>` in a new tab. That is the triangulator's own share-link
  form (2/4/6-hex path-hash prefixes); it pre-fills the query and runs
  discovery against the public mc-radar / map.meshcore.io feeds itself, so
  RTFM-EV sends nothing but the prefix. Prefix-only contacts get their whole
  bytes; keys shorter than one byte get no link. New i18n keys
  `contact_triangulate_label`, `contact_triangulate_title`,
  `map_triangulate_link` in EN/NL/DE.

## Update 2026-09-25 (GRP_DATA image placeholder, plan 28 item 1.17, feat/group-data-placeholder)

### Channel datagrams (GRP_DATA) shown as a placeholder (backend + frontend)
- `PayloadType.GROUP_DATA` (0x06) packets, which meshcore-open uses for its
  chunked image transport (`CMD_SEND_CHANNEL_DATA`, data type `0xAE1C`, up to 15
  chunks plus an XOR parity chunk), are now decrypted with the channel key next
  to `GROUP_TEXT` (`app/decoder.py`: `decrypt_group_data`,
  `try_decrypt_group_data_with_channel_key`; plaintext `data_type(u16 LE) |
  data_len(u8) | blob` as in firmware `BaseChatMesh::onGroupDataRecv`). Before
  this the type was defined but never processed, so the packets only appeared
  as undecrypted raw packets.
- A decrypted datagram is stored as one placeholder channel message with
  `txt_type = 0x40` (`TXT_TYPE_GROUP_DATA`; firmware text types are 0..3), text
  `<Sender>: [image] id=<hex> chunks=<n>` for image chunks (sender = unique
  contact match on the 2-byte key prefix carried in every chunk, else the
  prefix in hex) or `[data] type=0x<type> len=<n> sha=<8 hex>` for any other
  data type. The text omits the chunk index, so all chunks and repeats of one
  image land on one row and each arrival becomes a path (hop badge). The raw
  packet is linked to the row like a decrypted text message.
- The blob is neither stored nor decoded: decoding needs meshcore-open's
  neural image codec (about 2 GiB of model files), which is out of scope.
- The chat renders these rows as an "Image (not supported)" / "Data (not
  supported)" pill (`MessageList.tsx`, hover for id, chunk count or data type
  and length) instead of the marker text. New i18n keys
  `chat_group_data_image_placeholder`, `chat_group_data_image_detail`,
  `chat_group_data_placeholder`, `chat_group_data_detail` in EN/NL/DE.
- Known limitation: a sender that reuses an image id on the same channel later
  merges into the earlier placeholder (meshcore-open itself only keeps a partial
  image for 60 s).

## Update 2026-09-25 (Radio default flood scope, parity audit L1, feat/radio-default-flood-scope)

### Settings > Radio: default scope on the radio (backend + frontend)
- New `GET /api/radio/default-flood-scope` reads the radio's own configured
  default region with the companion `CMD_GET_DEFAULT_FLOOD_SCOPE` (64):
  `{supported, scope_name, scope_key}`; `supported=false` on firmware without
  the command, `scope_name=null` when no default is set. Local command,
  nothing transmitted.
- Settings > Radio shows it read-only under "Flood Scope / Region" ("Default
  scope on the radio: ..."), with a Refresh button and a hint when it differs
  from RTFM-EV's outbound scope (RTFM-EV applies its own scope per send with
  `CMD_SET_FLOOD_SCOPE`; on firmware older than v12 an empty outbound scope
  falls back to the radio default). Closes the companion-reachable part of
  parity audit L1; other repeaters' live region-gate state stays DMC-MQTT-only.
  New i18n keys `settings_radio_default_scope_*` in EN/NL/DE.

## Update 2026-09-25 (MQTT config topic, parity audit L3, feat/mqtt-config-topic)

### Community MQTT: node config topic (backend + frontend)
- New opt-in toggle **Publish node config** on Community MQTT integrations
  (`publish_config`, default off, like the DMC firmware's `set mqtt.config 1`).
  When on, RTFM-EV publishes a retained `meshcore/{IATA}/{PUBKEY}/config`
  message right after `status` on connect and on the status cadence: the
  counterpart of the DMC observer firmware `config` topic
  (`MQTTMessageBuilder::buildConfigMessage`) for the sections a
  companion-driven host can fill: identity and firmware, `radio`
  (freq/bw/sf/cr/tx power/multi-acks), `repeat` (host repeater forwarding
  limits, `disable_fwd` while not armed), `region_gate`, `region` (home,
  default outbound scope, wildcard flood, the host repeater's scope tree as
  `{name, flood, parent}`), `host_repeater.state` and the `mqtt` toggles.
  Firmware-only sections (bridge, gps, power, room, timezone, alert, snmp)
  are omitted; broker address, credentials and keys are never included.
  Closes the last open item of parity audit L3. New i18n keys
  `settings_fanout_publish_config`, `settings_fanout_publish_config_desc`
  in EN/NL/DE.

## Update 2026-09-25 (Receive-error graph, parity audit L2, feat/rx-error-graph)

### My Node: receive errors chart (backend + frontend)
- The 60 s radio stats sampler now also persists the radio's cumulative RX
  error counter (`recv_errors` from the companion `STATS_PACKETS` frame,
  firmware v1.12+; NULL on the legacy 26-byte frame) in `airtime_history`
  (migration `_116`, `AirtimeHistoryRepository.insert(..., recv_errors)`).
- `GET /api/statistics/airtime/range` bins gain `rx_errors`: the sum of the
  counter deltas of the sample pairs in each bin, with the same counter-reset
  and disconnect-gap rules as the airtime deltas; `null` when no pair had the
  counter (older firmware, or the OpenHop airtime source, which has no error
  counter).
- My Node shows a **Receive errors** card (bar chart, same time range and zoom
  as the airtime chart, total in the window as the stat) whenever the window
  has at least one bin with the counter. Closes the last open item of parity
  audit L2 (telemetry graph parity). New i18n keys `node_chart_rx_errors_*`
  in EN/NL/DE.

## Update 2026-09-25 (Scored path history, plan 28 item 1.15, feat/scored-path-history)

### Contact info: message routes (scored) (backend + frontend)
- **Contact info > Network** now lists the routes your direct messages to that
  contact were sent on (the firmware's learned direct path, or flood), ranked
  the way meshcore-open ranks its path history: `0.45 x delivery rate
  ((successes + 1) / (attempts + 2)) + 0.25 x trip time (fastest / this, 0.6 when
  unknown) + 0.1 x freshness (1 / (1 + days since the last success)) + 0.2 x
  route weight (+0.5 per success, -0.5 per failure, 0.1-5)`. Each row shows the
  hops, the score, delivered/attempts, the last send-to-ACK time and when it was
  last used. **Display only**: DM routing stays firmware direct path, then flood.
- Every DM attempt (first send and background retries) records the route the
  radio's contact record held at that moment (`app/services/dm_path_outcomes.py`);
  the ACK credits the last attempt with its trip time, and a DM that runs out of
  retries counts one failure per distinct route. Stored per
  `(contact, path, hop count)` in `contact_path_outcomes` (migration `_115`,
  `ContactPathOutcomeRepository`, newest 100 routes per contact, rows follow the
  contact on delete). Scoring is `app/services/path_scoring.py`;
  `GET /api/contacts/analytics` gains `path_scores`.
- Not ported from meshcore-open: choosing retry paths from the ranking, the
  flood-ACK path attribution, and deleting a route after three failures at
  weight 0 (RTFM-EV keeps the row so the history stays visible).
- New i18n keys `contact_path_scores`, `contact_path_scores_hint`,
  `contact_path_score_flood`, `contact_path_score_detail` in EN/NL/DE.

## Update 2026-09-25 (Host repeater Phase 4: score-based delays, advert limiter, lifetime stats, feat/host-repeater-phase4)

### Host repeater (backend + frontend, plan 29 Phase 4)
- **Score-based receive delay** (the repeater's `rxdelay`, off by default). With
  **Score-based receive delay** set in Settings > Host repeater > Timing, a weakly
  received flood is held for `(base ^ (0.85 - score) - 1) x airtime` before it is
  judged (delays under 50 ms are skipped, cap 32 s), so a copy relayed by a
  neighbour with better reception is judged first and the held copy is dropped as
  a duplicate, the way the firmware's delayed inbound queue works. The score is
  the firmware's `packetScoreInt` (SNR above the spreading factor's floor, scaled
  by frame length). New engine functions `packet_score` / `rx_delay_ms`; the
  runtime holds the frame in a task (`HostRepeaterRuntime._hold`) and drops held
  frames at shutdown (`host_repeater.stop()`). Statistics show the hold
  percentiles, how many frames were held, how many a neighbour relayed first and
  how many are still waiting; recent decisions carry `rx_delay_ms` and `score`.
- **Shorter retransmit delay for strong receptions** (OpenHop `use_score_for_tx`,
  off by default): the random delay is scaled by `1 - score`, never below 20 %,
  once it is 50 ms or more.
- **Advert limiter (per node)**, off by default: an OpenHop-style token bucket per
  advertising public key (`advert_bucket_capacity`, `advert_refill_tokens` every
  `advert_refill_interval_seconds`, `advert_min_interval_seconds` between two
  adverts of the same node), checked after every other rule for flood adverts.
  New drop reason `advert_rate`; statistics show allowed / dropped / nodes tracked.
  OpenHop's penalty box and adaptive tiers are not ported.
- **Lifetime totals survive restarts.** Observed / would-forward / would-drop,
  reasons, types, policy matches, forward airtime and the receive-hold counters
  now also accumulate in `host_repeater_stats` (migration `_114`,
  `HostRepeaterStatsRepository`), written from the RX path at most once a minute,
  at shutdown and on reset. `GET /api/radio/host-repeater/stats` gains
  `lifetime` (with `since`, `runs`, `persisted`), `rx_delay` and
  `advert_limiter`; `POST .../stats/reset?lifetime=true` starts the totals over.
  The statistics pane shows a **Lifetime totals** block with its own reset; the
  session counters still reset on restart.
- Settings document: new fields `rx_delay_base`, `use_score_for_tx`,
  `advert_limiter_enabled`, `advert_bucket_capacity`, `advert_refill_tokens`,
  `advert_refill_interval_seconds`, `advert_min_interval_seconds` (all defaults
  keep today's behaviour). New i18n keys `settings_host_repeater_rx_delay_*`,
  `..._use_score_for_tx*`, `..._advert_*`, `..._stats_rx_delay*`,
  `..._stats_advert_limiter`, `..._stats_lifetime_*`, `..._stats_reset_lifetime`,
  `..._reason_advert_rate` in EN/NL/DE.
- Nothing in this change transmits; armed mode is unchanged apart from the delay
  it is handed.

## Update 2026-09-25 (Host repeater armed mode: live forwarding, plan 29 Phase 3, feat/host-repeater-armed)

The host repeater can now forward for real. Shadow mode (PR #207) is unchanged;
**armed mode** adds the sender and everything that keeps it safe. It is off by
default at three levels and always comes up disarmed after a server restart.

### Radio (backend)
- **Sender** `app/services/host_repeater_tx.py`, the only host repeater module
  that may touch the radio (the engine and the shadow runtime keep their
  no-radio import boundary, still enforced by a test). While armed, every
  "would forward" decision becomes a job held on the host until its random
  retransmit delay has passed, then sent with `CMD_SEND_RAW_PACKET` at the
  MeshCore priority (direct 0, TRACE 5, floods = new hop count). Forwards take
  the radio lock non-blocking and retry every 25 ms until their latency
  deadline (`max_forward_latency_ms` after the delay), so our own messaging
  always wins. Queue cap (`max_pending_forwards`, default 20, oldest dropped)
  and in-flight cap (`max_in_flight`, default 2, assumed transmitted after the
  modelled airtime plus 100 ms) keep the firmware's 16-slot packet pool free.
- **Arming preconditions**, all required: `MESHCORE_HOST_REPEATER_ENABLED`
  (env), the admin switch, radio connected with a known identity, firmware
  raw send (companion ver code >= 13), firmware client repeat off, not
  OpenHop, a known EU sub-band whose duty-cycle limit is at least
  `arm_min_sub_band_percent` (default 1 %, so the 0.1 % bands are refused),
  and `confirm: true` from the operator.
- **Automatic disarm** (state and reason broadcast to every browser): radio
  disconnect (opt-in re-arm after reconnect via the existing setting),
  firmware client repeat found on, radio identity change, frequency or
  modulation change, five `TABLE_FULL` errors in a row or more than 20 % send
  errors over the last 50, the radio's measured TX airtime over the last hour
  above the sub-band limit (from the 60 s stats sampler: the firmware counter
  is the truth, not the model), a full queue for more than 60 s, and shutdown.
- **API**: `POST /radio/host-repeater/mode {mode: off|shadow|armed, confirm}`
  (armed answers 409 `{message, blockers}` on a failed precondition, 400
  without `confirm`; off/shadow leave armed mode without touching the saved
  settings), `POST /radio/host-repeater/disarm` (kill switch). `GET` now
  reports `state` `armed`, `armed_since`, `disarm_reason`, `rearm_pending` and
  the real `arm_blockers` list (`not_available_yet` is gone). Saving the
  settings with the admin switch off while armed disarms. Stats gain a `tx`
  block (sent, airtime, errors, table-full, queued, in flight, drops by cause,
  last error). The WS `host_repeater` event carries the same live fields.
- New settings `arm_min_sub_band_percent`, `max_pending_forwards`,
  `max_in_flight`; documents saved before this change load with the defaults.
  No migration.

### Settings (frontend)
- **Settings > Host repeater**: an "Armed (live)" state pill, an arm panel that
  is hidden entirely while the env switch is off, an **Arm live repeating...**
  button (disabled with the blocker list while any precondition fails, or
  while there are unsaved edits) that opens an inline confirmation (frequency
  and sub-band limit, airtime budget, what stops it, firmware repeat must stay
  off, the off-grid restriction of stock firmware) with an "I understand"
  checkbox, and a red **Disarm (kill switch)** banner while armed. The reason
  for the last automatic disarm is shown. The statistics pane adds the live
  forward counters. Three new fields in Timing. A **Repeating** badge in the
  top bar in every browser while armed (`useHostRepeaterArmed`, from the
  initial state plus the WS event). EN/NL/DE.
- `ApiError` keeps the structured FastAPI `detail` so the 409 blocker list can
  be shown.

## Update 2026-09-25 (Database restore + scheduled backups, feat/backup-restore)

### Backup and restore (backend + frontend)
- **Restore a backup from Settings > Database.** Upload a `.db` file
  (**Restore from file...**) or pick one under **Backups on the server** (the
  server-side backup directory). The server validates it (SQLite header,
  `PRAGMA quick_check`, the RemoteTerm tables, schema not newer than the running
  build) and stages it as `meshcore.db.restore-pending`. The live database is not
  touched until the next server start. At that start, before the database opens,
  the current database is saved as `meshcore-pre-restore-<stamp>.db` next to it,
  the old `-wal`/`-shm` are removed, the staged file is swapped in, and the normal
  migrations upgrade it. A staged restore can be cancelled. Settings shows the
  outcome and where the previous database went. If the staged file fails its
  checks at startup, the current database is kept and the file is moved aside as
  `.restore-failed`. New `app/services/db_restore.py`; new routes
  `GET /api/backup/files`, `GET|DELETE /api/backup/restore`,
  `POST /api/backup/restore/upload`, `POST /api/backup/restore/server`,
  `DELETE /api/backup/restore/result`.
- **Scheduled backups.** With the server path enabled, **Back up automatically**
  writes `meshcore-auto-<stamp>.db` every N hours (default 24, 1-720) and keeps the
  newest N (default 7, 1-365). Rotation only deletes `meshcore-auto-*` files.
  Checked every 5 minutes; "last run" comes from the newest automatic file name,
  so restarts do not add extra snapshots. New `app/services/backup_scheduler.py`
  and `app/services/backup_store.py` (directory checks, listing, naming,
  rotation; `POST /api/backup/save` now uses the same directory checks). New
  settings `backup_schedule_enabled`, `backup_schedule_interval_hours`,
  `backup_schedule_keep` (migration `_113`).
- **UI:** new `SettingsBackupRestore` panel inside the Settings > Database backup
  block; the server list refreshes after **Back up to server now**. New i18n keys
  `settings_db_schedule_*` and `settings_db_restore_*` in EN/NL/DE.
- Closes the remaining gaps of plan [22] (restore flow, scheduled backups).
  Network-protocol (SMB/NFS/SFTP) clients are still out of scope; a mounted share
  works as the backup directory.

## Update 2026-09-24 (Channel Registry date fields: text padding, fix/channel-registry-date-field-padding)

### Channel Registry (frontend)
- **Fix: "Last heard" and "Added" date text sat flush against the left border**
  of the edit form's date fields, and could run under the calendar button.
  The fields are `DateTimeField`s, which take their padding from the caller,
  and the registry form passed only the height/font classes it uses for its
  `Input`s (those get padding from the `Input` component itself). The two
  date fields now get the same horizontal padding as the other inputs plus
  room for the calendar button. Reported by a tester; the calendar picker
  itself was already working. No behaviour change.

## Update 2026-09-24 (Host repeater, shadow mode only, plan 29 Phases 1-2 + DMC region gating, feat/host-repeater-shadow-v2)

RTFM-EV itself can now judge every received packet the way a repeater would
(firmware client repeat stays off). This version only has **shadow mode**: it
counts what it would forward and never transmits. Live forwarding (plan 29
Phase 3) is not built.

### Radio (backend)
- **Forwarding engine** (`app/services/host_repeater_engine.py`, pure, no radio
  imports): MeshCore `Mesh.cpp` forwarding rules (flood hash append at the
  packet's own hash size, direct next-hop strip, routed ACK regeneration,
  multipart ACK, TRACE SNR append, zero-hop CONTROL, types never flood-forwarded,
  seen table, packets for us), the repeater firmware gates (`flood.max`,
  `flood.max.unscoped`, `flood.max.advert`, region map, loop detect),
  the DMC `dmc-dev` RF packet filter (hops, rate with soft cutoff, minimum hash
  size, channel blocklist, malformed Public scan, ACL bypass mapped to
  contacts or favourites) and OpenHop policy rules (evaluated first, drop /
  allow / log_only, groups). TX priority follows MeshCore (direct 0, TRACE 5,
  floods the new hop count). Delay factors, 5 s delay cap and the 60 s
  duty-cycle window with 3600 ms per minute follow OpenHop. LoRa airtime uses the
  RadioLib time-on-air formula with MeshCore's 16-symbol preamble.
- **Region map** (firmware `RegionMap` parity): up to 32 regions with a parent,
  a flood deny flag and one home region. Like the repeater firmware, a
  region-scoped flood is only forwarded when its transport code matches a listed
  region that is not denied; unlisted regions are never forwarded. The engine
  matches codes against its own list, not the app's `known_regions`. Settings
  saved before this change (`region_rules`) are converted on load.
- **DMC duty-cycle region gating** (`dc.gate`, DMC `dmc-dev` `MyMesh::loop`,
  `RegionMap::applyDutyGate`): opt-in, threshold 70 and hysteresis 10 by default.
  The reading is the share of the airtime budget in use (1 hour times the
  sub-band duty cycle, refilled at that rate; 360 s at 10 %), as confirmed by the
  DMC developer. Every 10 s one more layer closes (`*` first, then the broadest
  regions; the deepest layer and the home region stay open) or re-opens with up
  to 30 s of jitter. Would-forward airtime and the radio's own TX (from the
  60 s `tx_air_secs` sample) use the same budget. New drop reason `region_gated`;
  gate level, budget use and closed regions in the shadow stats.
- **Shadow runtime** (`app/services/host_repeater.py`): fed from
  `on_rx_log_data` after the packet processor; host-side MAC checks decide
  "for us" / "our own" like the firmware's decrypt. Statistics (in memory):
  decisions by reason and type, host latency and delay percentiles, would-forward
  airtime per minute / hour vs the EU sub-band limit (DMC ETSI table), echo gap
  to the first neighbour relay, hidden-frame estimate and RX airtime model
  calibration from the 60 s radio stats sampler, recent decisions.
- **API** `GET /api/radio/host-repeater`, `PUT /api/radio/host-repeater/settings`
  (versioned; 409 on a stale version), `POST .../validate`, `GET .../stats`,
  `POST .../stats/reset`. New WS event `host_repeater` on every settings change.
- **Migration `_112`**: `host_repeater_config` (one versioned JSON settings row).
- **Server switch (env half)** `MESHCORE_HOST_REPEATER_ENABLED`, default off;
  arming will need it plus the admin switch. Neither transmits in this version.
- OpenHop radios: the host repeater is disabled (OpenHop repeats itself); the
  API refuses to enable shadow mode and the runtime skips OpenHop frames.

### Settings (frontend)
- **Settings > Host repeater** (its own settings section, directly after Radio):
  state, frequency and sub-band limit, switches (shadow, admin, re-arm), timing,
  airtime budget, repeater rules, a region map editor (parent, flood allow/deny,
  home region; an empty list is pre-filled with the radio's flood scopes, the
  default scope plus channel overrides; "Import from a repeater" reuses
  `POST /api/contacts/{key}/repeater/regions` after a confirm, because it
  transmits), region gating controls, DMC filter table and channel blocklist, OpenHop-style policy
  rules (reuses the OpenHop rule editor with the host's field list), and a
  shadow statistics pane (polled every 5 s). Other browsers follow a saved change
  live; with local edits they show a reload notice and a stale save reloads after
  the 409. Shown disabled on OpenHop radios. EN/NL/DE.

## Update 2026-09-24 (Room server alpha notice removed)

### Rooms (frontend)
- **Removed the "experimental, public alpha" warning** shown above the room
  server login form, along with its `room_experimental_notice_*` i18n keys
  (EN/NL/DE). Room server login and behaviour are unchanged.

## Update 2026-09-23 (Region discovery moved to Mesh Discovery, feat/discover-regions-mesh-discovery)

### Tools (frontend)
- **Discover Regions moved from Settings > Radio to Tools > Mesh Discovery**,
  below the sweep buttons and results. It still prefers repeaters from the
  last mesh sweep, now shown on the same page. "Add to Known Regions" now
  merges the discovered regions into `known_regions` and saves them
  immediately (reusing the repeater Regions pane's seed path), since there
  is no unsaved Known Regions field on that page to review first. The Known
  Regions field, Dutch-scope seed and analyzer region sync stay in Settings >
  Radio. No backend change.

## Update 2026-09-23 (Local message delete, plan 28 item 1.7, feat/local-message-delete)

### Messages (backend)
- **`DELETE /api/messages/{id}`**: hard-deletes the message row and its linked
  raw packet in one transaction (mirroring the retention pruner's message
  prune), so historical decryption cannot recreate it, and also deletes any
  stored reaction that resolves to that message. Local only - nothing is
  sent over RF. If the message is an outgoing DM whose background retry loop
  is still in flight (`app/services/message_send.py`), the retry is stopped
  instead of sending again for a message that no longer exists. Broadcasts a
  new `message_deleted` WS event per deleted row. New
  `MessageRepository.delete_with_raw_packets` and deleted-message tracking in
  `app/services/dm_ack_tracker.py`. No migration.

### Chat (frontend)
- **Delete action.** Hovering a message row now shows a Delete action next
  to React/Reply. Unlike React/Reply it is available on every message
  (including reactions and messages with no sender timestamp), and asks for
  confirmation first since deletion is irreversible. Removes the message
  from the active conversation and any cached one; other open tabs update
  over the `message_deleted` WS event, and unread counts are re-fetched so
  they stay correct.
## Update 2026-09-23 (DM failed state + manual retry, plan 28 item 1.1, feat/dm-failed-retry)

### Chat (frontend)
- **Failed DMs.** An outgoing DM that got no ACK after all background retries
  now shows a red "Failed" marker instead of a `?` that never goes away. A
  late ACK (see below) turns it into a normal delivered tick.
- **Retry.** A failed DM gets a Retry row action (next to React/Reply). It
  sends the text again as a new message (new timestamp, new ACK code, the
  usual retries) and the new bubble replaces the failed one, like
  meshcore-open's resend. Retry transmits over RF. If the new send fails (for
  example no radio), the failed bubble stays and an error toast shows.

### Messages (backend)
- **Failed marker.** New nullable `messages.failed_at` (migration `_109`;
  `_108` is reserved by another branch, numbering is reconciled at merge).
  After the last retry attempt the backend waits one more ACK window, then
  sets `failed_at` (only on an outgoing row with no ACK) and broadcasts the
  new WS event `message_failed` (`{message_id, failed_at}`). The `Message`
  payload carries `failed_at`.
- **Late ACK.** For 30 s after a DM is marked failed, every ACK code it was
  sent with still matches (meshcore-open behaviour): the ACK counts, clears
  `failed_at` and broadcasts `message_acked`. An ACK later than that is
  treated as unmatched and the DM stays failed.
- **`POST /api/messages/direct/{message_id}/resend`.** Only for an outgoing
  DM marked failed with no ACK (409 otherwise, 400 for channel or incoming
  messages). Sends a new copy through the normal DM send path, then deletes
  the failed row and broadcasts the new WS event `message_deleted`
  (`{message_id, type, conversation_key}`). The failed row is kept when the
  new send fails. No new in-flight limit: a retry is one ordinary DM send.
- DMs whose first send returns no expected ACK code (no retries are
  scheduled) are not marked failed; they keep showing `?`.
## Update 2026-09-23 (Battery chemistry, feat/battery-chemistry, plan 28 item 1.9)

### Battery display (frontend)
- **Battery chemistry setting.** `frontend/src/utils/batteryDisplay.ts`
  `mvToPercent` now supports four chemistries: LiPo keeps the existing real
  discharge curve (Meshtastic OCV table); LiFePO4, LiPo HV and NMC use
  meshcore-open's linear min-max mV ranges (`utils/battery_utils.dart`,
  github.com/zjs81/meshcore-open, fetched and verified 2026-09-23:
  2600-3650 / 3000-4350 / 3000-4200 mV) since no cited real discharge curve
  was found for them. A global default lives in Settings > Local
  Configuration > "Battery Chemistry" (server-side, `app_settings.
  battery_chemistry`, so it is consistent across browsers rather than a
  per-browser local preference like most settings on that page). Each
  contact can override it in its contact info ("Battery chemistry", null =
  use the global default). All three callers (status bar, My Node, and the
  telemetry map layer) go through `mvToPercent`; the map layer resolves the
  node's own override, the other two (this radio, no per-node concept) use
  the global default.

### Backend
- New `app_settings.battery_chemistry` (`TEXT NOT NULL DEFAULT 'lipo'`) and
  `contacts.battery_chemistry` (nullable `TEXT`, NULL = use the global
  default, same convention as `telemetry_perms`) columns, migration `_108`.
  `POST /contacts/{public_key}/annotations` accepts `battery_chemistry`
  alongside the existing annotation fields (422 on an unrecognized value).
## Update 2026-09-23 (Radio settings no longer reset client repeat, fix/radio-save-keeps-repeat, plan 29 Phase 0)

### Radio (backend)
- **Fix: saving Radio settings silently turned off client repeat.** `set_radio`
  was always called without its optional repeat byte. Stock companion
  firmware (fw ver 9+) treats a missing byte as 0 and always persists it, so
  every Radio settings save turned off the off-grid "client repeat" mode,
  even when another app had enabled it. RTFM-EV never enables client repeat
  itself, but it must not fight another app's setting.
- On connect (fw ver >= 9), RTFM-EV now reads the device's current client
  repeat state and its allowed repeat frequencies (`get_allowed_repeat_freq`,
  cached per connect) alongside the existing device-info query. Every
  `PATCH /radio/config` radio-settings save now passes the current on-device
  repeat value back to `set_radio` explicitly, then re-queries device info to
  confirm what the firmware actually persisted. Firmware below version 9 is
  unaffected (no repeat byte is sent, as before).
- If client repeat is currently on and the requested frequency is not one the
  firmware allows for repeat, the save is rejected with `409` instead of
  either silently turning repeat off or getting a generic firmware error.
- `GET /radio/config` now includes read-only `client_repeat_enabled` (`null`
  when the firmware does not report support) and `client_repeat_allowed_freqs`
  (kHz ranges, `null` if not queried), for this check and for a future
  gated repeat toggle. No UI is added to enable repeat, and no code path
  reachable from the UI sends `repeat=1`.
## Update 2026-09-23 (Repeater LPP telemetry tracking, fix/repeater-lpp-telemetry-tracking)

### Telemetry (backend + frontend)
- **"Track Telemetry on Interval" works for repeaters.** On a repeater's
  contact info page the LPP telemetry section's tracking button failed with
  "Failed to update tracked contact telemetry", because the contact tracking
  endpoint rejected repeaters with a 400. The endpoint now accepts any contact
  type. This LPP list is separate from the repeater status list (Telemetry
  History in the repeater dashboard), so a repeater on both lists is polled
  once for status and once for LPP per cycle, and counts toward both caps and
  the shared daily ceiling.
- **Telemetry tracking errors show the server's reason.** Failed tracking
  toggles now show the server's message (for example "Limit of 8 tracked
  contacts reached") instead of a generic toast. `fetchJson` now uses
  `detail.message` for structured error details instead of "[object Object]".

### Home Assistant (backend)
- **LPP-only repeater readings no longer blank the status sensors.** An LPP
  reading for an HA-tracked repeater (the manual Request button, or LPP
  interval tracking) sent `null` for battery, noise floor, packet counters and
  the other status fields, which set those HA sensors to unknown until the
  next status sample. Status fields missing from a snapshot are now left out
  of the state payload, so HA keeps the last values. HA may log a template
  warning per missing field.
## Update 2026-09-23 (Communities, feat/communities, plan 28 item 1.3)

### Channels (backend)
- **meshcore-open communities.** New `app/communities.py` ports
  meshcore-open's `models/community.dart`: from a community's 32-byte secret
  it derives the public channel key (`HMAC-SHA256(K, "channel:v1:__public__")`,
  first 16 bytes), community hashtag keys (`"channel:v1:" + tag`, tag
  normalized as in meshcore-open) and the community ID. New endpoints under
  `/api/communities`: join from the QR JSON
  (`{"v":1,"type":"meshcore_community","name":...,"k":...}`), add a hashtag
  channel (`"<name> #<tag>"`), export, forget. Channels are created in the
  database only, like any other channel; nothing is transmitted. Plain
  `#hashtag` channels still use `sha256(name)`.
- **Community secret stored.** Migration `_110` adds a `communities` table
  that keeps the secret so hashtag channels can be added later. The secret is
  never logged, is not in the list endpoint, and is only returned by the
  export endpoint. It is included in database backups.

### Channels (frontend)
- **Communities tab** in Channels > Import / Export: join by pasting the
  JSON, scanning the QR code with a camera, or uploading a QR image; add
  community hashtag channels; export the community as JSON or a QR code (copy,
  JSON download, PNG download). The export is only fetched when you ask for
  it. New dependencies: `uqr` (QR rendering, no dependencies) and
  `zxing-wasm` (QR scanning; its WASM is bundled with the app and loaded only
  when you scan, so no CDN is contacted).
## Update 2026-09-23 (Contact groups, plan 28 item 1.16, feat/contact-groups)

### Sidebar (frontend)
- **User-defined contact/channel groups.** Create, rename and delete named
  groups from the sidebar's Customize panel; a group can hold any mix of
  contacts and channels, and an item can belong to several groups. Each group
  renders as its own collapsible sidebar section (unread counts, new-item
  badges, per-section "mark read" - same as the built-in sections) and slots
  into the existing section reorder/hide/collapse system (drag order, hidden
  overlay), so groups can be reordered alongside Tools/Favorites/Channels/
  Contacts and hidden without deleting them. Membership is edited from the
  contact info pane, the channel info pane, or the group's own checkbox list
  in those panes (which also offers "create a new group and add this item"
  inline). A grouped item drops out of its normal Channels/Contacts/Rooms/
  Repeaters section, the same way a favorite does - the group is its
  "leftover" section unless the item is also a favorite. Stored server-side
  in `app_settings.contact_groups` so all browsers agree; section order,
  hidden-entries and collapse state follow their existing storage (server for
  order/hidden, client-local for collapse). Local only - nothing about groups
  is sent over RF. Migration `_111` adds the `contact_groups` column.
- New pure helpers in `frontend/src/utils/sidebarLayout.ts` for group section
  keys and membership edits (`toggleGroupMember`, `createContactGroup`,
  `renameContactGroup`, `deleteContactGroup`, `groupsContainingContact/
  Channel`), covered directly in `frontend/src/test/sidebarLayout.test.ts`.
## Update 2026-09-23 (Mark unread, plan 28 item 1.6, feat/mark-unread)

### Chat (backend)
- **Mark unread from here.** New `POST /api/contacts/{public_key}/mark-unread`
  and `POST /api/channels/{key}/mark-unread` (`{message_id}`) set
  `last_read_at` to just before the given message's `received_at`, so that
  message and every incoming message after it count as unread again. Read
  state stays server-side and shared across browsers, same as mark-read. The
  message must be an incoming message in that conversation (400/404
  otherwise).

### Chat (frontend)
- **"Mark unread from here" message action.** A new envelope icon next to
  React/Reply on hover marks the conversation unread from that message
  onward. The sidebar badge, unread count and first-unread divider
  (`first_unread_ids`) reflect it on the next refresh, and it persists across
  reloads and other browsers, since it is server-side.
- **Fix: the manual unread mark no longer gets wiped while still viewing the
  conversation.** The app auto-marks the open conversation as read on every
  `/unreads` refresh (WS reconnect, mute toggle, etc.), which would otherwise
  immediately undo a "mark unread from here" done on the currently open
  conversation. That auto re-mark is now suppressed for the conversation just
  marked unread until the user actually leaves and returns to it (a real
  navigation), at which point it reads as normal again, same as any other
  unread conversation.
## Update 2026-09-23 (GIF URL forms, feat/gif-url-forms, plan 28 item 1.4)

### Chat and display (frontend)
- **Giphy URL forms for MeshCore Open GIFs.** A whole-message
  `media.giphy.com/media/<id>/giphy.gif` or `giphy.com/gifs/[title-]<id>` link
  (with or without `https://`) now renders as an inline GIF the same way
  `g:<id>` already does, matching the two extra forms meshcore-open's
  `GifHelper.parseGif` accepts besides its own picker's `g:<id>`. Gated by the
  same Settings > Local > "Render MeshCore Open GIFs & Reactions" toggle
  (off by default); with it off, the message renders as a plain link/URL
  preview as before. No picker, no Giphy API key and no send-side conversion
  (deferred; see plan 28 item 1.4).
## Update 2026-09-23 (GPS toggle on stock firmware, plan 28 item 1.10, feat/gps-toggle-stock-fw)

### Radio settings (backend + frontend)
- **`GET`/`PATCH /radio/gps`.** The GPS on/off toggle no longer requires
  meshcomod DMC/DMC-EV firmware: the `gps` custom var (read/written via the
  generic `CMD_GET_CUSTOM_VARS` / `CMD_SET_CUSTOM_VAR` commands) is part of
  the stock MeshCore companion firmware protocol too, gated at build time by
  `ENV_INCLUDE_GPS` and at runtime by physical GPS detection. Settings > Radio
  now shows a GPS section (enable + interval) for any connected radio that
  reports the var, whether or not it is meshcomod. Meshcomod radios keep
  their existing combined CAD/GPS control in the Meshcomod section unchanged;
  the new section stays hidden for them to avoid showing GPS twice.
- `app/services/meshcomod.py` GPS read/apply logic split into
  `read_gps_settings` / `apply_gps_update`, reused by both
  `GET`/`PATCH /radio/meshcomod` (unchanged behaviour) and the new
  `GET`/`PATCH /radio/gps` endpoints. No migration.
## Update 2026-09-23 (GPX export, feat/map-gpx-export, plan 28 item 1.8)

### Map (frontend)
- **GPX export.** A new Export FAB on the map (download icon) exports the
  nodes the map currently shows under its active filters (role, heard/never-
  heard, time window, hide-wrong-location, blocked) as a GPX 1.1 waypoint
  file, `rtfm-ev-nodes-<date>.gpx`. Each waypoint has the node's name, its
  effective position (advertised, or its manual override when the advertised
  one is missing or invalid, in which case the description notes "manual
  location"), and a description with its type and public key, following
  meshcore-open's `utils/gpx_export.dart`. No tracks, only waypoints; nodes
  with no usable location are skipped.

### Contacts (backend)
- **`POST /contacts/bulk-contact-uris`**: builds `meshcore://` contact links
  for several contacts at once from the most recently retained advert
  transmission per key (`advert_events` joined to `raw_packets`), instead of
  the existing per-contact `GET /contacts/{key}/contact-uri` which asks the
  radio (`CMD_EXPORT_CONTACT`) for each one. Read-only and never touches the
  radio; a key with no stored advert (never heard, or pruned by retention) is
  left out of the response rather than erroring. Used by the GPX export so a
  page of nodes does not cost one radio round trip per node.
## Update 2026-09-23 (Guessed locations map layer, feat/map-guessed-locations, plan 28 item 1.12)

### Map (frontend)
- **Guessed-locations layer.** A new "Guessed locations" section in the map
  Overlays FAB (off by default, remembered per browser, shown from zoom 12+)
  estimates a position for a node with no advertised or manual location: it
  takes the node's own known advert paths, matches the hop nearest the origin
  against located repeaters by 2- or 3-byte public-key prefix (1-byte hops are
  skipped; they collide across too many nodes), drops anchor repeaters more
  than 2x an estimated 15 km LoRa hop range apart from every other anchor, and
  places the guess 330 m off a single anchor or 80-120 m off a weighted centre
  of several, at an angle seeded from the node's public key so it stays put
  across renders. Only nodes heard in the last 24h are guessed. Drawn as a
  hollow "~" marker (never a filled circle, so it cannot be mistaken for a
  real position); clicking it explains the position is a guess and names the
  anchor repeater(s) and confidence. Guessed positions are never persisted,
  never included in an export, and never sent anywhere. Ported in spirit from
  meshcore-open's map screen (`lib/screens/map_screen.dart`, MIT); the
  weighted-centre average is computed as a proper weighted mean (divided by
  the sum of applied weights), fixing a bug in meshcore-open's own version
  (divided by the anchor count instead), which otherwise pulls the estimate
  toward (0, 0) as more anchors are combined. See `frontend/src/map/guessedLocations.ts`.
## Update 2026-09-23 (Trace on a map, plan 28 item 1.14, feat/trace-on-map)

### Map (frontend)
- **Trace results on a map.** The Trace page's results panel now shows a small
  map above the hop list: each hop is placed at its known location (advertised
  or manual override, same as the rest of the map), the route line follows
  the basemap tone like the message-path map (PR #183), and hovering a hop
  marker shows its name and SNR. A hop with no known location is skipped on
  the map (the list still shows it); the line segment bridging the gap to the
  next located hop is drawn dashed instead of implying a direct hop. New
  `TraceRouteMap.tsx` component and `utils/traceMapUtils.ts` (pure location
  resolution and segment building, unit tested). Shared marker/colour helpers
  moved from `PathRouteMap.tsx` into `map/routeMapVisuals.ts` so both map
  embeds draw hops the same way; no behaviour change for message-path maps.
  No backend change: `/radio/trace` already returns per-hop SNR.
## Update 2026-09-23 (New-node notifications, feat/new-node-notifications, plan 28 item 1.5)

### Notifications (backend + frontend)
- **New-node browser notifications.** An optional browser notification for the
  first time this app ever hears a public key: `app/services/new_node_notify.py`
  detects it on the advert packet path (`packet_processor._process_advertisement`)
  and the radio's own NEW_CONTACT auto-add (`event_handlers.on_new_contact`),
  broadcasting a WS `new_node` event. On a busy mesh, nodes heard within a
  3-second quiet window (capped at 15 seconds total) are batched into one
  summary notification instead of one per node. Notifications are suppressed
  for an hour after startup when the contacts table was empty (fresh install
  or restored DB), so the initial catch-up burst does not fire a wall of
  notifications for nodes that are only new to this install, not to the mesh.
- **Settings > Local Configuration > "New node notifications"** (off by
  default): a master enable checkbox plus per-node-type checkboxes (Client,
  Repeater, Room, Sensor - the same type names shown elsewhere in the app),
  gated on the browser's own `Notification` permission. Local-only preference
  (`localStorage`, same model as the existing per-conversation browser
  notification toggle); no server setting or Web Push involved. Clicking a
  single-node notification opens that contact; clicking a batch summary opens
  the default view where the sidebar/contacts are visible.
## Update 2026-09-23 (Structured repeater settings editor, plan 28 item 1.2, feat/repeater-settings-editor)

### Repeater dashboard (frontend)
- **Settings Editor pane.** A new full-width pane on the repeater dashboard
  lists an allow-listed set of repeater settings (name, lat/lon, owner info,
  guest password, radio f/bw/sf/cr, TX power, duty cycle, RX boosted gain,
  interference threshold, AGC reset interval, repeat, allow read-only, max
  flood hops, multi ACKs, loop detection, path hash mode, flood/direct TX
  delay, local and flood advert intervals) with an Edit button per row.
  Current values come from the panes that already read them, or from "Read
  current values" (`get` only). Every change is confirmed on its own: the
  dialog shows the setting, the current value, the new value and the exact
  CLI command before anything is sent. After sending, the result shows the
  read-back and flags a mismatch, a firmware rejection, or a missing
  read-back. Radio f/bw/sf/cr is one `set radio f,bw,sf,cr` command behind a
  strong confirm: its Edit button stays locked until the current radio values
  have been read (so the form never starts from guessed defaults), the user
  must type the repeater name, and the dialog warns
  that a wrong value strands the repeater off-air and that the firmware only
  applies it after a reboot (the editor never reboots). `prv.key` and the
  admin password are not editable. The raw CLI console is unchanged.

### Repeaters (backend)
- `POST /api/contacts/{key}/repeater/settings/set` sends ONE allow-listed
  `set <verb> <value>` and then `get <verb>`, returning the read-back and a
  status (`ok`, `mismatch`, `rejected`, `unverified`). Setting names and
  values are validated server-side (`app/services/repeater_settings.py`,
  ranges from the stock `CommonCLI.cpp`) before the radio is touched;
  anything else is a 400 and nothing is sent.
  `POST /api/contacts/{key}/repeater/settings/read` reads allow-listed
  settings with `get` only. No migration.
## Update 2026-09-23 (Backend map tile cache, plan 28 item 1.13, feat/backend-tile-cache)

### Map (backend + frontend)
- **Backend tile cache.** Settings > Map > Map tile cache (off by default).
  When on, the browser sends map requests for allow-listed sources to
  `/api/tiles/proxy/{source}/{path}`; the server fetches them from the fixed
  upstream, stores the tiles that were viewed on disk under
  `<data dir>/tile_cache/` and serves them to every browser. Cached areas keep
  working when the internet is down (a stale tile is served when the upstream
  cannot be reached); uncached tiles fail as before. Freshness follows the
  upstream `Cache-Control` / `Expires` headers with conditional revalidation,
  size is capped (default 1024 MB, least recently used evicted first) and
  entries expire after a max age (default 365 days). The settings show per
  source stats and a "Clear cache" button.
- **Per-source policy.** OpenFreeMap (vector styles, tiles, sprites, glyphs),
  OpenStreetMap and OpenTopoMap are proxied and cached for viewed tiles only,
  with a contactable User-Agent. Esri stays direct and is never fetched by the
  server (its terms forbid storing basemap data). Area pre-download exists in
  the backend but is off for every current source, because each of their
  terms forbids bulk or automated downloading; the UI says so instead of
  showing the download form.
- **Safety.** The server only ever contacts the fixed upstream host of an
  allow-listed source, and the client-supplied path must match that source's
  path patterns (tile coordinates are range-checked). Fetches are pinned to a
  validated public IP, the same approach as the chat link-preview fetch. No
  migration: settings live in `<data dir>/tile_cache/config.json`.

## Update 2026-09-23 (Shared-locations map layer + MGRS, feat/shared-locations-map-layer)

### Map (frontend)
- **Shared-locations layer.** A new "Shared locations" section in the map
  Overlays FAB (off by default, remembered per browser) shows location shares
  from chat as amber pins (teal for meshcore-open `poi` markers), for the
  map's time window (presets or the custom From/To range). By default only
  the newest share per sender is shown; "Every share" shows all of them. DMs
  and channels both count, and so do your own shares. Clicking a pin opens a
  popup with the label, who shared it, the channel or DM, the receive time,
  the coordinates, the format, the distance from your node, the hop count, a
  Details link for known contacts, "Open in chat" (jumps to the message) and
  an OpenStreetMap link. An MGRS share also shows the text as sent and its
  grid square (outlined on the map from 10 m up).

### Chat and display (frontend)
- **MGRS references in chat.** With coordinate parsing on, an upper-case MGRS
  reference such as `31U FT 45332 73249` (or `31UFT45337324`; 2-5 digits per
  half) becomes a location card like a `lat, lon` pair, showing the original
  reference above the converted position. Conversion uses the `mgrs` npm
  package (proj4js, MIT). Lower case is not matched, since it also matches
  short hex strings.
- **Coordinate format setting.** Settings > Local > Coordinate format:
  Decimal (default, unchanged), degrees/minutes/seconds, or MGRS. It applies
  to the map node/external/focus popups, the shared-location popup, the
  contact info location and telemetry GPS rows, chat location cards and the
  Share location picker. Stored per browser. Shares you send still use
  decimal degrees. The i18n key `contact_gps_coords` is replaced by
  `contact_gps_position`.

### Messages (backend)
- **`GET /api/messages/locations`** (`since`, `until`, `latest_per_sender`,
  default true): location shares in stored DM and channel messages received in
  `(since, until]`, newest first, with the conversation name, sender, format,
  label/flags, MGRS precision and paths. Recognizes meshcore-open
  `m:<lat>,<lon>|<label>|<flags>` markers, upper-case MGRS references, and
  `lat, lon` pairs with at least 4 decimals on both numbers (so "1.5, 2.5"
  is not a location). It does not depend on `chat_parse_coordinates`. Blocked
  keys and names are skipped. At most the newest 20,000 messages in the
  window are scanned (`truncated` says so). For the local map only; nothing
  is forwarded to fanout or MQTT. No migration.
- New `app/location_payloads.py` (share parsing) and `app/mgrs.py` (MGRS to
  lat/lon, a port of the `mgrs` npm package's inverse, tested against vectors
  generated with that package).

## Update 2026-09-23 (Map link age + per-link traffic history, feat/map-link-age-history)

### Map (backend)
- **Per-packet link edge log.** Every received packet copy (duplicates
  included) is resolved into undirected node-pair edges and stored in the new
  `link_edge_events` table (migration `_107`). Only flood paths count, because
  MeshCore forwarders append their hash to a flood path; direct paths are the
  route still ahead and TRACE stores SNR bytes in the path. Only contacts can
  be link endpoints: analyzer-only nodes never are (an analyzer node counts once
  it is a contact, for example after an applied partial resolution), and
  prefix-only placeholder contacts are skipped. Hops are resolved outward from
  our own node, and inward from the origin for adverts from a contact. A hop is
  accepted only when a confirmed soft resolution matches, when exactly one
  contact (with or without a location) has the prefix, or when the nearest
  located contact is at least 2x closer than the next. SNR/RSSI is stored on the last
  hop into our node. See `app/services/traffic_links.py`.
- **One-time backfill** of the edge log from packets stored before the upgrade
  (first-copy path only; later copies were never stored), running in the
  background after startup and resuming across restarts.
- **New retention setting** `link_edge_retention_days` (default 365, `0` = keep
  forever) in Settings > Database > Data retention.
- **New endpoints:** `GET /api/packets/traffic-links?since&until&heard_only&max_km`
  (links aggregated over a window) and `GET /api/links/{a}/{b}/summary`,
  `/timeseries?bucket=hour|day`, `/packets?limit&before` (per-link history).
  `GET /api/packets/advert-links` gains `since`/`until`.

### Map (frontend)
- **Link age selection.** The advert and traffic link modes follow the map's
  node time filter by default; under Overlays > Links you can switch that off
  and pick an own preset or From/To range (remembered per browser).
- **"All traffic" link mode** (third mode next to Liveness and Advert paths),
  drawn in green from the edge log.
- **Clickable links.** Clicking an advert or traffic link opens a popup with the
  endpoints, distance, packets in the window and last seen, plus "Details",
  which opens a full page (`#link/<a>/<b>`) with summary cards, a traffic trend
  stacked by packet type (hour/day buckets, zoom/pan), a signal trend for links
  to your own node, and the recent packets (click one to inspect it). Strings in
  EN/NL/DE.

## Update 2026-09-23 (SMAZ message decode, feat/smaz-decode)

### Messages (backend)
- **SMAZ-compressed messages are decoded on receive.** Another MeshCore
  client (meshcore-open) can send DM and channel text as `s:<base64>` SMAZ.
  These bodies are now decoded before storage (new `app/smaz.py`, a port of
  meshcore-open `lib/helpers/smaz.dart`, MIT), for DMs (packet and
  `CONTACT_MSG_RECV` fallback paths) and channel messages (packet, historical
  decrypt and `CHANNEL_MSG_RECV` fallback paths), so mentions, unread mention
  flags and reaction hashes work on the readable text. Base64 and base64url
  (with or without padding) are accepted. To avoid rewriting ordinary text
  such as `s:test`, a body is only decoded when it is exactly what the
  meshcore-open encoder would send (canonical stream, valid UTF-8, shorter
  than the decoded text); otherwise the original text is stored unchanged.
  Outgoing echoes are not decoded. The backend does not send SMAZ.

## Update 2026-09-23 (meshcore:// contact links, feat/meshcore-contact-uri)

### Contacts (backend)
- **Export and import `meshcore://` contact links.** The link format is
  `meshcore://` plus the lowercase hex of a raw advert packet, the same as
  another MeshCore client (meshcore-open) and the companion firmware's
  CMD_EXPORT_CONTACT use. New endpoints: `GET /api/radio/contact-uri` (this
  node), `GET /api/contacts/{key}/contact-uri` (a contact; needs an advert
  stored on the radio) and `POST /api/contacts/import-uri`. Imported links are
  checked (hex, ADVERT packet, Ed25519 signature) before the radio sees them.
  Export and import are local radio commands; nothing is transmitted.
  `share_contact` (which transmits) is not used.

### Contacts (frontend)
- **Contact link in contact info and Settings > Radio.** "Show contact link"
  reads the link from the radio and shows it with a copy button. The
  new-conversation dialog has a "Contact link" tab to import a pasted
  `meshcore://` link. No QR code (the frontend has no QR dependency). Strings
  in EN/NL/DE.

## Update 2026-09-23 (Path route map line contrast, fix/path-route-map-line-contrast)

### Map (frontend)
- **Path route line follows the basemap, not the app theme.** The single-route
  line in the Path Route Map was near-white whenever the app theme was dark,
  so it was hard to see on light or coloured basemaps (Liberty, Positron,
  OSM, topo). It now uses the selected basemap's tone: dark line on light
  basemaps, the existing light line on dark basemaps (Nova, OFM Dark, Fiord,
  dark gray, satellite). It updates live when the basemap is switched from
  the Layers FAB. `MapSurface` / `MiniMap` gain an `onBasemapTone` callback.
  Multi-route overlays keep their per-route colours.

## Update 2026-09-23 (Per-contact telemetry permissions, feat/per-contact-telemetry-perms)

### Contacts (backend)
- **Contact flags are no longer wiped by adverts.** Every advert, DM
  placeholder, discovery and manual-create upsert wrote `flags = 0`, because
  `ContactUpsert.flags` defaulted to 0 and the upsert SQL did
  `flags = excluded.flags`. `ContactUpsert.flags` is now optional and `None`
  keeps the stored value. A radio contact snapshot still writes the radio's
  flags.
- **Per-contact telemetry permissions.** New
  `POST /api/contacts/{key}/telemetry-permissions` (`{base, location,
  environment}`) stores the choice in the new nullable
  `contacts.telemetry_perms` column (migration `_106`). The bits follow the
  companion firmware: `contact.flags` bit 0 is the radio favourite bit and the
  `TELEM_PERM_*` bits sit at `flags >> 1`. The app value wins: it is pushed with
  `change_contact_flags` when the contact is loaded on the radio (the contact
  is never added just for this), `Contact.to_radio_dict()` applies it whenever
  the contact is loaded later, and each radio contact snapshot re-pushes it if
  the radio's bits differ (for example after the radio auto-adds the contact
  with default flags).

### Contacts (frontend)
- **Telemetry sharing toggles in contact info** (Battery / Location /
  Environment, under Radio residency). These only take effect for categories
  set to Per-Contact in Settings > Radio, which the hint says. Strings in
  EN/NL/DE.
## Update 2026-09-23 (Shared node_modules in worktrees, fix/vite-shared-node-modules)

### Tooling / CI
- **A worktree whose `frontend/node_modules` is a junction or symlink to a
  shared checkout now works with Vite and Vitest.** Vite resolved the link to
  its real path, outside the worktree, and denied the maplibre
  `maplibre-gl-worker.mjs?worker&url` import (`Denied ID`), so 17 test files
  failed to load and the dev server errored. `vite.config.ts` and
  `vitest.config.ts` now add the real `node_modules` path to `server.fs.allow`
  (next to the workspace root, which stays allowed). No effect on a normal
  in-place install or the production build.

## Update 2026-09-23 (Browser tab and PWA follow branding, feat/tab-branding-rtfm-ev)

### Chat / UI
- **The browser tab title and favicon now follow the custom branding.** A set
  brand name becomes the tab title (unread form `(3) My Mesh`); a set brand
  icon replaces the favicon, with the green/red unread badge drawn over it.
  Hiding the navbar name does not change the tab title.
- **The default name is now "RTFM-EV"** instead of "RemoteTerm for MeshCore" /
  "RemoteTerm" / "MCTerm", in the tab title, the navbar wordmark, the
  branding name placeholder and the iOS home-screen title.

### Backend
- **The served `index.html` and `site.webmanifest` use the brand name.**
  `app/frontend_static.py` rewrites `<title>` and `apple-mobile-web-app-title`
  in `index.html` when a brand name is set (so the tab shows it before the app
  loads and "Add to Home Screen" picks it up), and uses it for the manifest
  `name`/`short_name` and screenshot labels. Without a brand name, or when
  settings cannot be read, both fall back to `DEFAULT_APP_NAME` ("RTFM-EV").
  Manifest icons are unchanged (the built-in PNGs).

## Update 2026-09-23 (Map links: heard-only, max distance, fullscreen)

### Map links (backend)
- **Advert-path links no longer resolve through never-heard nodes.**
  `GET /api/packets/advert-links` gains `heard_only` (resolve hops only against
  contacts with `last_seen` set, skipping never-heard contacts and analyzer-only
  `external_map_nodes`) and `max_km` (a hop candidate farther than this from the
  previous hop is not a match, so the chain breaks; direct and tail edges to self
  longer than this are dropped). Both default off, so the API is unchanged for
  other callers. Fixes links drawn from the Netherlands to the UK.

### Map (frontend)
- The map link layer requests `heard_only=true` plus the user's max distance.
  The wrong-location filter keeps its own unfiltered fetch, so its detection is
  unchanged.
- Liveness links resolve hops only against heard contacts (the packet overlay
  keeps the full contact set) and drop links longer than the max distance.
- New **Max link distance (km)** field in Overlays > Links (per browser, empty =
  no limit), usually the RF range of your frequency and preset.
- New **Fullscreen** FAB that toggles browser fullscreen for the whole map
  surface; hidden where the Fullscreen API is unavailable (iPhone Safari). The
  compact bottom sheet portals into the fullscreen element so panels stay
  visible.
- **Fix: map links now draw on page load.** With links remembered on, the edge
  fetch could resolve before the map finished loading, and nothing re-painted
  the link layer once it was created, so no links showed until a link option
  was changed. A basemap swap (including the initial vector-basemap upgrade)
  also re-added the advert-links layer empty. `MapView` now paints the current
  links as soon as the layers exist and again after every basemap re-apply.

## Update 2026-09-23 (Protocol and messaging fixes, fix/protocol-messaging-bugs)

### Security
- **Remote CLI secrets no longer reach the logs.** `password <pw>`,
  `set guest.password <pw>` and `set prv.key <hex>` are masked in the command
  log lines. Replies to secret-bearing commands are logged as `***`; the
  firmware echoes the new admin password back in its reply. The meshcore
  library's own `send_cmd` debug line is filtered too. The log ring buffer is
  served by `/api/debug`, which users paste into bug reports.
  (`app/log_redaction.py`)

### Repeaters and rooms
- **CLI replies are matched to the command that caused them.** Each command is
  sent with a rotating `XX|` tag. Repeater/room firmware and OpenHop reflect it
  back, so a late reply to an earlier command is dropped and no longer shown as
  the answer to the current one. Untagged replies from older firmware are still
  accepted.
- **Room status no longer shows a meaningless RX airtime.** Room firmware
  reports two counters in that slot: posts, and post pushes to members. The
  Telemetry pane now shows those for room servers. Tracked room telemetry
  stores them the same way.

### Messaging
- **Same text to two contacts in the same second no longer shares a delivery
  code.** The firmware DM ACK code does not include the recipient, so the
  second DM overwrote the first's pending ACK. The first DM then never showed as
  delivered. DM timestamps are now unique per text across all recipients.
- **Reactions no longer count as @mentions.** A channel reaction names its
  target (`@[Name]👍` plus a hash line). The mention badge, sound, ticker and
  server unread-mention flag now skip reactions in both dialects.
- **React and reply from the chat.** Hovering a message shows React (quick
  emoji set) and Reply. Both use the plaintext format other MeshCore clients
  already send, so they read correctly there:
  - a reaction is `@[Sender]emoji` plus a hash line on channels, `emoji` plus
    the hash in DMs; it goes out through the normal send path (new
    `POST /messages/{id}/react`);
  - Reply fills the composer with `@[Name]`, a `>` line quoting the first 10
    characters, and a new line for your text.
- **Received reactions link to the message they are for.** The 8-character
  hash is resolved to the target message: SHA-256 of the target's body and
  sender timestamp, checked against real channel traffic (new
  `GET /messages/{id}/reaction-target`). The reaction shows a quoted snippet
  that jumps to that message. If it never reached this radio, the reaction
  says so and links to the channel on the first configured analyzer with a
  channel link. Builds on the reaction display from #38. This works for
  meshcore-open reactions too: the current `r:<hash>:<index>` form (Dart
  `String.hashCode`, 16-bit, so the newest match wins) and the older
  `r:<millis>_<nameHash>_<textHash>:<emoji>` form, which used to show as raw
  text and is now recognised as a reaction.
- **Web Push respects the block lists.** Blocked contacts and blocked channel
  sender names no longer trigger push notifications.
- **Composer warns earlier on long channel messages.** Above 139 bytes of
  `name: text`, the message needs another encryption block. The radio then
  stops forwarding repeats of it to the app after about 4 path bytes (region
  scoped) or 8 (unscoped). The red zone now starts there with "repeats of this
  message may not show up here".

### Radio
- **Contacts evicted by the radio are reloaded.** With overwrite-oldest on
  (`MESHCORE_LOAD_WITH_AUTOEVICT` or set by another client), the radio's
  "contact deleted" push now removes the contact from the library cache, so the
  next sync or send loads it again instead of assuming it is still there.

### Database
- **Startup warns when the database is newer than the app.** After a
  downgrade, or a restore of a backup from a newer build, the migration runner
  now logs a warning instead of silently continuing.

## Update 2026-09-23 (Configurable data retention, feat/data-retention-policy)

### Retention (backend)
- **Every stored history class now has its own retention setting.** Migration
  `_105` adds `retention_prune_interval_hours` (24), `telemetry_retention_days`
  (30), `telemetry_max_rows_per_node` (1000), `link_signal_retention_days` (30),
  `advert_paths_per_contact` (10), `noise_floor_retention_days`,
  `battery_retention_days`, `airtime_retention_days` and
  `message_retention_days` (all 0 = keep forever). The existing
  `raw_packet_retention_days` and `advert_retention_days` now both accept 0-3650
  (advert `0` now means keep forever instead of "treated as 30"). The defaults
  are the caps that were hard-coded before, so an upgrade deletes nothing new.
- **One prune service replaces the scattered prune points.** New
  `app/services/retention_pruner.py` (SQL in `app/repository/retention.py`)
  replaces `advert_pruner.py` and `raw_packet_pruner.py`, the prune-on-insert in
  the two telemetry repositories and the hourly `link_signal` prunes in
  `packet_processor.py` / `radio_sync.py`. It ticks every minute, runs when the
  configured interval has elapsed, isolates failures per class, and calls
  `PRAGMA incremental_vacuum` after a run that deleted rows. Limits are now
  enforced per run instead of per insert.
- **Message retention deletes the message's raw packet too**, in the same
  transaction, so historical decryption cannot bring a pruned message back.
- **Noise floor, battery and airtime history can now be pruned.** Before this
  nothing ever deleted them.
- New `GET /api/retention/stats` (row count and oldest entry per class, last /
  next run, preview of messages a given retention would delete) and
  `POST /api/retention/prune` (run now).

### Settings > Database (frontend)
- **"Mesh health history" is replaced by a "Data retention" section**
  (`SettingsRetentionSection.tsx`): one row per data class with row count, oldest
  entry and its limit input(s), the prune interval, a "Prune now" button, and
  "Keep everything (analyzer)" / "Restore defaults" buttons (both confirm first).
  Enabling or lowering message retention asks for confirmation and shows how
  many messages the next run deletes. New `settings_retention_*` i18n keys in
  EN/NL/DE; the five old mesh-history retention keys are removed.

### Documentation
- README: the per-class retention roadmap item moved to "Shipped".
  README_ADVANCED: new "Data retention" section. `app/AGENTS.md` and root
  `AGENTS.md`: retention settings, service, and endpoints.

## Update 2026-09-23 (Map: Chrome blackout, neon nodes, 3D buildings)

### Map
- **Chrome: the map no longer goes black for a few seconds with packet
  visualization on.** `MapSurface` ran its WebGL availability probe on every
  render (`useRef(isWebglAvailable())`), and each probe created a new WebGL
  context. The live packet overlay re-renders several times a second, so Chrome
  hit its per-page WebGL context limit. It then force-lost the oldest context,
  which was the map's, roughly every 6 seconds. The probe now runs once per
  mount and releases its context straight away (`WEBGL_lose_context`).
- **Neon nodes and packet visualization now work together.** deck.gl's
  `MapLibreOverlay` allows one interleaved overlay per map. The packet overlay
  and the neon nodes each created their own, so whichever attached second threw
  and was silently dropped. Neon only showed up by chance while the map kept
  losing its WebGL context, and stopped showing once that was fixed. Both now
  draw through one shared overlay per map (`map/layers/sharedDeckOverlay.ts`),
  neon under the packets. The shared overlay also re-adds its MapLibre layer
  group once the style has loaded: deck skips that step while a basemap style
  is still loading and never retries. After a WebGL context restore, every
  slot's layers are rebuilt fresh, so neon nodes come back too.
- **Nodes inside a 3D building's footprint are no longer hidden by it.** With
  3D buildings on, the building extrusions were inserted above the node
  layers. The anchor list assumed `rt-external` was the lowest overlay, but it
  is re-added last on every basemap switch. The extrusion now goes below
  whichever node overlay is lowest in the actual layer order. Neon nodes were
  hidden for a second reason: deck.gl 9 ignores the legacy
  `depthTest`/`depthMask` layer parameters, so they were depth-tested against
  the buildings. They now use `depthCompare: 'always'` (same for packet pulses
  and glow).
- **Neon nodes and packet arcs land on the roof.** A node inside a building
  footprint is lifted to that building's roof height (plus 1 m), and packet
  arcs, pulses and glows that start or end there follow it, so arcs land on
  the node instead of disappearing into the building. Heights come from the
  rendered building layer (`map/engine/buildingHeights.ts`), so they apply once
  the buildings for that area are drawn (zoom 12 and up). The flat node
  circles cannot be raised in MapLibre; they stay at ground level but draw
  above the buildings.

## Update 2026-09-23 (Chat: full emoji library)

### Chat (frontend)
- **The composer's emoji picker now has the full emoji library.** All Emojibase
  categories (Smileys & emotion through Flags), replacing the fixed set of 40.
  Built on `frimousse` (a small React picker with no built-in styling) and
  `emojibase-data`, styled with the app's theme tokens.
  - Search, with category names and search terms in the app language (EN/NL/DE).
  - Skin tone selector, remembered per browser.
  - A "Recent" row with the last 16 emojis used, per browser. It is hidden while
    searching.
  - A footer with the hovered emoji's name and UTF-8 byte cost, since LoRa
    messages are byte-limited (e.g. 👍 = 4 bytes, 👍🏽 = 8, a flag = 8).
- **No wasted bytes on emoji.** Emojibase spells ~500 emojis with a trailing
  U+FE0F variation selector (3 bytes). For the 152 whose base character already
  renders as emoji by default (👍 👎 ✋ ⛳ …) it is redundant and is now dropped,
  so 👍 costs 4 bytes instead of 7. It is kept where it matters: text-default
  characters such as ❤️ and keycap/ZWJ sequences.
- **No CDN requests.** frimousse loads its data from jsDelivr by default. A small
  Vite plugin now serves the en/nl/de data files from the installed package in
  dev and copies them into `dist/emojibase-data/` at build time. Only the active
  language is fetched (~100 KB gzipped), the first time the picker opens.
- **Country flags on Windows.** frimousse's own flag-support check uses a font
  stack without the app's "Twemoji Country Flags" polyfill, so on Windows
  Chromium it dropped all 259 country flags. When the polyfill is active the
  flags are now added back, and the picker's emoji font includes the polyfill
  font so they render as flags.
- **The picker can never send a message.** Emoji buttons are explicitly
  `type="button"`, and the composer ignores form submits while focus is inside
  the picker (Enter in the search box with no results or while loading would
  otherwise trigger implicit form submission). Regression tests cover clicking
  an emoji, Enter with and without a search match, and Enter while loading.

## Update 2026-09-23 (Repeater and room avatars no longer depend on emoji fonts)

### Contact avatars (frontend)
- **Repeater and room-server avatars are now SVG icons, not emoji (fixes
  #63).** Repeaters used 🛜 (Unicode 15, 2022) and rooms 🛖 (Unicode 13). On a
  system whose emoji font predates Unicode 15, every repeater avatar showed a
  missing-glyph box with the hex code `01F6DC` in it. The avatars now draw
  lucide's `RadioTower` (repeaters) and `House` (rooms) icons, on the same grey
  and brown backgrounds as before, so they look the same on every OS.
  `getContactAvatar` returns a new `icon` field (`'repeater'` / `'room'`) that
  `ContactAvatar` renders. Other contacts keep their initials or emoji, since
  those come from the contact's own name. No backend change, no migration.

## Update 2026-09-23 (Docs refresh, docs/refresh-2026-09-22)

### Documentation
- **README: restored the "OpenHop node management" section.** It was added in
  #122 and dropped by accident in #123 (whose branch predated #122). Restored
  as written, plus a note that the My Node airtime chart reads TX/RX airtime
  from OpenHop's REST API when it is configured (#127).
- **README roadmap no longer lists the packet-history browser as planned.** It
  shipped in #143. The closing line no longer calls the history-browsing UIs
  unbuilt, and the retention item notes that only raw packets have a
  configurable retention setting so far.
- **README Packet History description corrected.** It still claimed live-append
  and a pause button, both of which #156 removed. It now describes the Refresh
  button and says only the Raw Packet Feed can be paused.
- **README feature lists:** added the Date & Time Format setting (#164), the
  Mesh Health view (Adverts, Requests, and Prefix Collisions tabs; #145, #148,
  #157, #158, #162), and the My Node directly-heard radar (#159).
- **`app/AGENTS.md`:** documented the undocumented `/packets/*` routes
  (`recent`, `history`, `timeseries`, `historical-stats`, `mesh-health`,
  `prefix-collisions`, `snr-rssi-scatter`, `hourly-heatmap`,
  `reachability-rings`, `relay-pairs`, `advert-links`). Brought the
  `app_settings` field list up to date with the `AppSettings` model. Noted
  which files a new settings field has to touch.
- **Root `AGENTS.md`:**
  - The doc map now lists `docs/parity-audit.md` and `docs/agents/`.
  - `MapView` is described as MapLibre, no longer Leaflet.
  - The API table gained Packet History, prefix-collisions and
    partial-resolution rows, plus a note that the table is a subset.
  - Added the missing `MESHCORE_UPDATE_CHECK_ENABLED` env var.
  - The settings note now points to the full field list.
- **`README_ADVANCED.md`:**
  - Corrected the Customisation settings path (it sits under Local
    Configuration).
  - Added a note on raw-packet retention next to the backup docs.
- **`README_HA.md`:**
  - Updated the setup path (Settings > MQTT & Automation).
  - Completed the local-radio sensor list: battery, uptime, RSSI/SNR, airtime,
    packet counts.
  - Added the repeater RX Errors sensor and LPP sensors for repeaters.
  - Corrected the telemetry-tracking location (Radio-App Management).
- **`docs/sources-of-truth.md`:** added OpenHop (`openhop_repeater` /
  `openhop_core`) and the EU analyzer's role as the default external-map and
  partial-node source.
- **`docs/parity-audit.md`:** reconciled to `3481d9f8`. N2 and X1 are now
  marked shipped (they still said "PR open"). No other backlog item changed
  status in #124-#170.
- Refreshed the commit counts in this changelog's header.
## Update 2026-09-23 (Mesh Discovery moves to Tools)

### Mesh Discovery view (frontend)
- **Mesh discovery is now its own page under Tools instead of a block in
  Settings > Radio.** New `MeshDiscoveryView` (sidebar row "Mesh Discovery",
  route `#mesh-discovery`, reorderable/hideable like the other tool rows) holds
  the Discover Repeaters / Sensors / Both buttons and the last-sweep results,
  unchanged in behaviour. The block is removed from Settings > Radio; region
  discovery there still prefers repeaters from the last sweep, because the sweep
  state stays in `useRadioControl`. New i18n keys `nav_mesh_discovery` and
  `common_loading_mesh_discovery` in EN/NL/DE; the unused
  `settings_radio_mesh_discovery_heading` is removed. No backend change, no
  migration.

## Update 2026-09-22 (Map settings FAB, trail fade-out, remembered toggles)

### Map controls (frontend)
- **The map's size and colour settings now have their own cogwheel FAB
  ("Size & colors").** Node size, neon nodes, packet-arc (trail) width, link
  width and per-role node colours moved out of the Display (layers) FAB into a
  new `style` group in `MapControls`, placed directly below Display. Display
  keeps the basemap, labels and legend. New i18n key `map_group_style`.
- **New "Trail fade-out" slider for live packet arcs** (in the cogwheel panel).
  Presets 1, 2, 5, 10, 30s and 1, 2, 5, 15, 30, 60 min; default 15 min is the
  previous fixed lifetime. The full-opacity window scales with it (1/15 of the lifetime, i.e.
  60s at 15 min, as before). `packetTimeline.stateAsOf` takes a `fadeMs`
  option. Arcs older than the replay look-back are still pruned regardless.
  Stored per-browser (`remoteterm-map-arc-fade`). New i18n keys
  `map_arc_fade_label`, `map_arc_fade_value_s`, `map_arc_fade_value_min`.
- **Overlays FAB: link mode and confidence options are hidden while "Show
  links" is off.**
- **Map toggles are now remembered per-browser** (new
  `usePersistedMapSetting` hook, JSON in localStorage, validated on read):
  pinned legend and its dragged position, pulses, glow, smoothing, sound +
  volume, discover nodes, replay look-back, links on/mode/confidence, external
  nodes, 2D/3D tilt and 3D buildings. A remembered 3D buildings toggle is
  re-applied on map load. A remembered legend position is clamped back inside a
  smaller map. "Visualize packets" is remembered too.

### Map filters (frontend)
- **Fixed: "Heard by server: All" hid never-heard nodes.** The time filter was
  applied to nodes with no `last_seen`, which always failed it, so "All" showed
  the same set as "Hide never-heard". Never-heard nodes now skip the time window
  whenever the heard filter admits them ("All" and "Only never-heard").

### Map engine (frontend)
- **MapLibre GL upgraded 4.7.1 -> 6.10.0** (latest). MapLibre 6 loads its tile
  worker from a file beside its own module, which Vite's hashed chunks do not
  provide (no tiles or GeoJSON ever loaded: blank map). `MapSurface` now bundles
  the worker via `maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url` and calls
  `setWorkerUrl` (type shim in `src/types/vite-worker-url.d.ts`; test mock gains
  `setWorkerUrl`).
- **Fixed a basemap reload loop.** The vector-style watchdog only accepted
  MapLibre's `idle` event; with the packet overlay animating, the map is never
  idle, so it fell back to raster after 8s and the next overlay re-apply swapped
  back to vector, forever (layers flashing, then black). A rendered frame with
  the style and all tiles loaded now also counts as healthy.
- **Fixed a second basemap loop:** `MapSurface` re-applied the preferred
  basemap whenever the overlay re-apply callback changed identity (every few
  seconds with live packets on). After a raster fallback this retried the vector
  style, timed out again and looped. The callback is now held in a ref, so only
  a real basemap/theme/buildings/tint change re-applies the basemap.

### Packet overlay (frontend)
- **The live packet overlay uses deck.gl's `MapLibreOverlay` (interleaved).**
  `@deck.gl/mapbox`'s `MapboxOverlay` cannot be used with MapLibre 6: it reads
  `map.transform.height`, which MapLibre 6 removed, and the exception stops
  MapLibre's render loop (black map).
- **Self-heal after a WebGL context loss:** the overlay is rebuilt when the
  map's context is restored. Before that, luma.gl's hooks are removed from the
  shared context (`resetLumaOnContext`): luma.gl installs caching wrappers for
  GL state setters/getters and `useProgram` directly on the context object, and
  after a loss that stale cache made it skip MapLibre's own GL calls too, so the
  whole map rendered transparent. Verified by forcing a loss with
  `WEBGL_lose_context`: map and arcs recover.
- The playback bar no longer uses `backdrop-blur` (it measurably increased GPU
  resets in Chrome while the map animates).
- **Chrome black-map loop resolved.** The loop (layers flashing, then black)
  came from the two basemap reload loops above plus the stale luma.gl cache
  after a context loss. Verified in Chrome (GTX 1080 Ti, ANGLE/D3D11): 60s with
  packets on, ~60 fps, 0 context losses, 0 GL errors, live arcs drawn.

## Update 2026-09-22 (Map custom range: start + end)

### Map time filter (frontend)
- **The map's "Custom" time filter now takes a start and an end date instead of
  a single "heard since".** The custom panel shows two fields, `From` and `To`
  (reusing the existing `time_range_from` / `time_range_to` strings), each
  optional: a `From` alone behaves like the old "heard since", a `To` alone
  bounds the window above ("up to"), and both together select a window. Empty
  means unbounded on that side. The node filter now applies both bounds to each
  node's `last_seen` (`> From` and `<= To`); presets remain open-ended. The end
  value persists per-browser (`remoteterm-map-since-custom-until`). New i18n key
  `map_since_custom_until_input_aria` in EN/NL/DE.
  Verified: build + `mapView`/i18n-parity tests green; live in the rebuilt
  container via Chrome - both fields render and persist, and setting `To` to a
  past date correctly clears the map (empty window shows no nodes).

## Update 2026-09-22 (Date-field layout + native picker theming)

### DateTimeField follow-ups (frontend)
- **Channel-registry edit modal: the Last Heard / Added labels no longer sit
  jammed against their inputs.** `DateTimeField` renders an inline field, so in
  the modal's block layout the label flowed onto the same line. Added a
  `fullWidth` prop that renders it as a block, full-width form field (label
  above), matching the sibling inputs; the channel-registry date fields use it.
- **Native date/time picker popups now follow the theme.** No `color-scheme` was
  ever declared, so the browser's native calendar/spinner popups rendered as a
  white panel on dark themes. `applyTheme` now sets
  `document.documentElement.style.colorScheme` from `isDarkTheme()` (which reads
  the computed `--background` lightness), so native controls match every theme.
- **Map "Custom" range field: fixed being unable to pick a date.** The field was
  wrapped in a native `<label>`, which wraps a single control - here it wrapped
  the composite field (text input + calendar button + hidden native input) and
  mis-routed clicks. Changed to a `<div>` (the field keeps its `aria-label`) and
  made it full-width.
  Verified: `tsc` build + `dateTimeField` tests green; live in the rebuilt
  container via Chrome - channel-registry labels stack above full-width fields,
  `color-scheme: dark` computed on the dark theme, the map field's wrapper is a
  `<div>` and a picked value commits (`20/03/2026 09:15`).

## Update 2026-09-22 (Date input contrast across themes)

### DateTimeField styling (frontend)
- **The custom date/time inputs now render in full-contrast text in every
  theme** (reported by Richard: the map's "Custom" range field looked "very
  white" and felt like the date could only be set via the calendar, and the same
  washed-out look appeared on the channel-registry edit modal). Root cause: the
  shared `DateTimeField` applied only the caller's `className` to its visible
  text field with no base styling, so callers under-styled it inconsistently -
  the map field inherited `text-muted-foreground` from its filter label (low
  contrast, and near-invisible typed text on the light themes), while the
  channel-registry and bulk-delete fields had no border/background/text-color at
  all. `DateTimeField` now applies a theme-aware base (`text-foreground`,
  `bg-background`, `border-input`, muted placeholder, focus ring) merged via
  `cn(BASE, className)` so callers still control layout (width/height/padding).
  No behaviour or value-format change; the fix is in one shared component and
  covers the map filter, channel registry, bulk-delete filters and
  `TimeRangeSelector`.
  Verified: eslint + prettier + `tsc` build + `test:run` (1797) green; live in
  the rebuilt container across all themes (original/light/ios/paper-grove/the
  four CRT phosphors/high-contrast/monochrome/windows-95) - computed field text
  is now the `--foreground` token, not `--muted-foreground`, on both the map
  "Custom" field and the channel-registry Last Heard / Added fields, with typed
  values clearly visible.

## Update 2026-09-22 (Map home location + zoom)

### Map startup view (frontend + backend)
- **New "Map" settings section to control where the map opens.** A `When the
  map opens` dropdown offers three modes: `Automatic` (the historical
  geolocate-then-fit-all-nodes behaviour), `Start at a fixed home location`, or
  `Remember my last position`. In fixed-home mode a small interactive map panel
  lets you click (or drag the marker) to set the home coordinates, with the
  panel's own zoom captured as the starting zoom; editable latitude / longitude
  / zoom fields stay in sync, and a `Save home location` button persists them.
- The mode + home coordinate/zoom are stored server-side in `app_settings`
  (migration `_104_add_map_home_view.py`: `map_home_mode`, `map_home_lat`,
  `map_home_lon`, `map_home_zoom`), so they apply wherever you sign in. The
  frequently-updated "last position" is saved per-browser in `localStorage`
  (`remoteterm-map-last-view`), written on the map's `moveend`.
- The startup decision is a pure `resolveHomeView(settings, lastView)` helper
  (`frontend/src/map/homeView.ts`) wired into `MapView.fitInitialView` after the
  explicit node/coordinate focus branches and before the geolocate + fit-all
  fallback, so a deep-link to a node still wins and `auto` mode is unchanged.
- New i18n keys `settings_section_map` + `settings_map_*` in EN/NL/DE.
  Verified: backend ruff + pyright + full pytest (2219) green; frontend eslint,
  prettier, `tsc` build and `test:run` (1797) green, including new unit tests for
  `resolveHomeView` / last-view round-trip and a `SettingsMapSection` component
  test (mode switch, home-camera save, map-click sets coordinates).

## Update 2026-09-22 (Fix zoom crash on the remaining My Node charts)

### Charts (frontend)
- **Fix the crash that blanked the whole page when zooming/panning the Bytes
  Received, Packets Received, Noise Floor or Battery charts on My Node after
  hovering.** This is the same stale-hover-index bug that #138 fixed for the
  Airtime and Request-volume charts, but three sibling charts were missed. Each
  chart keeps its hovered index in state; a zoom/pan hands it a shorter sliced
  array (via `ZoomableBinChart`), so the retained index pointed past the new end
  and `bins[hov].time` (a `TypeError`) or `fmtTime(timestamps[hov])` (a
  `RangeError: Invalid time value` from `new Date(undefined)`) threw and
  unmounted the app. `BarChart`, `NoiseFloorLineChart` and `BatteryLineChart`
  now read the hovered item defensively (`hov < length ? arr[hov] : null`) and
  skip the tooltip when the index is stale, matching the guard the already-fixed
  charts use. Added a regression test
  (`myNodeChartsStaleHover.test.tsx`) that hovers the last bucket then shrinks
  the array. Verified: new test red before the fix / green after; full gates
  green (eslint / prettier / vitest 1782 / build); runtime-verified in the
  browser against the running backend (hover + repeated wheel-zoom on the Bytes,
  Noise Floor and Battery charts, no crash, no console exception).

## Update 2026-09-21 (Airtime chart x-axis dates)

### My Node airtime chart (frontend)
- **The Airtime utilization chart now shows an x-axis date/time scale like the
  other My Node charts** (reported by Richard). The chart alone omitted the
  bottom axis line and time labels, and it derived its tooltip time format from
  the visible data span instead of the selected window, so at wider ranges it
  had no dates and formatted times inconsistently with the sibling charts.
  `AirtimeLineChart` now takes the same `windowSeconds` prop the noise-floor /
  battery charts use and renders the baseline plus three `fmtTime` labels, so
  the axis matches across ranges. No backend or data change.
  Verified: eslint + prettier + `tsc --noEmit` clean; live in the browser via
  the dev server against the running backend (labels present and correctly
  formatted at 12h "Mon 10:09 AM", 24h "Sun 10:18 PM", 7d "Fri 12:06 PM").

## Update 2026-09-21 (Date pickers follow the date/time format setting)

### Date/time inputs (frontend)
- **The date-picker inputs now follow the date/time format setting.** Native
  `<input type="date"/datetime-local">` widgets always render in the browser
  locale (mm/dd/yyyy + AM/PM on a US browser) and can't be reformatted by the
  page, so the Node-map "Custom" range filter, the channel-registry Last Heard /
  Added fields, the shared `TimeRangeSelector` (Packet History / Mesh Trends
  custom range) and the bulk-delete filters ignored `date_time_format`
  (reported by Richard/Mike). New dependency-free `DateTimeField` component: a
  text field formatted and parsed per the setting (dd/mm/yyyy vs mm/dd/yyyy,
  24h vs 12h) with a calendar button that opens the native picker via
  `showPicker()` and a hidden native input holding the canonical value, so the
  value contract is unchanged (`YYYY-MM-DD` / `YYYY-MM-DDTHH:mm`). The field
  subscribes to format changes (`useSyncExternalStore`, new
  `subscribeActiveDateTimeFormat`) so it reflows without a reload. New i18n key
  `date_field_open_calendar` in EN/NL/DE.
  Verified: frontend vitest (`dateFieldFormat` 11 + `DateTimeField` 5; full
  suite 1779) + build + eslint/prettier; and live in the browser under
  `24h_dmy` (registry Added shows `21/09/2026`, map Custom placeholder
  `dd/mm/yyyy HH:mm`).

## Update 2026-09-21 (Date & time format setting)

### UI date/time format (backend + frontend)
- **New "Date & Time Format" setting** (requested by Richard) with three
  choices: `auto` (follow the UI language: EN -> 12-hour + mm/dd/yyyy, NL/DE ->
  24-hour + dd/mm/yyyy), `12h_mdy` (force 12-hour + mm/dd/yyyy), and `24h_dmy`
  (force 24-hour + dd/mm/yyyy). Default `auto`. Lives in Settings -> Local and
  persists in a new `app_settings.date_time_format` column (migration `_103`,
  TEXT, default `'auto'`), validated in the settings router (unknown values
  ignored). `LATEST_SCHEMA_VERSION` bumped to `103`.
- **Unified all ad-hoc date/time formatting** behind one central formatter,
  `frontend/src/utils/dateTimeFormat.ts` (`formatDateTime(value, options)`).
  Date/time rendering was previously scattered across ~17 files that mixed
  hardcoded 24-hour, browser-locale, and inconsistent date order; ~32 `toLocale*`
  date calls now route through the central formatter so the single setting
  governs the whole UI. `App.tsx` keeps the active format in sync (a pure
  derivation from the setting + UI language, done in render); number formatting
  (counts/bytes) is left untouched. New i18n keys `settings_date_time_format_*`
  in EN/NL/DE.
  Verified: backend CI gate in the Linux container (ruff, ruff format, pyright
  0 errors, pytest 2201) incl. a settings round-trip test, a router test, and
  `test_migration_103`; frontend `tsc` clean, full vitest suite (1757, incl. new
  resolver/formatter tests) + build, eslint clean; and live in the browser
  (switching the UI language flips the same packet timestamps between
  "06:12:56 PM" and "18:12:56", both directions; the Settings control fires
  `PATCH /settings {"date_time_format":"24h_dmy"}`).

## Update 2026-09-21 (Packet filters: remember "Group repeats by content")

### Packet filters (backend + frontend)
- **The "Group repeats by content" packet-filter toggle is now remembered**
  across sessions (requested by Richard). Previously it was session-only and
  reset to off on every reload; the other filter toggles already default on and
  are unchanged. The last selection persists server-side in a new
  `app_settings.packet_group_by_content` column (migration `_102`, INTEGER 0/1,
  default `0`), validated/forwarded through the settings router and threaded
  from `App.tsx` (`packetGroupByContent` + `onSaveAppSettings`) →
  `ConversationPane` → both the Raw Packet Feed and Packet History views, which
  share one `usePacketFilters` hook. The hook now takes an initial value (synced
  once app settings load) and a change callback that persists the toggle,
  mirroring `packet_feed_sort`. `LATEST_SCHEMA_VERSION` bumped to `102`.
  Verified: backend CI gate in the Linux container (ruff, ruff format, pyright
  0 errors, pytest 2199 pass) incl. a settings round-trip test, a router
  round-trip test, and `test_migration_102`; frontend vitest (new
  `usePacketFilters` init/persist tests, 5 AppSettings fixtures updated; full
  suite 1752) + build; and live in the browser (toggling the control issues
  `PATCH /settings {"packet_group_by_content": true/false}`).

## Update 2026-09-21 (Mesh Health: contacts table above alerts + search)

### Mesh Health (frontend)
- **Moved the "All Advertised Contacts Heard" table above the Flooding Adverts
  alerts** (reported by Richard): the HIGH/MEDIUM flood-advert alert lists can
  grow very long and pushed the contacts table far down the page. The alert
  blocks (and their "no alerts" empty state) now render *after* the contacts
  table, so the table stays reachable regardless of alert volume. The
  analytics charts above the table are unchanged.
- **Added a search box to the advertised-contacts table.** Free-text filter
  over the contact name and public key (case-insensitive); the summary count,
  pagination and page-size dropdown all follow the filtered set, and a
  no-matches message shows when nothing matches. New i18n keys
  `mesh_health_contacts_search_placeholder` / `mesh_health_contacts_no_matches`
  in EN/NL/DE.
  Verified: frontend vitest (`meshHealthView.test.tsx` 15/15 incl. new search,
  no-matches, and table-above-alerts DOM-order tests; full suite 1753),
  eslint/prettier/build clean, and live in the browser on the 7d window (real
  HIGH+MEDIUM alerts render below the table; typing a contact name filters
  50 rows to 1; gibberish shows the no-matches message).

## Update 2026-09-21 (Packet History: fix the "Request" type filter)

### Packet ingest + Packet History (backend)
- **Fixed REQUEST packets being stored as `"Unknown"`**, which made the Packet
  History "Request" type filter return no rows while the "Unknown" bucket
  surfaced them (reported by Richard). `raw_packets.payload_type` is written
  from `PayloadType.name` guarded on `if payload_type`, but
  `PayloadType.REQUEST` is `0x00` (falsy), so every request was labelled
  `"Unknown"`; the guard is now `is not None`. REQUEST is the only value-0 type,
  which is why no other type was affected. Adds migration `_101`, which
  re-decodes existing `"Unknown"` rows with the same ingest parser and relabels
  the ones that decode to REQUEST (genuinely unparseable rows stay `"Unknown"`),
  so historical requests become filterable too. `LATEST_SCHEMA_VERSION` bumped
  to `101`.
  Verified: backend CI gate in the Linux container (ruff, ruff format, pyright
  0 errors, pytest 2197 pass), incl. a new `process_raw_packet` REQUEST test
  and `test_migration_101` (relabel-only-requests + idempotent + skip-when-
  absent).

## Update 2026-09-21 (Rooms: keep the chat view on desktop)

### Rooms (frontend)
- **Fixed a regression from #151** where opening a room on desktop routed it to
  the full-page contact-info view, which has no message composer and no
  favourite star. After logging into a room you could neither see nor use the
  message input, and the header star was gone (DMs were unaffected, and mobile
  was fine because the diversion was desktop-only). Rooms are group chats, so
  they now stay on the normal chat path on desktop too (login panel → message
  list → composer, plus the `ChatHeader` favourite star); repeaters still
  converge onto the full-page dashboard as before, and a room's full-page
  contact-info page is still reachable via the explicit info action. One-line
  change in `ConversationPane` (`showContactInfoView` no longer diverts rooms)
  plus a desktop-room regression test.
  Verified: frontend vitest (`conversationPane.test.tsx` 13/13 incl. the new
  desktop-room test), eslint/prettier/build clean, and live in the browser
  (desktop room opens the chat view with the favourite star, not the info page).

## Update 2026-09-21 (Mesh Health contacts table: page-size dropdown)

### Mesh Health (backend + frontend)
- **"Show max rows" page-size dropdown** on the "All Advertised Contacts Heard"
  block (10/25/50/100/All, default 50). The table already had a client-side
  pager that only appeared past 50 rows; the dropdown drives it and `All`
  (value `0`) shows every contact on one page with the pager hidden. The choice
  persists server-side in a new `app_settings.mesh_health_page_size` column
  (migration `_100`, `int`, `0` = all, default `50`), validated in the settings
  router (unknown values ignored) and threaded from `App.tsx`
  (`meshHealthPageSize` + `onSaveAppSettings`) → `MeshHealthView` →
  `MeshAdvertsPanel`, mirroring `packet_feed_sort`/`packet_history_sort`. New
  i18n keys `mesh_health_page_size_label`/`_all` in EN/NL/DE.
  Verified: backend pytest (new migration `_100` test, settings round-trip +
  router validation tests; 215 pass across api/settings/migrations), frontend
  vitest (new dropdown test + 5 updated AppSettings fixtures; 141 pass across the
  touched suites), i18n parity, ruff/pyright/eslint/prettier/build all clean.

## Update 2026-09-21 (Signal-audio: make packet-feed sound work in Firefox, sound-behavior-localhost)

### Packet-feed sound (frontend)
Follow-up to #154 (which added a 20 ms scheduling lead but was never verified in
Firefox). Packet-feed sound was still silent/erratic in Firefox on all three
themes; now fixed and verified live in Firefox. Root causes, each Firefox-specific
(Chrome tolerated all of them, which is why it always worked there):
- **Main-thread stall dropped clicks.** A packet arrives over the WebSocket and is
  played from inside a React re-render of the feed, which stalls the main thread.
  Firefox does not commit a scheduled `AudioBufferSource`/`AudioParam` event until
  the JS task yields; if the scheduled time has already passed by then, it silently
  drops the click. The 20 ms lead was far too small to survive a render stall.
  `MIN_LEAD_S` is now **250 ms** (and `MAX_LEAD_S` 600 ms for burst headroom) — the
  tick lands ~250 ms after the packet, imperceptible for an ambient sound, and
  survives the stall. This is why the standalone reference app (plain JS, no heavy
  re-render) worked with near-zero lead but this one did not.
- **Context created at page load was delivered silent.** When sound was persisted
  on, the engine created its `AudioContext` at load (no user gesture); Firefox
  keeps such a context silent even after it later resumes. `setEnabled()` no longer
  creates the context; a new `resume()` method creates + resumes it, called only
  from a real user gesture (the Sound toggle, the "click to enable sound" hint, or
  the first pointer/key event). The hint is now an actual button, and clicking the
  Sound button while it is on-but-suspended resumes rather than toggling off.
- **NaN SNR threw and aborted the click.** A non-finite `snr` produced a non-finite
  bandpass frequency; Firefox throws on assigning a non-finite `AudioParam.value`
  (Chrome ignores it), aborting the click. `snrNorm` now treats any non-finite SNR
  as the floor, covering geiger/sonar/waterdrip.
- **No scheduling into a suspended context.** `onPacket` drops the click (and nudges
  a resume) when the context is not `running`, instead of queuing against a frozen
  clock and flushing a "machine-gun" burst when it resumes.

The geiger tick keeps its original sharp envelope (exponential ~11 ms decay,
matching DutchMeshCore-Observers); the ramps render reliably once scheduled the
250 ms ahead. No backend change, no migration, no new i18n strings.
Verified live in Firefox on `http://127.0.0.1:8000/#raw`: all three themes tick
per packet; isolated each root cause with in-page Web Audio measurements (master
output peaked at ~0 under a simulated stall with 20 ms lead, ~1.7 with 250 ms).
61 signal-audio vitest cases plus lint, prettier, and build clean.

## Update 2026-09-21 (Discord issues: Packet History refresh, manual location surfaces, map role filter + label priority)

### Packet History (frontend)
- **Removed pause/resume; the view is now query + manual refresh, like Mesh
  Health.** The type/path filters were applied *before* the pause snapshot gate
  while "group repeats" was applied *after* it (inside `RawPacketList`), so
  changing type/path while paused had no visible effect but group-repeats did.
  Pause is gone entirely: the view queries the selected time window and a
  **Refresh** button (`repeater_refresh`, spinner while loading) re-anchors preset
  windows to "now" and re-queries. Live WebSocket auto-append was dropped, so
  filter changes always re-apply immediately. `usePacketHistory` lost its
  `isLive` / `livePackets` / `channels` inputs and gained a `refreshToken`; the
  live **Raw Packet Feed** keeps its Pause button unchanged. No backend change,
  no migration, no new strings (`packet_pause` / `packet_resume` remain in use by
  the Raw Packet Feed).

### Manual location display (frontend)
- **A manual location override now shows on the message-path screen, the route
  map, and the contact header**, not only the node map. Those three surfaces read
  the raw advertised `lat`/`lon` (null for a manual-only node, so the node was
  dropped); they now use the existing `getEffectiveLocation` resolver.
  `resolvePath` projects effective coordinates onto each hop match, `getSenderInfo`
  resolves the sender endpoint's coordinates, and `ContactStatusInfo` renders the
  effective location. Precedence is unchanged (advertised wins; manual only fills
  gaps), so the node map is unaffected.

### Node map (frontend)
- **Role filter.** A new "Node roles" toggle in the map Filters panel shows/hides
  local nodes by role (repeater / room / companion / sensor), mirroring the
  existing "heard" filter; the focused node is exempt. Persisted per browser
  (`remoteterm-map-hidden-roles`). New strings `map_roles_label` / `map_roles_help`
  (EN/NL/DE).
- **Label priority.** The node-label symbol layer had no `symbol-sort-key`, so a
  clustered companion could win the label over a nearby repeater. Labels now sort
  repeater < room < sensor < companion, so repeaters keep their name in a cluster.

Verified: full frontend gate green (`tsc`, `eslint` 0 errors, `prettier` on
changed files, `vite build`, 1725 vitest incl. new coverage for each fix).
Live-verified on the local container (`http://127.0.0.1:8000`): Packet History
has no pause control and re-queries on Refresh, with a type-filter change
applying to the list immediately; the map Node roles filter hides nodes by role
(unchecking Repeater + Client left only Room/Sensor); a temporary manual
override showed in the contact header (`52.457, 4.765`) and was then reverted;
the live map's `rt-node-labels` layer carries `symbol-sort-key: ['get','sortKey']`
with `text-allow-overlap` off, so repeaters win label collisions.

## Update 2026-09-21 (Mesh Health contacts table: Mode column + clickable names)

### Mesh Health (backend + frontend)
- **Mode column now shows the real hop-address width** in the "All Advertised
  Contacts Heard" table instead of always `?`. The `/api/packets/mesh-health`
  endpoint hardcoded `hash_mode=None`; it now derives it from
  `advert_events.hop_width` (already recorded per transmission as bytes-per-hop).
  `AdvertEventRepository.mesh_health_rows` aggregates `MAX(hop_width)` per contact
  (hop width is a mesh-wide per-node setting, so any non-null observation is
  representative), and the endpoint maps byte-count (1/2/3) to the frontend's
  0-based `hash_mode` (0/1/2). Direct-only contacts carry no path, so their Mode
  stays `?` (honest: hop width is unknown without a flood path).
- **Contact names in the table are now clickable**, opening the node's detail
  page, matching the Prefix Collisions tab. `MeshAdvertsPanel` takes the existing
  `onOpenNode` handler (already wired through `MeshHealthView`) and renders the
  name as a link button when provided. No schema change, no migration, no new
  strings.
  Verified: 14 backend pytest (2 new: `hop_width` surfaced/None-for-direct,
  `hash_mode` on endpoint), 11 frontend vitest (1 new: name click calls
  `onOpenNode`); ruff check/format, pyright, eslint, prettier, and build all
  clean. NOT VERIFIED at runtime in the live container.

## Update 2026-09-21 (Directly-heard radar on My Node)

### My Node radar (frontend + backend)
- **Added a "Directly heard radar" card to the My Node page.** A dependency-free
  Canvas 2D polar plot of the directly-heard (0-hop) located nodes, placed by
  great-circle bearing (N = up) and log-scaled distance from the radio's own
  position (`config.lat`/`config.lon`). Dot colour encodes best SNR
  (green high to red low, grey when unknown), dot size scales with reception
  count, with log rings + km labels, an N/E/S/W compass, a hover tooltip
  (name, best SNR, receptions, distance @ bearing), and a legend. Ported and
  trimmed from the DutchMeshCore-Observers link-quality radar; the
  source/neighbour-topic filter, neighbour halo, and relayed-fade were dropped
  because every plotted node is directly heard.
- **Two-level zoom.** A range-zoom (data scale, 1x to 8x) via +/- buttons or
  Shift+wheel, plus a viewport pan/zoom (drag to pan, wheel to magnify about the
  cursor, double-click to reset). Wheel-zoom is bound as a native non-passive
  listener (React's `onWheel` is passive, so `preventDefault` there is ignored and
  the page would scroll on every zoom step). New modules under
  `frontend/src/components/mynode/radar/` (`signalCore.ts`, `radar.ts`,
  `radarData.ts`, `DirectRadar.tsx`); the pure geometry/helpers are unit-tested,
  the canvas draw path is browser-verified.
- **Data source.** Reuses the existing `/api/packets/historical-stats`
  `neighbors_by_count` (already 0-hop), which the page fetches for every window
  (the live 20m window refreshes on the page clock), so there is no extra
  request. The endpoint now also returns `best_snr` on `neighbors_by_count`
  (surfacing the existing `contact_advert_paths.best_snr` column, no migration)
  so the radar can colour by SNR.
- **Theme-aware.** The canvas palette is resolved from the app's theme tokens at
  render time and repaints on theme change; SNR colours stay theme-independent.
  New i18n keys added to en/nl/de.
- Verified: backend `ruff check` / `ruff format --check` / `pyright` clean and
  `pytest tests/test_packets_signal_endpoints.py` (7 passed, incl. new `best_snr`
  assertion); frontend `lint` / `prettier` / `build` clean and `test:run`
  (1727 passed, incl. new radar unit tests and i18n parity). Runtime-verified
  live on `http://127.0.0.1:8000/#node` after rebuilding the local container:
  the radar rendered 11 real directly-heard neighbours coloured by SNR, the +
  range-zoom rescaled the rings (1.0x to 2.3x), the hover tooltip showed the
  per-node stats, and the canvas repainted correctly when switching between the
  dark and light themes. Wheel over the canvas was confirmed to zoom without
  scrolling the page (scroll position unchanged). Drag-pan, double-click reset,
  and the live 20m auto-refresh were NOT explicitly click-tested in the browser
  (the underlying view-transform helpers are unit-tested).

## Update 2026-09-20 (Signal-audio Firefox playback fix, sound-behavior-localhost)

### Packet-feed sound (frontend)
- **Fixed inconsistent packet-feed sound in Firefox.** Each incoming packet's
  click was scheduled at exactly `AudioContext.currentTime` (zero lead) whenever
  packets arrived sparsely (one at a time, the common case). A click laid down at
  `currentTime` races the audio render quantum: by the time the audio thread
  processes it, `currentTime` has advanced past it and its whole gain envelope is
  in the past. Chrome recomputes the ramp and plays it anyway; Firefox collapses
  the envelope and drops the click, so playback was intermittent. `onPacket` now
  floors the scheduling time at `currentTime + MIN_LEAD_S` (20 ms, inaudible), so
  every click's envelope stays in the future. Applies to all three themes
  (geiger/sonar/waterdrip), which share the same scheduling path. No backend
  change, no migration, no new strings.
  Verified: Chrome baseline instrumented live on `http://127.0.0.1:8000/#raw`
  (context running, clicks fired per packet, scheduling lead measured at 0 ms
  before the fix); 15 vitest cases pass (new guard on the minimum lead); lint,
  prettier, and build clean. NOT VERIFIED in Firefox (no Firefox automation
  available).

## Update 2026-09-20 (Partial-node resolution: promote on apply, contact-info-desktop-layout follow-up)

### Partial-node resolution (backend + frontend)
Follow-up to #152.
- **Applying a resolution now promotes the node to a full contact** so its
  resolved name/location apply live across the app (sidebar, map, paths), instead
  of only showing on the contact info page. `POST /api/partial-resolutions/apply`
  records the soft link (provenance / map disambiguation), creates the full
  contact from the external-map node, runs `promote_prefix_contacts_for_contact`
  to merge the placeholder in, and broadcasts `contact` / `contact_resolved` WS
  events (live, no restart). Returns `{applied, promoted}`.
- **Resolved name/location go in the advertised fields**, so once the node is
  heard advertising over RF with a different name, the normal radio-sync path
  overwrites the guess. An already-existing full contact is never overwritten.
- **Review modal**: a row is now pre-checked when its best candidate is within
  15 km of the prefix's located path-neighbours (a close, likely-correct match),
  in addition to unambiguous single-candidate rows.
- `ExternalMapRepository.get(pubkey)` added.

## Update 2026-09-20 (Full-page desktop contact info, contact-info-desktop-layout)

### Contact info (frontend)
- **Full-page contact info on desktop.** Opening a contact's info on a desktop
  viewport (`min-width: 769px`) now navigates to a routed full-page view
  (`#contact-info/<pubkey>/<label>`) instead of the narrow 400px right-side
  panel, which wasted most of a wide screen. The page centres in a max-width
  container and lays the sections out in three curated columns: "Identity &
  actions", "Your data & telemetry", and "Network & activity". Mobile
  (`max-width: 768px`) is unchanged and keeps the existing side-panel Sheet.
- **Repeater/room links no longer dead-end on a login screen.** On desktop, a
  shared `#contact/<pubkey>` link for a repeater or room server now lands on the
  combined full-page info view rather than the bare `RepeaterDashboard` /
  `RoomServerPanel` login. The login + dashboard is embedded inline as a
  **minimizable** region at the top of the page (expanded by default; a slim bar
  when collapsed). Regular-client and sensor links are unaffected; their DM chat
  is unchanged.
- Internals: the pane's section stack was extracted into a shared
  `ContactInfoBody` (region-aware) used by both the mobile `ContactInfoPane`
  Sheet and the new desktop `ContactInfoView`; a shared `useContactInfoData`
  hook loads analytics + telemetry for both. The repeater dashboard body was
  extracted into `RepeaterDashboardBody` so the standalone view (mobile) and the
  embedded region share one implementation. New `contact-info` conversation type
  + hash route wired through `urlHash`, `useConversationRouter`, and
  `useConversationNavigation` (which forks on `useIsMobile()`). No backend
  change, no migration. New i18n keys in EN/NL/DE.

## Update 2026-09-20 (Sync node info for partial IDs, node-info-sync-partial-ids)

### Partial-node resolution (backend + frontend)
- **New "Sync partial nodes" tool** in Settings > Radio-App Management. It matches
  nodes we only hold partial info for (prefix-only placeholder contacts, and
  1/2/3-byte hop hashes seen in advert paths but never heard through a full
  advert) against the already-synced external-map cache, and lets the user review
  and edit the proposed matches before anything is saved. Confirmed matches are
  stored as reversible **soft resolution links** (prefix -> full pubkey); the
  authoritative `contacts` table is never written.
- **Review modal** (`PartialNodeSyncModal`): one row per resolvable prefix with a
  confidence badge and "seen as" (placeholder / path / both). Unambiguous
  (single-candidate) rows are checked by default; ambiguous rows show a candidate
  dropdown and are opt-in. Unmatched prefixes are listed in a collapsed group.
  Apply persists only the checked rows.
- **Scoring** (`app/services/partial_resolution.py`, pure): a unique candidate is
  high-confidence (0.8/0.9/1.0 for 1/2/3-byte prefixes); ambiguous candidates are
  ranked and scored by prefix width, candidate count, and distance from the
  prefix's located path-neighbours (the located nodes adjacent to it in the advert
  paths where it appears).
- **Read-time enrichment (soft links shown, never as advert-heard identity):**
  - `ContactInfoBody` (the shared contact-info body used by both the mobile
    `ContactInfoPane` sheet and the desktop `ContactInfoView`) shows the
    soft-resolved node for a prefix-only contact with a "Clear resolution" control,
    and the external-analyzer lookup button (previously hidden for prefix-only
    contacts) now appears once resolved, using the resolved full pubkey.
  - The advert-links map resolver (`resolve_advert_edges`) uses a confirmed soft
    link to disambiguate an ambiguous hop to the chosen node (non-ambiguous).
  - The Mesh Health Prefix Collisions tab badges a group whose prefix has a soft
    resolution.
- Backend: migration `_099_create_partial_node_resolutions` (new
  `partial_node_resolutions` table, keyed by `prefix_hex`; `LATEST_SCHEMA_VERSION`
  -> 99), `PartialResolutionRepository`, router
  `app/routers/partial_resolution.py` (`GET /api/partial-resolutions/preview`,
  `POST /apply`, `GET`, `DELETE /{prefix_hex}`), plus
  `ExternalMapRepository.all_identities` and `ContactRepository.prefix_only_keys`.
- i18n: new `partial_sync_*` keys in EN/NL/DE.

## Update 2026-09-20 (Mesh Health prefix-collisions tab, feat/mesh-health-prefix-collisions)

### Mesh Health (backend + frontend)
- **New "Prefix Collisions" tab on the Mesh Health page.** Lists local contacts
  that share the same public-key prefix at 1-byte, 2-byte, and 3-byte widths (a
  hop hash in an advert path is a prefix of a node's public key, so a shared
  prefix makes that hop ambiguous to resolve). A width sub-selector pill (1b/2b/3b)
  switches the view. The tab is contacts-only and point-in-time, so the shared
  time-range selector is hidden while it is active. Layout follows the
  ON8AR/CoreScope analyzer's collision view.
- **First-byte usage matrix.** A 16x16 grid of the 256 possible first bytes, each
  cell coloured by the worst collision within it at the selected width (available
  / one node / possible conflict / collision). Clicking a cell filters the list
  below to that first byte. Summary tiles show full-key node count, prefix space
  used (distinct prefixes over 256^width), colliding prefixes, and nodes in
  collisions.
- **Collapsible collision list.** Each colliding prefix is a collapsed row (prefix
  + node count) that expands to the clashing contacts and their coordinates. Each
  contact is a link that opens its node detail page (contact conversation).
- **Distance / risk assessment.** Each colliding prefix shows the farthest-apart
  distance between its located nodes and a Local/Regional badge (a collision only
  matters over RF when the nodes are physically close; heuristic threshold 50 km).
  Nodes at exact (0,0) "null island" are treated as unlocated so they do not
  inflate distances. Uses the effective location (manual override wins).
- Backend: new read-only endpoint `GET /api/packets/prefix-collisions`
  (`app/routers/packets.py`) backed by a pure grouping function
  (`app/services/prefix_collisions.py`, returns per-width groups + a 256-entry
  first-byte severity matrix + distinct-prefix count) and
  `ContactRepository.full_key_identities` (full 64-hex keys only, so prefix-only
  placeholder contacts do not create phantom collisions). Severity is count-based
  (this fork does not track a node's configured hash size). No schema migration.
- Frontend: new `MeshPrefixCollisionsPanel`; tab wired into `MeshHealthView`, node
  navigation threaded through `ConversationPane` (`onOpenNode`), new i18n keys
  (EN/NL/DE). Gates green (backend ruff / ruff-format / pyright / pytest incl. new
  prefix-collision tests; frontend eslint / prettier / vitest incl. i18n parity /
  build) and runtime-verified in the local container.

## Update 2026-09-20 (Packet pages: autoscroll hold, pause, fold repeats, packet-pages-auto-scroll)

Applies to both packet tabs (Raw Packet Feed and Packet History), which share
the `RawPacketList` component.

### Raw Packet Feed + Packet History (frontend)
- **Autoscroll off now holds your place.** With newest-first sort, new packets
  are prepended at the top; the browser left `scrollTop` unchanged, so the rows
  you were reading kept getting pushed down (the newest packet kept appearing in
  view even with autoscroll off). `RawPacketList` now compensates `scrollTop` by
  the height the list grew, in a `useLayoutEffect`, so the same rows stay put.
  Oldest-first was already stable (new rows append below the fold) and is
  unchanged.
- **Pause button** on both tabs. Pausing freezes the visible list to a snapshot;
  incoming packets keep buffering in the background and are counted behind a
  "N new" badge, then revealed on Resume. On Packet History the button is only
  active in a live preset (a fixed custom range never streams) and any snapshot
  is dropped when leaving live mode. Session-only, not persisted. EN/NL/DE
  strings added (`packet_pause`, `packet_resume`, `packet_paused_new`).
- **"Group repeats by content" now works.** The Filters-modal toggle was
  previously inert (state + badge only, never applied). It now collapses packets
  that share content (the same packet heard across different paths) into one row,
  badged with the number of copies (`×N`). The fold key is the path-independent
  payload (header/path stripped via `analyzeStructure`), cached per packet;
  undecodable frames only group with a byte-identical twin. New util
  `utils/rawPacketContent.ts` (`getRawPacketContentKey`, `foldPacketsByContent`)
  and a `groupByContent` prop on `RawPacketList`. EN/NL/DE `packet_fold_copies`.
## Update 2026-09-20 (Telemetry overlay fix + node battery/temperature block, fix/telemetry-layer-map)

### Node Map telemetry overlay (frontend)
- **Fixed: the telemetry overlay rendered nothing.** The battery/temperature
  badge layer used a 3-font `text-font` stack (`Noto Sans Regular, Open Sans
  Regular, sans-serif`). MapLibre requests one combined glyph pbf for the whole
  stack, which 404s on the OpenFreeMap/Nova glyph servers, and a missing glyph
  drops the entire symbol (icon included), so no badge ever painted. Now uses the
  single-font `NODE_LABEL_FONT` constant, the same fix already applied to node
  labels in PR #117.
- **Badge repositioned under the node**: the battery glyph now hangs just below
  the node circle with the temperature stacked beneath it (was overlapping the
  node with the text off to the side). Age moved off the badge into the popup;
  staleness is still shown by the faded opacity.
- **Telemetry loads regardless of the overlay toggle** so the popup can show
  known readings even when the overlay is off (fetched once on map load; the
  interval refresh still only runs while the overlay is on).

### Node click popup (frontend)
- **Compact telemetry block** in the node-click popup, shown only when a reading
  is known: battery (percent + volts) and temperature on their own lines, plus a
  relative "telemetry N ago" line.
- **"Show history" toggle** that reveals a compact telemetry history line chart
  (`TelemetryPopupChart`) with a per-metric selector (voltage, temperature, …),
  matching the detail-pane chart style. Fetched read-only via
  `GET /contacts/{key}/telemetry-history` (no radio request); mounted into the
  MapLibre popup via `createRoot` and unmounted on popup close.

### Latest telemetry endpoint (backend)
- **Contact battery now surfaced** from telemetry. `GET /contacts/telemetry/latest`
  read `battery_volts` only from the top-level field, which contacts never set
  (they report battery as an LPP `voltage` sensor), so contact battery was always
  `null`. Added `_extract_voltage` / `_latest_battery_volts` to fall back to the
  LPP `voltage` sensor, mirroring `_extract_temperature`. Repeaters keep their
  existing top-level `battery_volts`.

## Update 2026-09-19 (Signal-audio "click to enable sound" hint, fix/signal-audio-unlock-hint)

### Raw Packet Feed (frontend)
- **"Click to enable sound" hint** on the Raw Packet Feed. Browsers keep the
  AudioContext suspended until the first user gesture, so with sound persisted on
  the per-packet audio stayed silent after a fresh load until the user happened to
  interact (e.g. changing the theme). `useSignalAudio` now reports `needsGesture`
  (sound enabled but context not yet resumed) via a new tested `isRunning()` on
  the audio engine, and the feed shows a small hint next to the sound controls
  until the first interaction resumes audio. EN/NL/DE strings added. No behavior
  change to the audio itself (the #141 geiger makeup-gain fix is unchanged).

## Update 2026-09-19 (Packet History search + scroll controls, feat/packet-history-scroll-search)

Builds on the Packet History browser (feat/packet-history-browser).

### Packet History (frontend)
- **Message search box** in the Packet History header, distinct from the
  existing hex-on-bytes filter. Matches decrypted message content
  (message text, sender name, channel name), case-insensitive, across the whole
  queried range via a new `search` param on `GET /api/packets/history`. Live
  presets also match appended live packets on the same fields (their WS
  `decrypted_info`), so live and historical rows behave identically. Search
  state is ephemeral (not persisted) and kept out of the Filters-modal badge.
- **Floating "scroll to top / bottom" buttons** over the packet list, shown only
  while the list overflows (each end hides when already there). Opt-in via a new
  `showScrollToEnds` prop on `RawPacketList`, so the live feed is unaffected.
  Buttons are one-shot scrolls and do not change the autoscroll checkbox.
- **"All time" range option** (next to Custom) so search reaches the whole
  database, not just a rolling window. Reuses the existing `time_range_all`
  string and the resolver's no-lower-bound support (`ALL_TIME_RANGE`,
  `startTs: 0`); scoped to the Packet History view via `extras`.
- **Each row now shows the calendar date** alongside the time (the history view
  can span days). Opt-in via a new `showDate` prop on `RawPacketList`, so the
  live feed stays time-only.
- **Row selection + CSV export.** A checkbox per row plus a Select all /
  Deselect all toggle and a selected-count; an "Export CSV" button downloads the
  selected packets (timestamp ISO + Unix, payload/route type, SNR, RSSI,
  decrypted, decoded summary, resolved path, raw hex) via a new pure
  `buildPacketCsv` helper (UTF-8 BOM, mirrors the telemetry CSV pattern).
  Selection covers currently-loaded rows.

### Packet History (backend)
- **`GET /api/packets/history` gains a `search` param**: joins the linked
  `messages` row (and `channels` for the channel name) and matches
  `text` / `sender_name` / channel `name` (case-insensitive substring). Only
  packets linked to a decrypted message can match; existing time-window, cursor
  paging, and payload-type / hop-width / hex filters are preserved. No schema
  change.

## Update 2026-09-19 (Mesh Health warnings count flood adverts only, feat/mesh-health-flood-adverts)

### Mesh Health (backend + frontend)
- **Mesh Health advert warnings now count flood-routed adverts only.** Previously
  the HIGH (> 8/window) / MEDIUM (> 2/window) thresholds were evaluated against a
  contact's total advert count (direct + flood). Direct adverts (heard at zero
  hops) are expected and happen far more often by default, so they no longer
  raise a warning. `get_mesh_health` (`app/routers/packets.py`) now tests the
  `flood` count against the same thresholds, and each `MeshHealthAlert`'s
  `advert_count` / `adverts_per_hour` report the flood-advert figure that
  triggered it (direct and total counts are still returned per contact for
  context). In `MeshAdvertsPanel`, the alert-row highlight is driven by
  `flood_count` and moved onto the Flood column; the Total column is now plain.
  Threshold/alert wording updated to say "flood adverts" (EN/NL/DE). No schema
  change. Gates green (backend pytest incl. mesh-health endpoints / ruff;
  frontend tsc / eslint / prettier / vitest / build).
- **The HIGH / MEDIUM alert headings now show the active time window** (e.g.
  "· last 24h"), reusing the existing `mesh_health_stat_sub_last_window` string.
  The alert counts and adverts/hour are computed over the window selected at the
  top of the page, but that window was only echoed in the summary tiles, not next
  to the alerts, so users could not tell what span a rate like "0.1/hr" covered.
  Frontend-only, no new i18n keys.

## Update 2026-09-19 (Basemap picker as a dropdown, feat/map-layer-dropdown)

### Node Map (frontend)
- **The Display FAB's basemap picker is now a dropdown instead of a vertical
  radio list.** With 13 basemaps the list dominated the Display panel; the
  `layers` section in `MapControls` now renders a native `<select>` (styled like
  the playback-bar lookback control) in place of the `radiogroup` of buttons.
  Selecting an option calls the same `onSelectBasemap` and switches the basemap;
  no state, persistence, or basemap definitions changed. The picker no longer
  auto-closes the panel on selection (native select behavior). Runtime-verified
  in-browser (Nova to Satellite (Esri) switches the map). Gates green (tsc /
  eslint / prettier / vitest 18 in mapControls / build).

## Update 2026-09-19 (Packet History browser + raw-packet retention, feat/packet-history-browser)

Closes #86.

### Packet History (frontend)
- **New "Packet History" tool under the Tools sidebar group** for browsing the
  full persisted `raw_packets` history, styled like the live packet feed.
  Preset windows (1 / 3 / 6 / 12 / 24 h, and the other shared presets) plus an
  explicit date-to-date custom range via the shared `TimeRangeSelector`. New
  `PacketHistoryView` + `usePacketHistory` hook; routing, sidebar row, and
  EN/NL/DE i18n added mirroring the Mesh Trends / Analyze Packet views.
- **Cursor paging** ("Load older") walks backward through history by `id`;
  **server-side filters** (payload type, hop-byte width, hex substring) reuse
  the feed's `usePacketFilters` + `PacketFilterModal` and apply across the whole
  queried range. Presets are **live** (new packets append); a closed custom
  range is a static historical view.
- **Path-hex hops now resolve to contact names** (unique-prefix match only, raw
  hex when ambiguous/unknown) in the packet feed, the history browser, and the
  packet detail dialog via a shared `resolvePathHopNames` helper.
- **Sort order control (Oldest / Newest first)** in the Packet History header,
  mirroring the Raw Packet Feed's, server-persisted independently via a new
  `packet_history_sort` setting (migration `_098`).

### Raw-packet retention (backend)
- **New `raw_packet_retention_days` setting** (Settings > Database), `0` = keep
  forever (default). A positive value prunes `raw_packets` older than the window
  daily (`raw_packet_pruner`, mirroring the advert pruner) and bounds how far
  back the Packet History browser can reach. Migration `_097` adds the column.
- **New `GET /api/packets/history`** endpoint: inclusive time window, `before_id`
  cursor, and server-side `payload_types` / `hop_widths` / `hex` filters mapped
  to the stored columns; leaves the feed-seeding `/packets/recent` untouched.

## Update 2026-09-19 (Packet feed sort order, feat/packet-feed-sort)

### Raw Packet Feed (frontend + backend)
- **The Raw Packet Feed has a Sort order control (Oldest first / Newest first).**
  The feed previously always rendered oldest-first (newest at the bottom);
  `RawPacketList` now takes a `newestFirst` prop and orders accordingly, and
  autoscroll sticks to the newest packet's edge in either direction (bottom for
  oldest-first, top for newest-first). A `<select>` in the feed header, next to
  the Filters button, drives it. The choice is persisted server-side in
  `app_settings.packet_feed_sort` (migration `_096`, `LATEST_SCHEMA_VERSION` 96;
  defaults to `oldest`, preserving prior behavior) so it survives refreshes and
  syncs across devices, following the `sidebar_favorite_sort_orders` pattern.
  Unknown values are ignored on PATCH so a stale client can't corrupt the
  setting. New i18n keys `packet_sort_label` / `packet_sort_oldest` /
  `packet_sort_newest` (EN/NL/DE). Gates green (backend pytest incl. migration
  096 + API round-trip / ruff; frontend tsc / eslint / prettier / vitest 1626 /
  build).

## Update 2026-09-19 (Make the packet-feed Geiger sound audible, fix/geiger-sound-packet-feed)

### Signal audio (frontend)
- **The Geiger sound theme on the raw packet feed was effectively silent while
  Sonar and Water drip were clearly audible.** The Geiger click is a short
  band-passed white-noise burst; the band-pass filter (`Q = 1.6` at 1800 Hz) on
  unit-variance noise attenuates the click to roughly a fifth of its envelope
  target, so although the gain envelope aimed at `PEAK * level ≈ 0.8`, the actual
  output peaked near 0.08 (vs ~0.48 for the oscillator themes) and was inaudible
  at normal volume. `playGeiger` (`lib/signalAudioEngine.ts`) now applies a
  `GEIGER_MAKEUP_GAIN` of 5 to the envelope target, bringing the click's peak to
  ~0.50, matching Sonar/Water drip. Root cause and both levels measured by
  rendering the exact node graph in an `OfflineAudioContext`; the pre-fix
  live-injection path was verified in-browser (real WebSocket `raw_packet` frames
  produce Geiger buffer-source clicks). New regression test asserts the Geiger
  envelope target is lifted above 1. Gates green (tsc / eslint / prettier /
  vitest 1623 / build).

## Update 2026-09-19 (Persist Mesh Health sub-tab, fix/mesh-health-tab-persist)

### Mesh Health (frontend)
- **Refreshing the Mesh Health page now keeps the Adverts/Requests sub-tab you
  were on instead of snapping back to Adverts.** `MeshHealthView` held the
  active tab in un-persisted `useState`; it now restores the last-used tab from
  `localStorage` (`rtfm-meshhealth-tab`), mirroring how the time-window selector
  already persists. A `focusKey` navigation (jump to a specific advert node)
  still forces the Adverts tab. Runtime-verified in-browser (switch to Requests,
  reload, stays on Requests); gates green (tsc / eslint / prettier / vitest 1623
  / build).

## Update 2026-09-19 (Fix chart-hover crash on zoom, fix/chart-hover-stale-index)

### Charts (frontend)
- **Fix a crash that blanked the whole page when zooming/panning the Request
  volume chart (Mesh Health) or the Airtime chart (My Node) after hovering.**
  Both charts keep the hovered index in state; zoom/pan hands the chart a shorter
  sliced array, so the retained index pointed past the end and `series[hov]` /
  `samples[hov]` was `undefined`, throwing `Cannot read properties of undefined`
  and unmounting the app. Both now read the hovered item defensively (`hov <
  length ? arr[hov] : null`) and skip the tooltip when the index is stale, the
  same guard the sibling charts already use. Runtime-verified in-browser
  (hover + repeated zoom in/out + drag-pan + double-click reset, no crash);
  gates green (tsc / eslint / prettier / vitest 1623 / build).

## Update 2026-09-19 (Chart hover tooltips + Mesh Health zoom, claude/airtime-graph-hover-info-c79e8b)

### Charts (frontend)
- **Airtime utilization chart (My Node) now shows a hover tooltip.** It was the
  only My Node chart without one; `AirtimeLineChart` (`components/MyNodeView.tsx`)
  gained per-sample hover zones + a tooltip showing `RX x% / TX y%` and the
  sample time, with RX/TX marker dots, matching the sibling charts. Zoom already
  worked (it was already wrapped in `ZoomableBinChart`).
- **Mesh Health "Request volume over time" chart is now hoverable and
  zoomable.** `VolumeChart` (`components/MeshRequestsPanel.tsx`) gained per-bucket
  hover zones + a tooltip (bucket time + Flood/Direct/Resp counts), and the call
  site now wraps it in the existing `ZoomableBinChart` for per-graph wheel-zoom /
  drag-pan / dbl-click reset (index-window, same as the My Node charts).
- **Mesh Health "SNR vs RSSI" scatter is now hoverable and 2-D zoomable.**
  `ScatterPlot` (`components/MeshAdvertsPanel.tsx`) gained nearest-point hover
  (highlight + `RSSI r / SNR s` tooltip) and true 2-D zoom/pan (wheel zooms both
  axes about the cursor, drag pans, dbl-click resets), clamped to the full data
  extent and clipped to the plot rect.
- **New shared zoom primitives** (the existing 1-D index-window core cannot
  express a point-cloud zoom): pure `lib/chartZoom2d.ts` (domain box +
  `clampBox` / `zoomBoxAtPoint` / `panBox`, composing the tested 1-D
  `chartZoom.ts` per axis) and a React wrapper `components/charts/SvgZoomBox.tsx`
  (the 2-D analogue of `SvgZoomFrame`).
- i18n: new tooltip keys in EN/NL/DE (`mesh_health_scatter_tooltip`,
  `mesh_health_req_tooltip_flood` / `_direct` / `_responses`); the Airtime
  tooltip reuses `node_chart_airtime_stat`.
- Tests: `src/test/chartZoom2d.test.ts` (6) and `src/test/svgZoomBox.test.tsx`
  (4). Gates green: eslint (0 errors) / prettier / tsc / vitest (1623) / build.
  Runtime-verified in the browser: hover tooltip on all three charts, 2-D zoom
  on the scatter, index zoom on the volume chart.
## Update 2026-09-19 (Mesh Trends page consolidates stats, feat/mesh-trends-page)

### New Mesh Trends Tools view (frontend, closes #83 and #84)

- **Added a "Mesh Trends" view to the Tools sidebar** with two tabs, Live and
  Historical (default Historical, remembered per-device in localStorage under
  `rtfm-mesh-trends-tab`). It consolidates the two previously separate stats
  surfaces:
  - **Historical tab** hosts every block relocated from the removed Settings >
    Statistics section (`MeshTrendsHistoricalPanel`): network / message / activity
    counts, packet totals, per-broker MQTT stats, packets-per-hour (72h),
    path-hash width (24h), region-scope adoption (24h), busiest channels, and the
    noise-floor chart. Data still comes from `GET /api/statistics` (unchanged).
  - **Live tab** hosts the session stats that used to be built into the raw packet
    feed (`PacketFeedStatsPanel`): coverage, time-range selector, per-minute /
    unique-source / decrypt-rate / path / neighbour tiles, the traffic timeline,
    and the ranked type/route/hop/RSSI and neighbour lists. It reads the app-wide
    `rawPacketStore` session, so it stays populated regardless of which view is
    open.
- **Removed the Statistics section from Settings** (`SettingsStatisticsSection`
  deleted; `statistics` dropped from `SettingsSection`, the section order, labels,
  icons, and the URL-hash settings-section list). Old `#settings/statistics`
  deep-links now fall back to the default settings section.
- **Slimmed the raw packet feed**: the Show/Hide stats drawer and the stats
  `<aside>` are gone, and the recharts dependency and stat sub-components moved out
  with them. The feed keeps its list, hex/hop-width Filters modal, per-packet
  inspector, and signal audio.
- **Promoted "Analyze Packet" to its own Tools view** (`AnalyzePacketView`),
  placed after the packet feed. The paste-a-hex inspector body was extracted into
  a shared `RawPacketPasteInspector` reused by both the standalone view and the
  existing packet-detail dialog; the feed's Analyze button was removed.
- Charts keep interactive zoom/pan/hover: the historical noise-floor and
  packets-per-hour charts retain their `ZoomableChart` wrapping; ranked/categorical
  bars keep hover only (no zoom).
- Sidebar: two new reorderable/hideable tool rows (`mesh-trends`, `analyze`);
  routing (`#mesh-trends`, `#analyze`) restores on refresh and back/forward.
- i18n: added `nav_mesh_trends`, `nav_analyze_packet`, `mesh_trends_tab_live`,
  `mesh_trends_tab_historical`, `common_loading_mesh_trends`,
  `common_loading_analyze_packet` (EN/NL/DE); removed the now-unused
  `settings_section_statistics`.
- Tests: new `meshTrendsView`, `packetFeedStatsPanel`, and `analyzePacketView`
  suites; the raw-feed and settings-modal suites were trimmed of the relocated
  behaviour; startup-hash restore cases added for both new views.
- Gates green (rebased on #137): frontend tsc / eslint (0 errors) / prettier /
  vitest (1622) / build. No backend changes and no migration.

## Update 2026-09-19 (Manual location overrides show in paths, fix/manual-location-in-paths)

### Map + advert-links (backend + frontend)
- **A manual location override now places a node in the map's link/path layers,
  not just as a marker.** A repeater/node with only a manual override (no
  advertised GPS) already showed as a map marker (via `getEffectiveLocation`)
  but was dropped from every path/link, because both link resolvers still read
  the raw advertised `lat`/`lon`.
- Backend: `AdvertLinksRepository.located_nodes()`
  (`app/repository/advert_links.py`) now resolves the effective location
  (advertised-wins, manual-fallback, `(0, 0)` treated as unset) via a new
  `_effective_latlon` helper, so a manual-only contact is a valid advert-link
  edge endpoint and `GET /packets/advert-links` draws edges to it.
- Frontend: `MapView`'s link-coordinate resolver now delegates to a new pure
  `resolveNodeCoord` in `utils/pathUtils.ts` (uses `getEffectiveLocation`
  instead of raw `lat`/`lon`), so the liveness-links layer and packet-path
  pulses include manual-only nodes.
- Frontend: the "Discover nodes" packet-reveal path (`resolvePacketContacts` in
  `MapView`) now gates on the effective location via a new `hasEffectiveLocation`
  helper, so a manual-only node is revealed by packet playback in discovery mode
  too (was advertised-only).
- Tests: 4 new backend cases (`tests/test_advert_links_endpoint.py`, incl. an
  endpoint test asserting a manual-only node is a drawn path edge endpoint) and
  11 new frontend cases (`src/test/effectiveLocation.test.ts` for
  `resolveNodeCoord`, `src/test/resolvePacketContacts.test.ts` for discovery
  reveal).
- Gates green: backend ruff / ruff format / pyright / pytest (2123); frontend
  eslint (0 errors) / prettier / vitest (1613) / build.

## Update 2026-09-18 (Interactive chart zoom/pan, feat/chart-zoom-scaling)

### Time-series charts (frontend)
- **Charts now zoom and pan like the DutchMeshCore-Observers charts.** Scroll
  (wheel/trackpad) zooms the visible x-window toward the cursor, drag pans it,
  and double-click resets to the full range. Ported from
  `DutchMeshCore-Observers/web/js/lib/svgchart.js` (`barViewClamp` +
  `bindTimeZoom`), generalized to an arbitrary `[min,max]` domain.
- The interaction math lives in one pure, unit-tested module
  (`frontend/src/lib/chartZoom.ts`: `clampWindow` / `zoomAtFraction` /
  `panByFraction`), driven by two adapters so both chart systems behave
  identically:
  - `useChartZoom` hook + `ZoomableChart` wrapper for the Recharts charts
    (controls a numeric `XAxis` `domain` + `allowDataOverflow`).
  - `SvgZoomFrame` for MyNodeView's custom inline SVG charts (index-space
    window; slices `bins` to the visible range).
- **Each graph has its own independent zoom window** (`ZoomableBinChart` for the
  custom-SVG charts): zooming one chart no longer moves the others.
- Applied to: repeater telemetry history and neighbor-signal charts, the
  contact activity + telemetry-history charts, the Settings > Statistics area
  charts, and **all** My Node charts - bytes / packets / packets-by-type / SNR /
  RSSI / noise-floor / airtime / battery (the line charts included).
- **Airtime utilization chart now auto-scales its Y axis** to the visible peak
  (nice 1/2/5x10^k bound, capped at 100%) instead of always showing a full
  0-100% range, so low utilization is readable (`niceCeilPct`).
- New i18n key `chart_zoom_hint` (EN/NL/DE) shown as the chart tooltip.
- Gates green (tsc, eslint 0 errors, prettier, 1600 vitest incl. new
  `chartZoom` + `SvgZoomFrame` tests, vite build). Runtime-verified in the live
  build: wheel-zoom narrows a chart toward the cursor while its neighbours stay
  put (independent windows), drag pans, double-click resets, the line charts
  (SNR/RSSI/noise/airtime/battery) zoom, and the Airtime axis auto-scales
  (e.g. 0-5% instead of 0-100%).
- Not included (follow-up): the radar view (tracked separately).

## Update 2026-09-18 (Per-favorite-group sort, feat/favorites-per-group-sort)

### Sidebar favorites (frontend + backend)
- **Each favorite sub-group now has its own sort toggle.** Previously the
  Favorites section had a single recent/alpha toggle applied to every group.
  That toggle is removed from the parent Favorites header; instead each visible
  sub-group header (Favorite Channels / Companions / Repeaters / Rooms / Sensors)
  gets its own recent (⏱) / alpha (A-Z) toggle, and each group's rows are sorted
  independently by that group's order
  (`frontend/src/components/Sidebar.tsx`: per-group sorting in the favorites
  memo, `handleFavoriteGroupSortToggle`, generalised sort control in
  `renderSectionHeader`). Reuses the existing `chat_sort_*` i18n keys, so no new
  strings.
- **Per-group sort orders persist server-side** in `app_settings` so they sync
  across devices, matching how the favorites drag-order and hidden overlay moved
  server-side (migrations `_093`/`_094`). New column
  `sidebar_favorite_sort_orders` (migration **`_095`**, `LATEST_SCHEMA_VERSION`
  bumped 94 → 95), a typed `SidebarFavoriteSortOrders` model (mirrors
  `SidebarHidden`), repository read/parse + update passthrough, and the
  `PATCH /api/settings` request field. Empty object / unknown values reconcile to
  all-`recent` on the client (`resolveFavoriteSortOrders` in
  `frontend/src/utils/sidebarLayout.ts`).
- Gates green: backend `ruff check`/`ruff format --check`, migration + settings
  API tests (119 passed); frontend tsc, eslint, prettier, `vitest run` (1588
  passed incl. new per-group-sort and resolver tests) and `vite build`. Runtime
  against the live app NOT observed.

## Update 2026-09-16 (Analyzer channel help text + neon-node parity, feat/analyzer-channel-help-text)

### Settings > Database (frontend)
- The "External Analyzers" description now documents the channel-URL placeholders
  `{name}` and `{channel}` alongside the existing `{pubkey}` and `{hash}`, as the
  same `<code>` chips, so all three template fields are explained
  (`frontend/src/components/settings/SettingsDatabaseSection.tsx`; new i18n keys
  `settings_db_analyzer_desc_channel_mid` / `_channel_or`, reworded prefix/mid/suffix
  in EN/NL/DE). Follow-up to the per-channel analyzer link feature (#132).

### Map neon nodes (bugfix)
- **Neon nodes are clickable again.** Enabling "Neon nodes" replaced the flat GL
  circle layer's visuals with a deck.gl overlay, but it did so by setting the
  circle layer to `visibility:'none'`, which also removes it from hit-testing, so
  clicking a neon node no longer opened the info popup. The flat `rt-nodes` layer
  is now kept rendered (transparent, `circle-opacity`/`circle-stroke-opacity` 0)
  instead of hidden, so it still hit-tests and node clicks work in neon mode
  (`frontend/src/map/layers/nodesLayer.ts`).
- **Neon nodes honour the node-colour picker / legend.** The neon core drew a
  fixed dark rim and ignored the per-type role colours, so it didn't match the
  legend or the "Node colors by role" picker. The core ring now encodes node type
  via `roleColors` (same source as the flat layer's stroke and the legend); the
  overlay gained `setRoleColors`, wired in `MapView` on create and on change
  (`frontend/src/map/layers/neonNodesLayer.ts`, `frontend/src/components/MapView.tsx`).
- Gates green (tsc, eslint, prettier, 1586 vitest incl. new neon unit tests).
  Runtime-verified on the live map: clicking a neon node opens its info popup, and
  nodes render with recency-tier fill + type-coloured rings.

## Update 2026-09-16 (Per-channel analyzer link, claude/channel-analyzer-links)

### Channel info panel (frontend + backend)
- The per-channel info/stats panel now shows an **"Open channel on <site>"**
  button for each configured analyzer that has a channel URL template, opening
  the channel on that external analyzer in a new tab
  (`window.open(..., '_blank', 'noopener,noreferrer')`). Mirrors the existing
  per-contact "Look up on <site>" action
  (`frontend/src/components/ChannelInfoPane.tsx`, wired via
  `channelInfoPaneProps.analyzerSites` in `frontend/src/App.tsx`).
- Added an optional **`channel_url_template`** to analyzer sites. It supports a
  `{name}` placeholder (channel display name, incl. leading `#` for hashtag
  channels) and/or a `{channel}` placeholder (channel key); the value is
  URL-encoded. New helper `buildChannelLookupUrl()`
  (`frontend/src/utils/analyzerLink.ts`).
- The six built-in analyzer presets ship with verified channel templates: the
  four DMC-analyzer sites (meshcore-analyzer.eu, Cornmeister, MeshCoreNetz,
  MeshDresden) use `#channels?channel={name}`, on8ar uses `#/channels/{name}`,
  and MC-Radar uses `/group-messages?channel={name}`
  (`frontend/src/components/settings/handyInfo.ts`). All six address channels by
  name; none use the key.
- Both analyzer-site editors gained a Channel URL template field: the Handy Info
  Configure dialog (`SettingsHandyInfoSection.tsx`) and the Settings > Database
  analyzer-sites editor (`SettingsDatabaseSection.tsx`, which now also preserves
  an existing channel template when other fields are edited).
- Backend: `AnalyzerSite`, `HandyInfoOverride`, and `HandyInfoCustomEntry` gain
  `channel_url_template`; the settings router validates it is an http(s) URL
  containing `{name}` or `{channel}` (`app/models.py`, `app/routers/settings.py`).
  No DB migration: `analyzer_sites` is a JSON column.
- Gates green: 1584 vitest, backend settings suite (incl. 3 new tests), tsc,
  eslint, prettier, ruff check/format, vite build. Runtime-verified against a
  throwaway backend on a copied live DB: the button renders in the real Public
  channel panel and opens `https://meshcore-analyzer.eu/#channels?channel=Public`.

## Update 2026-09-16 (Favorites always split by type, feat/favorites-always-grouped)

### Sidebar Favorites (frontend)
- The Favorites section is now **always** split into its type groups (Channels,
  Companions, Repeaters, Room Servers, Sensors), at every sort level - not only in
  the former "by type" sort modes. The Favorites sort toggle is now a plain
  recent <-> alpha 2-way cycle (like every other section) that orders items
  *within* each group; the `type-recent`/`type-alpha` modes are retired and any
  persisted value is normalised to recent/alpha
  (`frontend/src/components/Sidebar.tsx`, `frontend/src/utils/conversationState.ts`
  `FAVORITES_SORT_CYCLE`). Frontend gates green (lint, prettier, tsc, 1563 vitest,
  build).

## Update 2026-09-15 (Favorites type separation + reorderable groups, sidebar orders in DB, claude/favorites-separation-ordering-df44aa)

### Sidebar Favorites (frontend)
- Split the Favorites section (in "by type" sort mode) into five type groups:
  Channels, Companions, Repeaters, Room Servers, and a new **Sensors** group.
  Classification now uses the shared `contactPillFor()` helper instead of the
  ad-hoc `favoriteTypeRank`, so favorited sensors are no longer folded into
  Companions (`frontend/src/components/Sidebar.tsx`).
- Added a **Favorites Order** drag list to the Customize-sidebar panel; the five
  favorite groups render in the user's chosen order.
- Added a per-entry **show/hide toggle** (eye icon) to every Customize-sidebar
  list (sections, tools, favorite groups). Hidden entries are omitted from the
  sidebar but stay listed (greyed) in the Customize panel so they can be
  re-shown; visibility persists server-side in `app_settings.sidebar_hidden`
  (migration `_094`).

### Sidebar order persistence (backend + frontend)
- Moved the three sidebar drag orders (section, tool, favorites-group) from
  localStorage to `app_settings` so they sync across devices, reversing migration
  `_051`. New migration `_093` adds `sidebar_section_order`, `sidebar_tool_order`
  and `sidebar_favorites_order` (JSON-array TEXT). A one-time client shim migrates
  any existing localStorage orders to the server. Rail-collapse, per-section sort
  mode, and collapse states remain client-local
  (`app/migrations/_093_add_sidebar_orders.py`, `app/repository/settings.py`,
  `app/routers/settings.py`, `app/models.py`, `frontend/src/hooks/useAppSettings.ts`,
  `frontend/src/utils/sidebarLayout.ts`).
- Hidden-entry visibility (above) shares the same server-persistence path; the
  DragList component gained an optional eye/eye-off toggle reused by all three
  lists (`app/migrations/_094_add_sidebar_hidden.py`,
  `frontend/src/components/sidebar/DragList.tsx`).

## Update 2026-09-15 (Restore My Node / Mesh Health / Channel Registry on refresh, claude/page-refresh-navigation-713850)

### Navigation (bugfix)
- Refreshing the page (or using browser back/forward) while on **My Node**,
  **Mesh Health**, or **Channel Registry** no longer drops the user back to the
  Public channel. These views already wrote their URL hash (`#node`,
  `#mesh-health`, `#channel-registry`), but the startup resolver
  (`useConversationRouter` phase 1) and the popstate handler
  (`resolveConversationFromHash`) had no cases for those hash types, so they fell
  through to the Public-channel default. Added the three missing cases in both
  places (`frontend/src/hooks/useConversationRouter.ts`). Frontend gates green
  (lint, prettier, tsc, build, vitest incl. new App-startup and popstate tests in
  `frontend/src/test/appStartupHash.test.tsx`).

## Update 2026-09-15 (My Node RX airtime via OpenHop REST, claude/node-rx-tx-zero-rx-feaaa3)

### My Node airtime chart (backend)
- Fixed RX airtime always reading 0 on OpenHop nodes. Root cause is upstream:
  OpenHop's companion `STATS_RADIO` frame hardcodes `rx_air_secs = 0` (it tracks
  RX airtime internally but never reports it over that frame), so the local
  cumulative-counter path never sees RX. When the connected node is detected as
  OpenHop **and** the OpenHop REST API is configured, `/statistics/airtime/range`
  now sources TX/RX from OpenHop's `/api/airtime_chart_data` (real per-packet
  time-on-air from its packet DB, RX included), mapping the pre-bucketed
  `rx_ms`/`tx_ms` to the existing `{timestamp, tx_pct, rx_pct}` chart shape. Any
  failure, an unconfigured API, unknown radio params, or a non-OpenHop node fall
  back silently to the local `airtime_history` computation, so nothing changes
  for other radios (`app/routers/statistics.py`,
  `app/services/openhop_api.py::airtime_chart_data`,
  `app/services/airtime_util.py::map_openhop_airtime_buckets`).
- Corrected the chart's caption (`node_chart_airtime_note`, EN/NL/DE): it claimed
  RX airtime was "estimated per parsed packet" (there was no such estimation) and
  now states airtime is reported by the radio (per-packet time-on-air), not
  carrier-sense.
- Tests: mapper unit tests, `OpenHopClient.airtime_chart_data` transport test, and
  endpoint tests for the OpenHop path plus fall-back-to-local on error /
  unconfigured / non-OpenHop. Backend gates green (ruff check + format, pytest);
  frontend i18n parity + build green.

## Update 2026-09-14 (Time-range selector ordering, claude/time-selection-swap-7a724e)

### Time-range selector (UI)
- The shared `TimeRangeSelector` now always renders its main window buttons
  shortest-to-longest by duration, regardless of which slot (`extrasBefore` /
  base / `extrasAfter`) an option came from. This fixes Mesh Health, where the
  `30m` extra was placed before the `20m` base window and read `30m 20m 1h ...`;
  it now reads `20m 30m 1h ...`. Other consumers (Raw Packet Feed, My Node) were
  already ascending and are unchanged. `null`-duration windows sort last
  (`frontend/src/components/TimeRangeSelector.tsx`). Frontend gates green (lint,
  prettier, tsc, vitest); runtime-verified on Mesh Health.

## Update 2026-09-14 (Raw Packet Feed filter modal, claude/filter-modal-bar-declutter-51125e)

### Raw Packet Feed (UI)
- Decluttered the feed header: the payload-type and hop-byte-width checkboxes (and
  their per-item "only" links) moved out of the inline bar into a **Filters** modal
  opened from a single button that shows an **active-filter count** badge. The bar now
  keeps only the hex search, the Filters button, and Autoscroll. The separate mobile
  "Show filters" expand path is gone; mobile opens the same modal.
- Added a **Group repeats by content** toggle to the Filters modal (state + control
  wired here; the grouped-row rendering that collapses the same packet seen across
  different relay paths lands in the follow-up phase).
- Refactor: filter state extracted into a reusable `usePacketFilters` hook and the UI
  into a `PacketFilterModal` component, so a later Packet History view can reuse both
  (`frontend/src/hooks/usePacketFilters.ts`, `frontend/src/components/PacketFilterModal.tsx`).
  New EN/NL/DE strings; frontend gates green (lint, prettier, 1527 vitest, build).

## Update 2026-09-14 (Handy info: links refresh, manual update check, user-managed entries, feat/handy-info-links-refresh)

### Settings > Handy info
- The Handy info section is now split into two tabs: **Configure** (apply-capable
  analyzer presets and region/registry sync sources) and **Links** (open-only
  reference links grouped by category: Community sites, Monitoring & data, Tools,
  Technical, Fun). Requested by Richard.
- Added community/monitoring/tool/technical/fun links: meshcore.io, meshcore.nl,
  dutchmeshcore.nl, meshwiki.nl, mc-spamdetector.nl, analyser.meshwiki.nl,
  observers.dutchmeshcore.nl, triangulator.dutchmeshcore.nl, rx.mesh-hunter.eu,
  the MeshCore protocol spec (swaits.github.io/meshcore-spec), and zweerbericht.nl.
- **User-managed entries**: add, edit, hide, and delete both built-in and custom
  entries (links or apply-capable presets). Built-ins stay defined in code and are
  layered with a persisted overlay (per-id overrides + hidden flag + custom list),
  so a released change to the built-ins still reaches users who have customized;
  "Reset to defaults" clears the overlay. Persisted server-side in a new
  `handy_info` app-settings column (migration `_092`), mirroring `analyzer_sites`.

### Settings > About
- Added a manual **refresh update-check** button next to the commit hash. The
  `/update-status` endpoint gained a `?force=true` that bypasses the 6-hour
  in-memory cache and re-queries the GitHub compare API; the button toasts the
  result (up to date / update available) and is disabled while in flight.

### Backend / migrations
- New `HandyInfoSettings`/`HandyInfoOverride`/`HandyInfoCustomEntry` models and
  `AppSettings.handy_info` field, validated in the settings PATCH handler (http(s)
  URLs; analyzer templates require `{pubkey}`/`{hash}`; category/group/apply-kind
  consistency; duplicate-id rejection). Migration `_092_add_handy_info`
  (`TEXT NOT NULL DEFAULT '{}'`); `LATEST_SCHEMA_VERSION` bumped to 92.

## Update 2026-09-14 (OpenHop management panes: Update, CAD, System, Transport, MQTT, feat/openhop-remaining-mgmt)

### OpenHop (Surface B management)
- Completes the OpenHop REST-management surface begun in PR #108. The
  detection-gated OpenHop settings section now uses a two-row sub-nav: a **Node**
  row (Config, System, Update, CAD) and a **Mesh** row (Policy, Plugins,
  Transport, MQTT). All new panes are additive REST proxies through
  `/api/openhop/*`; no database migration, no config change (the API URL + token
  from migration `_087` are reused). Every route is fail-closed via
  `_require_client` (409 unless the node is detected as OpenHop and a URL + token
  are configured).
- **Update (OTA)** pane: installed/latest version, release-channel selector,
  changelog, and an install that is **confirm-gated** (it triggers a real pip
  upgrade + service restart on the node). Install progress streams live over SSE
  (`/api/openhop/update/progress`).
- **CAD calibration** pane: manual CAD checks with detection metrics, a live
  calibration stream (SSE), and a **confirm-gated** save of calibrated
  peak/min thresholds. Meaningful detection metrics require real LoRa RF
  hardware; against a no-radio node the checks report no detections.
- **System / Hardware** pane: CPU, memory, disk, and uptime tiles from the
  node's psutil stats (auto-refreshed), with a collapsible read-only analytics
  section (packet, packet-type, and noise-floor stats). Requested by Richard.
- **Transport keys + neighbour scopes** pane: list/create transport keys
  (delete is **confirm-gated**), view this node's served scopes and per-neighbour
  learned scopes, and query one neighbour's scopes on demand.
- **MQTT config** pane: MQTT runtime status (read-only), a **confirm-gated**
  write of the whitelisted MQTT observer fields (owner, email, IATA code, status
  interval), and a **confirm-gated** "publish neighbours now" (an outward RF
  cycle that takes minutes).
- Backend: new `OpenHopClient` methods per endpoint (`app/services/openhop_api.py`)
  and gated proxy routes incl. two new SSE passthroughs
  (`app/routers/openhop.py`), all tested with `httpx.MockTransport`. Frontend:
  new panes under `frontend/src/components/settings/openhop/{update,cad,system,transport,mqtt}/`
  with vitest coverage. New `openhop_*` strings translated in EN/NL/DE.

## Update 2026-09-14 (Map: neon nodes, line/arc thickness)

### Map
- New **Neon nodes** toggle in the map Display panel. When on, nodes render as a
  deck.gl halo + bright core (the "neon" look), replacing the flat GL circles;
  the existing packet glow supplies the per-node activity pulse. The flat circle
  layer is hidden while neon is on and the node labels stay on top either way.
  Off by default, per-device (`frontend/src/map/layers/neonNodesLayer.ts`,
  wired through `MapView`; the flat layer gains `setCirclesVisible`).
- New **Packet arc width** and **Link line width** sliders (0.5-4x) in the same
  panel. Arc width multiplies the deck.gl packet-arc width; link width scales the
  liveness and advert link line widths. Both persist per-device
  (`packetDeckOverlay.setArcWidthScale`, `linksLayer`/`advertLinksLayer`
  `setWidthScale`). New strings `map_neon_nodes_label`, `map_arc_width_label`,
  `map_link_width_label` (EN/NL/DE).

## Update 2026-09-14 (Map node labels fixed on vector basemaps)

### Map
- Node name / ID-tag labels now render on the default Nova (and other
  OpenFreeMap vector) basemaps. The label layer requested a multi-font stack
  (`Noto Sans Regular,Open Sans Regular,sans-serif`); MapLibre asks the basemap
  glyph server for that whole comma-joined stack as one key, and the servers we
  use (OpenFreeMap for vector, openmaptiles for raster) only serve pre-generated
  single fonts, so the request 404'd and the labels silently vanished. The layer
  now requests the single font `Noto Sans Regular`, which both servers provide
  (`frontend/src/map/layers/nodesLayer.ts`, exported as `NODE_LABEL_FONT` with a
  regression test).

## Update 2026-09-14 (CRT phosphor themes + universal screen effects)

### Chat / UI
- The four CRT phosphor colours are now first-class themes in the theme picker
  (both the navbar "Color Scheme" dialog and Settings > Customisation): **CRT
  Green**, **CRT Amber**, **CRT White**, **CRT Blue**. Selecting one applies its
  monochrome phosphor palette.
- The CRT screen effects (scanlines, phosphor glow, screen curvature, flicker)
  became a theme-independent overlay shown as toggles beneath the theme grid.
  They now work on top of any theme, not only the CRT ones. Defaults follow the
  active theme: on under a CRT theme, off otherwise; an explicit toggle persists
  across themes. The phosphor glow tints to `--crt-phosphor`, which CRT themes
  set to their hue and other themes fall back to `--primary`.
- The "tint the map to the CRT colour" toggle moved into the same panel; it acts
  only while a CRT theme is active (it needs a phosphor hue) and Nova Dark is the
  chosen basemap.
- The retired single `crt` theme + separate phosphor picker are gone. A saved
  `crt` theme is migrated once to the matching `crt-<phosphor>` theme id.
- Files: `frontend/src/utils/{crt,theme}.ts`, `frontend/src/themes.css`,
  `frontend/src/index.css`, `frontend/src/components/settings/CrtEffects.tsx`
  (replaces `CrtSettings.tsx`), `frontend/src/components/StatusBar.tsx`,
  `frontend/src/components/settings/SettingsLocalSection.tsx`,
  `frontend/src/map/MapSurface.tsx`. i18n: dropped the CRT enable/phosphor keys,
  kept the effect/map keys (EN/NL/DE).

## Update 2026-09-14 (Node icons on top of 3D buildings, claude/node-icon-building-layer)

### Map
- With the 3D building layer enabled, a node icon whose position falls inside a
  building footprint is no longer hidden behind the extrusion. The buildings
  layer is now inserted (or re-seated) just below the node/overlay layers so
  node circles, labels, and external-node markers always draw on top
  (`frontend/src/map/engine/buildings3D.ts`). Buildings still render above the
  basemap; only the map overlays are lifted above them.

## Update 2026-09-14 (Hide nodes reporting wrong location, fix/hide-wrong-location-nodes)

### Map
- New opt-in map toggle "Hide nodes reporting wrong location" (its own FAB
  panel, off by default, stored per-device). When on, it hides any node whose
  nearest resolved advert-link neighbour is more than 300 km away, since mesh RF
  range cannot realistically span that distance. Nodes with no resolvable
  neighbour to measure against are kept visible (fail-open), and the
  focused/searched node is always exempt. Hidden nodes also drop their advert
  arcs so no dangling link remains. New pure helper
  `frontend/src/map/wrongLocation.ts` (`computeWrongLocationKeys`,
  `WRONG_LOCATION_MAX_NEIGHBOR_KM = 300`); wired into `MapView.tsx`
  `mappableContacts`. New strings `map_hide_wrong_location_label` /
  `map_hide_wrong_location_help` translated in EN/NL/DE.

### Backend
- `AdvertLinksRepository.located_nodes()` now excludes the `(0, 0)` sentinel
  (unset GPS, Atlantic Ocean) from the advert-links graph for both contacts and
  external analyzer nodes, so those nodes no longer create bogus RF edges. This
  applies unconditionally, independent of the map toggle
  (`app/repository/advert_links.py`).

## Update 2026-09-13 (Sidebar back-to-top button, feat/sidebar-back-to-top)

### Chat / UI
- The expanded sidebar conversation list now shows a floating "back to top"
  button in its bottom-right corner once the list is scrolled down past ~300px.
  Clicking it smooth-scrolls the list back to the top. It stays hidden at the
  top and on lists too short to scroll, and is also available in the mobile
  drawer. New string `nav_back_to_top` translated in EN/NL/DE
  (`frontend/src/components/Sidebar.tsx`).

## Update 2026-09-13 (Mention & DM notification sound, feat/notification-sound-mentions)

### Chat / UI
- New optional notification sound that plays when you are @mentioned in a
  channel or receive a direct message. Off by default; enabled from
  Settings > Local Configuration, which also offers a sound picker (five bundled
  presets plus an uploaded custom sound), a volume slider, and a Test button.
  The sound is suppressed while you are actively viewing that same conversation
  with the tab focused, and respects muted channels. A per-conversation "mute
  mention sound" toggle lives in the conversation header's notification dropdown
  (channels and DMs), stored per-device. New strings are translated in EN/NL/DE.
- Bundled preset sounds ship under `frontend/public/sounds/` (ID3 tags
  stripped). Custom uploads accept mp3/wav/ogg/m4a/aac up to 256 KB.
- Limitation: browser autoplay policy may block the very first sound on a tab
  that has never received a user interaction; any click/keypress (including the
  Test button) unlocks playback for the session.

### Backend
- Migration `_090` adds `mention_sound_enabled`, `mention_sound_choice`, and
  `mention_sound_volume` to `app_settings`, plus a single-row `mention_sound`
  table holding the uploaded custom sound (BLOB + metadata) so the blob stays
  out of the `GET /api/settings` payload (only its metadata is surfaced).
- New endpoints `POST/GET/DELETE /api/settings/mention-sound` upload, stream,
  and clear the custom sound (256 KB cap, audio type validation). Uploading sets
  the choice to `custom`; deleting resets it to a preset (feat/notification-sound-mentions)

## Update 2026-09-13 (airtime chart, unified time selector, raw-feed history)

### My Node
- New "Airtime utilization" chart on the My Node activity grid: two lines (RX %
  and TX %) over the selected window, 0-100%. The companion firmware already
  reports cumulative TX/RX airtime seconds in the `STATS_RADIO` frame; those
  counters are now persisted every 60s (`airtime_history` table, migration 088)
  and served as per-bin utilization from `GET /api/statistics/airtime/range`,
  computed from adjacent-sample deltas so a radio reboot (counter reset) or a
  disconnect gap does not spike the graph (`app/services/airtime_util.py`,
  `app/repository/airtime_history.py`, `frontend` `AirtimeLineChart`). Note: RX
  airtime is the firmware's per-packet estimate for parsed packets, not a
  carrier-sense busy timer.

### Time-range selection (all analytics pages)
- Unified the four independent time selectors behind one shared component
  (`frontend/src/components/TimeRangeSelector.tsx`, options in
  `frontend/src/utils/timeRanges.ts`) with a common base set
  `20m 1h 3h 6h 12h 24h 48h 3d 7d 14d 30d + Custom (From/To/Apply)`. Each page
  keeps its extras: My Node keeps `1y`; Mesh Health keeps `30m`; Map keeps `All`
  (its presets now derive from the shared base set) and its single "since"
  datetime custom; the Raw Packet Feed keeps its short live windows (`1m/5m/10m`)
  and `session`.
- The selected window (and custom range) is now remembered per page in
  localStorage (`frontend/src/utils/timeRangePreference.ts`; keys
  `rtfm-mynode-window`, `rtfm-meshhealth-window`, `rtfm-rawfeed-window`; Map's
  existing `remoteterm-map-since` now also stores the custom value).

### Raw Packet Feed
- The stat breakdowns can now be shown historically from the database for the
  base windows (up to 30d), not just the in-memory session ring. Route type,
  hop count, hop-byte-width, and the path signature are parsed from each packet's
  header at ingest (no decryption) and persisted on `raw_packets` (migration 089,
  populated at ingest and backfilled for existing rows). A new
  `GET /api/packets/raw-feed-stats` computes the payload/route/hop/hop-byte-width
  /RSSI-bucket breakdowns and counts server-side (`app/services/raw_feed_stats.py`,
  `app/services/packet_decoded_fields.py`). Short/live windows and `session`
  still use the in-memory snapshot; neighbor, timeline, and unique-source cards
  remain live-only (they need decryption) and are noted as such in DB mode.
- New i18n keys for the shared selector labels and the raw-feed historical note
  (en/nl/de).
## Update 2026-09-13 (Per-broker MQTT statistics, feat/mqtt-stats-per-broker)

### Chat / UI
- The Statistics page (Settings > Statistics) gains an MQTT Brokers table, shown
  only when at least one MQTT broker is active. Each row reports the broker name
  and type, connection status (with last error), and cumulative counts of
  messages published, publish failures, and reconnects. New strings are
  translated in EN/NL/DE (feat/mqtt-stats-per-broker)

### Backend
- MQTT publishers now track per-broker publish counters. `BaseMqttPublisher`
  counts messages published, publish failures, and reconnects in memory
  (incremented on the existing publish and reconnect paths, no hot-path DB
  writes) and flushes them as cumulative totals (`baseline + session`) to the
  new `fanout_mqtt_stats` table on the ~60s connection wake and on stop, so
  counts survive restarts. `GET /api/statistics` gains an `mqtt_brokers` field
  (per active MQTT module) via `FanoutManager.get_mqtt_stats()`; a broker's stats
  row is removed when its fanout config is deleted (feat/mqtt-stats-per-broker)

### Database
- Migration `_091_create_fanout_mqtt_stats` adds the `fanout_mqtt_stats` table
  (`config_id` PK, `messages_published`, `publish_failures`, `reconnects`,
  `updated_at`); `LATEST_SCHEMA_VERSION` bumped to 91 (feat/mqtt-stats-per-broker)

## Update 2026-09-13 (OpenHop API token hardening, feat/openhop-detection)

### Security
- The OpenHop REST API token is now write-only. `GET /api/settings` (and every
  other endpoint that returns settings) no longer includes `openhop_api_token`;
  it is masked to null on serialisation via a model field serializer, while
  internal reads and column-based storage are unaffected. A computed
  `openhop_api_token_set` boolean reports whether a token is stored without
  exposing it. `PATCH /api/settings` now keeps the current token when the field
  is sent blank and only updates it when a non-empty value is provided; the
  Settings > OpenHop token input is write-only (starts empty, leave blank to
  keep). Clearing the URL still disables management (feat/openhop-detection)

## Update 2026-09-13 (OpenHop Config pane, feat/openhop-detection)

### Chat / UI
- OpenHop settings gain a third sub-nav tab, Config (after Policy and Plugins),
  shown only when the connected node is detected as OpenHop and an API URL +
  token are configured. It mirrors OpenHop's config page: validate the node
  config (errors/warnings), switch operating mode (forward / monitor / no_tx),
  edit radio parameters (frequency/bandwidth/SF/coding-rate/TX-power/node-name)
  with a preset selector that prefills the form, and back up / restore the full
  config. Radio edits and restore are guarded by a confirm; radio and hardware
  changes surface a restart-required notice with a Restart-node button. Backup
  downloads redacted JSON by default with an opt-in full backup that includes
  secrets (warned). New strings are translated in EN/NL/DE (feat/openhop-detection)

### Backend
- New gated proxy endpoints under `/api/openhop/config/*` (export, validate,
  hardware_options, presets, mode, radio, import, restart) delegate to new
  `OpenHopClient` methods. Fail-closed like the other OpenHop panes: 409 unless
  the node is OpenHop and a URL + token are set; the token is never returned.
  All config endpoints return HTTP 200 with a `success` flag, so the proxy uses
  `_relay` (transport failures map to 502). No migration (feat/openhop-detection)

## Update 2026-09-13 (water-drip audio, CRT section, map tint)

### Packet feed / audio
- New "Water drip" theme for the raw packet feed's per-packet signal audio,
  alongside Geiger and sonar. Each drip is a downward sine "ploop"; the drop's
  depth (base resonant frequency) is chosen by packet type, so a TRACE reads as
  a deep plunk and an ACK as a tight, high plink (`WATER_DRIP_TONES` in
  `frontend/src/utils/signalAudioCore.ts`; `playWaterDrip` in
  `frontend/src/lib/signalAudioEngine.ts`). SNR and per-click jitter still nudge
  the pitch so a burst stays organic. Persisted per-browser like the other audio
  settings.

### Customisation / UI
- CRT controls (enable, phosphor colour, screen effects) are now grouped into a
  single bordered section in Settings -> Customisation instead of sitting as
  loose settings between the theme picker and branding
  (`frontend/src/components/settings/CrtSettings.tsx`).
- New CRT option "tint the map to the CRT colour": recolours the Nova Dark map
  basemap to the selected phosphor hue (green/amber/blue) or greyscale (white),
  applied only while Nova Dark is the selected map layer. Off by default, stored
  per-browser (`remoteterm-crt-map-tint`), and updates live when the phosphor or
  the toggle changes. Implemented as a vector-palette recolour keyed per colour
  so overlays (nodes, routes) are not tinted (`recolorNovaTinted` in
  `frontend/src/map/engine/novaRecolor.ts`; `novaBasemap` in
  `frontend/src/map/engine/basemaps.ts`; wiring in
  `frontend/src/map/MapSurface.tsx`).
- New i18n keys (`packet_sound_theme_waterdrip`, `settings_crt_map_legend`,
  `settings_crt_map_tint`, `settings_crt_map_tint_hint`) added to EN/NL/DE.

## Update 2026-09-13 (Mesh Health Requests panel)

### Chat / UI
- Mesh Health page gains an Adverts/Requests pill in the header. "Adverts" is
  the existing view (advert-frequency health); "Requests" is a new single-node
  view of REQUEST / ANON_REQUEST / RESPONSE traffic this node has heard over RF:
  stat tiles (requests, flood, direct, responses heard), a flood-vs-direct and
  a request-type split, a request-volume-over-time chart, and a top
  sender→target pair table (1-byte peer hashes shown as raw hex, not resolved
  to names). Both views share the time-window selector and refresh. Modelled on
  the EU Meshcore Analyzer request-health tab but reframed honestly for one
  connected node: it makes no answered/unanswered ("wasted") judgment, because a
  response routed around this node is never heard here.
- `MeshHealthView` refactored into a shell plus `MeshAdvertsPanel` /
  `MeshRequestsPanel`, with shared primitives in `meshHealthShared.tsx`.

### Backend
- New `GET /packets/request-traffic?start_ts&end_ts` endpoint aggregates
  REQUEST/RESPONSE traffic from `raw_packets` (filtered by `payload_type`,
  parsed for route type and src/dest hash) into totals, a time-bucketed series,
  and top src→dest pairs. Aggregation lives in `app/repository/request_traffic.py`.
- Migration `_086` adds a `(payload_type, timestamp)` index on `raw_packets` for
  the request-traffic window scan.
## Update 2026-09-13 (live packet map with replay)

Branch `feat/visualize-packets-live-map`.

### Map / packet visualization
- The map's "Visualize packets" feature is rebuilt on a deck.gl overlay that
  renders curved arcs, traveling pulses, and a node glow strobe, DMC-Observers
  style, in both flat 2D and tilted 3D (replacing the old 2D canvas overlay and
  the 3D-only arc overlay). Arcs are coloured by SNR (amber to blue to green)
  and fade with age; pulses ride the arc bow and are coloured by packet type.
- Packet paths are now resolved solely through the canonical
  `packetNetworkGraph` (single authority), fixing the previously inaccurate
  ad-hoc path resolver. As a solo observer, the hop we physically heard (the
  segment touching our node) is drawn solid/witnessed and the inferred upstream
  hops are faint; an unresolved hop is bridged rather than dropped to (0,0).
- New VCR-style playback bar: play/pause, speed (0.5x-8x), a seekable/clickable
  timeline, a Live button to re-pin to the newest packet, and a look-back
  selector (15m/1h/6h/all) that backfills history on demand via
  `GET /packets/recent?before_ts=`. Keyboard: space, arrows, L.
- New per-feature controls under the "Visualize packets" panel: Pulses and Glow
  toggles, a smoothing Buffer slider (0-12s) that de-clumps bursty arrivals, and
  an optional Geiger-click sound (off by default, with a volume slider).
- The map legend gains a packet-type colour key, an SNR gradient bar, and a
  witnessed-vs-inferred (solid/dashed) line-style key while packets are shown.
- All live packet rendering is derived as a pure function of a virtual clock, so
  replay can seek anywhere without re-running a forward-only scheduler.

### Notes
- No backend changes; reuses the existing `raw_packet` WS stream and the
  `GET /packets/recent` endpoint. Frontend only.
## Update 2026-09-13 (telemetry map overlay)

### Map / UI
- New opt-in map overlay (Overlays group, off by default) showing each node's
  latest telemetry at a glance: a battery icon coloured by level (green/amber/
  red) as the primary encoding, plus a temperature + relative-age badge.
  Readings older than 24h are faded. The overlay is a separate layer and does
  not change node marker colours or labels. While enabled it refreshes every
  60s. Nodes with only temperature (no battery reading) show a neutral marker
  with the temperature badge.

### Backend
- New read-only `GET /contacts/telemetry/latest` returns the latest stored
  telemetry per node (battery volts + temperature + source), merging the
  repeater and contact history tables (newer reading wins on a key collision).
  Backed by new `get_latest_all()` methods on the repeater and contact
  telemetry repositories. No schema change.
- Telemetry received via the `room/status`, `room/lpp-telemetry`, and
  `repeater/lpp-telemetry` endpoints is now recorded to telemetry history and
  forwarded to fanout (MQTT) on receipt, matching the tracked-interval and
  repeater-status / contact-telemetry paths. Telemetry only; messages are not
  forwarded. Shared helpers `_record_and_forward_lpp_telemetry` /
  `_record_and_forward_status_telemetry` in `app/routers/contacts.py`
  (best-effort; a persistence/forward error never fails the response).

## Update 2026-09-13 (map node labels)

### Map / UI
- Map gains a node-label control in the Display group with three states:
  Off (default, unchanged behaviour), Name (advert name, falling back to a
  12-char public-key prefix), and ID tag. The ID tag shows each node's
  public-key prefix sized to the path-hash width observed for that node
  (`direct_path_hash_mode` 0/1/2 -> 1/2/3 bytes -> 2/4/6 hex chars; unknown
  widths default to 1 byte). Labels render only at/above zoom 11 and are
  decluttered by the symbol layer's collision detection. The selected mode is
  persisted per device (`localStorage`). Frontend-only; no API or DB change.

## Update 2026-09-13 (contact annotations)

### Chat / UI
- Contact info pane gains user-editable, DB-stored annotations: free-text
  notes, a free-text owner-info field, an owner pointer to another contact
  (the operator's companion node), and manual fallback GPS coordinates. The
  owner name links to open a direct message; the referenced contact shows an
  "Owned nodes" list of every node that points to it.
- Map: a node with only manual coordinates now appears on the map (advertised
  GPS still wins when present). The node popup shows a notes snippet, an owner
  link, and a "Details" button that opens the full contact info pane.
- Repeater dashboard: the Owner Info pane auto-saves the repeater's reported
  owner string to the contact when none is set, and prompts to override when a
  different value is already saved.

### Backend
- Migration `_085` adds `notes`, `owner_info`, `owner_key`, `manual_lat`, and
  `manual_lon` columns to `contacts`; these are user annotations preserved
  through radio-sync upserts (COALESCE) and never overwritten by adverts.
- New `POST /contacts/{public_key}/annotations` sets any subset of the
  annotation fields (null clears; `owner_key` must reference an existing
  contact) and broadcasts a `contact` WS event.
- `POST /contacts/{public_key}/repeater/owner-info` now auto-fills the stored
  `owner_info` when empty and returns `stored_owner_info` + `owner_info_updated`.

## Update 2026-09-13 (database backup, issue #85)

### Settings / Data management
- In-app database backup added to the Settings database section. A **Download
  backup** button streams a consistent single-file SQLite snapshot produced with
  `VACUUM INTO` (safe against WAL torn writes, unlike a file copy). An optional
  server-side path toggle plus destination directory writes a timestamped
  snapshot to a configured absolute path via `POST /api/backup/save`
  (`GET /api/backup/download` backs the download). Backup only for this slice;
  restore is a documented manual procedure. Adds migration `_084` with
  `backup_to_path_enabled` / `backup_destination_path` in `app_settings`
  (issue #85)

## Update 2026-09-13 (chat entity parsing)

### Chat / UI
- Chat messages can now parse and act on embedded entities, each gated by a
  new server-side setting (synced across devices), under Settings > Local
  Configuration >
  "Chat parsing":
  - Public keys: a 64-hex key resolves to a known contact (opens contact info)
    or, when unknown, shows a "Look up" link to the first configured external
    analyzer site (`chat_parse_pubkeys`, default off)
  - Coordinates: bare `lat,lon`, `PREFIX:lat,lon` (wardriving), and `geo:`
    forms render as a location card; the existing inline map-preview preference
    still governs whether the card shows a mini-map (`chat_parse_coordinates`,
    default off)
  - Clickable links: URLs render as links; can be turned off
    (`chat_linkify_urls`, default on)
  - Link previews: messenger-style OpenGraph preview cards, fetched lazily via
    a new backend endpoint (`chat_url_previews`, default off)
- Message text rendering was refactored onto a single tokenizer
  (`utils/chatEntities.ts`) that unifies mention / URL / #hashtag / pubkey /
  coordinate handling

### Backend
- New SSRF-guarded `GET /api/unfurl` endpoint fetches a URL server-side and
  returns OpenGraph metadata for link previews; rejects non-http(s) schemes and
  private / loopback / link-local / reserved hosts (incl. redirects), caps
  response size and time, and caches results (`app/services/url_safety.py`,
  `app/services/unfurl.py`, `app/routers/unfurl.py`)
- `app_settings` migration `_083` adds `chat_parse_pubkeys`,
  `chat_parse_coordinates`, `chat_url_previews`, `chat_linkify_urls`

## Update 2026-09-13 (map advert-truth links + FAB declutter, PR #101)

### Chat / UI
- Node Map links can now be drawn from the advert paths actually heard (truth)
  rather than only the client-side liveness graph. The Links control gains a
  Liveness / Advert-truth mode switch and a confidence selector (1b+/2b+/3b,
  default 2b+): a hop hash is a truncated public-key prefix, so 1-byte hops are
  ambiguous and wider hops resolve more uniquely. Advert edges encode confidence
  as line width, recency as opacity, and ambiguous edges are dashed (PR #101)
- Node Map floating buttons decluttered from 11 to 6: grouped into Display,
  Filters, and Overlays category buttons (each opening a panel of sections),
  plus a standalone Search button and the 2D/3D and buildings toggles. On mobile
  the button column shifts clear of the sidebar drawer while it is open so it
  stays visible; tablets and desktops with a persistent sidebar are unaffected
  (PR #101)

### Backend
- New read-only `GET /api/packets/advert-links` resolves stored advert paths
  (`advert_events`) into GPS edges by walking each anchored chain and
  disambiguating multi-match hop hashes by nearest-to-previously-resolved,
  resolving hops against local contacts unioned with analyzer nodes
  (`external_map_nodes`). Returns `hop_width`, `count`, `last_seen`, and an
  `ambiguous` flag. No migration (PR #101)

## Update 2026-09-13 (CRT theme + branding)

### Chat / UI
- CRT theme: a retro phosphor-monitor look with green (default), amber,
  white, and blue (C64) phosphor variants and individually-toggleable
  scanline, phosphor-glow, screen-curvature, and flicker effects. Flicker
  respects `prefers-reduced-motion`. Phosphor and effect choices are
  per-device (localStorage); the theme lives in a dedicated CRT section under
  the renamed "Customisation" settings block (was "Color Scheme") (PR #100)
- Branding: customise the navbar name, hide it, and upload a custom icon.
  Stored server-side so it is shared across every device connected to the
  instance. Icon capped at 128 KB (PNG/SVG/ICO/JPEG). Empty name falls back to
  "RemoteTerm"; empty icon falls back to the built-in logo (PR #100)

### Backend
- Migration `_082` adds `brand_name`, `brand_hidden`, and `brand_icon` columns
  to `app_settings`; `PATCH /settings` accepts and validates them (name capped
  at 64 chars, icon type/size checked) (PR #100)

## Update 2026-09-12 (My Node map link)

### Chat / UI
- "My Node" coordinates now open the internal node map centred on the node
  instead of linking out to OpenStreetMap in a new tab

## Update 2026-09-12 (navbar, PR #98)

### Chat / UI
- Navbar public key is shown truncated to the connected radio's
  `path_hash_mode` byte width (1/2/3 bytes = 2/4/6 hex chars) instead of the
  full 64-char key; hover reveals the full key and click still copies it
  (`7f114ec`) (PR #98)

## Update 2026-09-12 (contacts residency, mesh-health direct/flood, emoji, wordlist selector, PRs #92/#94/#95/#96)

Backfilled entries for four PRs that merged after the `#75-#91` umbrella but were
not recorded when they landed.

### Contacts
- Per-contact radio-residency policy (`auto`/`pinned`/`excluded`) so operators
  control which contacts occupy the bounded radio working set, separate from the
  app's unbounded contact store and from the favorite flag. Pinned contacts are
  always loaded (favorite tier), excluded are never synced (exclude wins over
  favorite). Radio residency is derived (single source of truth, cannot drift),
  exposed at `GET /contacts/radio-residency`; a `ContactRadioResidencyControl`
  (pin/exclude + live on-radio badge) sits in the contact info pane, and a "Radio
  working set" occupancy readout (`GET /radio/contact-occupancy`) sits in the
  radio settings section. i18n EN/NL/DE (`0ca2d5f`) (PR #92)

### Mesh Health
- Adverts split into direct vs flood with dedup and retention. New
  `advert_events` table records one row per unique advert transmission (keyed by
  the primary copy's `raw_packets.id`) so copies flooded over multiple paths
  dedupe to one event; `min_path_len` (0 = direct, >0 = flood) is refined across
  copies. `GET /api/packets/mesh-health` returns `direct_count`/`flood_count` per
  contact and fires alerts on the deduped total; the Mesh Health view gains
  Direct/Flood/Total columns and a direct-vs-flood summary. Retention is
  configurable on the Database settings page (`advert_retention_days`, default
  30) with a daily prune loop. `advert_events` also stores `path_hex`/`hop_width`
  for the later map-links feature (`5c3074a`) (PR #94)

### Chat / UI
- Emoji picker on the message input (`c963ceb`) (PR #95)

### Cracker
- Channel-finder wordlist selector: choose between a bundled English list, a
  bundled Dutch list, or custom uploaded wordlists, with a rebuild flow and
  selection persistence. Adds a canonical wordlist normalizer, a
  `WordlistRepository` with on-disk storage, and upload/list/words/delete API
  (`52ee211`) (PR #96)

### Backend / Database
- Migration `_079` adds `contacts.radio_policy` (PR #92); migration `_080`
  creates `advert_events` with a backfill from `contact_advert_paths` (PR #94);
  migration `_081` creates the `wordlists` table (PR #96)

## Update 2026-09-12 (map / audio / fanout, PRs #75-#91)

Work that landed on `origin/main` after PR #74, up to PR #91 (`b180cc7`),
grouped by area. PRs #83-#86 did not merge. The three "(pending)" items in the
section below merged as PR #91 and now carry that commit ref.

### Map
- Map overhaul Phase 2: MapLibre-GL migration with 2D/3D tilt, 3D buildings, a
  per-link layer, and FAB controls; Leaflet removed (`6b5a104`) (PR #75)
- Per-role node colour picker with a live legend (`b1e9bb3`) (PR #81)
- Fall back to a keyless raster basemap when the vector basemap fails
  (`52c288e`) (PR #80)
- Three-state heard / never-heard node filter (`8ab06ce`) (PR #89)

### Chat / UI
- Chat scope and direct pills, map route + analyzer overlays, and a navbar
  packet graph (`6f0be35`) (PR #77)
- Per-packet signal audio (Geiger / sonar themes) on the raw packet feed
  (`4b8dedb`) (PR #76)

### Sidebar
- Merge Repeaters / Rooms / Companions / Sensors into a single Contacts section
  with type-filter pills (`2a2e3a5`) (PR #88)

### Repeater
- Seed `known_regions` from a repeater's reported regions (`5f4244a`) (PR #79)
- Fall back to stored neighbour history when a live neighbour query is empty
  (`48f8acf`) (PR #78)

### Fanout / MQTT
- Forward remote-node telemetry, neighbors, and regions over MQTT with
  `subject_id` attribution (`d0f392e`) (PR #90)

### Versioning
- Fork build identity: the displayed version now appends `FORK_VERSION_SUFFIX`
  (`-EV.0.1`) to the upstream base, e.g. `3.17.1-EV.0.1` (`b180cc7`) (PR #91)

### Tests / tooling
- Bump `LATEST_SCHEMA_VERSION` to 77 for migrations 076/077 (`4984177`) (PR #82)

### Docs / planning
- Add backlog stubs: data-directory backup [22] and packet-history browser [23]
  (`d3e932d`) (PR #87)

## Update 2026-09-12 (merged after the 2026-09-11 second pass)

Work that landed on `origin/main` after PR #67, up to PR #74, grouped by area.
The previous update's cutoff was `bda40a5` (merge of PR #67).

### Sidebar
- Customisable layout: reorder sections, collapse to a rail, and configure it
  from a settings panel (`0130411`) (PR #72)
- Section total/new counters, a per-row new marker, and per-section clear
  (`bed9c1e`) (PR #71)
- Dim the name of a muted channel row (`f32e92b`) (PR #73)

### Update checker (in-app update indicator)
- New `update_check_enabled` setting, env `MESHCORE_UPDATE_CHECK_ENABLED`
  (`c85abd8`, `0ebb34d`); cached GitHub `main`-compare service (`3a9cadb`) and
  `/api/update-status` endpoint (`8402b01`); shared `useUpdateStatus` hook,
  `UpdateStatus` type and api method (`bb80d7d`, `27bb14d`); update indicator +
  button in About (`b2e05d3`) and an update dot on the StatusBar settings button
  (`b54f0f9`), with i18n strings (`c050e1d`); design spec and implementation
  plan (`1152abe`, `27e036e`) (PR #69)

### Channels / registry
- Batch-delete selected channels from the registry (`bd46a39`) (PR #70)
- New `mention` registry source: #hashtag channels referenced in chat can be
  captured into the Channel Registry, either via an inline "+" on an unknown
  mention or passively through the opt-in `auto_add_mentioned_channels` setting
  (registry-only; no followed radio channel is created) (`b180cc7`) (PR #91)

### Channel finder
- Seed the cracker wordlist from Channel Registry names (with the leading `#`
  stripped) via a "Sync from channels" button; merged alongside the bundled and
  remote-synced lists (`meshcore-wordlist-registry-cache`) (`b180cc7`) (PR #91)

### Chat / UI
- #hashtag channel references in messages are now styled by state: followed,
  in-registry, or unknown (`b180cc7`) (PR #91)

### Tooling / CI
- Enforce LF line endings via `.gitattributes` (`8f90a0a`) (PR #74)

### Docs / planning
- Note the prettier format gate and the CRLF caveat in the frontend docs
  (`93d87b4`)
- Correct plans 06/07 delivery status to shipped (`95ca9bf`)

## Update 2026-09-11 (second pass - merged after the previous update)

Work that landed on `origin/main` after the update below, up to `bda40a5`
(merge of PR #67), grouped by area. The previous update's cutoff was `a3ce6db`.

### Fanout / MQTT
- Community MQTT topic toggles, replacing the standalone DMC observer type with
  per-topic toggles on the community module; includes the design spec and
  implementation plan (`01ecead`, `83a0292`) (PR #60)
- Community MQTT preset picker covering all 37 MeshCore brokers (`1b9833e`)
  (PR #67)

### Channels / registry
- "Add to Channels" action to move channel-registry entries into the app
  (`f0e691f`) (PR #54)
- Guard registry import and allow bulk-delete of monitored channels (`d1fea8d`)
  (PR #61)

### Chat / UI
- Message-list hop-size and unscoped filters (`e2542e9`) (PR #51)

### Meshcomod / CAD
- Show the CAD toggle in DM and room-server headers (`3450f28`) (PR #52)

### Settings
- Handy Info section with endpoint links (`39af6c9`) (PR #64)
- Declare `RadioPresetsStore` under `TYPE_CHECKING` to resolve an F821 lint
  error (`1c2ad73`) (PR #53)

### Branding
- Rebrand About to RTFM-EV and point self URLs at the fork (`510b3df`) (PR #62)

### Tooling / CI
- Auto-publish a rolling `:latest` container image to GHCR on every push to
  `main`, tagged `latest` and `sha-<short>`; point the docs, example compose,
  setup script, and manual release scripts at `ghcr.io/elektr0vodka/rtfm-ev`
  (`995d130`, `b37a105`) (PR #65)
- Apply ruff + prettier formatting and a pyright annotation fix to unblock the
  all-quality workflow (`e6a4399`, `b769c18`) (PR #66)
- Isolate the `radio_stats` module-global in-memory buffers between tests via an
  autouse conftest fixture, fixing a flaky cross-test battery-statistics bleed
  (landed on `main` in `1b9833e`)

### Docs / planning
- Reconcile the plan-backlog delivery table to 2026-09-11, add plans 17-19, and
  mark plans 06 and 07 done (`b4d85c4`, `d862b19`, `b662a4d`, `392fea4`)

## Update 2026-09-11 (merged since the 2026-09-10 generation)

Work that landed on `origin/main` after this changelog was first written,
grouped by area. Older entries below remain as generated.

### MQTT / fanout
- DMC observer MQTT export (parity X1): payload/topic builders, publisher
  (status schema, fixed interval, no LWT), fanout module for the raw/packets
  topics, type registration with validation and scope, and a fanout editor with
  i18n (`4ee1029`, `595e81e`, `a605d58`, `fc6847c`, `3a59ce7`) (PR #41)
- Rename the community fanout client identifier to RTFM-EV (`a3ce6db`) (PR #50)
- Community MQTT preset picker: one region-grouped picker inside the Community
  MQTT editor covering all 37 MeshCore brokers from the Dutch-MeshCore
  `MQTTPresets.h` list (36 upstream + `bsmesh`), replacing the six hardcoded
  preset tiles. USERPASS presets ship editable credentials; `mesh-chaun14`
  authenticates with the radio public key (backend `{pubkey}` substitution)

### Neighbors / signal history
- Per-link signal history, parity X2b (`736df88`) (PR #47)

### Regions
- Offline Dutch region-scope seed for message pills (`7434d0e`) (PR #45)
- Store analyzer scope codes, not display names (`c71d0e7`) (PR #48)

### Map
- Route path lines and theme-aware basemaps (`9398e4a`) (PR #42)

### Chat / UI
- Decode MeshCore One reaction payloads (`9a91d86`) (PR #32)
- Header language switcher and theme modal (`c77916b`) (PR #31)
- Keep mobile header dropdowns within the viewport (`0eb2b77`) (PR #44)
- Keep DarkDutch header dropdowns above page content (`8c6c708`) (PR #43)
- Chat-header layout: stack the channel key below the name and keep the name
  left of the DarkDutch chevron (`a783f4e`, `3d485b7`) (PR #45)
- Stop showing the channel key as the sender key in the path modal (`b66ad53`)
  (PR #46)

### Rooms
- Pass destination type to `send_cmd` for meshcore 2.3.9.1, key RoomServerPanel
  distinctly from the message list, and remount it per room to stop login-state
  bleed (`42025c8`, `6b8971f`, `39c75a9`) (PRs #49, #36)

### Repeater
- Command-history recall and CLI docs link in the console (`f362310`) (PR #33)

### Reliability
- Return 422 for mesh timeouts and stop clients retrying (`a26fd2a`) (PR #37)

## Firmware - meshcomod (DMC-EV)

- Add DMC-EV **CAD toggle** and **GPS** settings panel under Settings → Radio (`b806c5d`)
- Add CAD toggle to the channel header (`6c3dc5b`)
- Document meshcomod (DMC-EV) firmware support in the README (`b1033aa`)

## Internationalization (i18n)

Core:

- Dependency-free translation core (`ea8155d`)
- en/nl/de catalog bootstrap (`726354a`)
- en/nl/de key-parity test (`c4b29ea`)
- React provider, `useT` and `useLocale` hooks (`8d540a8`)
- Mount `I18nProvider` at app root (`a06a7a1`)
- Language selector in settings (`613bd8e`)
- Locale-aware number/date formatters (`48bef09`)
- Key-naming docs and `no-literal-string` guard, warn level (`81faeec`)
- Fall back to the English catalog outside a provider (`a558714`)
- Enforce `no-literal-string` at error, disable for intentional non-translatables (`4bbbc09`)
- Document language support and credit kiekr-i18n (CC-BY 4.0) (`34acc59`)

String migrations:

- App shell (`017f510`)
- Status bar, chat header, sidebar (`d7c35ad`)
- Chat and messaging (`a3d84cf`)
- Contacts and channels (`05b949e`)
- Settings → About (`c25ffdd`)
- Local settings, theme selector, settings modal (`77acc8c`)
- Database and meshcomod settings (`d4bf8a5`)
- Radio and radio-app settings (`c625d64`)
- Fanout/MQTT settings (`0c65249`)
- Statistics settings (`087226e`)
- Repeater dashboard pane (`f0aa7c5`)
- Repeater dashboard, login, room server (`609f1e3`)
- Raw packet feed and detail (`8e71d29`)
- Map and visualizer (`8580d3a`)
- Command palette, search, dialogs, settings nav labels (`ed5e637`)
- Channel registry, import/export, mention ticker (`0ca8e88`)
- Path, route, region-override, location modals (`322658d`)
- Bulk-delete, registry, mention-ticker, telemetry leftovers (`edbfc30`)
- Raw packet feed hop-width filter (`2350676`)
- Contact analyzer lookup (`2511c5e`)
- External analyzer settings (`964895e`)
- My Node and Mesh Health sidebar labels (`13091a2`)
- My Node analytics page (`1880fbf`)
- Mesh Health analytics page (`47bc97b`)
- Region-sync strings in Settings → Radio (`986b80c`)

## Themes & UI

- DarkDutch theme and layout (`9720d03`)
- Render country flag emoji on Windows/Chromium (`1447b4c`)
- Header language switcher and theme modal (`c77916b`)

## Channels

- Channel import/export backend (`4ae91b9`)
- Channel import/export modal and sidebar entry (`31a09a4`)
- Channel Registry with remote sync (`23c8d0e`)

## Map

- Replace CARTO dark basemap with keyless Esri raster layers (`44ee186`)

## Packets, signal & analytics

- Persist signal metadata and add history endpoints (`2020ead`)
- Seed raw packet feed from stored history (`2ae98a3`)
- Persist noise-floor and battery history (`664ccd8`)
- My Node analytics page (`5210223`)
- Direct-only neighbors and node type labels (`32ea26e`)
- Mesh Health analytics page (`6e51c39`)
- Filter raw packet feed by hop-byte width (`be32684`)

## Mentions

- Channel mention ticker with `show_mention_ticker` setting (`f62ed63`)

## Command palette

- Group favorited room-servers in the palette (`f771ce1`)

## External analyzer

- Configurable analyzer sites + contact lookup (`ac394d0`)
- Inline-edit configured analyzer sites (`8876bca`)

## Location

- Copy location to chat for channels and DMs (`fa9f81e`)
- Copy-location-to-chat design spec and plan (`ce490d6`)

## Regions

- Sync region presets from the official MeshCore API (`bde34f2`)
- Renumber `radio_presets` migration to 067 (`cc791f2`)
- Sync region names from an analyzer endpoint (`bdae0d8`)

## MQTT

- Add DMC-1, DMC-2, and MeshCore Analyzer (EU) community MQTT presets (`b1da0e7`)

## Channel-finder (cracker)

- Sync channel-finder wordlist from a remote source (`62c33d6`)

## Repeater

- Disable auto-capitalization on the console input (`1459308`)

## Dependencies

- Bump `meshcore` 2.3.7 → 2.3.9.1 (`c3c78c7`)

## Docs & project

- Agent skills config and house rules (`372c2ea`)
- Parity audit, i18n spec and implementation plan (`c45401e`)
- Feature-planning backlog and sources-of-truth (`b57206a`)
- Record [04] implementation status (`f09ec45`)
