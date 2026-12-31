# LAN observers

An observer is a repeater or room server with MQTT observer firmware. If you have some on your own network and an MQTT broker of your own, RTFM-EV can read what they report from that broker and show it on **Tools > LAN Observers**: battery, noise floor, airtime, uptime, firmware and the settings each observer runs with.

It is off by default. Reading the packets they hear and send is a second switch, also off by default; those show on the [Packets page](../features/packet-tools.md#packets). So is reading what [their packet filter](#the-packet-filter-of-an-observer) dropped. A last one, [Viewpoints](#viewpoints), lets you look at some pages through an observer.

## What it never does

- **It only reads.** RTFM-EV subscribes to your broker and never publishes to it, not even a "client went away" message.
- **Nothing goes out again.** What an observer reports is shown in this app only. It is never sent over the radio, and never to another broker, a webhook, push notifications, a phone app or another node. There is no setting to change that.
- **Packets are not exported either.** You cannot select, export, share or look up a packet of a LAN observer, nor a node, a link, a count or a graph made from them.
- **Your own numbers stay your own.** What an observer heard is never added to the counts, lists and graphs of your own radio. It only shows in a view you switch to yourself, with a bar that says so. Nothing that acts looks at it: RichGuard, the host repeater, node watch, route watch, bot lists, alerts and integrations go by your own radio alone. Your own map, your contacts and your chats never contain anything of an observer.
- **Your own radio is refused.** The key of the radio RTFM-EV itself uses cannot be added, and its messages are ignored, so nothing counts twice.

> **The broker is yours.** If it is set up as a bridge that passes messages on to another broker, that happens outside RTFM-EV, which can neither see it nor stop it. The same goes for every other program that reads your broker.

## Set up the observer

These steps are for the DMC observer firmware. They were taken from its source and documentation, not tried on every version. Type the commands over USB or in the admin login of the node.

1. Pick a free broker slot. There are six, `mqtt1` to `mqtt6`; the DMC defaults fill the first three, so slot 4 is used here.
2. Point it at your broker, with your own address, user and password:

   ```
   set mqtt4.preset custom
   set mqtt4.server mqtt://192.168.1.50:1883
   set mqtt4.username observer
   set mqtt4.password your-password
   ```

   `ws://192.168.1.50:9001/mqtt` works for a broker with a WebSocket listener, `mqtts://` and `wss://` for TLS.
3. Check that a region code is set with `get mqtt.iata`. Without one the observer sends nothing.
4. `get mqtt4.diag` shows the last connection error of the slot.

**Boards without PSRAM** (for example the Heltec V3) keep at most two brokers active. Set one of the other slots to `none` first, or your own broker never connects.

Status is sent every 5 minutes (`set mqtt.interval`). Repeaters also send their settings, about once a minute, when `mqtt.config` is on and the slot's `extras` include it; a `custom` slot has that by default (`set mqtt4.extras all`). Room servers send no settings.

Repeaters with the packet filter of the DMC firmware also report what it dropped, every 60 seconds unless `mqtt.filter.interval` says otherwise (60 to 600, `0` is off). That too needs the slot's `extras`: `all`, or `filter` for these reports alone.

For packets, `mqtt.packets` and `mqtt.rx` must be on. What the observer sends itself is only reported in full with `set mqtt.tx on`.

## Set up RTFM-EV

Open **Tools > LAN Observers** and fill in your broker.

| Field | Meaning |
|---|---|
| Read observers | Turns the connection on. Off by default |
| Address, port | Host name or IP address of your broker, without `mqtt://` |
| Connection | MQTT over TCP, or WebSocket with its path (`/mqtt`) |
| Username, password | Leave empty for a broker without login |
| Encrypted (TLS) | With **Accept any certificate** for a self-signed one |
| Topic prefix | Default `meshcore`. Read are `<prefix>/<key>/status` and `config`, `filter` and `packets` when those are on, and `neighbors` with Viewpoints on, with or without a region code before the key |
| Keep history (days) | 1 to 90, default 7. Battery, noise floor and airtime are kept every few minutes |
| Read filter statistics | Also read what the packet filter of your repeaters dropped, see [below](#the-packet-filter-of-an-observer). Off by default |
| Read packets | Also store the packets the observers hear and send. Off by default |
| Viewpoints | Look at some pages through an observer, see [Viewpoints](#viewpoints). Needs **Read packets**. Off by default |
| Keep packets (days) | 1 to 30, default 3 |
| Keep at most (reports) | 1,000 to 1,000,000, default 100,000. One packet heard by three observers is three reports. Whichever limit comes first removes the oldest |

Then **Add observer** with its public key, or pick a node under **Also on your broker**. Only nodes on the list are read; of the others only the key is noted, until the next restart.

Give RTFM-EV its own broker login that may read but not write. The broker then enforces the same rule. For Mosquitto, in the ACL file:

```
user rtfm-ev
topic read meshcore/#
```

On Windows, start the server with `--loop asyncio:SelectorEventLoop`, or no MQTT connection works ([details](../troubleshooting.md#mqtt-does-not-connect-on-windows)).

## The list and the page of an observer

The list has a row per observer: state, last message, battery, noise floor and how many settings there are to check. With [Viewpoints](#viewpoints) on it also has a bar per hour of what the observer heard in the last 24 hours. Press the name to open its page (`#lan-observers/<public key>`).

| Part | Comes from | Needs |
|---|---|---|
| Battery, noise floor, uptime, airtime, packet counts, receive errors, radio faults, messages waiting for the broker | Its newest status | |
| Packets heard, by type | The hourly counts | Read observers, Read packets and Viewpoints |
| Signal: RSSI against SNR | Its newest 500 stored packets, whatever period you choose | Read observers and Read packets |
| Frequency per relay, see [below](#the-frequency-of-each-relay) | Its stored packets of the period, 31 days at most | Read observers and Read packets; firmware and a radio that measure it, and `set mqttN.freqerror on` |
| Packet filter: what it dropped, see [below](#the-packet-filter-of-an-observer) | Its newest filter report, and the graphs from earlier ones | Read observers and Read filter statistics; a repeater |
| History: battery, noise floor, airtime; for a period of two days or more also the noise floor per hour of the day | Its status messages | |
| Settings of the observer | Its settings report | A repeater |

Choose **24h**, **3d**, **7d** or longer, up to **Keep history**; packet counts show 31 days at most. **Radio faults** are the marks the firmware keeps until it restarts: send queue full, channel stayed busy, could not start receiving, radio watchdog. A mark RTFM-EV has no name for counts too and shows as unknown, with its value.

These pages show LAN data like all others: no share, no export, no large panel behind a graph. Which nodes and links the observer heard is on the map and the Contact manager, through [Viewpoints](#viewpoints). Not read at all: the position in its settings.

## The frequency of each relay

Every transmitter sends a little beside the exact frequency, and a repeater sends with its own radio. DMC observer firmware from 31 December 2026 (`observer-mqtt-dev`) can say with each packet how far that was. It works with an SX1262, SX1268, LLCC68 or SX1276 radio; so far it was tested on a Heltec V4 only.

By itself the firmware sends the value to the DutchMeshCore brokers and the EU analyzer, not to a broker of your own. Turn it on for the slot of your broker, on the observer:

```
set mqtt4.freqerror on
get mqtt4.freqerror
```

The page of the observer then has a row per relay it heard: how many packets had a value, the middle value, the lowest and the highest. A relay is the last hop of a flood packet. A contact's name shows only when the hop fits one contact. The details of a packet have its own value.

- It is the observer's own frequency minus that of the transmitter: above 0 means that the transmitter is lower.
- The observer has a deviation of its own, so **compare only within one observer**. The same relay has another value at another observer.
- Both drift with the temperature. A shorter period compares better.
- A wide range under one id can be more than one transmitter: hops of one byte are shared, and a path can be made up. The value alone does not prove which.
- Packets heard from the sender itself are left out of the table, because those are many transmitters together.
- What was stored before, what the observer sent itself, and packets of older firmware have no value. That is never shown as 0.

## The packet filter of an observer

With **Read filter statistics** on, the page of a repeater shows what its packet filter reported:

- whether the filter is on, how many packets it dropped since it started or its statistics were cleared, and the send time that saved (an estimate of the firmware). In a **dry run** nothing is dropped or saved: the page then says "would have been dropped" and "would have saved". The repeater goes on with the same counters when a dry run begins or ends, so the totals can hold both; the page says so when the history shows drops from before the change, and says "may include" when it cannot tell them apart, as with a short dry run. A dry run that falls between two reports is not seen. Clearing the statistics on the repeater starts them over;
- the rules **Made-up hops** and **Airtime gate** with their settings: how many hashes are listed and how many hops in a row must match, the limit in percent of an hour, and how many neighbours are at that limit now. Then what each one dropped. For made-up hops also whether the rule drops **Direct messages** too (`filter forged dm`), with their own count;
- how many **Sender rules** and **Text rules** there are and how many fit, and for how many messages not every rule could be tried. Only newer firmware says this; without it the line is not there;
- what every rule dropped, the most first;
- a graph of drops per hour, and one for each of these two rules once it dropped something, with direct messages in a graph of their own. The line has a gap where two reports do not compare: a restart, cleared statistics, a dry run that went on or off, or a report without a counter that the other one has. A dry run is shaded. A long period is drawn in at most a few hundred points, each the average of a stretch of time (6 hours at 90 days), so a short peak is lower there. A restart or cleared statistics still leaves a gap.

**off** is an empty list or a gate that is switched off. **no limit set** is what the repeater itself reported. **unknown** means that its firmware does not report the value; only firmware with these counters has the two rules, and the option for direct messages came later than the rule itself. It is never shown as 0.

With these rules on, a repeater relays less than it hears, so missing relays of channel messages or adverts can be the filter and not a radio problem. A made-up hop carries the hash of a repeater that had nothing to do with the packet: a drop says nothing about that repeater.

The newest report is kept per observer, without the patterns, names, channels, paths and keys that a report also contains: those are not stored. Of earlier reports only the total, the drops of the two rules (direct messages apart), whether it was a dry run and which counters it had are kept, one every four minutes or so.

Switched off, RTFM-EV does not ask the broker for these reports, and neither shows nor sends to the browser what it stored before. That stays in the database until it is older than **Keep history**, the newest report too, so it is back when you switch it on again before then. To remove it at once, remove the observer from the list; that also removes everything else stored about it.

If you also poll the same repeater over SNMP, its SNMP page has these counters too. RTFM-EV never puts the two together.

## Packets

With [Viewpoints](#viewpoints) off, pick **LAN observers** or **Both** under **Source** on the Live feed or History tab of Packets. The page always opens with **My radio**. Rows of an observer have a dashed border and the observer's name; **sent** marks what the observer transmitted itself, and **Also my radio** a packet your own radio received too, over whatever path. New ones show within a few seconds, because they are stored in batches.

The details of a packet of your own radio list the observers under **Also reported by**, with hops, RSSI and SNR, and the frequency error when one of them measured it.

- RTFM-EV works out the hash that ties copies together itself. A message whose own hash differs is refused.
- The packet lists do not open the text of a channel message only an observer heard. The [chat of a viewpoint](#chat-as-an-observer-heard-it) does, for your own channels.
- The time shown is when the report came in. The observer's own clock is in the details.

## Viewpoints

Turn on **Viewpoints** under **Read packets** and the top bar gets a switch with whose data you look at:

- **My radio**: RTFM-EV as always. Every time you open or reload it, you start here.
- **One observer**: what that observer heard.
- **Merged**: several sources together, each packet once however many of them heard it. Tick which sources take part, your own radio included; this browser remembers that.

While you look through an observer or Merged, a bar on every page says whose data it is, with **Back to My radio**.

| Page | What it shows |
|---|---|
| Packets, Live feed and History | The packets of the viewpoint. It takes the place of **Source** |
| Mesh Health, Packet types | Packets heard per hour, by type, route or path hash size |
| Mesh Health, Trends | Packets heard and path hash size, and battery, noise floor and airtime from the status messages of each observer |
| Node Map | The nodes the chosen sources heard and the links in what they reported, see [The mesh as seen](#the-mesh-as-seen) |
| Contact manager | A list of those nodes |
| Channels | The messages the chosen sources heard, see [Chat as an observer heard it](#chat-as-an-observer-heard-it) |
| Message Search | The same messages, by words in the text or the name |
| Mesh Health, Link walk | One node with the links around it |
| Mesh Health, Adverts, Clocks, Prefix collisions, Relay reception | See [the lists of Mesh Health](#the-lists-of-mesh-health) |
| The page of one link | See [one link](#one-link) |
| LAN Observers, User Guide, Knowledge base | The same as always |
| Everything else | A notice that this part shows your own radio only |

The top bar, the chat list, alerts and the panels you open from them always belong to your own radio. A chat you open in a viewpoint is not marked as read.

- Selecting, exporting, copying, sharing and the large panel behind the **+** of a graph are not there in a viewpoint, for packets of your own radio in Merged either. The optional report button in the top bar can take a screenshot, so it is away in a viewpoint, on the LAN Observers page, and wherever else something of an observer is on the screen.
- What an observer sent itself shows on the Packets page and does not count as heard.
- Counts are kept per hour, for as long as **Keep history**, also after the packets themselves are gone. Turned off, nothing is counted. No longer window than that can be chosen on Mesh Health, and the page says so when the counts of the chosen observers start later than the window.
- Packets that were already stored when you turn Viewpoints on are counted then, in the background and in small pieces, also after a restart. If the database refuses for a while, RTFM-EV tries again until it is done. Until then the page says that the numbers still change.
- **Merged** needs to know whether your own radio heard a packet too, and looks for it among your own stored packets. For packets from before you turned Viewpoints on, some of your own may be deleted by then: by the raw packet retention, by maintenance, or with a message you deleted. Observers' packets from such an hour that are not found are left out of Merged, because they could count twice. The page says how many, and from when on nothing is left out. An observer on its own shows them all. The same goes for a packet of your own that is deleted before RTFM-EV has asked for the last time.
- After an observer's report RTFM-EV keeps asking for a quarter of an hour whether your own radio has the packet: every minute while packets come in, else every hour and when you open a page. The first question after that quarter of an hour is the last one. A restart does not change that: it goes on from the last question, and what was settled stays settled.
- A packet can still count twice in **Merged**, once in each hour, when the same packet goes around again much later: your own radio heard it more than a quarter of an hour after the observer's report, or hours before it and that packet of yours is deleted since.
- Packet types MeshCore has not assigned are **Unknown** for an observer. Your own radio reads some of them (FUOTA, MeshCoreNG), and notes no route or path hash size for the rest, so those few can differ.
- If you change the setting in one browser, another one that is open shows it after a reload.

### The mesh as seen

RTFM-EV reads nodes and links out of the packets that observers report. It asks the mesh nothing.

- **Nodes** come from adverts whose signature is right, as with your own radio: name, type, position, and per observer when it was last heard, over how few relays and with what signal. An observer is on the map itself when it reports its own advert (`mqtt.tx` on) or when another source heard it.
- **Links** come from the path of flood packets: each relay to the next, and the last one to the observer, with its signal. A direct packet and a trace are not used, because their path does not say who was heard.
- **Neighbour reports** (topic `neighbors`) add the repeaters an observer has in its own neighbour table. An observer sends them only with `set mqtt.neighbors on`, by default once a day, and not every build can. A newer report takes the place of the last.
- A path names a relay by the first one to three bytes of its key. RTFM-EV draws a link only when exactly one repeater or room server in the view starts with them. The page says how many reports are left out for that. In a large mesh with one-byte paths that can be most of them.
- In **Merged** each node and link shows once. Your own name and position of a node go first, and a node that is not in your own data gets a purple ring and the words **Not in my own data**. That is not the same as "my radio never heard it": a contact you added by hand counts as yours. A link gets a purple line when it is not in your own packets of the period chosen above the map. Link walk knows more of your own: it looks at 7 days and also at traces, neighbour tables and routes, so a link that is purple on the map can say **My radio** there. A link counts as yours also when one of its ends has no position in your own data and the Node Map of **My radio** therefore does not draw it.
- Of an older advert that arrives later (a late copy or a replay) nothing is taken over, as with your own radio. A node whose clock ran far ahead and is right again is taken.
- Where you are in Link walk is not in the page address, unlike with your own radio, and is gone when you go back to it.
- **The map does not move by itself.** It opens at your own start view (Settings > Map and location) or your own position. Map pictures and letters come from outside servers, and those see which area is asked for. If you drag the map to a node, they see that area, as on the Node Map. For the same reason a name on the map shows Latin letters only; the panel has the whole name.
- Kept as long as **Keep history**, also after the packets are gone, with at most 50,000 nodes and 200,000 links; the ones heard longest ago go first. A page shows at most 5,000 of each and says so when there are more.
- Packets that were stored before are read when you turn Viewpoints on, and once after the update that brought this, in the background.
- You cannot message a node, or copy, share or export it. There is no GPX export, line of sight or map link. Adding one to your contacts is [your own choice](#what-you-may-do-with-it), off by default.

### One link

Press **Open link** at a link on the map or in Link walk. The page shows what the chosen sources reported about the packets that went over it in the last 7 days, or as long as you keep history: how often, in which direction and by whom, the distance when both ends have a position, packets per hour with a line per source, the signal over time where an observer (or your own radio) received them itself, and the newest packets.

- The totals go back as far as **Keep history**. The graphs and the packets come from the stored packets, which go sooner (**Keep packets**), and at most the newest 2,000 reports; the page says from when they are.
- A path has only the first bytes of a key. A report that fits another node too is left out, and the page says how many.
- Your own radio is only asked about a link when both ends are in your own data. The page of a link that an observer reported is not in the page address, and is gone when you go back to **My radio**.

### The lists of Mesh Health

- **Adverts**: how many adverts of each node were heard, each counted once, and who heard them. More than 2 flood adverts in the window is medium, more than 8 is high, as with your own radio. **Merged** adds only adverts your own radio does not have, and says how many are left out because that cannot be told.
- **Clocks**: how far the clock of a node was off in its newest advert, over the last 7 days. In **Merged** a reading of your own radio goes first. You cannot set a clock here.
- **Prefix collisions**: nodes the chosen sources know whose keys start with the same 1, 2 or 3 bytes. Two nodes up to 50 km apart are **Local**.
- **Relay reception**: which relay delivered the flood packets, with a row per relay and per radio that heard it, because a signal only says something about one place. Below it the newest packets that observers heard more than once.

Adverts, Relay reception and the page of one link are worked out from the stored packets when you open them. They use at most 100,000 reports, and go through at most the newest 500,000 that are stored to find them, in small pieces. When that does not reach back to the start of the window, the page says from when it is complete.

### Chat as an observer heard it

Open a channel while you look through an observer or Merged and you see its messages as the chosen sources heard them, in order of time. **Merged** puts them between those of your own chat. With each is who heard it, over how many relays and with what signal. One your own radio does not have is marked **not heard by your radio**.

- RTFM-EV opens the messages itself, on your own server, with the keys of the channels you have. A channel you add later is read back from the packets that are still stored; one you remove takes its messages along: they no longer show from that moment. Compressed (SMAZ) text is readable; other formats show as they were sent.
- **Channels only.** Direct messages that only an observer heard are not opened, also not those to you. A direct chat shows the notice that it has your own radio only.
- **Plain text.** Someone you do not know wrote it, and your radio may not even have heard it. So there are no links, link previews, pictures, maps, mentions, translation or reactions, and nothing is looked up for it.
- These messages never notify, make no sound, do not count as unread, and do not reach phone apps, push, integrations or the MCP server. RichGuard, the bot lists, the channel finder and event marks do not see them.
- Who you blocked is left out, by name and by key. A channel message has a name and no key, so a blocked key works through your contacts: a message is left out when its name is that of a blocked contact and no other contact has that name. **Hide spam** and the other chat filters work on your own messages only, because RichGuard does not judge what observers heard.
- You can write in the channel as always. That is your own message: it goes out over your own radio, and shows in the chat of one observer only once that observer hears it.
- A message you deleted from your own chat can still show in a viewpoint, because the observer heard it too. It goes with **Keep history**, or when you remove the observer.
- Kept as long as **Keep history**, also after the packets are gone, with at most 50,000 messages (one per observer that heard it); the oldest go first.
- **Message Search** looks through the same messages, for words in the text or the name. While results are open it looks for new ones every 10 seconds at most. The filters of the regular search (`user:`, `channel:`) are for your own messages.

### What you may do with it

RTFM-EV never acts by itself on something only an observer heard. What you do with it on purpose is up to you. Under **Viewpoints** in the broker settings there is a switch per kind, all off, and each asks once more before it does anything. The switches are settings of RTFM-EV, not of one browser:

| Switch | What it does |
|---|---|
| **Add a node as contact** | **Add as contact** at a node in the node list and on the map, not at a contact you have or at your own radio. Saves its key, name and type, not its position. From then on it is a regular contact, for everything that uses contacts: integrations that pass contacts on get it, connected phone apps and AI clients can read it, it goes onto your radio (for example when you message, pin or favourite it), and the host repeater counts it as a contact if you set it to always pass traffic of contacts |
| **Reply to a message** | **Reply** at a message in the chat. Puts the name of the sender in the message box, exactly as the question shows it, and not what they wrote. The sender chose that name, so read it: it can be up to 49 characters of any text. Nothing is sent until you press Send. Then it goes out over your own radio as a message of your own, also to integrations that take your own messages. The sender may not hear you: your radio did not hear them |

- **Adding** is refused by the server while its switch is off, also from a page that was open before. It never changes a contact you have. If you have only the start of the key of a node, for example from a direct message, that contact gets the whole key and the type, and a name it has stays.
- **Reply** is different: once sent, the message is like any other of yours, so the server cannot tell and refuse it. The switch decides whether the button works, and the page asks for it again at every press.
- Names are saved and filled in without line breaks and characters you cannot see. A name with line breaks or control characters gets no **Reply**.
- In both questions **Cancel** is selected first, and a key you still hold down answers nothing.

Other things, such as a trace to such a node, work once it is a contact. Sharing and exporting stay off, without a switch.

### SNMP beside an observer

If an observer is also a contact with [SNMP set up](snmp-agent.md) (the same public key), its status on **Mesh Health, Trends** gets a second column. What both report (firmware, uptime, battery, noise floor, airtime, packet counts, errors, faults, MQTT queue and brokers) is shown side by side, **MQTT** and **SNMP**, each with its age. Neither is preferred and nothing is added up. Below it are all values of the newest SNMP poll, the packet filter included. A value a source does not report reads **unknown**, never 0, and a failed poll is named with its error.

Your browser does this joining: it asks the observers' data and your stored SNMP polls separately. Nothing is polled for it and nothing is sent. As on every viewpoint page, nothing can be shared or exported.

With **Read filter statistics** on, the packet filter counters an observer reports are shown the same way, MQTT beside SNMP, and never added together.

**No SNMP neighbours on the map:** the firmware serves only a neighbour count over SNMP (`.8.1.0`), not who the neighbours are.

If a request for either source fails, the panel says so, and keeps older values when it has them.

### SNMP-only nodes

A node that answers SNMP but is not an observer can be a limited viewpoint: its status, counters and neighbour count, and no packets, map or chat. It holds nothing from LAN observers. Switch on **Offer SNMP-only nodes as a viewpoint** under **Viewpoints** in the broker settings. It is off by default, kept in this browser and applies at once, without **Save**. A node is offered once a poll of it has succeeded, shows on **Mesh Health, Trends**, and every other page that needs packets, chat or a map says that the node only answers SNMP. Viewpoints must be on, with at least one observer.

### With Viewpoints off

There is no switch in the top bar, nothing is counted, and every page shows your own radio as before. The LAN Observers page is the accepted exception. These changes came with Viewpoints, apply whether it is on or off, and are meant to be there:

- The history of an observer shows the battery in volts, no longer in millivolts.
- It has two more graphs: send and receive airtime.
- Its graphs have no **+** with a large panel. The Share button there could save an image of data that may not leave the app.
- Its graphs draw the events of your [event log](../features/event-log.md), as do the graphs of a viewpoint, but have no **Mark this moment**: that would fill in something from an observer in your own data.
- The page is [a list with a page per observer](#the-list-and-the-page-of-an-observer), where each observer had a card. The signal graph on that page needs only **Read packets**. The bars per hour and the packets by type do need Viewpoints.

The optional report button in the top bar is also away wherever something of an observer is on the screen, with Viewpoints off too.

### Load

Storing packets shares the database with your own radio. Measured on a desktop PC with an SSD, with 100,000 reports stored and your own radio receiving 10 packets per second. The numbers are the time from a received frame to it being stored:

| | Median | 99% within | Slowest |
|---|---|---|---|
| 5 observers at the rate limit (67 reports stored per second) | 2.6 ms | 123 ms | 316 ms |
| The same without observers | 2.6 ms | 21 ms | 40 ms |
| 2 observers, 1 packet per second each | 2.5 ms | 30 ms | 39 ms |
| The same without observers | 2.5 ms | 19 ms | 23 ms |

Counting for [Viewpoints](#viewpoints) was measured apart, with it off and on in turn (4 runs of 10 seconds each, 20,000 reports stored, your own radio receiving 20 packets per second, other programs busy on the same PC):

| | Viewpoints | Median | 99% within | Slowest |
|---|---|---|---|---|
| 5 observers as fast as they may send (about 150 reports stored per second) | off | 2.8 ms | 95 ms | 293 ms |
| | on | 3.0 ms | 89 ms | 473 ms |
| 2 observers, 1 packet per second each | off | 2.6 ms | 17 ms | 33 ms |
| | on | 2.8 ms | 29 ms | 57 ms |

Counting packets that were already stored when you turn Viewpoints on, measured with the most that can be kept: 1,000,000 reports of 500,000 packets, your own radio receiving about 17 packets per second, a Docker build busy on the same PC for part of the time. It took 5 minutes and 27 seconds; between two pieces it rests four times as long as the piece took.

| | Median | 99% within | Slowest |
|---|---|---|---|
| Before (2 runs of 20 seconds) | 1.2 and 1.3 ms | 15 and 5 ms | 93 and 20 ms |
| While counting | 1.3 ms | 25 ms | 181 ms |

Reading [nodes and links](#the-mesh-as-seen) out of the packets was measured on the same kind of PC with about 20,000 real packets from one observer, stored in batches of 200: about 25 ms per batch, 42 ms at most. Reading those packets again after the update took 18 seconds in the background. The pages of a viewpoint get at most 5,000 links at a time, about 1.2 MB before compression.

Opening [messages](#chat-as-an-observer-heard-it) was measured on the same kind of PC with 60,000 stored reports, half of them messages in 12 channels, while RTFM-EV wrote something else 30 times a second. It took 23 seconds in the background, resting in between; a write waited 0.6 ms (median) and 74 ms at most. With the most messages that are kept, a page of a channel takes 0.06 seconds and a search 0.2.

So with several very busy observers about 1 packet in 100 waits longer. While other programs kept the disk busy, the slowest took about a second. It was not measured on a Raspberry Pi or an SD card, where the waits can be longer. On a small host, read fewer observers or lower **Keep at most**, or leave **Read packets** off.

## What is stored

- The broker settings. The password is stored unencrypted in the database, like the other integration credentials, so a [backup](../backup-and-upgrade.md#backup) contains it. The page and the API only say whether one is set. It is only used for the address and port it was entered for; change those, or lower the protection, and you type it again.
- Per observer the newest status and settings, and the history above. With packets on, also the packets it reported; with viewpoints on, also how many packets it heard per hour, the nodes and links in them (tables `lan_nodes` and `lan_links`), and the text of the messages in your own channels (table `lan_messages`). A backup contains that text, as it does your own chat. Removing an observer deletes all of it.
- Not stored: the owner text, the owner key and the position that an observer puts in its settings message.

## When something is missing

The card gives hints from the observer's own settings, with the command to change them. `mqtt.tx is not on` means it does not report every packet it transmits itself.

A message is refused, and counted under the card, when it is larger than 4 KB (status, packets) or 16 KB (settings, neighbours), is not valid JSON, names another sender than its topic, holds an impossible value, holds no readable packet or a hash that does not fit it, comes too fast (a burst of 20, then one per 5 seconds; for packets a burst of 200, then 10 per second), or was kept by the broker from earlier.

| What you see | Check |
|---|---|
| No connection | The error on the page; address, port, login |
| "the broker does not allow this login to read ..." | The broker's access rules for this user |
| Connected, but nothing arrives | The region code on the observer, the topic prefix, `get mqtt4.diag` on the observer, and whether RTFM-EV's login may read the topics: Mosquitto accepts the connection either way |
| Silent | No message for more than 15 minutes |
| No packets | **Read packets** in RTFM-EV, and `mqtt.packets` and `mqtt.rx` on the observer |
