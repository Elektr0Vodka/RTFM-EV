/** What the map of a viewpoint draws, as GeoJSON. Pure, so it can be tested. */
import { labelSortKey, recencyTier } from '../../map/layers/nodesLayer';
import type { PlacedNode, ViewpointLink } from '../../utils/viewpointMesh';

/**
 * The text beside a node. The map asks an outside server for the letters it draws, in
 * blocks of 256, so a name in another script would tell that server something of what an
 * observer heard. Only the first block is used, which any map asks for; the whole name
 * is in the panel beside the map.
 */
export function mapLabel(name: string | null, key: string): string {
  const plain = [...(name ?? '')]
    .filter((char) => char >= ' ' && char <= 'ÿ')
    .join('')
    .trim();
  return plain || key.slice(0, 6).toUpperCase();
}

export function nodeFeatures(nodes: PlacedNode[], nowSec: number, ownRadio: boolean) {
  return {
    type: 'FeatureCollection' as const,
    features: nodes.map((node) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [node.lon, node.lat] },
      properties: {
        id: node.node_key,
        label: mapLabel(node.name, node.node_key),
        tier: recencyTier(node.heard_at, nowSec),
        type: node.role,
        repeater: node.role === 2,
        extra: ownRadio && !node.own,
        sortKey: labelSortKey(node.role),
      },
    })),
  };
}

export function linkFeatures(
  links: ViewpointLink[],
  placed: Map<string, PlacedNode>,
  ownRadio: boolean
) {
  return {
    type: 'FeatureCollection' as const,
    features: links.flatMap((link) => {
      const [a, b] = [placed.get(link.a), placed.get(link.b)];
      if (!a || !b) return [];
      return [
        {
          type: 'Feature' as const,
          geometry: {
            type: 'LineString' as const,
            coordinates: [
              [a.lon, a.lat],
              [b.lon, b.lat],
            ],
          },
          properties: { a: link.a, b: link.b, extra: ownRadio && !link.own },
        },
      ];
    }),
  };
}
