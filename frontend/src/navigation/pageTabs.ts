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
  'link-walk',
  'clocks',
] as const;
export type MeshHealthTab = (typeof MESH_HEALTH_TABS)[number];

export function isMeshHealthTab(id: string): id is MeshHealthTab {
  return (MESH_HEALTH_TABS as readonly string[]).includes(id);
}

/**
 * A Mesh Health conversation id: a tab, or `link-walk/<64 hex key>` for the
 * Link walk tab with that node in the centre. Null for anything else.
 */
export function meshHealthRoute(
  id: string
): { tab: MeshHealthTab; walkNode: string | null } | null {
  if (isMeshHealthTab(id)) return { tab: id, walkNode: null };
  const walk = /^link-walk\/([0-9a-f]{64})$/i.exec(id);
  return walk ? { tab: 'link-walk', walkNode: walk[1].toLowerCase() } : null;
}

/** Packets page tabs, in display order. `feed` is the live packet feed. */
export const PACKETS_TABS = ['feed', 'history', 'analyze'] as const;
export type PacketsTab = (typeof PACKETS_TABS)[number];

/** The Packets tab an id opens; anything unknown (an old `raw` id) is the feed. */
export function packetsTab(id: string): PacketsTab {
  return id === 'history' || id === 'analyze' ? id : 'feed';
}
