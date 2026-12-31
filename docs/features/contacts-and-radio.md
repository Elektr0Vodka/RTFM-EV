# Contacts, nodes and your radio

Contact pages, repeater, room server and sensor dashboards, managing the connected radio, and what RTFM-EV adds for particular firmware (MeshCore 1.18+, meshcomod, OpenHop).

Per-screen detail: User Guide sections Contacts and nodes, and Settings ([English source](../../frontend/src/content/manual/en.md#contacts-and-nodes)).

## Contacts

- **Contact Manager** (Library group): all contacts in one table with bulk actions, export, local names, a **Blocked** view with Unblock, and group rename and delete. See [Library](library.md#contact-manager).
- **Contact pages** with position history, advert paths, previous names, nearest repeaters and scored message routes.
- **Radio residency** per contact (Auto, Pin, App only; with Auto the order is favorites, people you wrote a direct message to from this app, people who only wrote to you, then contacts heard by advert, where contacts first heard in the last day, and contacts the radio holds that this server has not heard yet, get at most a quarter of the places after the favorites), notes, owner, a manual location (used while the node advertises none, or always with **Settings > Map and location > Hand-set locations**), battery chemistry and telemetry sharing permissions.
- **Delete** a contact only, or everything about the node (its history, and optionally its messages) so it counts as new when heard again; useful against fake nodes.
- **Discovery filters:** block discovery of new node types, or skip new nodes of a type whose advert has no location.
- **New contacts per hour:** received adverts create at most 500 new contacts per hour (Settings > Data and storage > New contacts; `0` for no limit). A node that is left out is added when a later advert of it arrives; contacts you already have are always updated. Mesh Health shows the count.
- **Only newer adverts count:** an advert changes a contact only when its own time is newer than the newest advert already taken from that node, as the firmware does. An older one changes nothing (name, type, position, last heard, paths); the packet is still stored and counted. A node whose clock was set back shows **Adverts from this node are being left out** on its contact page, with **Accept its adverts again** to take its next advert. A stored time more than a day ahead of this server's clock (a node whose clock ran ahead and was corrected) is put right by itself: the next advert of that node whose time is within a day of this server's clock is taken. That only happens while the nodes heard lately carry about the same time as this server. Only the signed part of an advert is read.
- **Unused contact cleanup** (off by default): removes contacts that were not heard for 30 days and that nobody used. See [Data retention](../backup-and-upgrade.md#data-retention).
- **Direct messages from stored packets:** a received direct message is tried against at most 64 contacts that fit its sender byte: favourites first, then contacts you exchanged direct messages with, then the most recently heard. A message from a contact outside those 64 still arrives when that contact is on the radio.
- **Sidebar:** favorites split by node type, your own contact groups, and an **Owned** section for nodes your radio owns.
- **Routing:** routing override, Path Discovery and Direct Trace per contact; copy a received message path in reverse to use as a routing override.
- **Route updates:** a returned path (PATH packet) that was received before changes nothing, and one that does not answer a message of yours does not replace a route that delivered a message in the last 10 minutes.
- **Keep this route / Forget route** on the contact page: write your routing override back when the radio replaced it (at most once a minute per contact, nothing is transmitted), see when that happened and where the route came from, or clear the route so the next message floods once.
- **Suggested DM routes** for companions, built from the paths they were heard on, with an optional analyzer check. Suggest only: you pick one to set it as the routing override.
- **Per-contact region** for direct messages: scope flood-routed DMs to a region, force them unscoped, or follow the global setting.
- **Name resolution** for contacts known only by public key, from the synced analyzer map or opt-in analyzer lookups.
- **Node clocks:** each contact shows how far its clock is off, read from the time in its adverts (nothing is sent). A tracked repeater can have its clock set automatically when it runs behind (opt-in, checked against the rest of the mesh first).
- **Scheduled telemetry** for repeaters and up to 8 other contacts: Settings > Contacts and channels, Tracked repeater telemetry and Tracked contact telemetry.
- **Triangulate** link-out to the DMC triangulator.

## Repeaters, room servers and sensors

- **Repeater dashboard:** login, status and settings panes, a CLI console with command suggestions (stock MeshCore 1.19, DMC firmware and meshcomod commands), telemetry history, config change history, and a settings editor that confirms and reads back each change. That includes SNMP on and off on observer firmware and the read-only login password (firmware 1.19+). Repeaters on firmware 1.19+ can push live telemetry (needs a read-only or admin login); pushed values join the sensor lines in the telemetry history graph and its CSV.
- **Room server dashboard** with telemetry, ACL, sensor data, console and ACL change history. **Sync now** asks the room server for recent messages again; **Resync history** fetches every post the room still holds. When a room's clock went back behind its own newest post (more than 5 minutes, read from its adverts, nothing is sent), the conversation and contact page say so and offer the resync.
- **Sensor dashboard** above the sensor's chat: login, LPP telemetry, min/max/average, access list, console and live telemetry push (firmware 1.18+: the sensor sends new readings when a watched value changes; from 1.19 also when it moves more than a set distance).
- **SNMP over your LAN** for observer firmware repeaters and room servers and for meshcomod companions: see [Network and assets](network-and-assets.md#snmp).

## Your radio

Settings > Radio and Settings > Connection.

- **Connection:** serial, TCP or BLE, chosen with environment variables ([Configuration](../configuration.md#radio-connection)). Serial is auto-detected when no transport is set.
- **Radio parameters**, path hash mode (1, 2 or 3 bytes per hop when the firmware supports it), location, adverts, default flood scope and **Known regions** (with a pick list from the community region catalog).
- **GPS** toggle on any radio that reports one, stock companion firmware included.
- **Radios:** the app remembers every radio that has connected. Battery, noise floor and airtime history is kept per radio; a different radio connecting brings a prompt (new radio or replacement). Settings > Connection > Radios.
- **Loadouts:** named sets of channels and contacts to load onto the radio, for example before disconnecting it. Settings > Contacts and channels.
- **Keep channels on the radio** (off by default): RTFM-EV normally clears the radio's channel slots when it connects. With this on it only copies the channels, so other apps on the same radio keep seeing them. A send uses the channel's own slot or a free one and never overwrites a channel RTFM-EV did not load itself; without a free slot the send gives an error. Settings > Contacts and channels, below the loadouts.
- **Put channels back when disconnecting** (off by default): without the option above, RTFM-EV clears the radio's channel slots while it is connected, so other apps on the same radio do not see those channels during that time. With this on it remembers what was on the radio, per radio, and before a planned disconnect (the Disconnect button or a normal shutdown) it puts back the original channels, a default loadout, or both. See [My channels are gone from the radio](../troubleshooting.md#my-channels-are-gone-from-the-radio). Settings > Contacts and channels, below the loadouts.
- **Temporary radio settings** from any chat header: put the companion on another mesh's settings (for example SF8 next to an SF7 mesh) for a set time, with an optional region. RTFM-EV switches back by itself, also after a restart, and pauses automatic adverts, beacons, telemetry polls and integrations unless you keep them on. Per-contact settings with an optional automatic switch before each DM, and scan lists that cycle through several settings. Packets, messages and contacts heard on other settings get an `SF8` style pill and can be filtered by SF. A different coding rate alone gets no pill: radios that differ only in coding rate still hear each other. Not on OpenHop nodes, which keep their own radio settings.
- **Several radios at once:** see [Multiple radios](../multiple-radios.md).

## MeshCore 1.18+ companion command line

MeshCore companion firmware 1.18 added a command line to the companion radio. With a 1.18 or newer radio:

- **Your radio:** a **Command line** card in Settings > Radio and on My Node runs commands on the connected radio (for example `get radio`, `set cad on`, `set tz.offset 2`, `set wifi.ssid`). It runs on the radio and never transmits.
- **Another companion:** the same console in a chat contact's info, or the command line toggle in the DM header, sends the command over the mesh. That companion only answers when it has given you **Remote CLI** permission.
- **Remote CLI permission:** the **Remote CLI** switch in a contact's info lets that contact run commands on your radio. Only turn it on for contacts you trust: they can reboot the radio, change its radio settings and read its WiFi password.
- `reboot`, `poweroff`, `shutdown`, `set radio`, `set pin` and `set wifi.*` ask for confirmation first. Commands other companions send to your radio show in the DM as a marked line, never as chat.

Older companion firmware, meshcomod before v1.18.0.1 and OpenHop do not have this command line; the cards say so.

## DMC companion firmware: frequency error

Every transmitter is a little beside the exact frequency, and a repeater sends with its own radio. DMC companion firmware can tell an app how far that was for each packet, on an SX1262, SX1268, LLCC68 or SX1276 radio. RTFM-EV asks for it on every connect. There is nothing to set, and other firmware goes on as before.

- A packet shows its **Frequency error** on the Packets page and in its details, and the CSV of the packet history has it as the last column.
- **Mesh Health > Relay reception** has the middle value per relay, with the lowest and highest in its details.
- It is the frequency of your radio minus that of the transmitter: above 0 means that the transmitter is lower. Your radio has a deviation of its own, so only compare transmitters heard by the same radio. After a change of radio, Relay reception shows the values of the newest one only. Both drift with the temperature.
- Radios that cannot measure it, and packets stored before, show nothing. That is not the same as 0.
- [Community MQTT](../integrations/mqtt-and-automation.md) sends it along as `freq_error` to the DutchMeshCore collectors and meshcore-analyzer.eu only, as the DMC observer firmware does by itself.

With this firmware, packets of 174 bytes and longer come in as well; a companion leaves those out otherwise. The question goes to your own radio only and nothing extra is transmitted.

## meshcomod (DMC-EV) firmware

[meshcomod](https://github.com/Elektr0Vodka/meshcomod) is a multi-transport companion firmware for Heltec and Seeed LoRa devices. When the connected radio runs it, a **Meshcomod (DMC-EV)** panel appears under Settings > Radio:

- **CAD (channel activity detection):** check for channel activity before each transmit and wait while the channel is busy (needs CAD-capable firmware).
- **GPS:** switch the on-board GPS on and set its reporting interval (0 to 86400 seconds).
- **Full capture:** let the radio pass on frames it normally drops: over-long frames (174 to 255 bytes), damaged frames (CRC or header error) and a count of frames lost to a full receive queue. Over-long frames go through the normal packet pipeline. Damaged frames are kept for 7 days apart from the packet history and show in Packets > Live feed only with **Show damaged frames** on; they never reach MQTT or any other integration. Needs a build with Full capture (command `0xE0`). The setting lives in the radio's RAM, so RTFM-EV sends it again on every connect. Nothing extra is transmitted.

Detection is automatic from the radio's device info. Each control disables itself when the build does not report support, and the panel is hidden on other firmware. Stock companion firmware that reports the `gps` custom var gets a standalone GPS toggle instead.

**Companion receive filter.** When the build includes meshcomod's receive filter (the `filter` command), a **Companion receive filter** card appears under Settings > Radio:

- **Settings:** filter on or off, the malformed group text scan, the maximum message age, blocked path prefixes, and sender and text rules (block, or throttle with `secs` and `prob`).
- **Counters:** messages hidden since the radio started, per reason, per prefix and per rule. RTFM-EV samples the totals every minute and shows them over time.
- **Backup:** the settings are kept per radio. The first read and every change made in RTFM-EV update the backup; a plain read never overwrites it, so after a flash or `filter reset`, **Restore backup to radio** writes the old settings back.

Everything goes through the radio's own command line and never transmits. Replies are capped at 158 bytes, so a long rule list can come back cut off; the card says so. The radio's raw receive log is not filtered, so messages the radio hides can still appear in RTFM-EV, which decodes that log itself.

**The Meshcomod contact.** meshcomod lists a built-in **Meshcomod** contact (key prefix `MESHCM`). Its chat is the radio's own command line: messages sent there (`help`, `status`, `wifi scan`, `wifi status`, `tcp on`/`off`, `ble on`/`off`, `ota check` and so on) run on the radio and never go out over LoRa. RTFM-EV treats it that way:

- The chat explains this and has buttons that put `help`, `status`, `wifi status` or `ota check` in the message box. `reboot`, `bootloader`/`dfu`, `ota update`/`start`/`url`, `wifi off`, `wifi clear`, `tcp off` and `ble off` ask for confirmation first.
- Sending skips what a mesh DM needs (loading the contact, flood scope, retries, path reset). The contact is never loaded into, removed from or counted against the radio's contact table.
- Its chat is not sent to MQTT, Home Assistant, webhooks, SQS, Apprise or Web Push and gives no notification, sound or buddy line; replies still count as unread.
- Trace, path discovery, telemetry, the Remote CLI and telemetry permission switches, route suggestions, contact sharing and the remote console are hidden for it, and the API refuses them (409).

## OpenHop nodes

[OpenHop](https://github.com/openhop-dev/openhop_repeater) repeaters and room servers (a Python MeshCore daemon) work in two ways:

- **As the radio:** OpenHop speaks the companion protocol over TCP (default port 5000), so point RTFM-EV at its host and port like any TCP radio.
- **As a managed node:** when the connected node is detected as OpenHop, an **OpenHop** section appears in Settings with Node panes (Config, System, Update, CAD) and Mesh panes (Policy, Plugins, Transport keys, MQTT). They use OpenHop's REST API; set the API URL and token (write-only) under **Settings > Radio > OpenHop management** first. Actions with real-world effect ask for confirmation. With the API set, the My Node airtime and receive-error charts read from the OpenHop API.

RichGuard on an OpenHop radio: see [Protection](protection.md#richguard-on-an-openhop-radio).
