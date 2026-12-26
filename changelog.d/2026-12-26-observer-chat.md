## Update 2026-12-26 (chat as an observer heard it)

Branch: `feat/observer-chat`. Migration `_211`: tables `lan_messages` and `lan_channels`, and two switches in `lan_observer_settings`, all off.

### LAN observers

- With **Viewpoints** on, a channel shows the messages your LAN observers heard: of one observer, or in **Merged** between those of your own chat. A message your own radio does not have says who heard it. RTFM-EV opens them on your own server with the keys of your own channels, also from packets that were stored before. Direct messages are not opened.
- The messages show as plain text, without links, previews, pictures or translation. They do not notify, count as unread, or reach Spam Guard, the bot lists, integrations, push or phone apps.
- **Message Search** finds them while you look through an observer.
- Two things you may do on purpose with what only an observer heard each have a switch under **Viewpoints**, off by default, and ask once more: **Add a node as contact** and **Reply to a message** (puts the name in the message box; you send it yourself).
- Kept as long as **Keep history**, at most 50,000 messages.

### Docs

- `docs/integrations/lan-observers.md`, `docs/security.md` and the in-app guide (three languages).

Checked in the tests and in a browser with made-up observers; not tried with a real observer, a real broker or on a Raspberry Pi.
