## Update 2026-12-10 (fewer, tabbed pages for monitoring and packets)

Branch: `feat/monitor-packet-pages`. No migration.

### Navigation

- Packet Feed, Packet History and Analyze Packet are one **Packets** page
  with three tabs: Live feed, History and Analyze. The open tab is in the
  address (`#packets`, `#packets/history`, `#packets/analyze`), so a tab can
  be bookmarked and survives a reload. The old links `#raw`,
  `#packet-history` and `#analyze` open their tab. Switching tabs keeps the
  live packets: the feed shows the same list when you come back. History and
  Analyze still load only when first opened.
- Mesh Trends is the **Trends** tab of Mesh Health. Every Mesh Health tab
  now has its own address (`#mesh-health/loops` and so on); plain
  `#mesh-health` opens the tab used last, as before, and `#mesh-trends` opens
  Trends.
- New **Watches** page in the Monitor group: the watched nodes with their
  state and recent alerts, the Web Push switch, **Edit rules** and
  **Stop watching** per node, and **Watch another node** by name or public
  key. Route watch stays a Mesh Health tab (its push alerts open Mesh
  Health); the page has a button to it, and the buddy's route alerts now open
  that tab. Settings > Notifications and sound keeps the Node watch push
  switch and links to the page.
- The sidebar group that holds Packets, Trace and Mesh Discovery is called
  **Packet tools**, so it no longer has the same name as the page. Trace and
  Mesh Discovery stay pages of their own: both send over the radio.
- A custom sidebar order keeps working: Packets takes the place of the first
  old packet tool, Mesh Health that of Mesh Trends. Hiding one of the old
  pages does not hide the page that holds it now.

### Docs

- User Guide (EN, NL, DE): Packets, Trends, Watches and the tab addresses.
  README feature list and `frontend/AGENTS.md` (tabbed pages in the page
  registry, how to merge a page into another as a tab).
