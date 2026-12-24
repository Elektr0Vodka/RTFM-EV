import {
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  NearestFilter,
  Path,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  RGBAFormat,
  RingGeometry,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { EvFrame } from './evAnimator';
import { EV_BODY, evTapSpot, type Vec3 } from './evDims';
import {
  EV_FACE_COLS,
  EV_FACE_ROWS,
  EV_FACE_STYLE,
  evFaceKey,
  layoutEvFace,
  type EvFaceState,
  type EvFaceStyle,
} from './evFace';
import { drawEvFace, evFaceCanvasSize } from './evFaceCanvas';
import {
  resolveEvColours,
  type EvHairStyle,
  type EvHandItem,
  type EvMoustacheStyle,
  type EvOptions,
} from './evOptions';
import { EV_FIXED, shade, type EvColour } from './evPalette';
import { buildEvExtras, evLetteringMap, evMugBand, type EvExtras } from './evParts';
import { solveSideArm, type EvPose } from './evPose';

/**
 * The family's rig built from code: every part is a three.js primitive or a
 * small generated mesh, every texture is drawn on a canvas here. No files are
 * loaded. All characters share this one rig; the options switch parts on.
 */

type ToonKey =
  | 'case'
  | 'bezel'
  | 'vent'
  | 'neck'
  | 'antenna'
  | 'antennaBase'
  | 'antennaRod'
  | 'hair'
  | 'stache'
  | 'stacheDark'
  | 'vest'
  | 'hem'
  | 'shirt'
  | 'sleeveUpper'
  | 'sleeveLower'
  | 'tie'
  | 'trousers'
  | 'shoes'
  | 'mitten'
  | 'mug'
  | 'coffee';

interface ArmRig {
  side: 1 | -1;
  upper: Mesh;
  lower: Mesh;
  hand: Group;
}

interface LegRig {
  hip: Group;
  knee: Group;
  foot: Group;
}

export interface EvRig {
  root: Group;
  body: Group;
  hips: Group;
  torso: Group;
  vest: Mesh;
  head: Group;
  antenna: Group;
  antennaRod: Group;
  hair: Record<EvHairStyle, Group | null>;
  stachePivot: Group;
  stache: Record<EvMoustacheStyle, Group | null>;
  bow: Group;
  armF: ArmRig;
  armM: ArmRig;
  legA: LegRig;
  legB: LegRig;
  mug: Group;
  screen: Mesh<BufferGeometry, MeshBasicMaterial>;
  led: Mesh<BufferGeometry, MeshBasicMaterial>;
  rings: Mesh<BufferGeometry, MeshBasicMaterial>[];
  shadow: Mesh<BufferGeometry, MeshBasicMaterial>;
  toon: Record<ToonKey, MeshToonMaterial>;
  faceCanvas: HTMLCanvasElement;
  faceTexture: CanvasTexture;
  faceKey: string;
  faceStyle: EvFaceStyle;
  screenColour: EvColour;
  extras: EvExtras;
  hem: Mesh;
  vee: Mesh;
  knitMap: CanvasTexture;
  mugHandle: MeshToonMaterial;
  hasMug: boolean;
  handItem: EvHandItem;
  badge: Mesh<BufferGeometry, MeshBasicMaterial>;
  /** The lettering pictures in use, by place, so a changed text frees the old one. */
  lettering: Record<
    'chest' | 'mug' | 'badge' | 'plate',
    { text: string; map: CanvasTexture } | null
  >;
  plate: Mesh<BufferGeometry, MeshBasicMaterial>;
  dispose(): void;
}

const DOWN = new Vector3(0, -1, 0);
const tmpA = new Vector3();
const tmpQ = new Quaternion();

function gradientMap(): DataTexture {
  // Four flat steps of light: the toon look.
  const steps = [120, 176, 228, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  const texture = new DataTexture(data, steps.length, 1, RGBAFormat);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function roundedRect(target: Shape | Path, w: number, h: number, r: number): void {
  const x = -w / 2;
  const y = -h / 2;
  target.moveTo(x + r, y);
  target.lineTo(x + w - r, y);
  target.quadraticCurveTo(x + w, y, x + w, y + r);
  target.lineTo(x + w, y + h - r);
  target.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  target.lineTo(x + r, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - r);
  target.lineTo(x, y + r);
  target.quadraticCurveTo(x, y, x + r, y);
}

/** A tube along a smooth path whose radius follows `radii` from start to end. */
function taperedTube(path: Vec3[], radii: number[], tubular = 12, radial = 10): BufferGeometry {
  const curve = new CatmullRomCurve3(path.map((p) => new Vector3(p[0], p[1], p[2])));
  const frames = curve.computeFrenetFrames(tubular, false);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const radiusAt = (u: number) => {
    const f = u * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(f));
    return radii[i] + (radii[i + 1] - radii[i]) * (f - i);
  };
  const point = new Vector3();
  for (let i = 0; i <= tubular; i++) {
    const u = i / tubular;
    curve.getPointAt(u, point);
    const r = radiusAt(u);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const nx = Math.cos(a) * frames.normals[i].x + Math.sin(a) * frames.binormals[i].x;
      const ny = Math.cos(a) * frames.normals[i].y + Math.sin(a) * frames.binormals[i].y;
      const nz = Math.cos(a) * frames.normals[i].z + Math.sin(a) * frames.binormals[i].z;
      positions.push(point.x + nx * r, point.y + ny * r, point.z + nz * r);
      normals.push(nx, ny, nz);
    }
  }
  const ring = radial + 1;
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * ring + j;
      const b = a + ring;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // Round both ends with a small fan to a point just past the last ring.
  const cap = (at: number, firstRing: number, flip: boolean) => {
    const u = at;
    curve.getPointAt(u, point);
    const tangent = curve.getTangentAt(u).multiplyScalar((flip ? -1 : 1) * radiusAt(u) * 0.7);
    const centre = positions.length / 3;
    positions.push(point.x + tangent.x, point.y + tangent.y, point.z + tangent.z);
    tangent.normalize();
    normals.push(tangent.x, tangent.y, tangent.z);
    for (let j = 0; j < radial; j++) {
      const a = firstRing + j;
      if (flip) indices.push(centre, a, a + 1);
      else indices.push(centre, a + 1, a);
    }
  };
  cap(0, 0, true);
  cap(1, tubular * ring, false);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** A limb segment hanging down from its origin: joint ball at each end. */
function limb(radius: number, length: number, material: Material): Mesh {
  const geometry = new CapsuleGeometry(radius, length, 6, 14);
  geometry.translate(0, -length / 2, 0);
  return new Mesh(geometry, material);
}

function at<T extends Object3D>(object: T, x: number, y: number, z: number): T {
  object.position.set(x, y, z);
  return object;
}

export function buildEvRig(): EvRig {
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const gradient = keep(gradientMap());
  const toonKeys: ToonKey[] = [
    'case',
    'bezel',
    'vent',
    'neck',
    'antenna',
    'antennaBase',
    'antennaRod',
    'hair',
    'stache',
    'stacheDark',
    'vest',
    'hem',
    'shirt',
    'sleeveUpper',
    'sleeveLower',
    'tie',
    'trousers',
    'shoes',
    'mitten',
    'mug',
    'coffee',
  ];
  const toon = Object.fromEntries(
    toonKeys.map((key) => [key, keep(new MeshToonMaterial({ gradientMap: gradient }))])
  ) as Record<ToonKey, MeshToonMaterial>;
  // A knitted vest: fine vertical ribs, drawn here and multiplied into its colour.
  const knit = document.createElement('canvas');
  knit.width = 8;
  knit.height = 2;
  const knitCtx = knit.getContext('2d');
  if (knitCtx) {
    [1, 0.97, 0.9, 0.84, 0.84, 0.9, 0.97, 1].forEach((v, x) => {
      const part = Math.round(v * 255);
      knitCtx.fillStyle = `rgb(${part} ${part} ${part})`;
      knitCtx.fillRect(x, 0, 1, 2);
    });
  }
  const knitMap = keep(new CanvasTexture(knit));
  knitMap.colorSpace = SRGBColorSpace;
  knitMap.wrapS = RepeatWrapping;
  knitMap.repeat.set(13, 1);
  toon.vest.map = knitMap;
  toon.vent.color.set(EV_FIXED.ventSlot);
  toon.antenna.color.set(EV_FIXED.antenna);
  toon.antennaBase.color.set(EV_FIXED.antennaBase);
  toon.antennaRod.color.set(EV_FIXED.antennaRod);
  toon.shirt.color.set(EV_FIXED.shirt);
  toon.shoes.color.set(EV_FIXED.shoes);
  toon.mitten.color.set(EV_FIXED.mitten);
  toon.mug.color.set(EV_FIXED.mug);
  toon.coffee.color.set(EV_FIXED.coffee);

  const mesh = (geometry: BufferGeometry, material: Material) => new Mesh(keep(geometry), material);

  const root = new Group();
  const body = new Group();
  root.add(body);

  // ---- legs (they stay on the floor while the body bobs) -----------------
  const leg = (side: 1 | -1): LegRig => {
    const hip = at(new Group(), side * EV_BODY.legX, EV_BODY.hipY - EV_BODY.hipDrop, 0);
    hip.add(keepMesh(limb(0.125, EV_BODY.thigh, toon.trousers)));
    const knee = at(new Group(), 0, -EV_BODY.thigh, 0);
    knee.add(keepMesh(limb(0.115, EV_BODY.shin - 0.03, toon.trousers)));
    const foot = at(new Group(), 0, -EV_BODY.shin, 0);
    foot.add(
      at(mesh(new RoundedBoxGeometry(0.26, 0.15, 0.42, 4, 0.07), toon.shoes), 0, -0.005, 0.07)
    );
    knee.add(foot);
    hip.add(knee);
    body.add(hip);
    return { hip, knee, foot };
  };
  function keepMesh(m: Mesh): Mesh {
    keep(m.geometry);
    return m;
  }
  const legA = leg(1);
  const legB = leg(-1);

  // ---- hips and torso ----------------------------------------------------
  const hips = at(new Group(), 0, EV_BODY.hipY, 0);
  body.add(hips);
  hips.add(at(mesh(new RoundedBoxGeometry(0.68, 0.24, 0.44, 4, 0.1), toon.trousers), 0, -0.03, 0));
  const torso = new Group();
  hips.add(torso);
  const vest = at(mesh(new RoundedBoxGeometry(0.74, 0.62, 0.47, 5, 0.13), toon.vest), 0, 0.37, 0);
  torso.add(vest);
  const hem = at(mesh(new RoundedBoxGeometry(0.755, 0.1, 0.485, 3, 0.045), toon.hem), 0, 0.11, 0);
  torso.add(hem);
  // The V of shirt: a thin wedge let into the chest, its top doubling as collar.
  const vShape = new Shape();
  vShape.moveTo(-0.15, 0.3);
  vShape.lineTo(0.15, 0.3);
  vShape.lineTo(0, 0);
  vShape.closePath();
  const vee = at(
    mesh(new ExtrudeGeometry(vShape, { depth: 0.04, bevelEnabled: false }), toon.shirt),
    0,
    0.4,
    0.203
  );
  torso.add(vee);
  for (const side of [1, -1]) {
    torso.add(
      at(mesh(new SphereGeometry(0.118, 16, 12), toon.sleeveUpper), side * 0.395, 0.535, 0)
    );
  }
  torso.add(at(mesh(new CylinderGeometry(0.13, 0.15, 0.22, 18), toon.neck), 0, 0.72, 0));

  const bow = at(new Group(), 0, 0.7, 0.225);
  for (const side of [1, -1]) {
    const wing = mesh(new ConeGeometry(0.085, 0.16, 4), toon.tie);
    wing.rotation.z = (side * Math.PI) / 2;
    wing.scale.set(1, 1, 0.5);
    bow.add(at(wing, side * 0.085, 0, 0));
  }
  bow.add(at(mesh(new SphereGeometry(0.042, 12, 10), toon.tie), 0, 0, 0.02));
  torso.add(bow);

  // ---- arms (solved toward a hand target every frame) --------------------
  const mug = new Group();
  const arm = (side: 1 | -1): ArmRig => {
    const upper = keepMesh(limb(0.088, EV_BODY.upperArm, toon.sleeveUpper));
    const lower = keepMesh(limb(0.08, EV_BODY.lowerArm, toon.sleeveLower));
    const hand = new Group();
    const palm = mesh(new SphereGeometry(0.108, 16, 12), toon.mitten);
    palm.scale.set(0.95, 1.08, 0.9);
    hand.add(palm);
    hand.add(at(mesh(new SphereGeometry(0.047, 10, 8), toon.mitten), -side * 0.075, 0.035, 0.055));
    torso.add(upper, lower, hand);
    return { side, upper, lower, hand };
  };
  const armF = arm(1);
  const armM = arm(-1);
  const cup = mesh(new CylinderGeometry(0.088, 0.078, 0.16, 20), toon.mug);
  mug.add(cup);
  mug.add(at(mesh(new CylinderGeometry(0.072, 0.072, 0.012, 20), toon.coffee), 0, 0.076, 0));
  // The handle has its own material: the lettered mug wraps a picture round the cup only.
  const mugHandle = keep(new MeshToonMaterial({ gradientMap: gradient }));
  const handle = mesh(new TorusGeometry(0.048, 0.016, 8, 16, Math.PI), mugHandle);
  handle.rotation.z = Math.PI / 2;
  mug.add(at(handle, -0.085, 0, 0));
  mug.position.set(0.03, 0.04, 0.1);
  armM.hand.add(mug);

  // ---- head: the terminal ------------------------------------------------
  const head = at(new Group(), 0, EV_BODY.neckTopY, 0);
  head.rotation.order = 'YXZ';
  torso.add(head);
  const front = EV_BODY.caseD / 2;
  head.add(
    at(
      mesh(new RoundedBoxGeometry(EV_BODY.caseW, EV_BODY.caseH, EV_BODY.caseD, 6, 0.09), toon.case),
      0,
      EV_BODY.caseCentreY,
      0
    )
  );
  const bezelShape = new Shape();
  roundedRect(bezelShape, EV_BODY.screenW + 0.17, EV_BODY.screenH + 0.17, 0.085);
  const hole = new Path();
  roundedRect(hole, EV_BODY.screenW, EV_BODY.screenH, 0.05);
  bezelShape.holes.push(hole);
  head.add(
    at(
      mesh(
        new ExtrudeGeometry(bezelShape, {
          depth: 0.05,
          bevelEnabled: true,
          bevelThickness: 0.014,
          bevelSize: 0.014,
          bevelSegments: 2,
          curveSegments: 6,
        }),
        toon.bezel
      ),
      0,
      EV_BODY.screenCentreY,
      front - 0.012
    )
  );

  const faceCanvas = document.createElement('canvas');
  const faceSize = evFaceCanvasSize({ cols: EV_FACE_COLS, rows: EV_FACE_ROWS });
  faceCanvas.width = faceSize.width;
  faceCanvas.height = faceSize.height;
  const faceTexture = keep(new CanvasTexture(faceCanvas));
  faceTexture.colorSpace = SRGBColorSpace;
  faceTexture.minFilter = LinearMipmapLinearFilter;
  faceTexture.magFilter = LinearFilter;
  faceTexture.anisotropy = 4;
  const screenShape = new Shape();
  roundedRect(screenShape, EV_BODY.screenW + 0.02, EV_BODY.screenH + 0.02, 0.055);
  const screenGeometry = new ShapeGeometry(screenShape, 6);
  {
    // ShapeGeometry leaves the outline coordinates in `uv`; stretch them to 0..1.
    const pos = screenGeometry.getAttribute('position');
    const uv = screenGeometry.getAttribute('uv');
    const w = EV_BODY.screenW + 0.02;
    const h = EV_BODY.screenH + 0.02;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
  }
  const screen = new Mesh(
    keep(screenGeometry),
    keep(new MeshBasicMaterial({ map: faceTexture, toneMapped: false }))
  );
  head.add(at(screen, 0, EV_BODY.screenCentreY, front + 0.012));

  // Two short vent slots in the strip above the bezel.
  for (const x of [-0.13, 0.13]) {
    head.add(
      at(
        mesh(new RoundedBoxGeometry(0.2, 0.03, 0.03, 2, 0.012), toon.vent),
        x,
        EV_BODY.caseH - 0.062,
        front - 0.006
      )
    );
  }
  // The back and sides of a terminal are not bare: cooling slots and a service panel.
  for (let i = 0; i < 5; i++) {
    head.add(
      at(
        mesh(new RoundedBoxGeometry(0.62, 0.03, 0.03, 2, 0.012), toon.vent),
        0.2,
        0.58 + i * 0.075,
        -front + 0.006
      )
    );
  }
  head.add(
    at(mesh(new RoundedBoxGeometry(0.34, 0.2, 0.03, 2, 0.012), toon.bezel), -0.38, 0.24, -front)
  );
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      head.add(
        at(
          mesh(new RoundedBoxGeometry(0.03, 0.03, 0.34, 2, 0.012), toon.vent),
          side * (EV_BODY.caseW / 2 - 0.006),
          0.74 + i * 0.075,
          -0.14
        )
      );
    }
  }
  // A cable stub and a type plate, as on the back of any terminal.
  const socket = mesh(new CylinderGeometry(0.055, 0.065, 0.07, 12), toon.antennaBase);
  socket.rotation.x = Math.PI / 2;
  head.add(at(socket, 0.32, 0.22, -front - 0.03));
  head.add(
    mesh(
      taperedTube(
        [
          [0.32, 0.22, -front - 0.05],
          [0.32, 0.17, -front - 0.17],
          [0.35, 0.03, -front - 0.2],
          [0.38, -0.1, -front - 0.15],
        ],
        [0.036, 0.034, 0.031, 0.028],
        12,
        8
      ),
      toon.antenna
    )
  );
  const plate = new Mesh(keep(new PlaneGeometry(1, 1)), keep(new MeshBasicMaterial()));
  plate.rotation.y = Math.PI;
  head.add(at(plate, -0.38, 0.24, -front - 0.017));

  const led = new Mesh(
    keep(new CylinderGeometry(0.03, 0.03, 0.02, 14)),
    keep(new MeshBasicMaterial({ color: EV_FIXED.led, toneMapped: false }))
  );
  led.rotation.x = Math.PI / 2;
  head.add(at(led, 0.55, 0.085, front));
  const badge = new Mesh(keep(new PlaneGeometry(1, 1)), keep(new MeshBasicMaterial()));
  // Its left edge stays put whatever the length of the text.
  badge.geometry.translate(0.5, 0, 0);
  head.add(at(badge, -0.655, 0.1, front + 0.004));

  // Antenna: a rubber stub on a hex base, with a rod that pulls out of it.
  const antenna = at(new Group(), 0.5, EV_BODY.caseCentreY + EV_BODY.caseH / 2, -0.06);
  antenna.add(at(mesh(new CylinderGeometry(0.062, 0.07, 0.05, 6), toon.antennaBase), 0, 0.022, 0));
  const stub = mesh(new CapsuleGeometry(0.043, 0.25, 6, 12), toon.antenna);
  antenna.add(at(stub, 0, 0.19, 0));
  const antennaRod = new Group();
  antennaRod.add(
    at(mesh(new CylinderGeometry(0.017, 0.017, 0.36, 8), toon.antennaRod), 0, -0.18, 0)
  );
  antennaRod.add(mesh(new SphereGeometry(0.034, 10, 8), toon.antenna));
  antenna.add(antennaRod);
  head.add(antenna);

  // Hair: three combed strands that lean to one side.
  const top = EV_BODY.caseCentreY + EV_BODY.caseH / 2 - 0.02;
  const tuft = at(new Group(), -0.2, top, 0.02);
  // Parallel arcs from three roots side by side, all combed toward -x.
  [-0.11, 0, 0.11].forEach((rootX, i) => {
    const rise = 0.15 + i * 0.045;
    const geometry = taperedTube(
      [
        [0, -0.03, 0],
        [0.015, rise * 0.7, 0],
        [-0.09, rise + 0.04, 0],
        [-0.25, rise + 0.02, 0],
      ],
      [0.052, 0.048, 0.036, 0.012]
    );
    tuft.add(at(mesh(geometry, toon.hair), rootX, 0, (i - 1) * -0.035));
  });
  const brush = at(new Group(), 0, top, 0);
  brush.add(at(mesh(new RoundedBoxGeometry(0.8, 0.16, 0.5, 4, 0.07), toon.hair), -0.12, 0.05, 0));
  head.add(tuft, brush);

  // Moustache: a brush parted in the middle, hanging from the lower edge of
  // the bezel. Each side is fullest at the parting and combed outward and a
  // little down, tapering to its tip, so from the front it is a wide chevron
  // and from the side a rounded brush. Darker bristle lines follow the comb.
  // The other styles are this shape longer, shorter or with the tips lifted.
  const stachePivot = at(
    new Group(),
    0,
    EV_BODY.screenCentreY - (EV_BODY.screenH + 0.17) / 2 + 0.02,
    front + 0.05
  );
  const brushOf = (reach: number, body: number, tipLift: number): Group => {
    const group = new Group();
    for (const side of [1, -1]) {
      const path: Vec3[] = [
        [side * 0.09, -0.05, 0.05],
        [side * (0.09 + reach * 0.4), -0.08, 0.055],
        [side * (0.09 + reach * 0.78), -0.135 + tipLift * 0.3, 0.035],
        [side * (0.09 + reach), -0.195 + tipLift, 0.005],
      ];
      const half = mesh(
        taperedTube(path, [0.095 * body, 0.09 * body, 0.062 * body, 0.018], 14, 12),
        toon.stache
      );
      group.add(half);
      // Bristle lines lying on the front of the brush, along the comb.
      for (const [rise, start] of [
        [0.045, 0.3],
        [-0.005, 0.12],
        [-0.05, 0.25],
      ] as const) {
        const line = path.map(([x, y, z], i): Vec3 => {
          const fade = 1 - i / 3;
          const along = i === 0 ? x + side * reach * start * 0.4 : x;
          return [
            along,
            y + rise * body * (0.35 + 0.65 * fade),
            z + 0.078 * body * (0.3 + 0.7 * fade),
          ];
        });
        group.add(mesh(taperedTube(line, [0.012, 0.016, 0.013, 0.005], 10, 5), toon.stacheDark));
      }
    }
    return group;
  };
  const walrus = brushOf(0.37, 1, 0);
  const handlebar = brushOf(0.42, 0.8, 0.22);
  const trimmed = brushOf(0.24, 0.66, 0.04);
  stachePivot.add(walrus, handlebar, trimmed);
  head.add(stachePivot);

  // ---- effects -----------------------------------------------------------
  const ringGeometry = keep(new RingGeometry(0.86, 1, 40));
  const rings = [0, 1, 2, 3].map(() => {
    const ring = new Mesh(
      ringGeometry,
      keep(
        new MeshBasicMaterial({
          color: EV_FIXED.tapRing,
          transparent: true,
          depthTest: false,
          toneMapped: false,
        })
      )
    );
    ring.renderOrder = 10;
    ring.visible = false;
    root.add(ring);
    return ring;
  });
  const shadow = new Mesh(
    keep(new CircleGeometry(0.62, 28)),
    keep(
      new MeshBasicMaterial({
        color: EV_FIXED.shadow,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      })
    )
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  shadow.renderOrder = -1;
  root.add(shadow);

  const extras = buildEvExtras(
    {
      keep,
      mesh,
      toon: (colour) => keep(new MeshToonMaterial({ gradientMap: gradient, color: colour })),
      tube: taperedTube,
      hair: toon.hair,
      stache: toon.stache,
      neckwear: toon.tie,
    },
    head,
    torso,
    [legA.foot, legB.foot],
    mug
  );

  return {
    root,
    body,
    hips,
    torso,
    vest,
    head,
    antenna,
    antennaRod,
    hair: {
      tuft,
      sprig: extras.hair.sprig,
      brush,
      mohawk: extras.hair.mohawk,
      curls: extras.hair.curls,
      none: null,
    },
    stachePivot,
    stache: { walrus, handlebar, trimmed, beard: extras.beard, none: null },
    bow,
    armF,
    armM,
    legA,
    legB,
    mug,
    screen,
    led,
    rings,
    shadow,
    toon,
    faceCanvas,
    faceTexture,
    faceKey: '',
    faceStyle: EV_FACE_STYLE,
    screenColour: -1,
    extras,
    hem,
    vee,
    knitMap,
    mugHandle,
    hasMug: true,
    handItem: 'none',
    badge,
    plate,
    lettering: { chest: null, mug: null, badge: null, plate: null },
    dispose() {
      for (const item of disposables) item.dispose();
      for (const held of Object.values(this.lettering)) held?.map.dispose();
    },
  };
}

/** Swap one piece of lettering: the old picture is freed, the new one drawn. */
function setLettering(
  rig: EvRig,
  slot: 'chest' | 'mug' | 'badge' | 'plate',
  text: string,
  make: () => CanvasTexture
): CanvasTexture | null {
  const held = rig.lettering[slot];
  if (held && held.text === text) return held.map;
  held?.map.dispose();
  if (!text) {
    rig.lettering[slot] = null;
    return null;
  }
  const map = make();
  rig.lettering[slot] = { text, map };
  return map;
}

/** Colours, parts and props: everything `EvOptions` can change. */
export function applyEvOptions(rig: EvRig, options: EvOptions): void {
  const colours = resolveEvColours(options);
  const { extras, toon } = rig;
  toon.case.color.set(colours.caseColour);
  toon.bezel.color.set(shade(colours.caseColour, EV_FIXED.bezelShade));
  toon.neck.color.set(shade(colours.caseColour, 0.74));
  toon.hair.color.set(colours.hair);
  toon.stache.color.set(colours.moustache);
  toon.stacheDark.color.set(shade(colours.moustache, 0.8));
  toon.trousers.color.set(colours.trousers);

  // The top: a knitted vest, sweater or cardigan, a hoodie, or a T-shirt.
  const { top } = options;
  const hoodie = top === 'hoodie';
  const knitted = top === 'vest' || top === 'sweater' || top === 'cardigan';
  toon.vest.color.set(colours.top);
  const knit = knitted ? rig.knitMap : null;
  if (toon.vest.map !== knit) {
    toon.vest.map = knit;
    toon.vest.needsUpdate = true;
  }
  toon.hem.color.set(shade(colours.top, knitted ? 0.78 : 1.3));
  rig.hem.visible = top !== 'tshirt';
  // A V of shirt shows where the top is open at the neck.
  rig.vee.visible = top === 'vest' || top === 'cardigan';
  // Sleeves: shirt sleeves under a vest, the top's own otherwise, short on a T-shirt.
  const sleeve = hoodie ? shade(colours.top, 1.3) : colours.top;
  toon.sleeveUpper.color.set(top === 'vest' ? EV_FIXED.shirt : sleeve);
  toon.sleeveLower.color.set(
    top === 'vest' ? EV_FIXED.shirt : top === 'tshirt' ? EV_FIXED.mitten : sleeve
  );
  extras.hoodie.visible = hoodie;
  extras.hood.color.set(shade(colours.top, 1.3));
  extras.pocket.color.set(shade(colours.top, 1.45));

  toon.tie.color.set(colours.neckwear);
  rig.bow.visible = options.neckwear === 'bowtie';
  extras.tie.visible = options.neckwear === 'tie';
  extras.scarf.visible = options.neckwear === 'scarf';

  const chest = setLettering(rig, 'chest', options.chestText, () =>
    evLetteringMap(options.chestText, EV_FIXED.chestMark, null)
  );
  extras.chest.visible = chest !== null && options.neckwear !== 'tie';
  if (chest) {
    const image = chest.image as HTMLCanvasElement;
    const aspect = image.width / image.height;
    const height = Math.min(0.16, 0.54 / aspect);
    extras.chest.material.map = chest;
    extras.chest.material.needsUpdate = true;
    extras.chest.scale.set(height * aspect, height, 1);
    extras.chest.position.y = hoodie ? 0.4 : 0.42;
  }

  // Head: hair, what is on it, glasses, moustache or beard, antennas, the badge.
  const { headwear } = options;
  const covered =
    headwear === 'cap' ||
    headwear === 'cap-forward' ||
    headwear === 'beanie' ||
    headwear === 'top-hat';
  for (const [style, group] of Object.entries(rig.hair)) {
    if (group) group.visible = style === options.hair && !covered;
  }
  for (const [style, group] of Object.entries(rig.stache)) {
    // A beard is the short moustache with a mass under the chin.
    if (group) {
      group.visible =
        style === options.moustache || (style === 'trimmed' && options.moustache === 'beard');
    }
  }
  extras.headCloth.color.set(colours.headwear);
  for (const [style, group] of Object.entries(extras.headwear)) {
    group.visible = style === headwear || (style === 'cap' && headwear === 'cap-forward');
  }
  extras.headwear.cap.rotation.y = headwear === 'cap-forward' ? Math.PI : 0;
  for (const [style, group] of Object.entries(extras.glasses)) {
    group.visible = style === options.glasses;
  }
  rig.antenna.visible = options.antenna === 'stub' || options.antenna === 'twin';
  extras.twin.visible = options.antenna === 'twin';
  extras.whip.visible = options.antenna === 'whip';
  const badge = setLettering(rig, 'badge', options.badge, () =>
    evLetteringMap(options.badge, EV_FIXED.badgeText, EV_FIXED.badgePlate, 2)
  );
  rig.badge.visible = badge !== null;
  if (badge) {
    const image = badge.image as HTMLCanvasElement;
    rig.badge.material.map = badge;
    rig.badge.material.needsUpdate = true;
    rig.badge.scale.set((0.085 * image.width) / image.height, 0.085, 1);
  }
  const plateText = options.badge ? `TYPE ${options.badge}` : '';
  const plate = setLettering(rig, 'plate', plateText, () =>
    evLetteringMap(plateText, EV_FIXED.badgePlate, EV_FIXED.badgeText, 2)
  );
  rig.plate.visible = plate !== null;
  if (plate) {
    const image = plate.image as HTMLCanvasElement;
    rig.plate.material.map = plate;
    rig.plate.material.needsUpdate = true;
    rig.plate.scale.set((0.07 * image.width) / image.height, 0.07, 1);
  }

  const sneakers = options.shoes !== 'plain';
  toon.shoes.color.set(sneakers ? EV_FIXED.sneakers : EV_FIXED.shoes);
  extras.sole.color.set(options.shoes === 'sneakers' ? EV_FIXED.soleWhite : EV_FIXED.soleDark);
  for (const legRig of [rig.legA, rig.legB]) {
    const extra = legRig.foot.getObjectByName('sneaker');
    if (extra) extra.visible = sneakers;
  }

  // Props.
  rig.hasMug = options.mug !== 'none';
  rig.handItem = options.handItem;
  const lettered = options.mug === 'lettered';
  const band = lettered
    ? setLettering(rig, 'mug', options.mugText || ' ', () => evMugBand(options.mugText || ' '))
    : null;
  toon.mug.color.set(lettered ? 0xffffff : EV_FIXED.mug);
  if (toon.mug.map !== band) {
    toon.mug.map = band;
    toon.mug.needsUpdate = true;
  }
  rig.mugHandle.color.set(lettered ? EV_FIXED.mugShell : EV_FIXED.mug);
  extras.steam.visible = lettered;

  if (rig.screenColour !== colours.screen) {
    rig.screenColour = colours.screen;
    rig.faceKey = '';
  }
}

/** The screen voice and eye shape of the character on this rig. */
export function applyEvFaceStyle(rig: EvRig, style: EvFaceStyle): void {
  rig.faceStyle = style;
  rig.faceKey = '';
}

/** Redraw the screen texture when the face changed. True when it was redrawn. */
export function applyEvFace(rig: EvRig, face: EvFaceState): boolean {
  const key = evFaceKey(face);
  if (key === rig.faceKey) return false;
  const ctx = rig.faceCanvas.getContext('2d');
  if (!ctx) return false;
  const grid = layoutEvFace(face, EV_FACE_COLS, EV_FACE_ROWS, true, rig.faceStyle);
  drawEvFace(ctx, grid, rig.screenColour);
  rig.faceTexture.needsUpdate = true;
  rig.faceKey = key;
  return true;
}

/** Solve one arm toward `target`; `out` (0..1) pushes the elbow to the side. */
function poseArm(arm: ArmRig, target: Vec3, scale: number, out: number): Vec3 {
  const shoulder: Vec3 = [arm.side * EV_BODY.shoulderX, EV_BODY.shoulderY, 0];
  const solved = solveSideArm(arm.side, target, out);
  const place = (segment: Mesh, from: Vec3, to: Vec3, scale: number) => {
    segment.position.set(from[0], from[1], from[2]);
    tmpA.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
    segment.quaternion.setFromUnitVectors(DOWN, tmpA);
    // A stretched arm also gets a little thicker, so it reads as a big reach
    // toward the viewer and not as a thin rod.
    const girth = 1 + Math.max(0, scale - 1) * 0.45;
    segment.scale.set(girth, scale, girth);
  };
  place(arm.upper, shoulder, solved.elbow, solved.upperScale);
  place(arm.lower, solved.elbow, solved.wrist, solved.lowerScale);
  arm.hand.position.set(solved.wrist[0], solved.wrist[1], solved.wrist[2]);
  arm.hand.scale.setScalar(scale);
  return solved.wrist;
}

const ledColour = new Color();
const tmpColour = new Color();

/** Put the rig in the pose of this frame. */
export function applyEvFrame(rig: EvRig, frame: EvFrame): void {
  const pose: EvPose = frame.pose;
  rig.root.rotation.y = frame.yaw;
  rig.body.position.y = pose.lift;
  rig.hips.position.y = EV_BODY.hipY + pose.rootY;
  rig.hips.rotation.set(pose.rootRx, 0, pose.rootRz);
  rig.hips.scale.set(1 + pose.squash * 0.5, 1 - pose.squash, 1 + pose.squash * 0.5);
  rig.torso.rotation.set(pose.torsoRx, pose.torsoRy, pose.torsoRz);
  rig.vest.scale.set(1 + 0.016 * pose.breath, 1 + 0.01 * pose.breath, 1 + 0.03 * pose.breath);
  rig.head.position.y = EV_BODY.neckTopY + 0.006 * pose.breath;
  rig.head.rotation.set(pose.headRx, pose.headRy, pose.headRz);
  rig.antenna.rotation.z = pose.antennaRz;
  rig.antennaRod.position.y = 0.3 + 0.34 * pose.antenna;
  for (const strand of rig.hair.tuft?.children ?? []) strand.rotation.z = pose.hairSway * 0.25;
  for (const strand of rig.hair.sprig?.children ?? []) strand.rotation.z = pose.hairSway * 0.25;
  rig.extras.steam.rotation.z = pose.hairSway * 0.3;
  rig.stachePivot.position.y =
    EV_BODY.screenCentreY - (EV_BODY.screenH + 0.17) / 2 + 0.02 + pose.stacheY;
  // Annoyed, the brush bristles: a little wider and fuller.
  rig.stachePivot.scale.set(
    1 + 0.12 * pose.bristle,
    1 + 0.16 * pose.bristle,
    1 + 0.1 * pose.bristle
  );
  rig.bow.rotation.z = pose.bowRz;

  const wristF = poseArm(
    rig.armF,
    [pose.handFx, pose.handFy, pose.handFz],
    pose.handFs,
    pose.elbowF
  );
  poseArm(rig.armM, [pose.handMx, pose.handMy, pose.handMz], 1, pose.elbowM);
  // The free hand follows its forearm; a hand that holds the mug stays level
  // and tips it to sip.
  rig.armF.hand.quaternion.copy(rig.armF.lower.quaternion);
  const mugShown = rig.hasMug ? 1 - pose.mugHide : 0;
  rig.mug.visible = mugShown > 0.02;
  rig.mug.scale.setScalar(Math.max(0.001, mugShown));
  if (mugShown > 0.5) rig.armM.hand.rotation.set(-pose.mugTilt, 0, 0);
  else rig.armM.hand.quaternion.copy(rig.armM.lower.quaternion);
  // The laptop rides on the free hand, level; it turns side-on while he types.
  const itemShown = 1 - pose.laptopHide;
  for (const [name, item] of Object.entries(rig.extras.items)) {
    const shown = name === rig.handItem ? itemShown : 0;
    item.visible = shown > 0.02;
    if (!item.visible) continue;
    item.scale.setScalar(Math.max(0.001, shown) * (name === 'laptop' ? 1 : pose.handFs));
    if (name === 'laptop') {
      item.position.set(wristF[0] - 0.04, wristF[1] + 0.105, wristF[2] + 0.02);
      item.rotation.y = -0.5 - 0.75 * pose.laptopTurn;
    } else if (name === 'manual') {
      // Held upright in front of the hand, cover to the viewer.
      item.position.set(wristF[0] - 0.06, wristF[1] + 0.13, wristF[2] + 0.11);
      item.rotation.set(-0.12, 0.2, 0.06);
    } else {
      item.position.set(wristF[0] - 0.01, wristF[1] + 0.13, wristF[2] + 0.07);
      item.rotation.set(0, -0.2, -0.08);
    }
  }

  const poseLeg = (legRig: LegRig, hip: number, knee: number, foot: number) => {
    legRig.hip.rotation.x = -hip;
    legRig.knee.rotation.x = knee;
    legRig.foot.rotation.x = (hip - knee) * 0.85 - foot;
  };
  poseLeg(rig.legA, pose.hipA, pose.kneeA, pose.footA);
  poseLeg(rig.legB, pose.hipB, pose.kneeB, pose.footB);

  rig.screen.material.color.setScalar(1 - 0.45 * pose.dim);
  ledColour.set(EV_FIXED.led).lerp(tmpColour.set(EV_FIXED.ledOff), 1 - frame.led);
  rig.led.material.color.copy(ledColour);

  // Rings where the knuckle met the glass; they face the viewer whatever his heading.
  const [tx, ty, tz] = evTapSpot(frame.tapSide);
  rig.rings.forEach((ring, i) => {
    const age = frame.rings[i];
    ring.visible = age !== undefined;
    if (age === undefined) return;
    ring.position.set(tx, ty, tz + 0.06);
    ring.scale.setScalar(0.05 + 0.3 * age);
    ring.material.opacity = 1 - age * age;
    ring.quaternion.copy(tmpQ.setFromAxisAngle(tmpA.set(0, 1, 0), -frame.yaw));
  });
  const height = Math.max(0, pose.lift);
  rig.shadow.scale.setScalar(1 - Math.min(0.5, height * 1.2));
  rig.shadow.material.opacity = 0.16 * (1 - Math.min(0.6, height * 1.5));
}
