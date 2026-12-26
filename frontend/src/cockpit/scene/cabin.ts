/**
 * The measurements of the cabin, shared by the hull, the instrument slots and
 * the camera. Units are the buddy's: he is about 2.4 tall. The pilot sits at
 * the origin and faces -z (forward, into the picture); +x is the viewer's
 * right, +y is up.
 */

export const CABIN = {
  /** Height of the pilot's feet-point: the seat sits in a shallow well. */
  pilotY: -0.3,
  /** Top of the seat cushion. */
  seatTop: 0.095,
  /** The dashboard follows an ellipse around the pilot. */
  cowl: {
    radiusX: 2.75,
    radiusZ: 2.25,
    centreZ: 0.3,
    /** Half of the arc, in radians. */
    sweep: (80 * Math.PI) / 180,
    /** Height of its top where the instruments stand. */
    top: 1.62,
    /** How far behind the lip the instruments stand. */
    podLine: 0.52,
    /** Where the windscreen meets it. */
    farEdge: 1.32,
  },
  /** The bow over the windscreen that carries the overhead strip. */
  header: { y: 5.0, z: -0.9, halfWidth: 2.5 },
  /** How far back the side walls run. */
  wallEnd: 3.4,
} as const;

/** A point on the dashboard's base curve and the direction away from the pilot there. */
export function cowlFrame(angle: number): { x: number; z: number; outX: number; outZ: number } {
  const { radiusX, radiusZ, centreZ } = CABIN.cowl;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  // The outward normal of the ellipse.
  const nx = sin / radiusX;
  const nz = -cos / radiusZ;
  const length = Math.hypot(nx, nz) || 1;
  return {
    x: radiusX * sin,
    z: -radiusZ * cos + centreZ,
    outX: nx / length,
    outZ: nz / length,
  };
}

/** A spot on top of the dashboard: `angle` round the pilot, `out` behind the lip. */
export function cowlSpot(angle: number, out: number, y: number = CABIN.cowl.top) {
  const f = cowlFrame(angle);
  return { x: f.x + f.outX * out, y, z: f.z + f.outZ * out };
}
