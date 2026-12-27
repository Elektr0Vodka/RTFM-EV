// The nodes of the graph as rows: for the list beside it and for finding one. With the
// folded companions, which are part of the mesh that is shown.
import type { PacketNetworkNode } from '../../networkGraph/packetNetworkGraph';
import type { Contact } from '../../types';
import { hopsFromSelf, type RingLink } from './ringLayout';

/** What the page shows, before companions are folded. */
export interface ShownMesh {
  nodes: PacketNetworkNode[];
  links: RingLink[];
}

export interface MeshNode {
  id: string;
  name: string | null;
  node: PacketNetworkNode;
  contact: Contact | null;
  /** Over the links in the graph; null without a route to your radio. */
  hops: number | null;
  neighbours: number;
  /** The packets of all its links together. */
  packets: number;
  /** Time in ms; null for your own radio. */
  lastHeard: number | null;
  /** The repeater it is folded into. */
  foldedInto: string | null;
}

export function meshNodes(
  { nodes, links }: ShownMesh,
  folded: Map<string, string[]>,
  contacts: Contact[]
): MeshNode[] {
  const byId = new Map(contacts.map((c) => [c.public_key.slice(0, 12).toLowerCase(), c]));
  const relayOf = new Map([...folded].flatMap(([relay, ids]) => ids.map((id) => [id, relay])));
  const hops = hopsFromSelf(nodes, links);
  const totals = new Map(nodes.map(({ id }) => [id, { neighbours: 0, packets: 0 }]));
  for (const { a, b, count } of links) {
    for (const id of [a, b]) {
      const total = totals.get(id);
      if (!total) continue;
      total.neighbours++;
      total.packets += count;
    }
  }
  return nodes.map((node) => ({
    id: node.id,
    name: node.name,
    node,
    contact: byId.get(node.id) ?? null,
    hops: hops.get(node.id) ?? null,
    ...totals.get(node.id)!,
    lastHeard: node.type === 'self' || node.lastActivity <= 0 ? null : node.lastActivity,
    foldedInto: relayOf.get(node.id) ?? null,
  }));
}

/** By a part of the name or the start of the key; what starts with it goes first. */
export function findNodes(rows: MeshNode[], text: string, limit = 8): MeshNode[] {
  const query = text.trim().toLowerCase();
  if (!query) return [];
  const rank = (row: MeshNode) => {
    const name = row.name?.toLowerCase() ?? '';
    if (name.startsWith(query)) return 0;
    if (name.includes(query)) return 1;
    // An id is the first 12 characters of a key: a whole key fits too.
    const isKey = row.id.startsWith(query) || (query.length > 12 && query.startsWith(row.id));
    return isKey ? 2 : 3;
  };
  return rows
    .map((row) => ({ row, rank: rank(row) }))
    .filter((found) => found.rank < 3)
    .sort((a, b) => a.rank - b.rank || b.row.packets - a.row.packets)
    .slice(0, limit)
    .map((found) => found.row);
}
