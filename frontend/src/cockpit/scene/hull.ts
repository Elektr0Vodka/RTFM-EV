import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

import { CABIN, cowlFrame, cowlSpot } from './cabin';
import type { CockpitPalette } from './cockpitPalette';
import { bar, loft, slab, v3, type V3 } from './geometry';
import { DEFAULT_HULL, HULL_STYLES, type HullStyle, type HullStyleId } from './hullStyles';

/**
 * The ship's cabin, built from code: a dashboard that wraps round the pilot,
 * the frame of the canopy, the nose outside, the seat. One hull in this
 * version; a later one adds other shapes on the same slots.
 */

export interface CockpitMaterials {
  hull: MeshStandardMaterial;
  hullShade: MeshStandardMaterial;
  trim: MeshStandardMaterial;
  seat: MeshStandardMaterial;
  seatPad: MeshStandardMaterial;
  rubber: MeshStandardMaterial;
  /** Light strips of the cabin; their colour is scaled by the cabin's power. */
  strip: MeshBasicMaterial;
  /** Small steady lamps. */
  lamp: MeshBasicMaterial;
}

export function createCockpitMaterials(): CockpitMaterials {
  return {
    hull: new MeshStandardMaterial({ roughness: 0.6, metalness: 0.18 }),
    hullShade: new MeshStandardMaterial({ roughness: 0.75, metalness: 0.1 }),
    trim: new MeshStandardMaterial({ roughness: 0.34, metalness: 0.7 }),
    seat: new MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),
    seatPad: new MeshStandardMaterial({ roughness: 0.95, metalness: 0 }),
    rubber: new MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 }),
    strip: new MeshBasicMaterial({ toneMapped: false }),
    lamp: new MeshBasicMaterial({ toneMapped: false }),
  };
}

const stripColour = new Color();
const alertColour = new Color();

/**
 * `alert` (0..1) turns the cabin's light strips to `alertRgb`: the steady
 * colour of an alert.
 */
export function applyPaletteToMaterials(
  m: CockpitMaterials,
  palette: CockpitPalette,
  power: number,
  alert = 0,
  alertRgb = 0
): void {
  m.hull.color.set(palette.hull);
  m.hullShade.color.set(palette.hullShade);
  m.trim.color.set(palette.trim);
  m.seat.color.set(palette.seat);
  m.seatPad.color.set(palette.seat).multiplyScalar(1.7);
  m.rubber.color.set(palette.hullShade).multiplyScalar(0.45);
  stripColour.set(palette.cabinLight);
  if (alert > 0) stripColour.lerp(alertColour.set(alertRgb), alert);
  m.strip.color.copy(stripColour).multiplyScalar(0.2 + 0.8 * Math.max(power, alert));
  m.lamp.color.set(palette.good).multiplyScalar(0.3 + 0.9 * power);
}

export interface Hull {
  group: Group;
  /** Turns with the pilot: the seat is on a swivel. */
  seatSwivel: Group;
  /** The pilot's feet-point; a rig's root goes in here. */
  pilotMount: Group;
  /** The high back that hides whoever sits there (a buddy that has no back view). */
  tallSeat: Group;
  /** The whip antenna on the nose; it sways. */
  whip: Group;
  /** Another canopy frame and nose; the dashboard, the seat and the slots stay. */
  setStyle(style: HullStyleId): void;
  dispose(): void;
}

/** The cross-section of the dashboard: distance behind the base curve, and height. */
const COWL_PROFILE: readonly (readonly [number, number])[] = [
  [-0.05, -0.55],
  [0.0, 0.85],
  [0.1, 1.02],
  [0.04, 1.14],
  [0.07, 1.31],
  [0.17, 1.47],
  [0.34, 1.6],
  [0.7, CABIN.cowl.top],
  [1.05, 1.56],
  [CABIN.cowl.farEdge, 1.42],
  [1.44, 1.0],
  [1.5, -0.2],
];

interface PathFrame {
  x: number;
  z: number;
  outX: number;
  outZ: number;
}

/** The run of the dashboard: back along the left wall, round the front, back along the right wall. */
function cowlPath(): PathFrame[] {
  const { sweep } = CABIN.cowl;
  const frames: PathFrame[] = [];
  const end = cowlFrame(sweep);
  const wallSteps = 6;
  for (let i = 0; i < wallSteps; i++) {
    const t = i / wallSteps;
    const turn = Math.min(1, (1 - t) * 2.5);
    // Straight back, the outward direction easing from the arc's to square.
    const outX = -(1 - turn) - turn * end.outX;
    const outZ = turn * end.outZ * (1 - t);
    const length = Math.hypot(outX, outZ) || 1;
    frames.push({
      x: -end.x,
      z: CABIN.wallEnd + (end.z - CABIN.wallEnd) * t,
      outX: outX / length,
      outZ: outZ / length,
    });
  }
  const arcSteps = 56;
  for (let i = 0; i <= arcSteps; i++) frames.push(cowlFrame(-sweep + (2 * sweep * i) / arcSteps));
  for (let i = wallSteps - 1; i >= 0; i--) {
    const mirror = frames[i];
    frames.push({ x: -mirror.x, z: mirror.z, outX: -mirror.outX, outZ: mirror.outZ });
  }
  return frames;
}

/** The canopy frame and the nose of one hull style. */
function buildShell(
  materials: CockpitMaterials,
  style: HullStyle,
  whip: Group
): { group: Group; dispose(): void } {
  const group = new Group();
  const disposables: BufferGeometry[] = [];
  const add = <T extends BufferGeometry>(geometry: T, material: Material): Mesh<T> => {
    disposables.push(geometry);
    const mesh = new Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  };
  const addBar = (points: V3[], radius: number, material: Material) =>
    add(bar(points, radius), material);
  const both = (make: (side: 1 | -1) => void) => {
    make(1);
    make(-1);
  };
  const deg = Math.PI / 180;

  // ---- canopy frame --------------------------------------------------------
  const { header } = CABIN;
  const headerEnd = (side: number): V3 => [
    side * header.halfWidth,
    header.y - 0.25,
    header.z + 0.35,
  ];
  addBar(
    [
      headerEnd(-1),
      [-1.3, header.y - 0.04, header.z + 0.05],
      [0, header.y, header.z],
      [1.3, header.y - 0.04, header.z + 0.05],
      headerEnd(1),
    ],
    0.09,
    materials.trim
  );
  both((side) => {
    const base = cowlSpot(side * 58 * deg, CABIN.cowl.farEdge, 1.42);
    const top = headerEnd(side);
    const { low, high, radius } = style.pillar;
    // The pillar bulges outward on its way up.
    addBar(
      [
        [base.x, base.y, base.z],
        [side * low[0], low[1], low[2]],
        [side * high[0], high[1], high[2]],
        top,
      ],
      radius,
      materials.trim
    );
    const foot = add(new SphereGeometry(radius + 0.055, 14, 10), materials.trim);
    foot.position.set(base.x, base.y, base.z);
    const joint = add(new SphereGeometry(radius + 0.035, 14, 10), materials.trim);
    joint.position.set(top[0], top[1], top[2]);
    if (style.brow) {
      // A thin strut that splits the windscreen into a centre pane and a corner pane.
      // It comes down in the gap between the centre screen and the side one,
      // so it does not cross the top edge of either.
      const brow = cowlSpot(side * 22 * deg, CABIN.cowl.farEdge, 1.43);
      addBar(
        [
          [side * 1.02, header.y - 0.02, header.z + 0.03],
          [side * 1.3, 3.05, -2.35],
          [brow.x, brow.y, brow.z],
        ],
        0.04,
        materials.trim
      );
    }
    // Roof rail, running back over the pilot.
    addBar(
      [top, [side * 2.55, header.y - 0.2, 1.5], [side * 2.4, header.y - 0.45, CABIN.wallEnd]],
      0.075,
      materials.trim
    );
  });
  if (style.centrePost) {
    const foot = cowlSpot(0, CABIN.cowl.farEdge, 1.43);
    addBar(
      [
        [0, header.y - 0.02, header.z],
        // Well behind the instruments: the post stands in the glass, not in front of a screen.
        [0, 3.4, foot.z + 0.55],
        [foot.x, foot.y, foot.z],
      ],
      0.06,
      materials.trim
    );
  }
  if (style.hoop) {
    const left = cowlSpot(-40 * deg, CABIN.cowl.farEdge, 1.43);
    const right = cowlSpot(40 * deg, CABIN.cowl.farEdge, 1.43);
    addBar(
      [
        [left.x, left.y, left.z],
        [-1.55, 3.3, -2.7],
        [0, 3.78, -2.95],
        [1.55, 3.3, -2.7],
        [right.x, right.y, right.z],
      ],
      0.045,
      materials.trim
    );
  }

  // ---- nose ------------------------------------------------------------------
  const { nose: shape } = style;
  const noseSections: Vector3[][] = [];
  const noseSteps = 14;
  const noseAt = (t: number) => ({
    z: -3.0 - t * shape.length,
    half: shape.halfNear - (shape.halfNear - shape.halfFar) * t ** shape.taper,
    crown: 1.36 - shape.crownFall * t ** shape.crownPower,
  });
  for (let i = 0; i <= noseSteps; i++) {
    const { z, half, crown } = noseAt(i / noseSteps);
    const row: Vector3[] = [];
    for (let j = 0; j <= 8; j++) {
      const u = j / 8 - 0.5;
      // A flat crown that rolls off toward both edges.
      const drop = 0.5 * Math.abs(u * 2) ** shape.roll;
      row.push(v3(u * 2 * half, crown - drop, z));
    }
    noseSections.push(row);
  }
  const nose = add(loft(noseSections), materials.hull);
  (nose.material as MeshStandardMaterial).side = DoubleSide;
  // Panel seams across the nose.
  for (const t of shape.seams) {
    const row = noseSections[Math.round(t * noseSteps)];
    add(
      bar(
        row.map((p): V3 => [p.x, p.y + 0.004, p.z]),
        0.012,
        24,
        5
      ),
      materials.rubber
    );
  }
  if (style.rails === 'long') {
    both((side) => {
      addBar(
        [
          [side * 2.75, 1.12, -3.1],
          [side * 2.5, 1.06, -5.4],
          [side * 2.05, 0.98, -8.2],
        ],
        0.1,
        materials.trim
      );
      const tip = add(new SphereGeometry(0.07, 10, 8), materials.lamp);
      tip.position.set(side * 2.05, 0.98, -8.3);
    });
  } else if (style.rails === 'bumper') {
    // A bar across the blunt end, with a row of lamps on it.
    const end = noseAt(1);
    const y = end.crown - 0.16;
    addBar(
      [
        [-end.half * 0.96, y - 0.2, end.z + 0.25],
        [-end.half * 0.7, y, end.z - 0.12],
        [end.half * 0.7, y, end.z - 0.12],
        [end.half * 0.96, y - 0.2, end.z + 0.25],
      ],
      0.11,
      materials.trim
    );
    for (const share of [-0.6, -0.2, 0.2, 0.6]) {
      const lamp = add(new SphereGeometry(0.08, 10, 8), materials.lamp);
      lamp.position.set(end.half * 0.7 * share, y + 0.02, end.z - 0.22);
    }
  }
  // A whip antenna on a spring, as a radio should have.
  whip.visible = style.whip !== null;
  if (style.whip) whip.position.set(style.whip[0], style.whip[1], style.whip[2]);

  return {
    group,
    dispose() {
      for (const geometry of disposables) geometry.dispose();
    },
  };
}

export function buildHull(materials: CockpitMaterials, style: HullStyleId = DEFAULT_HULL): Hull {
  const group = new Group();
  const disposables: BufferGeometry[] = [];
  const add = <T extends BufferGeometry>(
    geometry: T,
    material: Material,
    parent: Group = group
  ): Mesh<T> => {
    disposables.push(geometry);
    const mesh = new Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };
  const addBar = (points: V3[], radius: number, material: Material, parent: Group = group) =>
    add(bar(points, radius), material, parent);
  const both = (make: (side: 1 | -1) => void) => {
    make(1);
    make(-1);
  };

  // ---- dashboard and side walls -------------------------------------------
  const path = cowlPath();
  const sections = path.map((f) =>
    COWL_PROFILE.map(([r, y]) => v3(f.x + f.outX * r, y, f.z + f.outZ * r))
  );
  add(loft(sections), materials.hull);

  // The padded roll along its near edge, and a line of light under the shelf.
  const lipLine = (r: number, y: number): V3[] =>
    path.map((f): V3 => [f.x + f.outX * r, y, f.z + f.outZ * r]);
  add(bar(lipLine(0.09, 1.4), 0.085, 120, 8), materials.seat);
  add(bar(lipLine(0.27, 1.565), 0.01, 120, 6), materials.strip);
  add(bar(lipLine(CABIN.cowl.farEdge - 0.03, 1.45), 0.05, 120, 8), materials.trim);

  // Vent slots and controls on the shelf, between the instruments.
  const shelfItem = (angleDeg: number, out: number, build: (g: Group) => void) => {
    const angle = (angleDeg * Math.PI) / 180;
    const spot = cowlSpot(angle, out);
    const item = new Group();
    item.position.set(spot.x, spot.y, spot.z);
    item.rotation.y = -angle;
    build(item);
    group.add(item);
  };
  for (const deg of [-21, 21]) {
    shelfItem(deg, 0.95, (g) => {
      for (let i = -2; i <= 2; i++) {
        const slot = add(new RoundedBoxGeometry(0.34, 0.03, 0.045, 2, 0.012), materials.rubber, g);
        slot.position.set(0, 0.0, i * 0.085);
        slot.rotation.x = 0.1;
      }
    });
  }
  for (const deg of [-19, 19]) {
    shelfItem(deg, 0.3, (g) => {
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 0.15;
        const knob = add(new CylinderGeometry(0.045, 0.052, 0.07, 14), materials.trim, g);
        knob.position.set(x, 0.0, 0);
        const pip = add(new CylinderGeometry(0.012, 0.012, 0.012, 8), materials.strip, g);
        pip.position.set(x, 0.04, -0.022);
      }
    });
  }
  for (const deg of [-55, 55]) {
    shelfItem(deg, 0.25, (g) => {
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * 0.11;
        const base = add(new CylinderGeometry(0.03, 0.03, 0.02, 10), materials.rubber, g);
        base.position.set(x, -0.02, 0);
        const lever = add(new CylinderGeometry(0.011, 0.014, 0.085, 8), materials.trim, g);
        lever.position.set(x, 0.02, 0);
        lever.rotation.x = i % 2 ? 0.45 : -0.45;
      }
      const lamp = add(new SphereGeometry(0.024, 10, 8), materials.lamp, g);
      lamp.position.set(0.34, -0.015, 0);
    });
  }

  // ---- canopy frame and nose: the part that differs per hull style ------------
  const whip = new Group();
  for (let i = 0; i < 4; i++) {
    const coil = add(new TorusGeometry(0.05, 0.016, 6, 14), materials.rubber, whip);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.03 + i * 0.035;
  }
  addBar(
    [
      [0, 0.16, 0],
      [0.02, 1.1, -0.1],
      [0.05, 2.1, -0.34],
    ],
    0.014,
    materials.trim,
    whip
  );
  const bead = add(new SphereGeometry(0.035, 10, 8), materials.strip, whip);
  bead.position.set(0.05, 2.12, -0.35);
  group.add(whip);
  let outer = buildShell(materials, HULL_STYLES[style], whip);
  group.add(outer.group);

  // ---- floor -----------------------------------------------------------------
  const well = add(new CylinderGeometry(1.25, 1.25, 0.04, 40), materials.rubber);
  well.position.y = -0.57;
  const deck = add(new CylinderGeometry(3.2, 3.2, 0.04, 48), materials.hullShade);
  deck.position.set(0, -0.6, 0.6);

  // ---- seat ------------------------------------------------------------------
  const seatSwivel = new Group();
  const pilotMount = new Group();
  pilotMount.position.y = CABIN.pilotY;
  seatSwivel.add(pilotMount);
  const top = CABIN.seatTop;
  const post = add(new CylinderGeometry(0.15, 0.19, 0.56, 18), materials.trim, seatSwivel);
  post.position.y = -0.27;
  const foot = add(new CylinderGeometry(0.46, 0.5, 0.07, 28), materials.trim, seatSwivel);
  foot.position.y = -0.52;
  const pan = add(slab(1.02, 0.9, 0.18, 0.16, 0.05), materials.seat, seatSwivel);
  pan.rotation.x = -Math.PI / 2;
  pan.position.set(0, top - 0.09, 0.02);
  const back = new Group();
  back.position.set(0, top - 0.06, 0.44);
  back.rotation.x = 0.13;
  seatSwivel.add(back);
  const cushion = add(slab(0.98, 0.98, 0.16, 0.2, 0.05), materials.seat, back);
  cushion.position.set(0, 0.5, -0.04);
  // The hard shell behind it is what the viewer sees.
  const shell = add(slab(1.08, 1.06, 0.07, 0.24, 0.025), materials.hull, back);
  shell.position.set(0, 0.5, 0.07);
  const inset = add(slab(0.7, 0.5, 0.03, 0.08, 0.012), materials.hullShade, back);
  inset.position.set(0, 0.46, 0.11);
  for (let i = -1; i <= 1; i++) {
    const rib = add(new RoundedBoxGeometry(0.5, 0.035, 0.02, 2, 0.009), materials.rubber, back);
    rib.position.set(0, 0.46 + i * 0.12, 0.128);
  }
  addBar(
    [
      [-0.36, 0.93, 0.1],
      [-0.3, 1.04, 0.16],
      [0.3, 1.04, 0.16],
      [0.36, 0.93, 0.1],
    ],
    0.03,
    materials.trim,
    back
  );
  both((side) => {
    const bolster = add(slab(0.16, 0.86, 0.34, 0.07, 0.04), materials.seat, back);
    bolster.position.set(side * 0.5, 0.46, -0.14);
    bolster.rotation.y = side * -0.25;
    const rest = add(slab(0.15, 0.09, 0.66, 0.04, 0.025), materials.seat, seatSwivel);
    rest.position.set(side * 0.63, top + 0.34, -0.04);
    const strut = add(new CylinderGeometry(0.035, 0.035, 0.36, 8), materials.trim, seatSwivel);
    strut.position.set(side * 0.63, top + 0.14, 0.1);
    const bolt = add(new CylinderGeometry(0.028, 0.028, 0.02, 10), materials.trim, back);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(side * 0.44, 0.88, 0.107);
  });
  // A bar for his feet.
  const stepPlate = add(slab(0.72, 0.3, 0.05, 0.05, 0.015), materials.rubber, seatSwivel);
  stepPlate.rotation.x = -Math.PI / 2;
  stepPlate.position.set(0, CABIN.pilotY + 0.205, -0.5);
  addBar(
    [
      [0, -0.3, -0.12],
      [0, -0.2, -0.36],
      [0, CABIN.pilotY + 0.18, -0.5],
    ],
    0.035,
    materials.trim,
    seatSwivel
  );

  // The high back with wings, for a pilot who is only seen on the cabin screen.
  const tallSeat = new Group();
  const high = add(slab(1.3, 1.5, 0.09, 0.3, 0.03), materials.hull, tallSeat);
  high.position.set(0, 1.55, 0.09);
  const highPad = add(slab(1.14, 1.36, 0.14, 0.26, 0.05), materials.seat, tallSeat);
  highPad.position.set(0, 1.55, -0.02);
  const highInset = add(slab(0.8, 0.8, 0.03, 0.1, 0.012), materials.hullShade, tallSeat);
  highInset.position.set(0, 1.6, 0.135);
  both((side) => {
    const wing = add(slab(0.2, 1.2, 0.42, 0.08, 0.04), materials.seat, tallSeat);
    wing.position.set(side * 0.66, 1.6, -0.18);
    wing.rotation.y = side * -0.35;
  });
  tallSeat.visible = false;
  back.add(tallSeat);
  group.add(seatSwivel);

  return {
    group,
    seatSwivel,
    pilotMount,
    tallSeat,
    whip,
    setStyle(next: HullStyleId) {
      group.remove(outer.group);
      outer.dispose();
      outer = buildShell(materials, HULL_STYLES[next], whip);
      group.add(outer.group);
    },
    dispose() {
      outer.dispose();
      for (const geometry of disposables) geometry.dispose();
    },
  };
}
