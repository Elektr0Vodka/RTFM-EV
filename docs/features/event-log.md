# Event log and marks on graphs

Write down what you changed or noticed (a firmware update, a new antenna, an outage) and see it back as a mark on the graphs, so you can tell what changed around that moment.

Back to the [documentation index](../README.md).

Nothing is recorded by itself. A new or upgraded install has no events, shows no marks and has no extra button on any graph until you add an event or turn on an [automatic source](#automatic-sources). Events are stored in this app only. Nothing is sent over the radio. The one thing that contacts another server is the optional [spam site history](#spam-site-history), and only after you give it an address and switch it on.

## The Event log page

**Library > Event log** (`#event-log`) lists the events by their start, the latest first. Each row reads: category and time, the title, what it is about, then the note and the [attachments](#attachments). **Order** turns that round (**Oldest first**); it does not group by category, and each browser remembers its choice. **Add event** asks for:

- a **title** (up to 120 characters) and an optional **note** (up to 10,000), shown as plain text in a fixed-width font with its line breaks and runs of spaces kept; a long note is folded in the list, with **Show the whole note**;
- optional [attachments](#attachments), under the note;
- a **category**;
- a **time**, or a start and an end when it lasted a while;
- what it is **about**: the whole install, one node, one channel or one of your own radios.

Filter the list by category, subject and time. Press the name of a node, channel or radio in the list to see only the events about it. An event can be hidden: it stays in the list and is not drawn on graphs.

On a screen of 1024 px or wider with a mouse or touchpad, a long list has a **jump rail** on its right edge: a tick per day in the order of the list, older days joined to months when there are many. Point at one for the day and its number of events (counted for the whole filtered list, not only the loaded part), click it to go to the first event of that day. A day that was not loaded yet replaces the loaded part with one page from just before it; **Show previous** and **Show more** load on from there. **Settings > Appearance and accessibility > Jump rail** switches it off.

## Overview

The **Overview** tab (`#event-log/overview`) shows the events over time, one row per category, with the number of events in the period behind its name.

- A single moment is the shape of its category, a period is a bar as long as it lasted. A bar with a dotted end is still going on and runs up to now. A period too short to see as a bar at this scale is drawn as a shape; its card has the start and the end.
- **Nothing is left out because of a graph setting.** Categories with **Hide this category on graphs and in lists of choices** and events you hid one by one are drawn too. Such a category carries **Hidden on graphs** and such an event is hollow or has a dashed line.
- Events too close together to tell apart are one circle with their number. Periods at the same time lie under each other, up to three lines; what does not fit there joins the lowest bar, which then has a number.
- Choose **30d**, **90d** (the default), **1y** or **All**; each browser remembers it. The first three end now. **All** runs from the first event to the last, planned ones included, with a line at now. Categories without an event in the period are named under the chart.
- **Custom** is a period of your own, with a **From** and a **To** field for the date and the time. It starts as the period on screen, so you change it from there, and the browser remembers it. Up to two days, the dates under the chart become times. The line at now is only there when now is in the period.
- Point at an event for its title, time and subject, click it to open it. On a touch screen the first tap shows the card and a tap on the card opens the event. A circle or bar with a number lists its events (the first 20), and **Show these in the list** opens the **Events** tab on that category and those days. Press the name of a category for all its events of the period.
- With the keyboard, Tab goes from row to row and the arrow keys, Home and End go through the events of a row. A screen reader reads the title, category, time and subject of each.

Times are in the time zone of your browser, as in the list. The chart follows changes to events and categories by itself.

## Attachments

An event can have attachments, of two kinds. None is needed.

- **Add file** opens the file picker of your computer or phone, which also reaches network drives. The server keeps a copy, so the file opens on every device that uses the app. A later change to the original does not reach the copy.
- **Add location** stores a web address or a path as text (up to 2,000 characters). Nothing is copied and the server never opens it. An address that starts with `http://` or `https://` opens with a click. Any other text, such as `\\nas\photos\roof.jpg`, has a **Copy** button: a browser does not open a path on your computer or network from a web page.

What you add or remove takes effect with **Save**. If a file fails, the event is saved, the form stays open and says why; **Save** again tries only what is left.

Pictures (PNG, JPEG, GIF, WebP), PDF and plain text open in a new tab. Everything else is downloaded, also web pages and SVG, because those could run a script inside the app.

**Settings**, on the tab **Categories and marks** and under **Settings > Appearance and accessibility > Event marks on graphs**. They count for everyone who uses this install; there is no **This device only** for them.

| Setting | Default | Range |
| --- | --- | --- |
| Largest file, in MB | 25 | 1 to 1000 |
| Attachments on one event | 20 | 1 to 100 |
| Delete uploaded files together with the event or attachment | on | on or off |

- A lower limit counts for what is added from then on.
- The question before you delete an event, an import or the events of a source says what happens to uploaded files. With the last setting off they stay in the folder on the server and you delete them there yourself. Their names there are a random part and the original name. The original on your computer or network is never touched.
- The files are in a folder next to the database, `data/meshcore.db.attachments` by default; the settings show the folder and how much is in it. They are **not** part of the database backup, see [Backup](../backup-and-upgrade.md#backup). A file that is not there any more is listed as **File is missing**.
- An export has the locations and not the files. Attachments are not shown on graphs.
- An attachment on an event the app found counts as an edit: the app then leaves its title and note alone.

## Compare before and after

Open an event and see the same stored values on both sides of it: press the arrows button on its row on the Event log page, or **Compare before and after** in the event (also when you opened it from a mark on a graph). Nothing is ticked until you tick it, nothing is sent over the radio and nothing is polled. It reads only what is already stored.

**It shows a difference, never a cause.** Other things change at the same time: the weather, traffic, other equipment, other events. The view lists the other events that fall inside the windows; that no other event is listed does not mean nothing else changed.

### What can be compared

Only values with something stored in the windows are offered.

| The event is about | Values | One point is | Kept |
| --- | --- | --- | --- |
| The whole install, the spam site region or one of your radios | Packets per hour (a packet heard again counts once), noise floor, TX and RX airtime, receive errors per hour, battery | one hour | packets 31 days; the others by their [retention settings](../configuration.md) |
| A node | SNR of its adverts your radio heard directly | one advert | link signal retention (30 days) |
| A node | the values of its stored repeater or room telemetry, sensor (CayenneLPP) readings and SNMP polls: battery, noise floor, temperature and so on | one stored reading | telemetry retention (30 days, and at most 1000 rows per node, SNMP by age only) |
| A node | the counters in that telemetry: packets, airtime, receive errors and so on | the rate between two stored readings | the same |
| A channel | messages received per hour (your own are not counted) | one hour | message retention |

An event about one of your radios reads that radio's statistics only. An event about the whole install reads all of them, and the view says so when the two sides come from different radios.

What is not there: RX airtime and receive errors of an OpenHop radio (not stored), signal history between two other nodes, and anything that was not recorded at the time. The app does not go and fetch it.

### The windows

- Pick 1, 3 or 7 days on each side. **Before** ends at the start of the event and **after** begins at its end; for a moment both meet at that time. A period is shown apart as **During the event** (its last 31 days when longer) and is in neither side.
- A day is 24 hours, also when the clock changes for summer time.
- Both sides always have the same length. When the after window would reach into the future, or part of a window is older than what is kept, both are shortened to the shorter one, in whole days (in whole hours under a day, and the view says that the two sides then cover different hours of the day). The view names why it was shortened.
- An event that is still going on, or whose end is in the future, has no after yet. The view says so.

### Points, medians and when nothing is compared

- Each side shows the **median**, the **middle half** (from the 25th to the 75th percentile) and the number of points. The difference is the median after minus the median before. The difference between two dBm levels is given in dB, between two percentages in percentage points.
- A difference is only shown when each side has at least **12 hours**, or **5 readings or intervals** for a node's stored values. Under that the view says that no comparison is made.
- An hour without data is not a zero. Packets and messages count only for hours in which the app recorded its radio statistics in at least 45 minutes; such an hour with nothing in it was really quiet and counts as 0. Airtime and receive errors need that much of the hour covered too.
- Counters that start again (a restart of the radio or node) are left out rather than read as a drop, and so are pairs of node readings more than 26 hours apart.
- Under the values is a small graph of the two windows. It has the usual zoom, the large **+** panel and the event marks.

## Automatic sources

The **Automatic** tab (`#event-log/sources`) lists sources that add events from what this install already stores, and the [spam site history](#spam-site-history). **Every source is off** until you tick it. No source sends anything over the radio, and only the spam site history contacts a server.

| Source | Event | Read from | Look back |
| --- | --- | --- | --- |
| Firmware of the connected radio | `Firmware v1.18.0 to v1.19.1` on your radio | what your own radio reports when it connects | no |
| Firmware of repeaters | `Firmware v1.18.0 to v1.19.1` on that node | the pane reads of repeaters you opened | yes |
| Radio settings changes | `Radio settings: SF 8 to SF 7` on your radio | your own radio | no |
| App updates | `RTFM-EV updated to ...` | the running version | no |
| Radio added or replaced | a moment on that radio | the radios this install has seen | yes |
| RichGuard lockdowns | a period | RichGuard (it keeps one day) | yes, one day |
| Host repeater armed | a period | the host repeater | no |
| Spam: burst of new nodes | a period | new contacts per hour | yes |
| Packet spike | a period | text, request and group data packets per hour; heavy request polling counts too | yes |
| Spam: direct message flood | a period | flooded messages and requests per hour to at least 100 different destinations | yes, as far as raw packets are kept |
| Spam: copy wave | a period | channel messages RichGuard caught as repeats | yes |
| Spam: chatter wave | a period | sender names RichGuard caught per hour | yes |
| Spam: forged path starts | a period | messages RichGuard caught for a route start that keeps changing | yes |

The last three need what they read: the copy, chatter and forged path sources see only what RichGuard judged.

- **Firmware of the connected radio** compares the whole version text. Release builds carry the commit in it (`v1.19.0-a292187`), so another commit of the same version is an event too. A build without a commit that reports the same version as before is not noticed. The version it sees first is only the start, so turn it on before you flash.
- **Level** (spam waves): an hour counts when it reaches *times the normal hour* (the median hour of the last 14 days; when looking back, of the 90 days read) and at least the minimum. A wave is one period; it ends after two quiet hours.
- **Look back** reads up to 90 days, and only as far as your retention settings keep the data. Before you turn it on the page says how many events it adds.
- **Still going on:** a lockdown, an armed host repeater and a wave that reaches the running hour have no end until they are over. They show as **still going on** and are drawn up to now (by the browser's clock) on every graph after their start.
- **Limits:** radio setting changes within 15 minutes are one event. A source adds at most 10 events for one day. The spam and host repeater sources together add at most 30; firmware, radio setting, app and radio changes are not part of that total. When a limit left something out today, the source says so on the tab.
- Such an event is labelled **Found by the app** and is an ordinary event: edit, hide or delete it. The app never changes a title or note you edited, or a start or end you set; the times you did not change still follow what the app sees. A deleted one does not come back. Turning a source off stops new events and removes nothing.
- When waves turn out to be one (after you lower the level), their events become one. An event you changed or hid stays, and if that is the first of them, all of them stay.
- The time is when the app saw the change, on this server's clock.
- Titles are written in the language you had when you turned the source on.
- A source that fails shows its error on the tab, and the others keep running.
- **Remove its events**, on every source that added some, takes them all out of the log at once, after a question. It also switches the source off, so it does not add them again at once. Events you edited or hid go too; the ones you had deleted one by one stay deleted.

### Category of a source

Each source writes into a built-in category (**Firmware**, **Radio settings**, **Hardware**, **Spam**, **App update** or **Spam site**). Under **Category** you can choose another for that source, while it is off or on:

- **Standard:** the built-in one, named in the list. This is the default.
- One of your own categories. Two sources may share one.
- **New category...**: type a name; the source's name is suggested. A category of yours with that name is used when there already is one. A new one starts as a sky blue dot.

Rename, recolour and delete your category on **Categories and marks**. The choice stays when you switch the source off and on, restart, or use **Remove its events**. When you delete the category, its events move to **Note** and the source takes its standard category again.

When the source has events in its current category, the page asks **Also move the ... events already in the log** (ticked). Only events of this source that are still in that category move; one you gave another category yourself stays. Moving does not count as editing, so the source keeps those events up to date. Without the tick, the stored events stay where they are and only new ones go to the new choice.

Marks on graphs follow the category: an event in your own category is drawn when that category is, not when **Spam** or **Spam site** is. An export names your category, so importing an export made before a move adds those events a second time, as it does for any event whose category you changed.

### Spam site history

Optional. It adds the spam waves that a Dutch spam site has documented, so you can see them on your graphs, also from before this install ran. It reads the site's data file, `data/data.json`. There is no address filled in: you type the one you want to use.

Two ways, you pick:

- **Fetch from this address once a day.** Type the address and tick the switch. The app fetches it at once and then once a day, until you untick it.
- **Import a downloaded file.** Choose a `data.json` from your computer. Nothing is fetched. A spam site can also offer its runs as an Event log file (JSON or CSV): that one goes in with **Import** on the **Events** tab, see [Export and import](#export-and-import). Choose one of the two, or you see every wave twice.

**Which waves** and **Only waves from this day** apply to both. **Save** stores a changed choice; a fetch that is on then runs again. **Fetch now** downloads again without waiting for the next day.

| Wave | A day counts when the site has | Period |
| --- | --- | --- |
| Packet spikes | at least one spike hour | days in a row |
| Direct message floods | flooded direct messages in bursts | days in a row |
| Copy waves | at least 10 copies | days in a row |
| Chatter waves | at least 10 messages | days in a row |
| Bursts of new nodes | at least 10 adverts from made-up nodes | days in a row |

- The counts and what counts as spam are the site's, not this app's. Nothing here feeds RichGuard or the host repeater.
- Events have a category of their own, **Spam site** (or the one you [choose](#category-of-a-source)), and are about **Netherlands (spam site)**. Like events about the whole install they show on every graph. Hide that category, on one graph or altogether, to keep only your own spam waves.
- Whole days in UTC.
- Only days and counts are read from the file. Names and messages in it are not looked at or stored.
- The events are ordinary events, labelled **Spam site** (see [Where events come from](#where-events-come-from)), with the same daily limits as other sources. A later fetch or import brings the text and period up to date, keeps what you changed and does not add a deleted one again, also when the site has corrected its data. Removing a wave from your choice does not remove its events, and nor does switching the source off.
- This source holds at most 500 events, and data that gives more waves than that is refused whole. The tab says when the log is full; deleting single events or **Remove its events** makes room, and the next fetch or import adds what was left out.

**What the request says.** A plain `GET` of the address you typed, with a generic client name (`RTFM-EV`, no version). No node names, keys, counts or identifiers. The server you contact sees your IP address, as any web server does.

**Limits.** At most 1 MB and 5000 days, each day once, none before 2024 or after tomorrow. 20 seconds per download, and at most one download a minute, whatever the address; a change made sooner is fetched when the minute is over. A redirect is followed only on the same host (or from `http` to `https`). Cookies are neither kept nor sent.

**Which addresses.** A public host name must lead to a public address. An address of your own network works because you typed it: an IP address such as `http://192.168.1.10/data.json`, or a `.lan` or `.local` name. A public name that your own network answers with a private address (split DNS) is refused: type the IP address or the local name instead. Link-local addresses are never used.

A failure shows on the tab. The next try is a day later, or with **Fetch now**, or when you save or switch the source on again.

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

The advert scatter in Mesh Health plots signal against noise, not time, so it has no marks.

## The large graph and shared images

The graph opened with **+** shows the same marks, with their titles. **Share** puts them on the image and the animation, with a line that names them.

## Mark this moment

Make an event straight from a graph: choose **Mark this moment** in the flag button, or in the large graph. In the large graph it is also there before your first event, but only for a graph you switched marks on for. Then click a moment, or drag over a period. The new event has the time filled in, and the node or channel when the graph shows one. On a graph with bars it takes the whole bar. Esc cancels. With only a keyboard, use **Add event** on the page.

Graphs with data of [LAN observers](../integrations/lan-observers.md) draw your events, but do not have **Mark this moment**.

## Dashboards

- A card with a graph has **Event marks on this card** in its settings (edit the dashboard): **As set on the graph** (the default), **Show** or **Hide**. The master switch still wins.
- The card **Recent events** lists the latest 5, 10 or 20 events.

## Where events come from

The list says it on every event that you did not type yourself: **Imported** (from a file), **Spam site**, or **Found by the app** for the other automatic sources. **Added by** above the list filters on it:

- **You:** what you typed.
- **Imported from a file:** each import by its date, with the number of events it still has, or all imports together.
- **Added by the app:** the spam site and each other automatic source that has events.

With one import chosen, **Remove this import** takes out everything it added, also what you edited or hid since. Your own events and other imports stay, and the file can be imported again. With an automatic source chosen the button is **Remove its events**, the same as on the **Automatic** tab; it also switches the source off. Both ask first.

The export of **What the filter shows** follows this filter too, so you can save only your own events. The file does not say where an event came from: whatever you import counts as imported.

Events imported before 27 December 2026 were stored as typed by you, and cannot be told apart any more.

## Export and import

Under the list on the Event log page:

- **Export CSV** saves one row per event, for a spreadsheet: category, title, start, end, time zone, about, note, shown on graphs, the subject's type and key, whether a period was still going on, and the locations attached to it (one per line). Times are in this browser's time zone with their offset (`2026-12-24T09:00:00+01:00`). The file starts with a UTF-8 byte order mark so Excel reads it right, notes keep their line breaks, and a text that a spreadsheet would read as a formula gets a leading `'`. Every field is quoted. **CSV separator** picks a comma or a semicolon; it starts on the semicolon when the app is in Dutch or German, which is what Excel expects there. The formula guard also covers text after a comma, semicolon or new line, so a spreadsheet that splits on the other separator finds no formula either; such a guard is taken off again on import.
- **Export JSON** saves the events with the categories and their colours and shapes; it is the fullest form for moving a log to another install.
- **Export Markdown** saves a log to read, with each note in a code block so it stays as typed, and the names of the attachments. It cannot be imported.
- While the list is filtered, a choice next to the buttons picks **All events** or **What the filter shows**. Hidden events are included either way, and the file follows the list's order.
- **Import** adds the events of a CSV or JSON file (CSV needs the columns `category`, `title` and `starts_at`; semicolons work too). A category that does not exist yet is created. An event with the same category, title, time, subject and note as one you have is left out, so importing a file twice adds nothing. A note counts: if you change a note and then import an older backup, the old version is added as a second copy. A period that was still going on when you exported it is matched by category, title, start and subject, so it is not added again once it has ended. The "still going on" state itself is not carried over: an open period you import becomes an ordinary moment without an end. Rows that cannot be read are listed; the others are imported. A category that cannot be created (a name over 40 characters, or more than 50 categories) has its events moved to **Note**; the page says how many rows and which names. It also says how many categories were created and how many rows were not read. One file holds at most 20,000 events and 64 million characters.

**Import: times without an offset are in** says how to read a time that does not name its zone, such as `2026-12-24 09:00`:

- **UTC**, the default.
- **My time zone**, the one of this browser. Summer and winter time are followed, so a file that covers a whole year comes out right. In the hour that comes twice when the clock goes back, the first one is taken.
- A **fixed offset** from UTC-12:00 to UTC+14:00, the same for every date in the file.

A time with its own offset (`2026-12-24T09:00:00+01:00`, or a `Z` for UTC) or in Unix seconds keeps it, whatever you choose; every file this app exports is like that. The `time_zone` column of a CSV is not read, so changing it changes nothing. After an import the page says how many rows had a time with its own offset or in Unix seconds (not for a JSON file as this app exports it). This browser remembers the choice. Did you import with the wrong one? Use **Remove this import** first (see [Where events come from](#where-events-come-from)), then import again: a shifted event is another event, so importing again without removing adds them all a second time.

A node or channel is stored by its key, so an event from another install shows on the graphs when that node or channel is known here.

## Categories and settings

The tab **Categories and marks** on the page, and **Settings > Appearance and accessibility > Event marks on graphs**, hold the same settings:

- **Offer event marks:** the master switch. Off, no graph has marks or the flag button.
- **Show marks on every graph:** for graphs where you did not choose yourself. Off at first.
- **Categories:** Firmware, Radio settings, Hardware, Spam, Outage, App update and Note are built in, and **Spam site** joins them once the spam site importer has added an event. You can recolour and hide them. A hidden category is not listed under **Category** in the filter, unless it is the one chosen there; its events still show under **All**. Your own categories can also be renamed and deleted; their events then move to Note. The event form has **Manage categories** under the category, which opens the same settings without losing what you typed.

Every category has a colour and a shape, so colour is never the only difference. Colours follow the theme and the colourblind mode, except a colour you pick yourself.

These choices are the same in every browser, unless you tick **This device only** (see [Interface and settings](interface-and-settings.md)).

Events are kept until you delete them, also those the app found. There is no retention limit for them yet.
