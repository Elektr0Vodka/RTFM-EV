## Update 2026-12-10 (phone layout fixes)

Branch: `fix/phone-layout`. Frontend only, no migration.

### Chat header

- On phone widths the header keeps the notification bell and the favorite star;
  every other button is in a new "More actions" menu with a label per row, with
  Delete set apart at the bottom. The contact name is readable again (it was
  squeezed to nothing in direct messages).

### Mesh Health

- The tabs have their own row below the title. On a phone they are one strip
  that scrolls sideways and keeps the active tab in view, so the pinned header
  is about a third of its old height.
- On desktop the "auto-refresh 30s" label is no longer squeezed onto three lines.

### Node Map

- On phones and tablets the round map buttons are hidden while a control sheet
  is open, and the sheet has side padding, so no setting is covered or clipped.

### Touch screens

- The buttons in the top bar and the chat header have hit areas of 40 px. Icons
  keep their size and mouse layouts do not change.
- In the always-visible message actions on a phone, delete sits apart from the
  other icons.

### Wide tables

- On phone widths the SNMP, Fleet, Power Outage, Relay reception and Host
  repeater rule tables show a shadow on the side that has more columns.

### Settings

- The "Back to Chat" button is now called "Back": it returns to the page you
  came from, which is not always a chat.
