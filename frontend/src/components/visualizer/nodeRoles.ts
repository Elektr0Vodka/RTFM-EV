// What a node is, and the shape that says so: no kind of node is told apart by colour
// alone. The canvas (nodeMarks.ts) and the legend (NodeMark.tsx) both draw these.
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../../types';
import type { GraphNode } from './shared';

/** In the order of the legend. */
export const NODE_ROLES = ['self', 'repeater', 'companion', 'room', 'sensor', 'unknown'] as const;
export type NodeRole = (typeof NODE_ROLES)[number];

/** The contact type whose colour a role has; your own radio has one of its own. */
export const ROLE_CONTACT_TYPE: Readonly<Record<Exclude<NodeRole, 'self'>, number>> = {
  repeater: CONTACT_TYPE_REPEATER,
  companion: CONTACT_TYPE_CLIENT,
  room: CONTACT_TYPE_ROOM,
  sensor: CONTACT_TYPE_SENSOR,
  unknown: 0,
};
const ROLE_OF_TYPE = new Map(
  Object.entries(ROLE_CONTACT_TYPE).map(([role, type]) => [type, role as NodeRole])
);

/** `contactType`: of the contact that the node is, if it is one. */
export function roleOfNode(
  node: Pick<GraphNode, 'type' | 'isAmbiguous'>,
  contactType: number | undefined
): NodeRole {
  if (node.type === 'self') return 'self';
  // A guess: its code fits several nodes, or one that is not known to relay.
  if (node.isAmbiguous) return 'unknown';
  const role = contactType === undefined ? undefined : ROLE_OF_TYPE.get(contactType);
  if (role && role !== 'unknown') return role;
  return node.type === 'repeater' ? 'repeater' : 'unknown';
}

/**
 * The shapes, on a scale where a circle has radius 1. As large to the eye as that circle,
 * so the corners of a triangle go further out.
 */
export const SHAPES = {
  /** Half a side, and the radius of a corner. */
  square: { half: 0.88, corner: 0.28 },
  /** From the middle to a corner. */
  diamond: 1.25,
  /** From the middle to a corner; it points up. */
  triangle: 1.45,
  /** Radius of the middle of the line, and half its width. */
  openRing: { radius: 0.78, half: 0.22 },
  /** Your own radio: a dot in a ring. */
  self: { dot: 0.52, radius: 0.88, half: 0.12 },
} as const;
