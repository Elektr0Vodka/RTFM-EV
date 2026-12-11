# Map

The **Map** group in the sidebar: Node Map, Mesh Visualizer and (with the plugin on) Wardrive.

Per-screen detail: User Guide section Map ([English source](../../frontend/src/content/manual/en.md#map)).

## Node Map

![The Node Map: repeaters, companions, room servers and sensors around a city, with the map tools on the left](../images/node-map.jpg)

- A MapLibre GL map with Nova dark, OpenFreeMap, OpenStreetMap, OpenTopoMap and Esri basemaps, in 2D or 3D with buildings, labels and neon nodes. The default basemap, **Auto**, follows the theme (Nova dark or OpenFreeMap Positron). The small maps elsewhere in the app use the Node Map's basemap and have no Layers button of their own.
- **Controls:** a search box at the top (every node with a location, also ones a filter hides) with the active filters as chips under it; on the left **Layers** (basemap, labels and every overlay as one switch per row), **Filters** (with a count of active filters), **Map settings** (node size and colours, packet and link styles, 3D buildings, screensaver), **Tools** (Line of sight, Reach forecast, Copy map link, GPX export, fullscreen) and the **Legend**, which explains only the layers that are on; on the right zoom, compass, **3D view** and **Home**. On a phone the panels open from a bottom bar as half-height sheets, so the map stays visible.
- **Node popup:** the main actions (Message or Open room, Details, Message owner) are buttons; **More** holds Line of sight from here, Orbit, Flyover and Triangulate.
- **Map settings per browser** are kept together in one browser entry (`remoteterm-map-prefs`). Settings saved by an older version under their own `remoteterm-map-*` keys are taken over the first time the map opens; those old entries are left in place.
- **Map links:** the page address holds the view, basemap, time window and hidden roles, so a reload or a bookmark opens the same map. **Copy map link** adds the layers that are on. A link's values apply to that visit and are not saved as your own until you change something. The link contains the map position.
- **Filters** by one time window (it also drives links, unless Links has its own window, shown as a chip; guessed locations always use the last 24 hours), node role, power source (a contact's override, else the power icon in the node name; DTIS nodes count as solar plus battery), heard by the server, hop count of the latest heard advert, and wrong-location nodes.
- **Layers:** animated packets with replay and optional sound; links (liveness, advert paths or all traffic) with per-link traffic and signal history; telemetry; shared locations; MeshCore TEAM beacons (positions, trails, waypoints and routes); ATAK, MeshCore SAR and MeshCoreNG trackers; guessed locations; relay signal; and **Analyzer nodes**, an overlay of nodes your radio has not heard.
- **Analyzer nodes source** (Settings > Map and location > External analyzer node overlay): the **MeshCore map** (map.meshcore.io, the default) or an **Analyzer (custom URL)**. The MeshCore map list is worldwide and large (about 20 MB to download and 60 MB unpacked per sync, several hundred MB of server memory while it imports). Nodes are fetched by the server on **Sync now** or on the auto-sync interval, and stay cached until the next sync.
- **Antenna register (Netherlands):** transmitters registered in the Dutch Antenneregister next to the mesh band, with a band picker. 868 MHz shows mobile network masts at 700/800/900 MHz; 433 MHz shows PAMR and base stations at 400 to 470 MHz and licensed amateur stations. Fetched when you press **Sync now** under Settings > Map and location. With the 3D view and 3D buildings on, masts stand at their registered antenna height, with optional estimated radiation patterns (free-space reach to a chosen level, assumed 65 degree sectors) from a zoom level you pick.
- **Line of sight** between two points (map clicks or nodes, from a contact's info to your radio, or per hop in a message's path view): an elevation profile with the straight line, the first Fresnel zone, the 60 % line and the earth bulge, a verdict (clear, Fresnel zone obstructed or blocked) with the worst point, distance and free-space path loss. Ground elevation comes from the AWS Open Data terrain tiles by default; for the Netherlands AHN (0.5 m ground or surface, from PDOK), optionally with 3D BAG buildings, or your own XYZ elevation tiles (Settings > Map and location). The browser fetches the data; nothing is transmitted. **Share** saves the result as an image.
- **Reach forecast** for one site (map or node click, node search, your radio, or typed coordinates): a map overlay of where that node could be heard, in three margin bands (good 10 dB and up, fair 5 to 10, weak 0 to 5; out of reach not drawn). It is a theoretical, terrain-only forecast: free-space loss plus one equivalent knife edge per path (ITU-R P.526 Bullington construction) with earth curvature at k = 4/3, compared with the LoRa sensitivity from spreading factor and bandwidth. Inputs: antenna and receiver height above ground, frequency, bandwidth, SF, coding rate (shown, no effect), TX power, antenna gains (0 dBi by default) and cable losses, radius 5 to 50 km, prefilled from your radio and the preset list. Power, gain, SF and bandwidth only recolour; site, heights, frequency and radius compute again (a quick preview, then the full pass, in Web Workers in your browser). The panel lists the share of the area in reach, the farthest point and the known nodes inside with their margin. Named studies are kept in this browser. **Share as image** makes a picture; with Hide my position it has no base map, coordinates or site name. Terrain comes from the same tiles as Line of sight (AWS Open Data, or your own tile server; AHN is not used for an area yet); without terrain it refuses. Nothing is sent to the backend or over the radio.
- **GPX export** of the nodes on screen and a configurable start view (Settings > Map and location > Map home view).
- **Map tile cache** (off by default): a server-side cache of map tiles for offline use, with area pre-download. Settings > Map and location.
- **Screensaver** (off by default): after a set idle time the map tilts and orbits the selected node or the map centre, or flies between heard nodes. Any input restores your view. A node's map popup has **Orbit** and **Flyover** under **More** to start it from that node. It does not start by itself when your system asks for reduced motion.
- **TAK Stream:** feed the positions on this map to ATAK or WinTAK; see [TAK](../integrations/tak.md).

<img src="../images/phone-map.png" width="300" alt="The Node Map on a phone">

## Mesh Visualizer

A 3D graph of the mesh built from the packets your radio hears.

## Wardrive

A plugin, off by default, for coverage drives with people's own radios. See [Wardrive](wardrive.md).
