# Monitor

The **Monitor** group in the sidebar: My Node, Dashboards, Mesh Health, Watches, Performance, Soundscape and Cockpit. Everything here works from data RTFM-EV already stored or measured; none of these pages transmits, unless a card runs a command on your own radio.

Per-screen detail: User Guide section Tools ([English source](../../frontend/src/content/manual/en.md#tools)).

One time-range selector is shared across the analysis views. Charts zoom and pan. The **+** on a chart opens it larger, with the same controls and a **Share** button that makes an image and an animation of the graph.

## My Node

Statistics about your own radio: radio details and charts over a time range you choose, from 20 minutes to a year. Packets and bytes, RSSI and SNR with the noise floor, **Airtime utilization**, **Receive errors**, nodes heard, neighbours, path hash width, busiest channels, and the **Directly heard radar** (nodes heard at 0 hops by bearing and distance). The **Live signal** card plots the RSSI of every packet of the last few minutes by packet type against the noise floor, with last, noise floor, peak and margin meters.

My Node is the built-in dashboard: every section and chart is a card you can move, resize or remove, and **Reset to default** brings the original layout back. With more than one radio (or history from before radio tracking), a **Radio** picker chooses whose battery, noise floor and airtime you see.

## Dashboards

Build your own pages from cards on a 12-column grid (drag and resize, or move and resize buttons for keyboard and touch). Dashboards are stored on the server and listed in the sidebar. Share one as a `.json` file or an `RTFMDASH1:` text code and import it on another install; channel keys are never exported. On a phone the cards stack in one column.

Cards:

- **Note**, **Battery (own radio)**, and every My Node section and chart (each chart can have its own time range).
- **App cards:** the Mesh Health charts (packet types, request volume, spam and bots trend), the stored SNMP values of a node, a small map, a channel feed, and Node watch.
- **Entity cards** (Value, Gauge, Graph, Status) that show one stored metric of a node or of your own radio: LPP sensors, repeater telemetry, SNMP values, last heard, Node watch alerts, and the SNR and RSSI of packets a repeater or room server relayed to you. Entity cards never ask a node for data; with nothing stored they link to where collection is switched on.

The **Radio command line** card runs commands on your own radio, as on My Node. Nothing else on a dashboard sends anything.

## Mesh Health

One page with tabs; each tab has its own address (`#mesh-health/<tab>`).

![Mesh Health, Adverts tab over 7 days: contacts heard, alerts, direct versus flood, hop distance, SNR against RSSI and activity by hour](../images/mesh-health-adverts.png)

- **Adverts:** advert counts per contact, hop and hash mode charts, an activity heatmap, and alerts for nodes that advertise too often. Nodes whose adverts use fewer path hash bytes than your radio are listed and marked (also next to **Hop width** on the contact page, which names the route and the advert width separately when they differ; the route width never warns), because hops on their packets can be mistaken for another node that starts with the same bytes. Nothing is marked for unknown widths, or when your radio's firmware does not report its own.
  **Reception limits** on this tab counts, since the app started: new contacts made from adverts in the last hour against the hourly limit, new nodes not added because of it, adverts left out (older than the last one from that node, or the same one again later), route updates left out, and the search for old direct messages of new contacts (how many wait, and whether it is paused because many new contacts arrive).
- **Requests:** request and response traffic this node has heard.
- **Relay reception:** for flooded packets heard more than once, which relay delivered each copy and with what signal; per-relay history over time.

  ![Mesh Health, Relay reception tab: per packet, the SNR of each copy by the relay that delivered it](../images/mesh-health-relay-reception.png)

- **Prefix collisions:** contacts that share a 1, 2 or 3 byte public key prefix, which makes hops ambiguous.
- **Power outage:** which nodes would stay online when the grid goes down, from each node's power source, and the islands the survivors form.
- **Spam & bots:** spam, malformed and duplicate channel messages, listed bots, and how Spam Guard handled them, with CSV, JSON and text export.
- **Packet types** over time: received packets split by payload type, route or path hash size, as lines or stacked. This tab, Trends and Link walk can also show what [a LAN observer heard](../integrations/lan-observers.md#viewpoints).
- **Trends:** stored network, message and packet breakdowns plus live session statistics. **New nodes per day** (under Historical) charts the nodes heard for the first time over 24 hours, 7 days, 30 days or everything stored, optionally for one node type; click a bar to list them. This was the separate Mesh Trends page; `#mesh-trends` still opens it.
- **Firmware updates:** meshcore_fuota traffic from direct neighbours, grouped by update campaign.
- **Loops:** stored paths that pass the same relay twice, as Loop, Probable or Possible, per packet and per node (also on the contact page).
- **Scope audit:** the regions a repeater declares next to the regions heard from it.
- **Clocks:** how far each node's clock is from the server, from the newest advert of each node in the last 7 days: counts, a histogram, your tracked repeaters and the other nodes out of sync. Passive, except **Sync clocks...**, which after a confirmation logs in to each tracked repeater that is behind (or has no reading) over the mesh in turn and sets its clock. Whether this server's own clock agrees with the mesh is decided by the nodes heard in the last day that it has known for more than a day.
- **Route watch:** routes you define (two or more repeaters or room servers in order). Every 5 minutes the server matches stored packet paths against them and judges each route healthy, unhealthy or no coverage, with a 30-day strip. A healthy route that turns bad sends a Web Push and a desktop buddy line. Passive: nothing is sent.
- **Link walk:** one node in the centre with its observed links around it. Click a neighbour to walk to it; a breadcrumb and Back retrace the walk, and a search box starts from another node. Links come from the last 30 days of stored evidence: signal your radio measured, traces that came back (the SNR of every hop), neighbour tables already fetched from repeaters, neighbouring relays in heard paths, and routes held for contacts. The line colour is the mean SNR (many overheard links have none), the line style the kind of evidence. Also in a map node's popup under **More > Link walk from here**. Addresses: `#mesh-health/link-walk/<public key>` and `#map/walk/<public key>`. Passive: nothing is sent.

## Watches

The home of **Node watch**: watch any contact from its contact page or from here, and get a Web Push and a desktop buddy line when it has not been heard for a set time (default 24 h for repeaters and room servers, 72 h for others), when its stored battery reading is at or under 20 % or 3.5 V, or when the SNR of the packets it relays to you drops 6 dB under its 7-day median (at least 20 receptions). A note follows when a silent node is back. The page shows the watched nodes with their state and rules, recent alerts, the push switch and a button to Route watch. Passive: it only checks data already heard.

## Event log

Write down what you changed or noticed and see it as marks on the graphs. Nothing is recorded by itself. See [Event log and marks on graphs](event-log.md).

## Performance

RTFM-EV watching itself: CPU, memory, event-loop lag (with the stack of what was running during a stall), every background task with overdue ones flagged, the packet pipeline step by step, database and radio timing, outputs, API routes and recent warnings. Live every 5 seconds, history for 30 days, no extra dependency.

## Soundscape

Generative music made from the packets the radio hears, from the sound button in the header or as its own page with a light field for a wall screen. Every packet type is a voice whose loop plays when that type was heard; a clearer signal plays a higher note, more hops a longer echo. Several moods, a volume and a switch for the music bed. All sound is synthesised in the browser; nothing is sent over the radio.

## Cockpit

A full-window scene in which your buddy flies a small ship through the traffic your radio hears, with instruments for the scope, radio, chat, speed and node facts. It is also the app's screensaver when you switch that on. See [Cockpit](cockpit.md).
