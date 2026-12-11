# Map

The **Map** group in the sidebar: Node Map, Mesh Visualizer and (with the plugin on) Wardrive.

Per-screen detail: User Guide section Map ([English source](../../frontend/src/content/manual/en.md#map)).

## Node Map

![The Node Map: repeaters, companions, room servers and sensors around a city, with the map tools on the left](../images/node-map.jpg)

- A MapLibre GL map with Nova dark, OpenFreeMap, OpenStreetMap, OpenTopoMap and Esri basemaps, in 2D or 3D with buildings, labels and neon nodes.
- **Filters** by time range, node role, power source (a contact's override, else the power icon in the node name; DTIS nodes count as solar plus battery), heard by the server, hop count of the latest heard advert, and wrong-location nodes.
- **Overlays:** animated packets with replay and optional sound; links (liveness, advert paths or all traffic) with per-link traffic and signal history; telemetry; shared locations; MeshCore TEAM beacons (positions, trails, waypoints and routes); ATAK, MeshCore SAR and MeshCoreNG trackers; guessed locations; relay signal; and **Analyzer nodes**, an overlay of nodes your radio has not heard.
- **Analyzer nodes source** (Settings > Map and location > External analyzer node overlay): the **MeshCore map** (map.meshcore.io, the default) or an **Analyzer (custom URL)**. The MeshCore map list is worldwide and large (about 20 MB to download and 60 MB unpacked per sync, several hundred MB of server memory while it imports). Nodes are fetched by the server on **Sync now** or on the auto-sync interval, and stay cached until the next sync.
- **Antenna register (Netherlands):** transmitters registered in the Dutch Antenneregister next to the mesh band, with a band picker. 868 MHz shows mobile network masts at 700/800/900 MHz; 433 MHz shows PAMR and base stations at 400 to 470 MHz and licensed amateur stations. Fetched when you press **Sync now** under Settings > Map and location. With 3D buildings on, masts stand at their registered antenna height, with optional estimated radiation patterns (free-space reach to a chosen level, assumed 65 degree sectors) from a zoom level you pick.
- **Line of sight** between two points (map clicks or nodes, from a contact's info to your radio, or per hop in a message's path view): an elevation profile with the straight line, the first Fresnel zone, the 60 % line and the earth bulge, a verdict (clear, Fresnel zone obstructed or blocked) with the worst point, distance and free-space path loss. Ground elevation comes from the AWS Open Data terrain tiles by default; for the Netherlands AHN (0.5 m ground or surface, from PDOK), optionally with 3D BAG buildings, or your own XYZ elevation tiles (Settings > Map and location). The browser fetches the data; nothing is transmitted. **Share** saves the result as an image.
- **GPX export** of the nodes on screen and a configurable start view (Settings > Map and location > Map home view).
- **Map tile cache** (off by default): a server-side cache of map tiles for offline use, with area pre-download. Settings > Map and location.
- **Screensaver** (off by default): after a set idle time the map tilts and orbits the selected node or the map centre, or flies between heard nodes. Any input restores your view. A node's map popup has **Orbit** and **Flyover** buttons to start it from that node. It does not start by itself when your system asks for reduced motion.
- **TAK Stream:** feed the positions on this map to ATAK or WinTAK; see [TAK](../integrations/tak.md).

<img src="../images/phone-map.png" width="300" alt="The Node Map on a phone">

## Mesh Visualizer

A 3D graph of the mesh built from the packets your radio hears.

## Wardrive

A plugin, off by default, for coverage drives with people's own radios. See [Wardrive](wardrive.md).
