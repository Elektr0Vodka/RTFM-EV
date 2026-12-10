# RTFM-EV

RTFM-EV is a web interface and FastAPI backend for [MeshCore](https://github.com/meshcore-dev/MeshCore) companion radios. A small server connects to one radio over Serial (USB), TCP or BLE, and you use it from any browser on your network: messaging, contact and repeater management, a live map, packet analysis and integrations such as MQTT and Home Assistant.

**Documentation site:** [elektr0vodka.github.io/RTFM-EV](https://elektr0vodka.github.io/RTFM-EV/) (this README, advanced setup, Home Assistant and the User Guide in English, Dutch and German).

RTFM-EV is a fork of [RemoteTerm for MeshCore](https://github.com/jkingsman/Remote-Terminal-for-MeshCore) by Jack Kingsman. Upstream development is on hold; this fork ([Elektr0Vodka/RTFM-EV](https://github.com/Elektr0Vodka/RTFM-EV)) is the active repository. It keeps everything RemoteTerm does as a live terminal for a radio and treats the server database as the system of record, so a radio that stays connected builds a long-lived local history of the mesh that you can browse and analyze. On top of that the fork adds, among other things:

- support for the [meshcomod (DMC / DMC-EV)](https://github.com/Elektr0Vodka/meshcomod) companion firmware and management of [OpenHop](https://github.com/openhop-dev/openhop_repeater) nodes
- a MapLibre and deck.gl map with packet replay, link history and several overlays
- analysis views: My Node, Mesh Health (with Trends), Watches, Packets (live feed, history, analyzer), Mesh Discovery, SNMP, Network scan
- a fleet asset register for the devices you look after
- a host repeater that judges every received packet the way a repeater would (shadow mode, optional live forwarding)
- Spam Guard: channel spam detection that flags spam in chat and keeps the host repeater from forwarding it
- Bot lists: keep and share lists of known bots, mark them in chat, hide them and stop relaying them
- Spam Guard profiles: save the detection settings and mode under a name, switch by hand when the situation changes, share them as files
- loadouts, a radio identity registry, database backup/restore and per-class data retention
- an interface in English, Dutch and German, extra themes and an in-app User Guide

See [CHANGELOG-DMC-EV.md](CHANGELOG-DMC-EV.md) for everything the fork has changed.

![Screenshot of the application's web interface](app_screenshot.png)

> [!WARNING]
> **Trusted networks only.** There are no user accounts: anyone who can reach the page can use the radio. Do not expose the app to an untrusted network or the public internet. See [Security](#security).

> [!NOTE]
> **The app manages your radio.** Once a radio is connected, its contacts and channels are imported into the app, and the app decides which contacts stay loaded on the radio. This makes it a poor fit if you swap radios in and out and want each radio to keep its own state. Only battery, noise floor and airtime history is kept per radio; contacts, channels, packets and messages are shared by every radio that feeds the install.

## Features

Per-screen detail is in the in-app **User Guide** (sidebar **Tools > User Guide**, or `#manual` in the app). Its English source is [frontend/src/content/manual/en.md](frontend/src/content/manual/en.md).

### Messaging

- Direct messages, private channels and hashtag channels, with reactions and replies in the plain-text format other MeshCore clients use.
- MeshCore TEAM and signalk-meshcore tracking messages (`#TEL:`, `#T:`, `#WAY:`, `#CAP:`) shown as cards with a map preview. TEAM waypoints can be shared from the location picker, a single `#TEL:` position beacon can be put in the composer from the Share location menu of a private channel (radio position, browser GPS or a point picked on the map), and an optional periodic `#TEL:` position beacon (off by default) can be switched on in Settings.
- ATAK over MeshCore (the TAK-MESHCORE plugin's `ATAK_DATA` channel): ATAK positions, GeoChat and map objects are decoded. MeshCore SAR `S:` markers show as location cards and its fast-GPS beacons as tracker positions. MeshCoreNG tracker reports show as tracker positions too.
- Emoji picker with search, recent emoji, skin tones and per-emoji byte cost.
- Direct messages with no acknowledgement after all retries show **Failed**, with a **Retry** action.
- Mark a conversation unread from any message (stored server-side) and delete a message from your local history (nothing is sent over RF).
- Read state is shared live: read a conversation on one device and its unread badge clears on every other open browser, without a reload.
- SMAZ-compressed messages from other clients are shown decoded (optional compression icon in Settings > Messages and chat); chunked meshcore-open image transfers (`[image] id=... chunks=...`) show as an "Image (not supported)" placeholder.
- Split messages: a long text a sender cut into numbered parts (`(1/3) ...`, `[1/3] ...` or `... (1/3)`) is shown as one message, with a badge to expand the original parts and a "2 of 3 received" note when a part is missing. Display only; switch it off under Settings > Messages and chat.
- Chat formatting from MeshCore Open (bold, italic, underline, strike, mono, colour tags) and its quote replies are rendered, with a jump to the quoted message; an MCO Advanced (MCMP) reply is tied to the exact message it answers. Turn it off under Settings > Messages and chat. Your own replies quote the start of the message you answer (`@[Name] >first 10 characters...`), with a setting to send only the mention.
- MCO Advanced: pictures (MCOimg v3 and v4) and compressed text (MCOtxt, MCMP v2 and v3), sent as channel datagrams or as text, are shown in the chat. You can send MCOimg v3 pictures to channels and to client DMs with the Picture button: the picture is made small enough for one packet (about 160 bytes) and previewed before sending.
- Verified senders: a signed MCO Advanced (MCMP v3) channel message gets a shield icon when the signature checks out against the key of a known contact with that name (a signature proves a key, not a name). Receive only.
- Share and import contacts as `meshcore://` links; inline `<pubkey:type:Name>` contact tags render as chips with **Add contact**.
- Add a contact from an analyzer: paste a node link of one of your analyzer sites (or a bare public key) into the new contact form, or open an `#add-contact?pubkey=...&name=...` link. Both only fill in the form; the contact is added when you click **Create**.
- Join meshcore-open communities by code or QR code, and share them again as JSON or QR.
- Mention ticker, a mention and DM sound, browser and Web Push notifications, and optional notifications for newly heard nodes.
- **Distress alerts**: received MECP MAYDAY/URGENT messages, FieldMesh `!SOS` in a channel named with "sos", and optionally a keyword such as `SOS` at the start of a message raise an alarm: a red banner with acknowledge, a siren, Web Push and a desktop buddy line, also for muted chats and in quiet hours (your own block list still applies). Receive only; nothing is sent.
- **Node watch**: watch any contact from its contact page or the **Watches** page (Monitor) and get a Web Push and a desktop buddy line when it has not been heard for a set time (default 24 h for repeaters and room servers, 72 h for others), when its stored battery reading is at or under 20% or 3.5 V, or when the SNR of the packets it relays to you drops 6 dB under its 7-day median (at least 20 receptions). A note follows when a silent node is back; one condition alerts once. Passive: it only checks data already heard, nothing is sent.
- **Route watch** (Mesh Health > Route watch): define a route of two or more repeaters or room servers in order, or add one from a message's path view or a link page. Every 5 minutes the server matches the packet paths your radio already stored against it (in order, other hops allowed between, reverse order optional, copies of one packet counted once) and judges it healthy (default 5 packets in 6 h), unhealthy or no coverage, with a 30-day strip and the recent matching packets. A healthy route that turns bad sends a Web Push and a desktop buddy line, and a note when it is healthy again. Passive: nothing is sent.
- Optional chat parsing: clickable links with previews, public key detection, and GPS or MGRS coordinates as map cards.
- Full-text message search with `user:`, `channel:` and `region:` filters.
- **MeshDeck** (Tools > MeshDeck): columns side by side that each follow a channel, a DM or room, or a keyword across the whole mesh or one channel, updated live with an "N new" pill, a per-column sender and hide filter, a per-column order (newest or oldest first, most heard, fewest hops), and drag, menu or **Sort columns** (name, type, latest message) reordering. The column set is stored on the server, so it follows you to every device; on a phone you switch between columns. Click a card to open it in the chat. Read-only; nothing is sent.
- Message bookmarks with an optional note: a bookmark icon in chat, **Bookmarked only** in a chat's filter menu, and Tools > **Bookmarks** listing all of them (click to jump, export as Markdown or CSV). Bookmarked messages are kept by data retention; nothing is sent over RF.
- **Translate** on a message: a model on your own Ollama server (the one set for unread summaries) translates it into the app's language, shown under the original and marked as machine translation. On demand, one message per click; the text of that message is sent to your Ollama server, nothing over RF.
- Message details (the hop count or tick on a message): the sender's own send time next to the time it was received, with a note when the sender's clock is a minute or more off, hop count, path hash size and region, above the routes it came in on.
- Share cards for Discord and other chats: an image (PNG) and, where there is something to play, an animation (GIF) of how a message reached your radio, a trace route result, who your node hears directly, a summary of the mesh around you, and filter results (a repeater's or companion's filter, RTFM-EV's Spam & bots filtering, the host repeater totals). Message, trace and reach cards have a **Hide my position** option. Made in the browser; nothing is sent over the radio.

### Contacts and nodes

- Monitor more contacts and channels than the radio can hold: packets are stored and decrypted on the server, including older packets once you add a key.
- Per-contact radio residency (Auto, Pin, App only), notes, owner, manual location, battery chemistry and telemetry sharing permissions.
- Delete a contact only, or everything about the node (its history, and optionally its messages) so it counts as new when heard again; useful against fake nodes.
- Block discovery of new node types, or skip new nodes of a type whose advert has no location.
- [Companion command line](#meshcore-118-companion-command-line) (firmware 1.18+): commands for another companion from its contact info or the DM header, and a per-contact Remote CLI permission that lets a contact run commands on your radio. Commands other companions send to your radio show in the DM as a marked line, never as chat.
- Contact pages with position history, advert paths, previous names, nearest repeaters and scored message routes.
- Sidebar with favorites split by node type, your own contact groups, and an **Owned** section for nodes your radio owns.
- Repeater dashboard: login, status and settings panes, CLI console with command suggestions (stock MeshCore 1.19, DMC firmware and meshcomod commands), telemetry history, config change history and a settings editor that confirms and reads back each change, including SNMP on/off on observer firmware and the read-only login password (firmware 1.19+). Live telemetry push from repeaters on firmware 1.19+ (needs a read-only or admin login).
- Sensor dashboard above the sensor's chat (alerts stay readable): login, LPP telemetry, min/max/average, access list, console and live telemetry push (firmware 1.18+: the sensor sends new readings by itself when a watched value changes; from 1.19 also when it moves more than a set distance).
- Room server dashboard with telemetry, ACL, sensor data, console and ACL change history, plus a Sync Now button that asks the room server for recent messages again, and Resync history to fetch every post the room still holds when some are missing.
- Per-contact region for direct messages: scope flood-routed DMs to a region, force them unscoped, or follow the global setting.
- Optional unread channel summaries written by a model on your own Ollama server. Off by default; when on, the unread text of the channel you open is sent to that server. The same server and model power **Translate** on a message.
- SNMP polling over your LAN of observer firmware nodes (repeaters and room servers) and meshcomod companions: type an IP address or hostname per contact and read radio, MQTT, memory and WiFi values without using RF. Newer DMC observer firmware adds battery, MCU temperature, reset reason, duplicates, duty cycle, error flags, duty gate, packet filter drops and neighbours, and a meshcomod companion its clients, contacts, channels and receive filter totals; values a node does not serve are hidden. Tick **Use as telemetry** to let a node's SNMP readings count as its telemetry (map popup and overlay, Fleet health, repeater telemetry history, Home Assistant) with RF telemetry only as a fallback while SNMP stops answering; the card also shows whether the node's clock is NTP synced.
- Optional SNMP agent: let LibreNMS, Zabbix or another monitoring system poll this node with the 22 OIDs of the first observer firmware release (read-only, off by default).
- Scheduled telemetry tracking for repeaters and up to 8 other contacts.
- Node clocks: each contact shows how far its clock is off, read from the time in its adverts (nothing is sent). A tracked repeater can have its clock set automatically when it runs behind (opt-in, checked against the rest of the mesh first).
- Routing override, Path Discovery and Direct Trace per contact; copy a received message path in reverse to use as a routing override.
- Suggested DM routes for companions, built from the paths they were heard on, with an optional analyzer check. Suggest only: you pick one to set it as the routing override.
- Name resolution for contacts known only by public key, from the synced analyzer map or opt-in analyzer lookups.
- Triangulate link-out to the DMC triangulator.

### Map

- MapLibre GL map with Nova dark, OpenFreeMap, OpenStreetMap, OpenTopoMap and Esri basemaps, 2D or 3D with buildings, labels and neon nodes.
- Filters by time range, node role, power source (contact override, else the power icon in the node name; DTIS nodes are solar + battery), heard-by-server, hop count of the latest heard advert, and wrong-location nodes.
- Overlays: animated packets with replay and optional sound, links (liveness, advert paths or all traffic) with per-link traffic and signal history, telemetry, shared locations, MeshCore TEAM beacons (positions, trails, waypoints and routes), ATAK and MeshCore SAR trackers, guessed locations, relay signal, and registered transmitters next to the mesh band from the Dutch Antenneregister, with a band picker: 868 MHz shows mobile-network masts at 700/800/900 MHz, 433 MHz shows PAMR / base stations at 400-470 MHz and licensed amateur stations (Netherlands only, fetched when you press Sync now in Settings > Map and location). With 3D buildings on, masts stand at their registered antenna height; optional estimated radiation patterns (free-space reach to a chosen level, assumed 65 degree sectors) from a zoom level you pick.
- TAK Stream (off by default): a plaintext CoT feed that ATAK / WinTAK can add as a network input, with your positioned nodes and trackers ([setup](README_ADVANCED.md#tak-stream-atak--wintak)).
- Line of sight between two points (map clicks or nodes, from a contact's info to your radio, or per hop in a message's path view): an elevation profile with the straight line, the first Fresnel zone, the 60 % line and the earth bulge, a verdict (clear, Fresnel zone obstructed or blocked) with the worst point, distance and free-space path loss. Bare-ground elevation from the AWS Open Data terrain tiles by default; for the Netherlands AHN (0.5 m ground or surface, from PDOK) optionally with 3D BAG buildings, or your own XYZ elevation tiles (Settings > Map and location). The browser fetches the data; nothing is transmitted. Share saves the result as an image.
- GPX export of the nodes currently shown, a configurable start view, and a server-side tile cache for offline use (off by default).
- Screensaver (off by default): after a set idle time the map tilts and either orbits the selected node or map centre, or flies between heard nodes. Any input restores your view. A node's map popup has Orbit and Flyover buttons to start it from that node right away. It does not start by itself when your system asks for reduced motion.

### Tools and diagnostics

- **My Node:** radio charts including airtime utilization, receive errors, RSSI/SNR with noise floor and a directly heard radar, plus a live signal card: the RSSI of every packet of the last few minutes, by packet type, against the noise floor, with last, noise floor, peak and margin meters. My Node is the built-in dashboard: every section and chart is a card you can move, resize or remove, and Reset brings the default layout back.
- **Mesh Health:** advert counts and alerts, request traffic, public key prefix collisions, relay reception, a power outage view (which nodes stay online, from each node's power source), spam and bot statistics (spam, malformed and duplicate channel messages, listed bots, how Spam Guard handled them, with CSV, JSON and text export; the channel table counts every channel, marks the ones Spam Guard protects and can show only those), firmware updates (meshcore_fuota traffic from direct neighbours, grouped by update campaign), packet types over time (received packets split by payload type, route or path hash size, with the other two as filters, as lines or stacked), a loop finder (stored paths that pass the same relay twice, as Loop, Probable or Possible, per packet and per node, also on the contact page), and a scope audit (the regions a repeater declares next to the regions heard from it, from the region answers you fetched, also on the repeater's contact page).
- **Mesh Health > Trends** (once the Mesh Trends page): stored network, message and packet breakdowns plus live session statistics. Every Mesh Health tab has its own address (`#mesh-health/<tab>`).
- **Watches:** the watched nodes with their state and rules, recent alerts and the push switch, plus a way to Route watch (a Mesh Health tab).
- **Performance:** RTFM-EV watching itself: CPU, memory, event-loop lag (with the stack of what was running during a stall), every background task with overdue ones flagged, the packet pipeline step by step, database and radio timing, outputs, API routes and recent warnings. Live every 5 seconds, history for 30 days, no extra dependency.
- **Soundscape:** generative music made from the packets the radio hears, from the sound button in the header or as a Tools page with a light field for a wall screen. Every packet type is a voice (adverts, channel and direct messages, acks, paths and traces, requests, the rest) whose loop speaks when that type was heard; a clearer signal plays a higher note, more hops a longer echo. Nine moods, a volume and a switch for the music bed (off leaves only the packet sounds). All sound is synthesised in the browser, no audio files, and nothing is sent over the radio.
- **Packets**, one page with three tabs: **Live feed** and **History** (everything stored, with search, CSV export and a pcapng export for Wireshark with the MeshCore dissector). Both filter on packet type, path width and route (Flood, TransportFlood, Direct, TransportDirect; tick Flood and TransportFlood for both). Packets with another header version show as OtherVersion, and meshcore_fuota firmware-update packets as FUOTA with their fields decoded. Packets from other firmwares and apps are named too: MeshCoreNG Location and Atlas, CubeCell discovery responses, and RAW_CUSTOM frames from MeshCore SAR, SigurdOS and the Reticulum MeshCore interface. A channel datagram RTFM-EV does not decode names the project it belongs to (for example "MCO Advanced data").
- **Who heard this** in every packet breakdown: the packet hash, links to its page on your analyzer sites, and on request the analyzer's observers that received the same packet, with region, time, RSSI and SNR.
- **Analyze** (the third Packets tab: paste a packet as hex), **Mesh Visualizer** (3D graph), **Trace** (with a hop map, plus an **Antenna test** tab that traces nearby repeaters directly and saves a TX/RX SNR report per antenna to compare), **Mesh Discovery** (repeaters, sensors, regions, plus Direct (0 hop) and Flood advert buttons).
- **SNMP:** every node with SNMP set up in one sortable table, with failing polls marked and Poll now / Poll all now over your LAN (no RF). Each node has its own page with every value it serves (on desktop laid out as a dashboard: traffic table, filter drops sorted as bars, settings as chips) and graphs over a time range you choose (counters as rates or totals, reboots listed with their reset reason).
- **Network scan:** find MeshCore devices on your local network from the server, never over RF. SNMP (on by default) finds observer repeaters, room servers and meshcomod companions; the opt-in app port check (companion protocol, TCP 5000) finds any MeshCore device with WiFi app access and names its role, model and firmware, but disconnects the app using a stock WiFi companion, so it skips the radio this instance uses. The opt-in web config check reads a DMC observer's status page (HTTP 80, no login) while its config page runs, also with SNMP off. Found devices link to their contact, and SNMP can be set up on that contact in one click.
- **Fleet:** an asset register with one row per device you keep track of: your own label, organisation and hardware serial, model, role, Wi-Fi and Bluetooth MAC, who has it, the site, a status (in stock, deployed, maintenance, lost, stolen, retired) and notes. An asset can carry a node's public key and then shows that node's name, type, last seen time and position from the contact. Add nodes from their contact page or all nodes you own in one go, search, filter, sort, and export as CSV or JSON. Each asset has a log (maintenance, failures, placement, notes; status and holder changes are logged for you) and shows what the node last reported: battery, temperature and firmware. A "needs attention" filter marks lost and stolen devices and deployed nodes that went silent, run low on battery or report a firmware other than their target. All of that comes from data already stored: the page never asks a node anything and never uses the radio. An optional **key vault** (off by default, see [README_ADVANCED.md](README_ADVANCED.md#fleet-key-vault)) stores private keys and passwords encrypted, with an audit log, an encrypted export and key generation that avoids the prefixes of nodes you know. Each asset also keeps its **config files**: the file the Dutch MeshCore toolbox saves for a repeater or room server, or the Settings > Radio file of a companion. You can view one by section, compare two, export it again as a file the toolbox reads, and make **templates** with variables to create a config for another asset from. The secrets in a file go to the key vault, or are left out when the vault is off or locked; a stored config never holds one. A config can also be held against what its node last reported (the repeater panes you opened for it and its SNMP polls, as stored), which shows where the two differ. A repeater or room server on a **USB cable** at the PC you use can be read into that library, and a stored config applied to it, from the browser (Chrome or Edge, on `localhost` or HTTPS): every difference and every command is shown first and needs a confirm, commands go one at a time and are read back, the private key and the radio settings each need their own tick, and nothing goes over the radio (see [README_ADVANCED.md](README_ADVANCED.md#fleet-configs-over-a-usb-cable)). **Onboard a device** walks a new repeater or room server through that in one flow: find or create its asset (keeping its key or with a new key from the vault), keep its settings from before, apply a template, compare, and mark it deployed. A DMC observer can also be read and set over its **web config on the LAN**, with its admin password from the vault and the same preview, confirm and one-at-a-time rules.
- **Channel Registry** with remote sync and a pick list from the community channel catalog (per country) or the MCCL masterlist (open a channel's entry in edit mode from its header or info panel), and **Channel Finder** (WebGPU channel name search, with built-in, uploaded and synced wordlists; up to 10 sync URLs, merged; **Learn from chat** builds wordlists from words in channel chat, live or from stored chat, with review, and counts `#channel` mentions; a **historical scan** of stored undecrypted group messages; per-list counts, order, view/edit and download; search methods (wordlist, name guess with lengths) for live and stored packets; and a **pop-out** window that keeps searching).
- **Contact Manager**: every contact in one table (cards on a phone) with search, filters by type, state and group, and sort on any column. Select many at once to favorite, block, group, set radio residency or delete, with a progress bar and a list of what failed; export the selection or the filtered list as CSV or JSON. Give a contact a **local name**: it shows across the app, the advertised name stays visible and searchable, and only the advertised name is ever sent over the air. Nothing on the page transmits.
- **Knowledge base**: your own handy links, picked from Settings > About and links > Links and external tools > Links or added directly.
- One time-range selector across the analysis views; charts zoom and pan. The **+** on a chart opens it larger, with the same controls and a **Share** button that makes an image and an animation of the graph (the data plays in, the time range sped up to a few seconds).

### Radio management

- Serial, TCP or BLE, with serial auto-detection when no transport is set.
- Radio parameters, path hash mode (1, 2 or 3 bytes per hop when the firmware supports it), location, adverts, default flood scope and known regions (with a pick list from the community region catalog).
- GPS toggle on any radio that reports it, including stock companion firmware.
- [Command line for your own radio](#meshcore-118-companion-command-line) in Settings > Radio and on My Node (companion firmware 1.18+): CAD, interference threshold, TX delays, time zone offset, WiFi and more.
- [meshcomod (DMC-EV)](#meshcomod-dmc-ev-firmware) CAD, GPS and Full capture controls, and [OpenHop](#openhop-nodes) management panes.
- Radio identity registry: history per radio, and a prompt when a different radio connects (new radio or replacement).
- [Several radios at once](README_ADVANCED.md#multiple-radios-experimental) (experimental, opt-in): one workspace per radio, for example 433 and 868 MHz side by side, with a shared channel list, a radio switcher and unread badges across radios.
- Loadouts: named sets of channels and contacts to load onto the radio, for example before disconnecting it.
- Temporary radio settings from any chat header: put the companion on another mesh's settings (for example SF8 next to an SF7 mesh) for a set time, with an optional region. RTFM switches back by itself, also after a restart, and pauses automatic adverts, beacons, telemetry polls and integrations unless you keep them on. Per-contact settings with an optional auto switch before each DM, and scan lists that cycle through several settings. Packets, messages and contacts heard on other settings get an `SF8` pill and can be filtered by SF. Not available on OpenHop nodes, which keep their own radio settings.
- [Host repeater](#host-repeater) in shadow mode, with optional live forwarding.
- [Spam Guard](#spam-guard): channel spam detection with a Monitor and a Protect mode, off by default.
- [Bot lists](#bot-lists): lists of known bots that mark and hide their messages and can keep this repeater from relaying them, off until you enable one.
- [Spam Guard profiles](#spam-guard-profiles): saved sets of Spam Guard settings that you apply by hand and can share as files.

### Integrations and automation

- Private MQTT, community MQTT (observer feed, with regional presets such as LetsMesh, MeshRank and the DMC collectors) and Home Assistant MQTT discovery ([README_HA.md](README_HA.md)).
- Webhooks, Apprise, Amazon SQS and Map Upload to map.meshcore.io or a compatible endpoint.
- Observer poll readings (receive only): signed repeater telemetry that DMC observer poll firmware publishes over MQTT, verified and added to the repeater telemetry history, with no radio traffic ([details](README_ADVANCED.md#observer-poll-readings)).
- Every integration has its own message scope.
- Companion bridge (off by default, `MESHCORE_COMPANION_BRIDGE_ENABLED`): a MeshCore companion app connects to RTFM-EV over TCP as if it were the radio, and RTFM-EV carries out its commands. No password, so trusted networks only ([details](README_ADVANCED.md#companion-bridge-meshcore-apps)).
- Prometheus metrics at `/api/metrics` (off by default, `MESHCORE_METRICS_ENABLED`, [details](README_ADVANCED.md#metrics-endpoint)).
- REST API with interactive docs at `/docs`.
- Wardrive plugin (opt-in, `MESHCORE_WARDRIVE`): wardrive accounts for people on your network or tailnet, proven by their own radio's signature, a local copy of what their radios hear, and per-user visibility and groups under **Settings > Wardrive**, and **Tools > Wardrive** with a Map tab (a coverage map after map.mesh-hunter.eu: hexes, points and 3D, driver and sender pickers, time ranges, filters, a receptions list, node positions with every repeater's reach, Locate, a Repeaters heard card, the drivers on the road now, and view as a driver), a Reports tab (drives, reports on coverage, weak spots and nodes heard, share cards framed on a map, CSV/GeoJSON/GPX exports) and a Drivers tab (users, radios, groups, last login, set password, audit log); drivers have the coverage map, drives and reports on the page. Drivers use the `/wardrive/` page: their own radio over Bluetooth or USB, the phone's location or a USB GPS, the radio's battery and noise floor, an attenuator setting, a floating readout for use beside a navigation app, rx.mesh-hunter.eu's Auto-discover (the page's only transmitting function, off at every start), forwarding to the DutchMeshCore wardrive collectors, meshcore-analyzer.eu or brokers you add, and it keeps working offline ([details](README_ADVANCED.md#wardrive-plugin)).

### Data and backup

- One SQLite database (`data/meshcore.db` by default) holds packets with signal metadata, messages and history.
- Backup to the browser or a server path, on demand or on a schedule with rotation; restore is staged and applied at the next restart.
- Download a copy for the original Remote Terminal 3.17.1, for switching back to it.
- Per-class data retention with **Prune now** and a **Keep everything (analyzer)** preset.

### Interface

- Themes including DarkDutch, MCEU Light and Dark (the look of the EU MeshCore Analyzer) and four CRT phosphor themes, with optional CRT screen effects.
- Accessibility on top of every theme: a colourblind mode per type (protan, deutan, tritan) for status, map and chart colours, and a reading font (OpenDyslexic, Atkinson Hyperlegible or Lexend).
- Desktop buddy (Clippy and 35 friends: the clippyjs agents plus 26 converted Microsoft Agent characters): on by default with the Windows 95 theme, optional on every other theme after that; announces new nodes, low batteries, DMs and mentions, radio disconnects, updates, unacknowledged DMs, integrations that stay disconnected and SNMP nodes that stop answering, and stays on screen while navigating. It plays a fitting animation before each line and gestures toward what it talks about; per-topic switches, a mute and daily quiet hours decide when it speaks. Click it for a menu with a recap of what it said, help for the page on screen, mute and hide.
- Guided walkthrough: a buddy shows a new user around in 12 steps, moving next to each part and pointing at it without blocking the page. Start it from the User Guide, the buddy menu, or the one-time offer on a fresh install; pause, resume or end it at any time. Works on every theme and layout, also without a buddy switched on. Two add-on tours show what a MeshCore 1.18 companion and the meshcomod firmware add (command line, Remote CLI, sensors; CAD, the Meshcomod contact, the receive filter); each is offered once the first time such a radio is connected and only shows the stops the radio supports.
- English, Dutch and German; date/time format, distance units and coordinate format (decimal, DMS or MGRS) are configurable.
- Installable as a PWA; app name and icon can be rebranded server-side. The installed app shows the unread count on its icon (Windows, macOS, iOS), has a Reload app button under Settings > About and links, and offers a reload when the server was updated while it stayed open.
- Tools in the sidebar grouped by task (Chat tools, Map, Monitor, Packets, Network and assets, Protection, Library); each group folds on its own and remembers it.
- Command palette (Ctrl+K / Cmd+K) to jump to any tool (under the same groups as the sidebar), settings section or conversation, and bookmarkable views.
- **Dashboards** (Tools > Dashboards): build your own pages from cards on a 12-column grid (drag and resize, or move and resize buttons for keyboard and touch), stored on the server. Share one as a `.json` file or an `RTFMDASH1:` text code and import it on another install; channel keys are never exported. On a phone the cards stack in one column. Cards: Note, own-radio Battery, every My Node section and chart (each chart can have its own time range; a Radio picker in the header on multi-radio installs), and app cards: the Mesh Health charts (packet types, request volume, spam and bots trend), the stored SNMP values of a node, a small map, a channel feed (channel names only in an export, never keys) and Node watch, plus entity cards (Value, Gauge, Graph, Status) that show one stored metric of a node or of your own radio: LPP sensors, repeater telemetry, SNMP values, last heard, Node watch alerts, and the SNR and RSSI of packets a repeater or room server relayed to you. Entity cards never ask a node for data; with nothing stored they link to where collection is switched on. Local only; nothing is sent over the radio (the My Node radio command line card runs commands on your own radio only).
- Sidebar that collapses to a narrow rail with your favourite and recent chats (button at the top or the `[` key); tablets start with the rail. On a phone, **Switch chat** in the conversation header jumps between recent chats without opening the full menu.
- Touch screens: tap a badge, icon or shortened value to read the explanation a mouse gets on hover. On a phone in portrait the message actions sit under the message (Reply stays beside it), so the text keeps the width.
- Chat window: a separate, lighter window with only messaging, laid out like a classic IRC client (conversation list, chat, recent senders). Classic lines or the regular bubbles, a mIRC, dark mIRC or app-theme skin, and a detached window per conversation. Each list section can be sorted (newest, oldest, A-Z, Z-A, most unread, distance) and folded, with favorites-only, unread-only and hide-muted toggles. It does not load the map or packet views and skips the raw packet stream.
- In-app update indicator that checks GitHub for a newer fork build (can be disabled).

## Requirements

- A MeshCore companion radio connected over USB serial, TCP or BLE.
- **Docker install:** Docker with Compose. For serial passthrough, use rootful Docker.
- **Source install:**
  - Python 3.11 or newer
  - [uv](https://astral.sh/uv): `curl -LsSf https://astral.sh/uv/install.sh | sh`
  - Node.js 20.19+ or 22.12+ with npm, to build the frontend (CI and the Docker image use Node 24). Running the frontend tests needs Node 22.22.2+, 24.15+ or 26+

<details>
<summary>Finding your serial port</summary>

```bash
#######
# Linux
#######
ls /dev/ttyUSB* /dev/ttyACM*

#######
# macOS
#######
ls /dev/cu.usbserial-* /dev/cu.usbmodem*

###########
# Windows
###########
# In PowerShell:
Get-CimInstance Win32_SerialPort | Select-Object DeviceID, Caption

######
# WSL2
######
# Run this in an elevated PowerShell (not WSL) window
winget install usbipd
# restart console
# then find device ID
usbipd list
# make device shareable
usbipd bind --busid 3-8 # (or whatever the right ID is)
# attach device to WSL (run this each time you plug in the device)
usbipd attach --wsl --busid 3-8
# device will appear in WSL as /dev/ttyUSB0 or /dev/ttyACM0
```

</details>

## Quick start

Running from source is recommended over Docker: intermittent serial communication issues have been seen in containers on \*nix systems.

### From source

```bash
git clone https://github.com/Elektr0Vodka/RTFM-EV.git
cd RTFM-EV

uv sync
cd frontend && npm install && npm run build && cd ..

uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open http://localhost:8000. The API docs are at http://localhost:8000/docs.

Pick the radio with environment variables (only one transport at a time):

```bash
# Serial (explicit port; leave unset to auto-detect)
MESHCORE_SERIAL_PORT=/dev/ttyUSB0 uv run uvicorn app.main:app --host 0.0.0.0 --port 8000

# TCP
MESHCORE_TCP_HOST=192.168.1.100 MESHCORE_TCP_PORT=5000 uv run uvicorn app.main:app --host 0.0.0.0 --port 8000

# BLE
MESHCORE_BLE_ADDRESS=AA:BB:CC:DD:EE:FF MESHCORE_BLE_PIN=123456 uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

On Windows (PowerShell), set environment variables as a separate statement:

```powershell
$env:MESHCORE_SERIAL_PORT="COM8" # or your COM port
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

> [!WARNING]
> **Windows + MQTT:** Python's default Windows event loop (ProactorEventLoop) does not work with the MQTT libraries. If you configure any MQTT integration, add `--loop none` to the uvicorn command:
>
> ```powershell
> uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --loop none
> ```
>
> Without it the app starts, but MQTT connections fail and the UI shows a toast with this guidance.

On Linux you can install the app as a `systemd` service (named `remoteterm`) that starts on boot and restarts on failure:

```bash
bash scripts/setup/install_service.sh
```

See [README_ADVANCED.md](README_ADVANCED.md#systemd-service) for details.

`scripts/setup/fetch_prebuilt_frontend.py` downloads a prebuilt frontend into `frontend/prebuilt` from the fork's latest GitHub release, so you can skip the Node build. It only works once the fork publishes a release that carries a prebuilt frontend; until then, build the frontend as shown above.

#### Upgrading a source checkout

```bash
# If you run it as a systemd service, stop it first:
sudo systemctl stop remoteterm

cd RTFM-EV
git pull
uv sync
cd frontend && npm install && npm run build && cd ..

# Restart the service (or re-run uvicorn manually):
sudo systemctl start remoteterm
```

> [!IMPORTANT]
> `git pull` alone is not enough. The browser loads the compiled frontend from `frontend/dist`, which is gitignored and only regenerated by `npm run build`, and `uv sync` picks up backend dependency changes.

### Docker

> [!WARNING]
> Docker has had intermittent issues with serial event subscriptions. The source install above is more reliable.

The published image `ghcr.io/elektr0vodka/rtfm-ev:latest` is rebuilt on every push to `main`. Create a local `docker-compose.yml` (gitignored, so pulls do not overwrite it) in one of two ways:

```bash
# Copy the example and edit the device mapping and environment by hand
cp docker-compose.example.yml docker-compose.yml

# Or generate one interactively
bash scripts/setup/install_docker.sh
```

The interactive generator enables a self-signed (snakeoil) TLS certificate by default, so the app is served over HTTPS; decline if you want plain HTTP or terminate TLS elsewhere. It can collect BLE settings, but BLE from Docker still needs manual compose changes (Bluetooth passthrough, possibly privileged mode or host networking). For BLE, the source install is simpler.

Then start it:

```bash
sudo docker compose up # add -d to run in the background once it works
```

The database lives in `./data/` (bind-mounted), the same place the source install uses.

```bash
# Update to the latest image
sudo docker compose pull
sudo docker compose up -d

# Stop
sudo docker compose down
```

Notes:

- To build from your checkout instead, replace `image: ghcr.io/elektr0vodka/rtfm-ev:latest` with `build: .` and run `sudo docker compose up -d --build` (`pull` only fetches remote images).
- Local builds are architecture-native: on Apple Silicon and ARM64 Linux (for example a Raspberry Pi) they produce an ARM64 image. The published image is built for amd64 and arm64.
- Rootless Docker has been observed to fail on serial-device mappings even with a correct compose file.
- The container runs as root for serial compatibility. On Linux, switching between native and Docker runs can leave `./data` root-owned; the optional `user: "${UID:-1000}:${GID:-1000}"` line in the compose file keeps ownership aligned with your host user.

### Home Assistant add-on (alpha)

RTFM-EV also runs as a Home Assistant add-on, opened from the HA sidebar, with an import from the RemoteTerm add-on. Add the repository `https://github.com/Elektr0Vodka/RTFM-EV-hassio` in the Add-on Store. Setup and limits: [README_HA.md](README_HA.md#home-assistant-add-on-alpha).

## Configuration

Settings are environment variables with the `MESHCORE_` prefix. Only one transport (serial, TCP or BLE) may be set; if more than one is set, the server refuses to start. With none set, the server auto-detects a serial radio.

| Variable                         | Default                         | Description                                                                                                                              |
| -------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `MESHCORE_SERIAL_PORT`           | (auto-detect)                   | Serial port path                                                                                                                         |
| `MESHCORE_SERIAL_BAUDRATE`       | `115200`                        | Serial baud rate                                                                                                                         |
| `MESHCORE_TCP_HOST`              |                                 | TCP host                                                                                                                                 |
| `MESHCORE_TCP_PORT`              | `5000`                          | TCP port                                                                                                                                 |
| `MESHCORE_BLE_ADDRESS`           |                                 | BLE device address                                                                                                                       |
| `MESHCORE_BLE_PIN`               |                                 | BLE PIN (required when `MESHCORE_BLE_ADDRESS` is set)                                                                                    |
| `MESHCORE_LOG_LEVEL`             | `INFO`                          | `DEBUG`, `INFO`, `WARNING` or `ERROR`                                                                                                    |
| `MESHCORE_ACCESS_LOG`            | `all`                           | Per-request access log lines: `all`, `quiet` (leave out successful GET lines, mostly the browser's polling) or `off`                     |
| `MESHCORE_DATABASE_PATH`         | `data/meshcore.db`              | SQLite database path                                                                                                                     |
| `MESHCORE_BASIC_AUTH_USERNAME`   |                                 | Optional app-wide HTTP Basic auth username; set together with the password                                                               |
| `MESHCORE_BASIC_AUTH_PASSWORD`   |                                 | Optional app-wide HTTP Basic auth password; set together with the username                                                               |
| `MESHCORE_VAPID_SUBJECT`         | `mailto:noreply@meshcore.local` | Web Push VAPID `sub` claim (`mailto:` or `https:`). Apple rejects the default `.local` domain, so set a real address for iOS/Safari push |
| `MESHCORE_HOST_REPEATER_ENABLED` | `false`                         | Server switch needed to arm the [host repeater](#host-repeater) for live forwarding. Shadow mode does not need it                        |
| `MESHCORE_UPDATE_CHECK_ENABLED`  | `true`                          | Check GitHub for a newer fork build and show an in-app indicator; set `false` to disable the outbound request                            |
| `MESHCORE_MULTI_RADIO`           | `false`                         | Run several radios at once, one workspace per radio (experimental). See [Multiple Radios](README_ADVANCED.md#multiple-radios-experimental) |
| `MESHCORE_WARDRIVE`              | `false`                         | Switch on the wardrive plugin. See [Wardrive plugin](README_ADVANCED.md#wardrive-plugin)                                                 |

Remediation and advanced variables (`MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK`, `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE`, `MESHCORE_LOAD_WITH_AUTOEVICT`, `MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT`, `MESHCORE_FLEET_VAULT_ENABLED` and others) are described in [README_ADVANCED.md](README_ADVANCED.md#remediation--advanced-environment-variables). Most other settings live in the app under **Settings**.

## Security

- **Trusted networks only.** The app has no user accounts, sessions or per-feature permissions. Do not put it on an untrusted network or open it to the public.
- **Basic auth is a coarse gate.** `MESHCORE_BASIC_AUTH_USERNAME` and `MESHCORE_BASIC_AUTH_PASSWORD` enable app-wide HTTP Basic auth. Pair it with HTTPS, since Basic credentials are not safe over plain HTTP ([HTTPS setup](README_ADVANCED.md#https)).
- **Permissive CORS by design.** The backend allows all origins so any device on your network can reach it. Cross-origin browser JavaScript is therefore not a reliable way to use the Basic auth gate.
- **The wardrive plugin is off by default.** With `MESHCORE_WARDRIVE=true`, `/wardrive/` and `/api/wardrive/` skip the Basic auth gate and use wardrive accounts instead. Keep the Basic auth gate on when you use it, or anyone who can reach the wardrive page can reach the whole app ([details](README_ADVANCED.md#wardrive-plugin)).
- **The fleet key vault is off by default.** With `MESHCORE_FLEET_VAULT_ENABLED=true` the app stores private keys and passwords encrypted under a passphrase. It has no user accounts behind it, a forgotten passphrase cannot be recovered, and it needs HTTPS. Read [the notes](README_ADVANCED.md#fleet-key-vault) first.
- **No Python bots.** This fork removed the upstream bot system, so the app has no feature that runs user-supplied code on the server.
- For stronger access control, put the app behind a reverse proxy such as Nginx. Full access control and user management are outside the scope of this app.

## Firmware and node support

### meshcomod (DMC-EV) firmware

[meshcomod](https://github.com/Elektr0Vodka/meshcomod) (DMC / DMC-EV) is a multi-transport companion firmware for Heltec and Seeed LoRa devices. When the connected radio runs meshcomod, a **Meshcomod (DMC-EV)** panel appears under **Settings > Radio**:

- **CAD (Channel Activity Detection):** check for channel activity before each transmit and defer while the channel is busy (needs CAD-capable meshcomod firmware).
- **GPS:** enable the on-board GPS receiver and set its reporting interval (0 to 86400 seconds).
- **Full capture:** let the radio pass on frames it normally drops: over-long frames (174-255 bytes), damaged frames (CRC or header error) and a count of frames lost to a full receive queue. Over-long frames go through the normal packet pipeline. Damaged frames are kept for 7 days apart from the packet history and show in the Packet Feed only with **Show damaged frames** on; they never reach MQTT or any other integration. Needs a meshcomod build with Full capture (command `0xE0`); the setting lives in RAM on the radio and RTFM-EV sends it again on every connect. Nothing extra is sent over the radio.

Detection is automatic from the radio's device info; each control disables itself when the firmware build does not report support, and the panel is hidden on other firmware. Stock companion firmware that reports the `gps` custom var gets a standalone GPS toggle instead.

meshcomod v1.18.0.1 and later also have the [MeshCore 1.18 companion command line](#meshcore-118-companion-command-line). When the build includes the meshcomod **companion receive filter** (the `filter` command, see meshcomod's `docs/companion_receive_filter.md`), a **Companion receive filter** card appears under **Settings > Radio**:

- **Settings:** filter on/off, the malformed group text scan, the maximum message age, blocked path prefixes, and sender and text rules (block, or throttle with `secs` and `prob`).
- **Counters:** messages hidden since the radio started, per reason, per prefix and per rule. RTFM-EV samples the totals every minute and shows them over time (stored like airtime history and kept for the same retention period).
- **Backup:** the settings are kept per radio. The first read and every change made in RTFM-EV update the backup; a plain read never overwrites it, so after a flash or `filter reset` **Restore backup to radio** writes the old settings back.

Everything goes through the radio's own command line and never transmits. The radio's replies are capped at 158 bytes, so a long rule list can come back cut off; the card says so when that happens. The radio's raw RX log is not filtered, so messages the radio hides can still appear in RTFM-EV, which decodes that log itself.

meshcomod also lists a built-in **Meshcomod** contact (key prefix `MESHCM`). Its chat is the radio's own command line: messages sent there (`help`, `status`, `wifi scan`, `wifi status`, `tcp on`/`off`, `ble on`/`off`, `ota check`, ...) run on the radio and never go out over LoRa, and the replies come back in the same chat. RTFM-EV treats it as such:

- The chat explains this and has buttons that put `help`, `status`, `wifi status` or `ota check` in the message box. `reboot`, `bootloader`/`dfu`, `ota update`/`start`/`url`, `wifi off`, `wifi clear`, `tcp off` and `ble off` ask for confirmation first.
- Sending skips what a mesh DM needs (loading the contact onto the radio, flood scope, retries, path reset); the radio confirms the message itself. The contact is never loaded into, removed from or counted against the radio's contact table.
- Its chat is not sent to MQTT, Home Assistant, webhooks, SQS, Apprise or Web Push and gives no notification, sound or buddy line; replies still count as unread.
- Trace, path discovery, telemetry, the Remote CLI and telemetry permission switches, route suggestions, contact sharing and the remote console are hidden for it. The API refuses trace, path discovery, telemetry, the permission and routing changes and remote commands for it (409).

### MeshCore 1.18 companion command line

MeshCore companion firmware 1.18 added a command line to the companion radio itself. With a 1.18 or newer radio connected:

- **Your radio:** a **Command line** card in **Settings > Radio** and on **My Node** runs commands on the connected radio (for example `get radio`, `set cad on`, `set tz.offset 2`, `set wifi.ssid`). It runs on the radio and never transmits.
- **Another companion:** the same console in a chat contact's info, or the command line toggle in the DM header, sends the command over the mesh. That companion only answers when it has given you **Remote CLI** permission.
- **Remote CLI permission:** the **Remote CLI** switch in a chat contact's info lets that contact run commands on your radio. Only turn it on for contacts you trust: they can reboot the radio, change its radio settings and read its WiFi password.
- `reboot`, `poweroff`, `shutdown`, `set radio`, `set pin` and `set wifi.*` ask for confirmation first.

Older companion firmware, meshcomod before v1.18.0.1 and OpenHop do not have this command line; the cards say so.

### OpenHop nodes

[OpenHop](https://github.com/openhop-dev/openhop_repeater) repeaters and room servers (a Python MeshCore daemon) work in two ways:

- **As the radio:** OpenHop speaks the companion protocol over TCP (default port 5000), so point the app at its host and port like any TCP radio.
- **As a managed node:** when the connected node is detected as OpenHop, an **OpenHop** section appears with Node panes (Config, System, Update, CAD) and Mesh panes (Policy, Plugins, Transport keys, MQTT). They use OpenHop's REST API; set the API URL and token (write-only) under **Settings > Radio** first. Actions with real-world effect ask for confirmation. With the API configured, the My Node airtime and receive-error charts read from the OpenHop API.

### Host repeater

RTFM-EV can judge every packet its radio receives the way a repeater would: MeshCore forwarding rules, `flood.max`, region and loop settings, the DMC packet filter, DMC duty-cycle region gating, OpenHop-style policy rules (modelled on the [jhuebert/MeshCore](https://github.com/jhuebert/MeshCore) repeater filter) and an advert limiter. Configure it under **Settings > Host repeater**.

- **Shadow mode** shows what would be forwarded or dropped, host latency and the airtime forwards would use. It never forwards; only the opt-in neighbour poll (below) transmits.
- **Armed mode** forwards for real. It needs all of: `MESHCORE_HOST_REPEATER_ENABLED=true`, the admin switch in Settings, a non-OpenHop radio with firmware raw send (companion v1.16+), firmware client repeat off, an EU sub-band whose duty-cycle limit meets the configured minimum, and a confirmation in the browser.
- It disarms itself when the radio disconnects (opt-in re-arm on reconnect), when firmware client repeat is found on, when the radio's frequency, modulation or identity changes, when raw sends keep failing, when measured TX airtime over the last hour exceeds the sub-band limit, or when the forward queue is stuck. **Disarm** in Settings and `POST /api/radio/host-repeater/disarm` are the kill switch; it always starts disarmed after a restart, and a **Repeating** badge shows in the top bar while armed.
- It forwards on the main mesh frequency, like an OpenHop repeater. Make sure you are allowed to operate a repeater where you are.
- The DMC packet filter follows the `dmc-observer-dev` firmware: hop and rate limits (with soft cutoff), minimum path hash size, blocked channels, the malformed scan, a per-node advert window, blocked path prefixes, sender and text rules (block, throttle or a share of matches) on Public and watched `#` channels, a message age limit (RTFM-EV also drops messages stamped that far in the future, which the firmware lets through), and a dry-run mode that counts drops without dropping.
- **Neighbour poll** (opt-in, transmits): every 12-336 hours it sends one zero-hop repeater discover and asks each neighbour for its flood regions, like a DMC observer repeater. The neighbours table also fills from zero-hop repeater adverts.
- With the community MQTT integration, the host repeater can publish the DMC observer `filter` topic (filter counters and region gate state) and this node's own `neighbors` topic. Both are opt-in per integration and only publish while the host repeater is in shadow or armed mode; shadow counters are marked `dryrun`.

### Spam Guard

Spam Guard detects channel spam behaviour and, in Protect mode, keeps the host repeater or a connected OpenHop node from forwarding it. It is modelled on [openhop-spamguard](https://github.com/flackrat/openhop-spamguard) and written from scratch for RTFM-EV. Switch it on in Settings > Protection > Spam Guard; a **Spam Guard** page then appears in the sidebar.

- **It judges behaviour, never people or opinions:** the same text under several made-up or brand-new names, floods of copies, repeaters that spam enters the mesh through, and a repeater that keeps changing its identity. There is no "block this sender" button, and every automatic block expires.
- **Monitor** (the starting mode) detects and shows spam without blocking anything. **Protect** makes the host repeater drop what a block catches. That only has an effect on air while the [host repeater](#host-repeater) is armed; in shadow mode you see what would have been dropped.
- **Known people** (names seen sending three genuine messages) pass the blocks that hold people. On a fresh start, and after forgetting what it learnt, Spam Guard learns them from the chat RTFM-EV stored in the last day, so regulars are not all strangers at first. A regular caught by a block while heard from their usual repeater keeps counting towards known, and regulars saying the same greeting never make a spam campaign. **Lockdown** lets only known names through for a while during a heavy attack. Messages from normal-looking names that were held are listed with a **Let through** button.
- **Repeat guard:** one name sending the same message more than 3 times in 10 minutes gets further copies of it held back for an hour. Their first copies, and anything else they say, still go out, and other people quoting it are not affected. Adjustable under Duplicate suppression.
- **Newer floods:** a real-looking first name with a random tag (`Marco-7fq2k`, not a call sign such as `Jan-pd0abc`) counts as a made-up name, and so does short unreadable text from a name Spam Guard does not know (**Treat unreadable random text as spam**, on by default).
- **Duplicate suppression** lets the first copy of a longer message through and holds back its repeats for a while. **Block repeats from** sets whose: other names (the default), the same name only, everyone, or everyone except known people and trusted names (their copies make no rule, and the rule lets them through). A caught repeat carries a Duplicate marker in chat; it is not a spam flag. How long a message must be before it counts is a setting (30 characters by default, 5 at the least). Removing a duplicate block by hand forgives the copies seen so far: the next message with that text counts as a first copy again.
- **In chat**, flagged messages carry a Spam marker and each channel message has **This is spam** / **Not spam**. **Hide spam** hides flagged messages and keeps them out of unread counts, mentions, push notifications and the Ollama unread summary. **Hide duplicates** hides the repeats that carry the Duplicate marker.
- **Evidence log and replay** (off by default): keeps every analysed message and your This is spam / Not spam answers for 1 to 30 days. Download it as JSON Lines, optionally scrambled (sender names and @mentions replaced by codes, channel names left out), or replay it against other settings to see what they would have caught, missed or wrongly held. A replay changes nothing. The log never holds a channel key.
- **Spam, not opinions:** a text you block yourself (Block text, This is spam) only stops names Spam Guard does not know, needs at least 12 characters, and This is spam is refused for someone it knows. Every text block, and a repeater block that also stops known people, lasts at most a week and cannot be kept for ever.
- **Big floods:** when at least 12 made-up names arrive through at least 6 repeaters within two minutes, only known people get through for 15 minutes, then it ends by itself (**Short automatic lockdown during a big flood**, on by default). A campaign block that keeps catching three known people heard from their usual repeater stops by itself, because that is ordinary chat.
- **One tab per protection function:** after Overview come Active blocks, Channels, Exceptions, Blocking by source repeater, Blocking by message text, Duplicate suppression and Sender names, so each function can be checked and switched off on its own. Each tab holds its own settings and timings. Long window (slow spam) and Automatic blocks last for are used by more than one function and show on each of those tabs as one shared value. Lockdown is on the Overview, held messages and the hand-made repeater block on Blocking by source repeater, the hand-made text block on Blocking by message text. Messages, Spam sources, Bot lists and Settings (profiles, evidence log, rules preview, resets) follow.
- **Known people list** (Exceptions tab): search, **Add to Trusted names**, **Never trust** and **Forget** the names Spam Guard knows or is still learning. **Trusted names** (Exceptions tab) is your own list and is kept through both resets; **Trusted contacts** trusts the name of every stored client contact heard by advert (can be switched off; names can be faked); **Never-trusted names** are never learnt or trusted. **Graphs per channel**: with more than one protected channel the Overview graphs can show one channel.
- **Switch to Protect by itself** (off by default, on the Overview under Mode and Sensitivity): after a day with at least 10 spam messages it would have stopped, or three quiet days, it switches to Protect and says so in Activity. It waits for you after a Not spam on something it would block, or when more than 3 genuine-looking messages were held. The Overview shows when, with **Stay in Monitor** and **Watch again**.
- **Keeping it tidy:** a repeater block you add yourself can be limited to one protected channel, which makes fewer rules. The held list, the recent messages list and single spam sources can be cleared. The spam sources list shows every route spam came in through in the last 7 days, not a top few. Settings has two separate resets: one forgets everything that was learnt (blocks included), the other puts the settings back to those of a fresh install.
- **Bots-only channels:** each protected channel has **Detect spam here** (on by default). Untick it on a channel where you only want listed bots blocked: Spam Guard then stops reading that channel, so it makes no duplicate, flood or other automatic blocks there and marks nothing as spam, while **Block listed bots here** still gives it the bot list rule. A block you add by hand for all protected channels still covers it.
- **In the packet feed** (OpenHop radio) each packet shows the policy rule that decides it, for example `Drop rule rtfm-spam:text:7440749b06 (yours)` or one of your own rules, in red for a drop. RTFM-EV works it out from a copy of the node's policy: an indication, the node itself decides. The rule is stored with the packet, so Packet History shows it too, finds a packet by its rule name, can list only the packets a rule decided, and exports it to CSV. The feed's Filters also have **Hide malformed**.
- **A repeater is shared.** What your repeater does not forward disappears for everyone downstream, and they cannot see why. Run Monitor for a day before switching to Protect.
- **On an OpenHop radio** the node forwards on its own, so Protect writes the blocks into the node's policy through its API, as rules named `rtfm-spam:...` placed before and after your own rules. The end of a rule name says where its block came from: `(yours)` for one you made or kept, `(duplicate)` for routine duplicate suppression, `(repeat)` for the repeat guard, `(auto)` for the rest. Every drop rule also says `local_transmission` is not true: OpenHop runs what its own companions send (the one RTFM-EV is connected to included) through the same rules and would not send a message a rule drops, so Spam Guard never stops your own messages there. Your own rules, objects and groups are passed through untouched. It needs the API URL and token under OpenHop management, switches the node's policy engine on, checks the node every minute and puts its rules back if they were changed there. The rules are removed when you switch to Monitor, pause, switch Spam Guard off, connect another radio or shut RTFM-EV down: an OpenHop rule does not expire by itself. A private channel is only enforced on the node after you agree, per channel, to its key being copied into the node's policy file. Nothing is written to a node that already has `spamguard:` rules. With an OpenHop radio the Spam Guard page also holds the node's policy editor (the **Policy** tab); Settings > OpenHop shows it only while Spam Guard is off. Not tested against a real OpenHop node yet.

### Hide by name pattern

For senders who change their name with every message (`Adriaan257`, `Adriaan502`), which Blocked Names cannot catch. Add regular expressions under Settings > Protection > Hide by name pattern, one per line (at most 16), and turn on **Hide by name pattern** there or in the chat filter menu.

- A pattern has to match the whole name and ignores case: `Adriaan\d+` catches `Adriaan257`, but not `Adriaan` or `MijnAdriaan1`. Use `.*bot.*` to match part of a name.
- With the filter on, matching incoming channel messages are hidden in chat and stay out of unread counts, mentions, notifications and unread summaries. They are not deleted, and your own messages are never hidden.
- Saving the list checks stored messages again, so a new pattern also clears older messages and a removed pattern brings them back.
- It only hides messages here. They are still forwarded, and the raw packet feed and the chat popup window still show them.

### Hide malformed: sender clock ahead

**Hide malformed** in the chat filter menu hides channel messages of random characters and messages from a sender whose clock was never set. It also hides messages stamped too far after the time they were received: a sender clock running fast. Set how far under Settings > Protection, **Malformed: sender clock ahead** (minutes, default 60, 0 = off).

- Saving the limit checks stored messages again. The first start with this version flags stored messages with the default.
- With **Treat malformed messages as spam** on in Spam Guard, these messages count there too.

### Bot lists

A bot list names known bots: an exact sender name, with an optional public key and note. Lists live on the **Bot lists** tab of the Spam Guard page. They work without Spam Guard: with it switched off the page shows only that tab, reached through Settings > Protection > Bot lists > Open bot lists.

- **Enable a list** and its senders get a Bot marker in chat. Names are matched exactly and case-sensitively, so a person who uses the same name is marked too. "Never a bot" excepts a name on every list.
- **Hide bots** (chat filter menu or the Bot lists tab) hides listed senders in chat and keeps them out of unread counts, mentions and notifications. Search still shows them.
- **Block forwards** (per list, off by default) stops this repeater relaying channel messages from the list's names. It works through Spam Guard in Protect mode, on its protected channels that have **Block listed bots here** ticked (on by default; untick it on a channel that needs no bot rule, which keeps the rule count down; untick **Detect spam here** on a channel where you want only the bot rule and no spam detection); the line under the switch says whether it is active or what it is waiting for. Names a subscription's refresh adds are held for your review first. Other repeaters still relay those messages, and they still arrive here.
- **Share a list** with Export, which writes a JSON file. Import file stores such a file as a new list of your own, switched off, so you can read it before you enable it.
- **Subscribe to a list** by its https address. RTFM-EV shows the list before storing it, keeps it read-only and switched off until you enable it, and refreshes it once a day. The host of the list sees your internet address on each refresh.
- **One list ships with RTFM-EV.** It is read-only and off until you enable it.
- **From chat**, a message's actions offer "Add to bot list" and, for a listed name, "Not a bot".

A bot list does not change what this repeater forwards unless its Block forwards switch is on. That part is tested against the host repeater's engine and a stand-in for the OpenHop policy API, not on air.

### Spam Guard profiles

A profile is a saved set of Spam Guard detection settings plus the mode (Monitor or Protect). Profiles live on the Spam Guard page, Settings tab.

- **Save current as profile** stores what is in force now under a name.
- **Apply** shows every value that will change, old and new, and then puts the profile's values in place. A profile that switches to Protect asks for a confirmation, because Protect makes this repeater stop forwarding what Spam Guard blocks.
- The card shows the profile **in use**. When the settings have been changed since, it says "modified" and offers **Save to profile** and **Revert**.
- **Export** downloads a profile as a JSON file; **Import file** stores one from a file. An imported profile is never applied by importing it.

A profile never holds the protected channels, channel keys, the exception lists, the pause or the evidence log settings, and applying one leaves those as they are. Nothing switches on its own.

What a profile that switches to Protect does on air was not tested on a real repeater.

## Documentation

- **Documentation site:** [elektr0vodka.github.io/RTFM-EV](https://elektr0vodka.github.io/RTFM-EV/): this README, advanced setup, Home Assistant and the User Guide in English, Dutch and German.
- **User Guide:** in the app under **Tools > User Guide** (`#manual`), in English, Dutch and German. Sources: [frontend/src/content/manual/](frontend/src/content/manual/).
- [README_ADVANCED.md](README_ADVANCED.md): remediation and advanced variables, metrics endpoint, fleet key vault and USB configs, backup and restore, data retention, contact loading issues, reverse proxy, multiple radios, HTTPS, wardrive plugin, systemd, SNMP agent, observer poll readings, companion bridge, TAK Stream, debug logging, branding.
- [README_HA.md](README_HA.md): Home Assistant integration, entities, example automations and the add-on (alpha).
- [CHANGELOG-DMC-EV.md](CHANGELOG-DMC-EV.md): changes made in this fork.
- [docs/](docs/): the [parity audit](docs/parity-audit.md) against the official app and DMC firmware, and [sources of truth](docs/sources-of-truth.md).
- Live API docs at http://localhost:8000/docs once the backend runs.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for local development, tests, linting and E2E notes. If you extend the app with an LLM, have it read the three `AGENTS.md` files: [AGENTS.md](AGENTS.md), [app/AGENTS.md](app/AGENTS.md) and [frontend/AGENTS.md](frontend/AGENTS.md).

This project is developed with heavy agentic assistance, guided by an engineer who cares about clean code and good tests. There is no warranty of fitness for any purpose, and you may find bugs.

## License and credits

- MIT licensed; see [LICENSE.md](LICENSE.md). Copyright 2026 Jack Kingsman, author of the upstream [RemoteTerm for MeshCore](https://github.com/jkingsman/Remote-Terminal-for-MeshCore).
- Third-party licenses: [LICENSES.md](LICENSES.md).
- The internationalization approach and portions of the Dutch and German translation strings are adapted from [kiekr-i18n](https://github.com/marcelverdult/kiekr-i18n) by Marcel Verdult ([@marcelverdult](https://github.com/marcelverdult)), licensed under CC-BY 4.0.
