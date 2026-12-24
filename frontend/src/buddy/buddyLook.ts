import { prefersReducedMotion } from '../utils/a11y';

/** How large the buddy is and how much it moves: the same choices for every kind of buddy. */

export const BUDDY_SIZES = ['small', 'normal', 'large'] as const;
export type BuddySize = (typeof BUDDY_SIZES)[number];

/** `system` follows the "reduce motion" setting of the system; the others do not. */
export const BUDDY_MOTIONS = ['system', 'full', 'calm'] as const;
export type BuddyMotion = (typeof BUDDY_MOTIONS)[number];

export interface BuddyLook {
  size: BuddySize;
  motion: BuddyMotion;
}

export const DEFAULT_BUDDY_LOOK: BuddyLook = { size: 'normal', motion: 'system' };

/** Times the normal height. */
export const BUDDY_SCALE: Record<BuddySize, number> = { small: 0.7, normal: 1, large: 1.4 };

/** Whether the buddy keeps still, apart from what a line needs. */
export function isBuddyCalm(motion: BuddyMotion): boolean {
  return motion === 'calm' || (motion === 'system' && prefersReducedMotion());
}
