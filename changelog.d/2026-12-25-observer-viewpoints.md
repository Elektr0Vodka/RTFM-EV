## Update 2026-12-25 (looking through a LAN observer)

Branch: `feat/observer-viewpoints`. Migration `_204` (two new tables and a few columns on the LAN observer tables, nothing else changes).

Off by default. After the update every page looks and counts as before, except the LAN Observers page: see the end of this entry.

### Viewpoints

- New setting **Viewpoints** under **Read packets** on the LAN Observers page. With it on, a switch in the top bar picks whose data you look at: **My radio** (always the start), one observer, or **Merged**: several sources together, each packet once.
- A bar on every page says whose data shows. Pages that cannot be looked at through an observer show a notice instead of your own numbers.
- **Packets** (Live feed and History), and the tabs **Packet types** and **Trends** of Mesh Health, work in a viewpoint. On Packets the switch takes the place of **Source**.
- **Trends** of an observer also has battery, noise floor and airtime from its status messages.
- Counts are kept per hour. What an observer sent itself does not count as heard. Packets already stored are counted when you turn the setting on.
- **Merged** leaves out observers' packets from hours of which some of your own packets are deleted, since they could count twice, and says how many.
- The optional report button in the top bar is away while anything of a LAN observer is on the screen.
- Nothing seen this way can be selected, copied, shared or exported, and nothing that acts (Spam Guard, host repeater, watches, alerts, integrations) looks at it.

### LAN Observers

These changes apply with Viewpoints off too, on purpose.

- The history of an observer also shows its send and receive airtime, and its battery in volts.
- The graphs of an observer no longer have the **+** with a large panel: its Share button could save an image of data that may not leave the app.
