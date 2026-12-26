import type { V3 } from './geometry';

/**
 * The shapes a cockpit's hull can have. A style changes the canopy frame and
 * the nose outside the windscreen; the dashboard, the seat, the header and
 * with them every instrument slot stay where they are, so a cockpit setup
 * survives a change of hull. The list is here, without three.js, so the
 * editor can name the styles without loading the scene.
 */
export const HULL_STYLE_IDS = ['fighter', 'hauler', 'pod'] as const;
export type HullStyleId = (typeof HULL_STYLE_IDS)[number];
export const DEFAULT_HULL: HullStyleId = 'fighter';

export function hullStyleOf(id: string | undefined): HullStyleId {
  return (HULL_STYLE_IDS as readonly string[]).includes(id ?? '')
    ? (id as HullStyleId)
    : DEFAULT_HULL;
}

export interface HullStyle {
  nose: {
    /** How far it runs ahead of the windscreen. */
    length: number;
    /** Half its width at the windscreen and at the tip, and how the width closes. */
    halfNear: number;
    halfFar: number;
    taper: number;
    /** How far the crown falls toward the tip, and how late. */
    crownFall: number;
    crownPower: number;
    /** How flat the top is before it rolls off to the edges (higher is flatter). */
    roll: number;
    /** Panel seams, as shares of the length. */
    seams: readonly number[];
  };
  /** The two points a windscreen pillar passes on its way up (for the right side), and its thickness. */
  pillar: { low: V3; high: V3; radius: number };
  /** Thin struts that split the windscreen into a centre pane and two corner panes. */
  brow: boolean;
  /** One post down the middle of the windscreen. */
  centrePost: boolean;
  /** An arch over the glass, from one side of the dashboard to the other. */
  hoop: boolean;
  /** What runs along the nose: two long rails with a lamp at the tip, a bumper bar with lamps, or nothing. */
  rails: 'long' | 'bumper' | 'none';
  /** Where the whip antenna stands; null for none. */
  whip: V3 | null;
}

export const HULL_STYLES: Record<HullStyleId, HullStyle> = {
  // Narrow and long: the cockpit the app starts with.
  fighter: {
    nose: {
      length: 6.6,
      halfNear: 3.5,
      halfFar: 1.0,
      taper: 0.8,
      crownFall: 0.42,
      crownPower: 1,
      roll: 2.6,
      seams: [0.22, 0.5, 0.78],
    },
    pillar: { low: [3.36, 2.6, -1.4], high: [3.0, 3.7, -0.95], radius: 0.095 },
    brow: true,
    centrePost: false,
    hoop: false,
    rails: 'long',
    whip: [-2.5, 1.14, -5.4],
  },
  // Wide and blunt, with a flat deck, heavy pillars and a post down the middle.
  hauler: {
    nose: {
      length: 4.4,
      halfNear: 3.8,
      halfFar: 3.15,
      taper: 1,
      crownFall: 0.16,
      crownPower: 1,
      roll: 5,
      seams: [0.25, 0.5, 0.75],
    },
    pillar: { low: [3.42, 2.6, -1.45], high: [3.08, 3.75, -0.98], radius: 0.135 },
    brow: false,
    centrePost: true,
    hoop: false,
    rails: 'bumper',
    whip: [-3.0, 1.22, -4.6],
  },
  // A short round nose under a bubble of glass.
  pod: {
    nose: {
      length: 3.6,
      halfNear: 3.5,
      halfFar: 0.45,
      taper: 2.2,
      crownFall: 1.0,
      crownPower: 2.4,
      roll: 2,
      seams: [0.45],
    },
    pillar: { low: [3.7, 2.5, -1.2], high: [3.25, 3.9, -0.8], radius: 0.08 },
    brow: false,
    centrePost: false,
    hoop: true,
    rails: 'none',
    whip: null,
  },
};
