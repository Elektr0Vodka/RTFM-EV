# Event log and marks on graphs

Write down what you changed or noticed (a firmware update, a new antenna, an outage) and see it back as a mark on the graphs, so you can tell what changed around that moment.

Back to the [documentation index](../README.md).

Nothing is recorded by itself. A new or upgraded install has no events, shows no marks and has no extra button on any graph until you add an event. Events are stored in this app only. Nothing is sent over the radio or to another server.

## The Event log page

**Monitor > Event log** (`#event-log`) lists the events, the latest first. **Add event** asks for:

- a **title** (up to 120 characters) and an optional **note** (up to 2,000);
- a **category**;
- a **time**, or a start and an end when it lasted a while;
- what it is **about**: the whole install, one node, one channel or one of your own radios.

Filter the list by category, subject and time. Press the name of a node, channel or radio in the list to see only the events about it. An event can be hidden: it stays in the list and is not drawn on graphs.

## Marks on graphs

As soon as one event exists, graphs with a time axis get a small flag button beside the **+**. It opens a menu with **Show marks on this graph** and the categories to draw. The choice counts for that kind of graph: switched on for the battery graph of one repeater, it is on for the battery graph of every repeater.

- A moment is a thin line with a small flag above the plot. A period is a shaded band with a flag at its start.
- On a graph with bars the mark sits on the bar that holds the moment.
- Marks close together become one mark with a count.
- Hover or tap a flag for the title, the note and the time. Click it to open the event.
- With the keyboard: after each graph follows a list of its marks. Tab to one to see its card, press Enter to open it.

Marks never change the data, the scale or the zoom of a graph. The room for the flags is only there while marks are shown.

An event is drawn when the graph covers its time. An event newer than the last sample of a graph appears once the graph has data up to that moment.

### Which events a graph shows

| Graph | Events |
| --- | --- |
| Graphs of the whole install (My Node, Mesh Trends, Mesh Health, Performance, packet timeline) | All events |
| Graphs of one node (contact page, telemetry history, SNMP, LAN observer, map popup) | Events about that node and about the whole install |
| Graphs of a link between two nodes | Events about either node and about the whole install |
| Own radio on a dashboard | Events about an own radio and about the whole install |

An event about one node is never drawn on the graphs of another node.

Without marks for now: the advert scatter and **New nodes per day** in Mesh Health, the large panel behind the **+**, and shared images.

## Categories and settings

The tab **Categories and marks** on the page, and **Settings > Appearance and accessibility > Event marks on graphs**, hold the same settings:

- **Offer event marks:** the master switch. Off, no graph has marks or the flag button.
- **Show marks on every graph:** for graphs where you did not choose yourself. Off at first.
- **Categories:** Firmware, Radio settings, Hardware, Spam, Outage, App update and Note are built in. You can recolour and hide them. Your own categories can also be renamed and deleted; their events then move to Note.

Every category has a colour and a shape, so colour is never the only difference. Colours follow the theme and the colourblind mode, except a colour you pick yourself.

These choices are the same in every browser, unless you tick **This device only** (see [Interface and settings](interface-and-settings.md)).

Events are kept until you delete them. There is no retention limit for them yet.
