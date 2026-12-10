## Update 2026-12-10 (usability quick wins)

Branch: `fix/ux-quick-wins`. No migration.

### Sidebar

- By default the chat sections come first and Tools sits below them, collapsed.
  A saved section order or collapse state is kept as it was.

### Page names

- Each page now has one name, the one in the sidebar: Node Map, Mesh
  Visualizer, Trace, Packet Feed and Spam Guard (also the heading in Settings).
- "Channel Registry" and "Favorite Room Servers" are translated.

### Command palette

- Lists every tool in the sidebar and every settings section. Tools of
  switched-off features stay hidden.
- Removed the second "(ACL login + load all)" entry per repeater, so nothing in
  the palette transmits. Log in and load from the repeater page.

### Settings

- A failed save now shows an error and the screen goes back to the stored value.
- Save and Reboot, Set Private Key and Reboot, Delete undecrypted packets and
  Purge archival packets ask for confirmation first.
