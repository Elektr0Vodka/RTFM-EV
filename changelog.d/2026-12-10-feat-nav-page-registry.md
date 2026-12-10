## Update 2026-12-10 (tools grouped by task, one page registry)

Branch: `feat/nav-page-registry`. No migration.

### Navigation

- The sidebar's Tools are grouped by task: Chat tools (Message Search,
  Mentions, Bookmarks, MeshDeck), Map (Node Map, Mesh Visualizer, Wardrive),
  Monitor (My Node, Dashboards, Mesh Health, Mesh Trends, Performance,
  Soundscape), Packets (Packet Feed, Packet History, Analyze Packet, Trace,
  Mesh Discovery), Network and assets (Fleet, SNMP, Network scan), Protection
  (Spam Guard) and Library (Channel Registry, Channel Finder, Knowledge base,
  User Guide). Before, all 26 were one flat list.
- Each group heading folds its group, and the sidebar remembers which groups
  are folded. The narrow rail keeps every icon, with a thin rule between
  groups. A group with nothing in it (Protection while Spam Guard is off) is
  left out.
- Customize sidebar shows the tool order per group; a tool moves within its
  group. A custom tool order you saved before keeps its order inside each
  group.
- The command palette lists the same pages under the same group names as the
  sidebar, instead of one Tools list.
- The Atlas phone tab bar calls the map "Node Map", the name the sidebar,
  palette and page header already use (it said "Map").

### Developers

- `navigation/pageRegistry.ts` declares every full-page view once: hashes
  (with the old aliases), title, icon, group, feature switch and lazy view.
  The sidebar, command palette, URL hash parsing, router, Atlas tab bar and
  buddy page tips read from it, so a new page is one entry plus its render
  branch in `ConversationPane`. Every old address keeps working.
