## Update 2026-12-10 (Sidebar tool groups can be moved)

Branch `feat/sidebar-group-order`. No migration, no new dependency, no backend change.

### Sidebar
- Customize sidebar: each tool group heading under Tool Order (Chat tools, Map,
  Monitor, Packet tools, Network and assets, Protection, Library) has a drag handle
  and up/down buttons that move the whole group. The first group cannot move
  up, the last cannot move down. Tools still move within their group.
- The chosen group order applies to the sidebar, the collapsed rail, the phone
  drawer and the command palette (Ctrl+K). It is saved with the tool order on
  the server, so it survives a reload and follows you to other browsers.
- Orders saved before this change show the groups in the default order, as
  before. "Reset to defaults" also resets the group order.
