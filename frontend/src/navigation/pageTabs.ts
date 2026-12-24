// Tab ids of the tabbed pages. The open tab is the page conversation's id, so
// it is in the address (`#mesh-health/requests`, `#packets/history`). The page
// registry reads these to accept a tab hash; the views read them to render.

/** Mesh Health tabs, in display order. */
export const MESH_HEALTH_TABS = [
  'adverts',
  'requests',
  'relay-reception',
  'prefix-collisions',
  'power-outage',
  'spam-bots',
  'packet-types',
  'trends',
  'fuota',
  'loops',
  'scope-audit',
  'route-watch',
  'clocks',
] as const;
export type MeshHealthTab = (typeof MESH_HEALTH_TABS)[number];

export function isMeshHealthTab(id: string): id is MeshHealthTab {
  return (MESH_HEALTH_TABS as readonly string[]).includes(id);
}

/** Packets page tabs, in display order. `feed` is the live packet feed. */
export const PACKETS_TABS = ['feed', 'history', 'analyze'] as const;
export type PacketsTab = (typeof PACKETS_TABS)[number];

/** The Packets tab an id opens; anything unknown (an old `raw` id) is the feed. */
export function packetsTab(id: string): PacketsTab {
  return id === 'history' || id === 'analyze' ? id : 'feed';
}
