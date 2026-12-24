import { findAnchorPoint } from './buddyAnchors';
import type { BuddyPlayer } from './buddyPlayer';

/**
 * The animation that points toward a spot on screen (viewport px), or null:
 * no spot, or the character has no gesture that way. There are only four
 * directions, so this is a direction, not a precise pointer.
 */
export function gestureAnimationAt(
  player: BuddyPlayer,
  point: { x: number; y: number } | null
): string | null {
  if (!point) return null;
  const direction = player.directionTo(point.x, point.y);
  return [`Gesture${direction}`, `Look${direction}`].find((name) => player.has(name)) ?? null;
}

/** The animation that points toward an anchor (see buddyAnchors), or null when it is not on screen. */
export function gestureAnimation(player: BuddyPlayer, anchor: string | null): string | null {
  return anchor ? gestureAnimationAt(player, findAnchorPoint(anchor)) : null;
}
