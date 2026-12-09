## Update 2026-12-09 (Dashboards: small follow-ups)

Branch `fix/dashboards-minors`. No migration, no new dependency.

### Dashboards
- **New dashboard** and **Rename** ask for the name in an in-app dialog
  instead of the browser prompt: the field takes at most 60 characters, Enter
  submits, Cancel closes. Delete and Reset keep their confirm question.
- App cards (SNMP values, Map) and entity cards now share one node picker:
  search by name or the start of the key, the node type next to each row, at
  most 50 rows with a "Showing 50 of N" note, a loading and error state, and no
  row marked as chosen when the stored key is not in the list.
- Entity cards set to the own radio's battery, noise floor, airtime or RX
  errors follow the dashboard's **Radio** picker on a multi-radio install, as
  the My Node cards do. Packets per hour still reads the default radio
  (`/statistics` has no per-radio split).
- Entity card settings put a node's current name in the card as soon as they
  open, so **Apply** without an edit no longer keeps an outdated name. That
  name is what an import on another install shows for an unknown node.
- The **Channel feed** card fetches the channel history again after the
  WebSocket reconnects, so messages that arrived while it was down show up
  without reopening the dashboard. The reconnect is passed on as a new
  `reconnected` live message event.

### Docs
- Manual (EN/NL/DE), Dashboards: the name dialog, and which own-radio entity
  metrics follow the Radio picker.
