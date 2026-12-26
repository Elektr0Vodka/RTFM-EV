## Update 2026-12-26 (chat as an observer heard it)

Branch: `feat/observer-chat`. Migration `_211`: tables `lan_messages` and `lan_channels`, and two switches in `lan_observer_settings`, all off.

### LAN observers

- With **Viewpoints** on, a channel shows the messages your LAN observers heard: of one observer, or in **Merged** between those of your own chat. A message your own radio does not have says who heard it. RTFM-EV opens them on your own server with the keys of your own channels, also from packets that were stored before. Direct messages are not opened.
- The messages show as plain text, without links, previews, pictures or translation. They do not notify, count as unread, or reach Spam Guard, the bot lists, integrations, push or phone apps.
- **Message Search** finds them while you look through an observer.
- Who you blocked, by name or by key, does not show.
- Two things you may do on purpose with what only an observer heard each have a switch under **Viewpoints**, off by default, and ask once more: **Add a node as contact** and **Reply to a message** (puts the name in the message box; you send it yourself). The server refuses to add a contact while the switch is off, and never changes a contact you have. New endpoint: `POST /api/lan-observers/add-contact`.
- Kept as long as **Keep history**, at most 50,000 messages.

### Viewpoints, what the review of the previous step found

- Node Map in **Merged**: the legend says what a purple line means, that your own packets of the chosen period do not have the link. Link walk asks your own radio for the same 7 days as the observers; it asked for 30.
- Link walk: an opened link closes when another viewpoint starts at another node. It turned into the link of that other node.
- **Adverts** in **Merged** names every observer that heard a node, also when your own radio had the same adverts.
- **Reports left out** counts reports on the map, in Link walk and on the page of a link. It counted lines of the list.
- Adverts, Relay reception and the page of a link go through the stored packets in small pieces, at most the newest 500,000 reports. With a million stored, the page of one link was a single question to the database of almost 5 seconds.
- Graphs with data of an observer still draw the events of your event log, but no longer have **Mark this moment**. On the page of an observer it filled in the key of that observer.

### Docs

- `docs/integrations/lan-observers.md`, `docs/security.md` and the in-app guide (three languages).

Checked in the tests and in a browser with made-up observers; not tried with a real observer, a real broker or on a Raspberry Pi.
