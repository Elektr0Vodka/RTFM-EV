import {
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RepeatWrapping,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  type Material,
  type MeshToonMaterial,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EV_BODY, type Vec3 } from './evDims';
import { EV_FACE_COLS, EV_FACE_ROWS } from './evFace';
import { EV_CELL_H, EV_CELL_W, evGlyph } from './evFont';
import type { EvGlasses, EvHandItem, EvHeadwear } from './evOptions';
import { cssColour, EV_FIXED, type EvColour } from './evPalette';

/**
 * The parts that are not on every character: headwear, glasses, a beard, more
 * hair, a hoodie's hood and pocket, a tie and a scarf, sneaker soles, the
 * things he can carry, other antennas, and lettering. All of them are built
 * once on the shared rig and switched on by the options, which is what makes
 * the character editor possible. Lettering is drawn with the screen font; the
 * penguin on the laptop sticker is a plain shape drawn here.
 */

export interface EvPartTools {
  /** Register for disposal. */
  keep<T extends { dispose(): void }>(item: T): T;
  mesh(geometry: BufferGeometry, material: Material): Mesh;
  /** A toon material of a fixed colour. */
  toon(colour: EvColour): MeshToonMaterial;
  tube(path: Vec3[], radii: number[], tubular?: number, radial?: number): BufferGeometry;
  /** Materials of the rig that the extra parts share, so they follow its colours. */
  hair: MeshToonMaterial;
  stache: MeshToonMaterial;
  neckwear: MeshToonMaterial;
}

export interface EvExtras {
  /** `cap-forward` is the cap turned round. */
  headwear: Record<Exclude<EvHeadwear, 'none' | 'cap-forward'>, Group>;
  /** The cloth of whatever is on his head: follows the headwear colour. */
  headCloth: MeshToonMaterial;
  glasses: Record<Exclude<EvGlasses, 'none'>, Group>;
  /** Hood, pocket and drawstrings. */
  hoodie: Group;
  hood: MeshToonMaterial;
  pocket: MeshToonMaterial;
  chest: Mesh<BufferGeometry, MeshBasicMaterial>;
  hair: { sprig: Group; mohawk: Group; curls: Group };
  beard: Group;
  tie: Group;
  scarf: Group;
  sole: MeshToonMaterial;
  items: Record<Exclude<EvHandItem, 'none'>, Group>;
  steam: Mesh;
  whip: Group;
  twin: Group;
}

const at = <T extends { position: { set(x: number, y: number, z: number): unknown } }>(
  object: T,
  x: number,
  y: number,
  z: number
): T => {
  object.position.set(x, y, z);
  return object;
};

/** Text in the screen font on a canvas; `dot` canvas pixels per font dot. */
export function evLettering(
  text: string,
  colour: EvColour,
  dot: number,
  background: EvColour | null,
  padX = 1,
  padY = 1
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, (text.length * EV_CELL_W + padX * 2) * dot);
  canvas.height = (EV_CELL_H + padY * 2) * dot;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  if (background !== null) {
    ctx.fillStyle = cssColour(background);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.fillStyle = cssColour(colour);
  [...text].forEach((ch, i) => {
    const glyph = evGlyph(ch);
    for (let y = 0; y < EV_CELL_H; y++) {
      for (let x = 0; x < EV_CELL_W; x++) {
        if (glyph[y * EV_CELL_W + x]) {
          ctx.fillRect((padX + i * EV_CELL_W + x) * dot, (padY + y) * dot, dot, dot);
        }
      }
    }
  });
  return canvas;
}

/** The band round the lettered mug: the text takes two fifths of the way round. */
export function evMugBand(text: string): CanvasTexture {
  const pad = Math.max(8, Math.ceil(text.length * EV_CELL_W * 0.75));
  const map = new CanvasTexture(evLettering(text, EV_FIXED.mugText, 2, EV_FIXED.mugShell, pad, 2));
  map.colorSpace = SRGBColorSpace;
  map.wrapS = RepeatWrapping;
  // The lettering is drawn in the middle of the band; turn it to the front.
  map.offset.x = 0.5;
  return map;
}

export function evLetteringMap(
  text: string,
  colour: EvColour,
  background: EvColour | null,
  pad = 1
): CanvasTexture {
  const map = new CanvasTexture(evLettering(text, colour, 6, background, pad, pad));
  map.colorSpace = SRGBColorSpace;
  return map;
}

/** A small penguin on a sticker: an egg, a belly, a beak, two feet. */
function penguinSticker(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const oval = (x: number, y: number, rx: number, ry: number, colour: EvColour) => {
    ctx.fillStyle = cssColour(colour);
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.fillStyle = cssColour(EV_FIXED.sticker);
  ctx.beginPath();
  ctx.roundRect(2, 2, 60, 60, 12);
  ctx.fill();
  oval(25, 55, 7, 3.5, EV_FIXED.penguinBeak);
  oval(39, 55, 7, 3.5, EV_FIXED.penguinBeak);
  oval(32, 33, 16, 22, EV_FIXED.penguin);
  oval(32, 39, 10, 14, EV_FIXED.sticker);
  oval(27, 22, 3.4, 3.4, EV_FIXED.sticker);
  oval(37, 22, 3.4, 3.4, EV_FIXED.sticker);
  oval(27.6, 22.4, 1.5, 1.5, EV_FIXED.penguin);
  oval(36.4, 22.4, 1.5, 1.5, EV_FIXED.penguin);
  ctx.fillStyle = cssColour(EV_FIXED.penguinBeak);
  ctx.beginPath();
  ctx.moveTo(28, 26.5);
  ctx.lineTo(36, 26.5);
  ctx.lineTo(32, 32);
  ctx.closePath();
  ctx.fill();
  return canvas;
}

export function buildEvExtras(
  tools: EvPartTools,
  head: Group,
  torso: Group,
  feet: Group[],
  mug: Group
): EvExtras {
  const { keep, mesh, toon, tube } = tools;
  const front = EV_BODY.caseD / 2;
  const top = EV_BODY.caseCentreY + EV_BODY.caseH / 2;
  const sticker = (canvas: HTMLCanvasElement) => {
    const map = keep(new CanvasTexture(canvas));
    map.colorSpace = SRGBColorSpace;
    return keep(new MeshBasicMaterial({ map, transparent: true, alphaTest: 0.5 }));
  };

  // ---- headwear ----------------------------------------------------------
  const headCloth = toon(EV_FIXED.cap);
  const trim = toon(EV_FIXED.capStrap);

  // A cap, built peak to the back; turned round it is a cap worn forwards.
  const cap = at(new Group(), -0.06, top - 0.012, 0);
  const dome = mesh(new SphereGeometry(0.43, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), headCloth);
  dome.scale.set(1, 0.62, 0.93);
  cap.add(dome);
  const peak = mesh(new RoundedBoxGeometry(0.58, 0.04, 0.38, 3, 0.019), headCloth);
  // It droops a little, so its top shows from behind.
  peak.rotation.x = 0.38;
  cap.add(at(peak, 0, -0.02, -0.5));
  cap.add(at(mesh(new SphereGeometry(0.036, 10, 8), headCloth), 0, 0.268, 0));
  // What tells you it is on backwards: the gap over the forehead and its strap.
  const gap = mesh(new CircleGeometry(0.125, 14, 0, Math.PI), toon(EV_FIXED.neck));
  gap.rotation.x = -0.36;
  cap.add(at(gap, 0, 0.006, 0.402));
  const strap = mesh(new TorusGeometry(0.125, 0.017, 6, 14, Math.PI), trim);
  strap.rotation.x = -0.36;
  cap.add(at(strap, 0, 0.006, 0.405));

  const beanie = at(new Group(), 0, top - 0.02, 0);
  const knit = mesh(new SphereGeometry(0.6, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), headCloth);
  knit.scale.set(1.02, 0.55, 0.66);
  beanie.add(at(knit, 0, 0.06, 0));
  const cuff = mesh(new CylinderGeometry(0.615, 0.615, 0.12, 28), trim);
  cuff.scale.set(1.02, 1, 0.67);
  beanie.add(at(cuff, 0, 0.06, 0));
  beanie.add(at(mesh(new SphereGeometry(0.085, 12, 10), trim), 0, 0.42, 0));

  const topHat = at(new Group(), -0.1, top - 0.01, 0);
  topHat.add(at(mesh(new CylinderGeometry(0.45, 0.45, 0.035, 28), headCloth), 0, 0.02, 0));
  topHat.add(at(mesh(new CylinderGeometry(0.29, 0.27, 0.44, 24), headCloth), 0, 0.25, 0));
  topHat.add(at(mesh(new CylinderGeometry(0.283, 0.279, 0.08, 24), trim), 0, 0.08, 0));

  const partyHat = at(new Group(), -0.2, top - 0.01, 0.02);
  partyHat.rotation.z = 0.18;
  partyHat.add(at(mesh(new ConeGeometry(0.2, 0.5, 18), headCloth), 0, 0.25, 0));
  partyHat.add(at(mesh(new SphereGeometry(0.055, 10, 8), trim), 0, 0.52, 0));
  partyHat.add(at(mesh(new TorusGeometry(0.2, 0.022, 6, 20), trim), 0, 0.01, 0));
  (partyHat.children[2] as Mesh).rotation.x = Math.PI / 2;

  // Headphones: a square band for a square head, a cup on each side of the case.
  const headphones = new Group();
  const side = EV_BODY.caseW / 2;
  headphones.add(
    at(
      mesh(new RoundedBoxGeometry(side * 2 + 0.16, 0.07, 0.13, 3, 0.03), headCloth),
      0,
      top + 0.05,
      0.14
    )
  );
  for (const s of [1, -1]) {
    headphones.add(
      at(
        mesh(new RoundedBoxGeometry(0.07, 0.5, 0.13, 3, 0.03), headCloth),
        s * (side + 0.045),
        top - 0.17,
        0.14
      )
    );
    const cupMesh = mesh(new CylinderGeometry(0.2, 0.2, 0.12, 20), trim);
    cupMesh.rotation.z = Math.PI / 2;
    headphones.add(at(cupMesh, s * (side + 0.06), EV_BODY.caseCentreY - 0.02, 0.14));
  }
  head.add(cap, beanie, topHat, partyHat, headphones);

  // ---- glasses, standing just in front of the screen ---------------------
  // They sit over the eyes of the 16 x 9 face: a quarter in from each side.
  const eyeX = (EV_BODY.screenW + 0.02) * 0.25;
  const eyeY = EV_BODY.screenCentreY + (EV_BODY.screenH + 0.02) * (0.5 - 4 / EV_FACE_ROWS);
  const ringZ = front + 0.085;
  const ringR = (EV_BODY.screenW / EV_FACE_COLS) * 2.55;
  const temples = (group: Group, material: Material, reach: number) => {
    for (const s of [1, -1]) {
      const arm = mesh(new CylinderGeometry(0.013, 0.013, 0.3, 6), material);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = s * 0.32;
      group.add(at(arm, s * (eyeX + reach + 0.13), eyeY, ringZ - 0.045));
    }
  };
  const round = new Group();
  const wire = toon(EV_FIXED.wire);
  for (const s of [1, -1]) {
    round.add(at(mesh(new TorusGeometry(ringR, 0.017, 8, 30), wire), s * eyeX, eyeY, ringZ));
  }
  const bridge = mesh(new TorusGeometry(eyeX - ringR, 0.014, 6, 12, Math.PI), wire);
  bridge.scale.set(1, 0.45, 1);
  round.add(at(bridge, 0, eyeY + 0.01, ringZ));
  temples(round, wire, ringR);

  // Square frames: a four-sided ring turned onto its flat side.
  const square = new Group();
  const frame = toon(EV_FIXED.frame);
  for (const s of [1, -1]) {
    const rim = mesh(new TorusGeometry(ringR * 1.28, 0.024, 6, 4), frame);
    rim.rotation.z = Math.PI / 4;
    rim.scale.set(1.12, 0.92, 1);
    square.add(at(rim, s * eyeX, eyeY, ringZ));
  }
  square.add(
    at(
      mesh(new RoundedBoxGeometry((eyeX - ringR) * 1.2, 0.03, 0.03, 2, 0.012), frame),
      0,
      eyeY + 0.03,
      ringZ
    )
  );
  temples(square, frame, ringR * 1.1);

  // Shades: two dark lenses and a bar.
  const shades = new Group();
  const lens = keep(new MeshBasicMaterial({ color: EV_FIXED.lens, toneMapped: false }));
  for (const s of [1, -1]) {
    const glass = new Mesh(keep(new CircleGeometry(ringR * 1.15, 24)), lens);
    glass.scale.set(1.15, 0.85, 1);
    shades.add(at(glass, s * eyeX, eyeY, ringZ));
  }
  shades.add(
    at(
      mesh(new RoundedBoxGeometry(eyeX * 2 + ringR * 2.2, 0.035, 0.03, 2, 0.012), frame),
      0,
      eyeY + ringR * 0.8,
      ringZ
    )
  );
  temples(shades, frame, ringR * 1.1);
  head.add(round, square, shades);

  // ---- hair and beard ----------------------------------------------------
  const sprig = at(new Group(), -0.24, top - 0.02, 0.02);
  [-0.05, 0.05].forEach((rootX, i) => {
    const rise = 0.1 + i * 0.035;
    const geometry = tube(
      [
        [0, -0.03, 0],
        [0.01, rise * 0.7, 0],
        [-0.06, rise + 0.03, 0],
        [-0.16, rise + 0.015, 0],
      ],
      [0.045, 0.04, 0.03, 0.01]
    );
    sprig.add(at(mesh(geometry, tools.hair), rootX, 0, (i - 0.5) * -0.05));
  });
  const mohawk = at(new Group(), -0.05, top - 0.02, 0);
  for (let i = 0; i < 6; i++) {
    const spike = mesh(
      new ConeGeometry(0.075, 0.2 + 0.07 * Math.sin((i / 5) * Math.PI), 8),
      tools.hair
    );
    spike.rotation.x = -0.25 + i * 0.1;
    mohawk.add(at(spike, 0, 0.1, 0.28 - i * 0.115));
  }
  const curls = at(new Group(), -0.05, top, 0);
  const spots: Vec3[] = [
    [-0.34, 0.04, 0.1],
    [-0.16, 0.08, 0.14],
    [0.02, 0.07, 0.1],
    [0.18, 0.04, 0.12],
    [-0.26, 0.07, -0.1],
    [-0.06, 0.1, -0.08],
    [0.12, 0.07, -0.1],
    [-0.14, 0.14, 0.02],
  ];
  for (const [x, y, z] of spots) {
    curls.add(at(mesh(new SphereGeometry(0.115, 12, 10), tools.hair), x, y, z));
  }
  head.add(sprig, mohawk, curls);

  // A full beard: the mass under the chin; the short moustache above it is the rig's.
  const beard = at(
    new Group(),
    0,
    EV_BODY.screenCentreY - (EV_BODY.screenH + 0.17) / 2 + 0.02,
    front + 0.05
  );
  const chin = mesh(new SphereGeometry(0.3, 18, 12), tools.stache);
  chin.scale.set(1.25, 0.62, 0.5);
  beard.add(at(chin, 0, -0.24, -0.08));
  head.add(beard);

  // ---- hoodie: hood down, front pocket, drawstrings ----------------------
  const hoodie = new Group();
  const hood = toon(EV_FIXED.cap);
  const pocket = toon(EV_FIXED.cap);
  const roll = new Group();
  const rollMesh = mesh(new TorusGeometry(0.2, 0.092, 8, 18, Math.PI * 1.25), hood);
  // Lay the arc flat with its opening to the front.
  rollMesh.rotation.set(Math.PI / 2, 0, (157.5 * Math.PI) / 180);
  roll.add(rollMesh);
  roll.scale.set(1.08, 0.8, 1.05);
  hoodie.add(at(roll, 0, 0.665, -0.04));
  hoodie.add(at(mesh(new RoundedBoxGeometry(0.46, 0.19, 0.05, 3, 0.022), pocket), 0, 0.2, 0.218));
  const cord = toon(EV_FIXED.drawstring);
  for (const s of [1, -1]) {
    hoodie.add(at(mesh(new CylinderGeometry(0.012, 0.012, 0.1, 6), cord), s * 0.085, 0.585, 0.243));
    hoodie.add(at(mesh(new SphereGeometry(0.02, 8, 6), cord), s * 0.085, 0.53, 0.243));
  }
  torso.add(hoodie);

  // ---- lettering on the chest (its picture is set by the options) --------
  const chest = new Mesh(
    keep(new PlaneGeometry(1, 1)),
    keep(new MeshBasicMaterial({ transparent: true, alphaTest: 0.5 }))
  );
  torso.add(at(chest, 0, 0.44, 0.241));

  // ---- tie and scarf -----------------------------------------------------
  const tie = at(new Group(), 0, 0.7, 0.238);
  const blade = new Shape();
  blade.moveTo(-0.04, 0);
  blade.lineTo(0.04, 0);
  blade.lineTo(0.068, -0.3);
  blade.lineTo(0, -0.39);
  blade.lineTo(-0.068, -0.3);
  blade.closePath();
  tie.add(mesh(new ExtrudeGeometry(blade, { depth: 0.02, bevelEnabled: false }), tools.neckwear));
  tie.add(at(mesh(new RoundedBoxGeometry(0.1, 0.075, 0.05, 2, 0.02), tools.neckwear), 0, 0, 0.012));
  const scarf = at(new Group(), 0, 0.7, 0);
  const wrap = mesh(new TorusGeometry(0.2, 0.085, 10, 22), tools.neckwear);
  wrap.rotation.x = Math.PI / 2;
  wrap.scale.set(1.05, 1, 0.8);
  scarf.add(wrap);
  scarf.add(
    at(mesh(new RoundedBoxGeometry(0.14, 0.34, 0.06, 3, 0.025), tools.neckwear), 0.13, -0.19, 0.22)
  );
  torso.add(tie, scarf);

  // ---- sneakers: a sole and a toe cap on each shoe -----------------------
  const sole = toon(EV_FIXED.soleWhite);
  for (const foot of feet) {
    const extras = new Group();
    extras.name = 'sneaker';
    extras.add(
      at(mesh(new RoundedBoxGeometry(0.285, 0.055, 0.45, 2, 0.022), sole), 0, -0.058, 0.07)
    );
    extras.add(at(mesh(new RoundedBoxGeometry(0.2, 0.085, 0.12, 3, 0.04), sole), 0, -0.022, 0.24));
    foot.add(extras);
  }

  // ---- things he carries on his free hand --------------------------------
  // A laptop: open, the lid toward the viewer.
  const laptop = new Group();
  const shell = toon(EV_FIXED.laptop);
  laptop.add(mesh(new RoundedBoxGeometry(0.46, 0.028, 0.32, 2, 0.012), shell));
  const deck = mesh(new PlaneGeometry(0.4, 0.2), toon(EV_FIXED.laptopDeck));
  deck.rotation.x = -Math.PI / 2;
  laptop.add(at(deck, 0, 0.0145, -0.03));
  const lid = at(new Group(), 0, 0.014, 0.155);
  lid.rotation.x = 0.3;
  lid.add(at(mesh(new RoundedBoxGeometry(0.46, 0.3, 0.022, 2, 0.01), shell), 0, 0.15, 0));
  const glow = new Mesh(
    keep(new PlaneGeometry(0.4, 0.24)),
    keep(
      new MeshBasicMaterial({ color: EV_FIXED.laptopScreen, side: DoubleSide, toneMapped: false })
    )
  );
  glow.rotation.y = Math.PI;
  lid.add(at(glow, 0, 0.155, -0.012));
  lid.add(
    at(new Mesh(keep(new PlaneGeometry(0.1, 0.1)), sticker(penguinSticker())), 0.12, 0.19, 0.0125)
  );
  laptop.add(lid);

  // The manual: a book with the word on its cover.
  const manual = new Group();
  manual.add(mesh(new RoundedBoxGeometry(0.3, 0.38, 0.07, 3, 0.014), toon(EV_FIXED.manualCover)));
  manual.add(
    at(
      mesh(new RoundedBoxGeometry(0.27, 0.35, 0.05, 2, 0.008), toon(EV_FIXED.manualPages)),
      0.022,
      0,
      0
    )
  );
  const title = evLettering('MANUAL', EV_FIXED.manualPages, 6, null);
  const titlePlane = new Mesh(
    keep(new PlaneGeometry(0.24, (0.24 * title.height) / title.width)),
    sticker(title)
  );
  manual.add(at(titlePlane, -0.01, 0.07, 0.0365));

  // A handheld radio with its own stub antenna.
  const radio = new Group();
  const radioBody = toon(EV_FIXED.radioBody);
  radio.add(mesh(new RoundedBoxGeometry(0.15, 0.27, 0.08, 3, 0.025), radioBody));
  radio.add(
    at(mesh(new CylinderGeometry(0.02, 0.024, 0.2, 8), toon(EV_FIXED.antenna)), 0.04, 0.23, 0)
  );
  const dial = new Mesh(
    keep(new PlaneGeometry(0.1, 0.07)),
    keep(new MeshBasicMaterial({ color: EV_FIXED.laptopScreen, toneMapped: false }))
  );
  radio.add(at(dial, 0, 0.06, 0.041));
  radio.add(
    at(mesh(new CylinderGeometry(0.022, 0.022, 0.02, 10), toon(EV_FIXED.capStrap)), -0.04, 0.145, 0)
  );
  torso.add(laptop, manual, radio);

  // ---- the lettered mug's steam ------------------------------------------
  const steam = mesh(
    tube(
      [
        [0, 0.1, 0],
        [0.03, 0.17, 0],
        [-0.025, 0.24, 0],
        [0.015, 0.31, 0],
      ],
      [0.012, 0.021, 0.017, 0.004],
      10,
      6
    ),
    toon(EV_FIXED.steam)
  );
  mug.add(steam);

  // ---- other antennas ----------------------------------------------------
  const antennaAt: Vec3 = [0.5, top, -0.06];
  const whip = at(new Group(), ...antennaAt);
  whip.add(
    at(mesh(new CylinderGeometry(0.062, 0.07, 0.05, 6), toon(EV_FIXED.antennaBase)), 0, 0.022, 0)
  );
  whip.add(at(mesh(new CylinderGeometry(0.01, 0.018, 0.8, 8), toon(EV_FIXED.antenna)), 0, 0.44, 0));
  whip.add(at(mesh(new SphereGeometry(0.028, 8, 6), toon(EV_FIXED.antenna)), 0, 0.85, 0));
  const twin = at(new Group(), -antennaAt[0], antennaAt[1], antennaAt[2]);
  twin.add(
    at(mesh(new CylinderGeometry(0.062, 0.07, 0.05, 6), toon(EV_FIXED.antennaBase)), 0, 0.022, 0)
  );
  const stub = mesh(new CylinderGeometry(0.043, 0.043, 0.3, 12), toon(EV_FIXED.antenna));
  twin.add(at(stub, 0, 0.19, 0));
  twin.add(at(mesh(new SphereGeometry(0.043, 10, 8), toon(EV_FIXED.antenna)), 0, 0.34, 0));
  head.add(whip, twin);

  return {
    headwear: {
      cap,
      beanie,
      'top-hat': topHat,
      'party-hat': partyHat,
      headphones,
    },
    headCloth,
    glasses: { round, square, shades },
    hoodie,
    hood,
    pocket,
    chest,
    hair: { sprig, mohawk, curls },
    beard,
    tie,
    scarf,
    sole,
    items: { laptop, manual, radio },
    steam,
    whip,
    twin,
  };
}
