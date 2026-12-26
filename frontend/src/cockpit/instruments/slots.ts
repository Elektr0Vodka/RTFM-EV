import type { PilotGlance } from '../pilot/cockpitPilot';
import { CABIN, cowlSpot } from '../scene/cabin';

/**
 * The fixed places an instrument can stand in the cockpit. A slot has a size
 * class, and an instrument says which classes it fits. The slots stay the
 * same for every hull, so a setup survives a change of hull.
 */

export const SLOT_IDS = ['left', 'centre', 'right', 'overhead', 'side-left', 'side-right'] as const;
export type SlotId = (typeof SLOT_IDS)[number];

export const SLOT_SIZES = ['large', 'medium', 'small', 'strip'] as const;
export type SlotSize = (typeof SLOT_SIZES)[number];

export interface SlotDef {
  id: SlotId;
  size: SlotSize;
  /** Where the pilot looks to see it. */
  glance: PilotGlance;
}

export const SLOTS: readonly SlotDef[] = [
  { id: 'left', size: 'medium', glance: 'left' },
  { id: 'centre', size: 'large', glance: 'centre' },
  { id: 'right', size: 'medium', glance: 'right' },
  { id: 'overhead', size: 'strip', glance: 'up' },
  { id: 'side-left', size: 'small', glance: 'far-left' },
  { id: 'side-right', size: 'small', glance: 'far-right' },
];

export const slotOf = (id: SlotId): SlotDef => SLOTS.find((s) => s.id === id) as SlotDef;

/** The drawing surface of each size class, in pixels at normal quality. */
export const SLOT_PIXELS: Record<SlotSize, { width: number; height: number }> = {
  large: { width: 768, height: 768 },
  medium: { width: 800, height: 592 },
  small: { width: 512, height: 384 },
  strip: { width: 1280, height: 160 },
};

/** The size of each class in the cabin. */
export const SLOT_WORLD: Record<SlotSize, { width: number; height: number }> = {
  large: { width: 1.72, height: 1.72 },
  medium: { width: 1.78, height: 1.317 },
  small: { width: 1.0, height: 0.75 },
  strip: { width: 2.76, height: 0.345 },
};

/** The two instrument sets: every slot, or the few that fit a narrow upright window. */
export type CockpitArrangement = 'full' | 'compact';

export interface SlotPlacement {
  visible: boolean;
  /** Centre of the screen. */
  x: number;
  y: number;
  z: number;
  /** Turned about the vertical so the screen faces +x (+) or -x (-), and tilted up (+). Radians. */
  yaw: number;
  pitch: number;
  scale: number;
  /** How it is held: on a neck from the dashboard, hung from the header, or on an arm from the wall. */
  mount: 'stand' | 'hang' | 'arm';
}

const HIDDEN: SlotPlacement = {
  visible: false,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  scale: 1,
  mount: 'stand',
};

const DEG = Math.PI / 180;

/** Where a slot stands: on the dashboard's shelf at `angleDeg` round the pilot. */
function onShelf(
  size: SlotSize,
  angleDeg: number,
  out: number,
  lift: number,
  yawDeg: number,
  pitchDeg: number,
  scale = 1
): SlotPlacement {
  const spot = cowlSpot(angleDeg * DEG, out);
  return {
    visible: true,
    x: spot.x,
    y: CABIN.cowl.top + lift + (SLOT_WORLD[size].height * scale) / 2,
    z: spot.z,
    yaw: yawDeg * DEG,
    pitch: pitchDeg * DEG,
    scale,
    mount: 'stand',
  };
}

/** A small screen beside the pilot, on an arm from the side wall. */
function onWall(side: 1 | -1): SlotPlacement {
  return {
    visible: true,
    x: side * 2.22,
    y: 1.52,
    z: 0.55,
    yaw: -side * 24 * DEG,
    pitch: 14 * DEG,
    scale: 1,
    mount: 'arm',
  };
}

export function slotPlacement(arrangement: CockpitArrangement, id: SlotId): SlotPlacement {
  const { header } = CABIN;
  const overhead: SlotPlacement = {
    visible: true,
    x: 0,
    y: header.y - 0.36,
    z: header.z + 0.04,
    yaw: 0,
    pitch: -7 * DEG,
    scale: 1,
    mount: 'hang',
  };
  if (arrangement === 'compact') {
    switch (id) {
      case 'centre': {
        const p = onShelf('large', -19, CABIN.cowl.podLine, 0.14, 5, 7, 0.84);
        return p;
      }
      case 'right':
        return onShelf('medium', 19.5, CABIN.cowl.podLine, 0.14, -5, 7, 0.8);
      case 'overhead':
        return { ...overhead, scale: 0.8 };
      default:
        return HIDDEN;
    }
  }
  switch (id) {
    case 'centre':
      return onShelf('large', 0, CABIN.cowl.podLine, 0.14, 0, 7);
    case 'left':
      return onShelf('medium', -42, CABIN.cowl.podLine, 0.12, 22, 6, 1.08);
    case 'right':
      return onShelf('medium', 42, CABIN.cowl.podLine, 0.12, -22, 6, 1.08);
    case 'side-left':
      return onWall(-1);
    case 'side-right':
      return onWall(1);
    case 'overhead':
      return overhead;
  }
}
