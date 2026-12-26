import {
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  Path,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
} from 'three';

import { SLOT_PIXELS, SLOT_WORLD, type SlotDef, type SlotPlacement } from '../instruments/slots';
import { CABIN } from './cabin';
import type { CockpitPalette } from './cockpitPalette';
import { bar, frame, roundedRect, slab } from './geometry';
import type { CockpitMaterials } from './hull';

/**
 * An instrument's housing: a screen in a bezel on a neck. The instrument
 * itself only ever draws on the 2D canvas; this turns that canvas into the
 * glass of a screen in the cabin.
 */

/** The shape of the window in the bezel. */
export type PodFace = 'rect' | 'round';
export type PodAlert = 'none' | 'caution' | 'danger';

const BEZEL = 0.085;

function roundWindowFrame(size: number, depth: number): BufferGeometry {
  const shape = new Shape();
  roundedRect(shape, size, size, 0.16);
  const hole = new Path();
  hole.absarc(0, 0, size / 2 - BEZEL * 0.9, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
    curveSegments: 40,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

export class InstrumentPod {
  readonly group = new Group();
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: CanvasTexture;
  private readonly screen: MeshBasicMaterial;
  private readonly rim: MeshBasicMaterial;
  private readonly geometries: BufferGeometry[] = [];
  private readonly rectBezel: Mesh;
  private readonly roundBezel: Mesh | null;
  private readonly stand = new Group();
  private readonly hang = new Group();
  private readonly arm = new Group();
  private alert: PodAlert = 'none';
  private alertLevel = 0;
  private alertColour = 0;
  private palette: CockpitPalette | null = null;
  private power = 1;

  constructor(
    readonly slot: SlotDef,
    materials: CockpitMaterials,
    pixelScale: number
  ) {
    const { width: w, height: h } = SLOT_WORLD[slot.size];
    const pixels = SLOT_PIXELS[slot.size];
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(pixels.width * pixelScale);
    this.canvas.height = Math.round(pixels.height * pixelScale);
    this.ctx = this.canvas.getContext('2d');
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 4;
    this.screen = new MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.rim = new MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0 });

    const keep = <T extends BufferGeometry>(geometry: T): T => {
      this.geometries.push(geometry);
      return geometry;
    };
    const strip = slot.size === 'strip';
    const depth = strip ? 0.16 : 0.26;
    const corner = strip ? 0.07 : 0.1;
    // The case behind the glass.
    const shell = new Mesh(
      keep(slab(w + BEZEL * 2 + 0.04, h + BEZEL * 2 + 0.04, depth, corner + 0.03, 0.03)),
      materials.hull
    );
    shell.position.z = -depth / 2 - 0.01;
    this.rectBezel = new Mesh(
      keep(frame(w + BEZEL * 2, h + BEZEL * 2, BEZEL, 0.07, corner)),
      materials.rubber
    );
    this.rectBezel.position.z = 0.03;
    this.roundBezel =
      slot.size === 'large'
        ? new Mesh(keep(roundWindowFrame(w + BEZEL * 2, 0.07)), materials.rubber)
        : null;
    if (this.roundBezel) {
      this.roundBezel.position.z = 0.03;
      this.roundBezel.visible = false;
    }
    const glass = new Mesh(keep(new PlaneGeometry(w, h)), this.screen);
    glass.position.z = 0.012;
    // A thin line of light just inside the bezel: the alert colour, steady.
    const rim = new Mesh(
      keep(frame(w + 0.02, h + 0.02, 0.028, 0.012, corner * 0.7, 0.002)),
      this.rim
    );
    rim.position.z = 0.022;
    rim.name = 'rim';
    const lamp = new Mesh(keep(new SphereGeometry(0.018, 8, 6)), materials.lamp);
    lamp.position.set(w / 2 + BEZEL * 0.5, -h / 2 - BEZEL * 0.45, 0.07);
    this.group.add(shell, this.rectBezel, glass, rim, lamp);
    if (this.roundBezel) this.group.add(this.roundBezel);

    // Vent slots across the back of the case, seen when the view swings round.
    if (!strip) {
      for (let i = -1; i <= 1; i++) {
        const vent = new Mesh(keep(slab(w * 0.5, 0.03, 0.02, 0.012, 0.004)), materials.rubber);
        vent.position.set(0, h * 0.3 + i * 0.07, -depth - 0.012);
        this.group.add(vent);
      }
    }

    // On a neck from the dashboard...
    const neckLength = 0.5;
    const neck = new Mesh(keep(new CylinderGeometry(0.055, 0.075, neckLength, 12)), materials.trim);
    neck.position.set(0, -h / 2 - BEZEL - neckLength / 2 + 0.06, -depth * 0.55);
    const collar = new Mesh(keep(new CylinderGeometry(0.11, 0.14, 0.06, 16)), materials.trim);
    collar.position.set(0, -h / 2 - BEZEL - neckLength + 0.08, -depth * 0.55);
    this.stand.add(neck, collar);
    // ...or hung from the bow over the windscreen.
    for (const side of [-1, 1]) {
      const stalk = new Mesh(
        keep(
          bar(
            [
              [side * w * 0.36, h / 2 + BEZEL - 0.02, -depth * 0.5],
              [side * w * 0.37, h / 2 + 0.2, -depth * 0.3],
              [side * w * 0.38, h / 2 + 0.36, -0.02],
            ],
            0.03,
            8,
            8
          )
        ),
        materials.trim
      );
      this.hang.add(stalk);
    }
    // ...or on a bent arm that comes out of the side wall.
    const reach = new Mesh(
      keep(
        bar(
          [
            [0, -h * 0.1, -depth - 0.02],
            [0, -h * 0.3, -depth - 0.3],
            [0, -h * 0.75, -depth - 0.42],
          ],
          0.04,
          10,
          8
        )
      ),
      materials.trim
    );
    const knuckle = new Mesh(keep(new SphereGeometry(0.075, 12, 8)), materials.trim);
    knuckle.position.set(0, -h * 0.1, -depth - 0.02);
    this.arm.add(reach, knuckle);
    this.group.add(this.stand, this.hang, this.arm);
  }

  /** A round window for an instrument that is round (the scope). */
  setFace(face: PodFace): void {
    const round = face === 'round' && this.roundBezel !== null;
    this.rectBezel.visible = !round;
    if (this.roundBezel) this.roundBezel.visible = round;
  }

  place(placement: SlotPlacement): void {
    this.group.visible = placement.visible;
    if (!placement.visible) return;
    this.group.position.set(placement.x, placement.y, placement.z);
    this.group.rotation.set(-placement.pitch, placement.yaw, 0, 'YXZ');
    this.group.scale.setScalar(placement.scale);
    this.stand.visible = placement.mount === 'stand';
    this.hang.visible = placement.mount === 'hang';
    this.arm.visible = placement.mount === 'arm';
    // The neck reaches down to the shelf whatever the screen's height.
    if (placement.mount === 'stand') {
      const { height } = SLOT_WORLD[this.slot.size];
      const gap = placement.y - (height * placement.scale) / 2 - CABIN.cowl.top;
      this.stand.scale.y = Math.max(0.4, gap / placement.scale / 0.36 + 0.5);
    }
  }

  setPalette(palette: CockpitPalette): void {
    this.palette = palette;
    this.applyAlertColour();
  }

  /** How bright the glass is: dimmed while the radio is gone. */
  setPower(power: number): void {
    if (power === this.power) return;
    this.power = power;
    this.screen.color.setScalar(0.5 + 0.5 * power);
  }

  setAlert(alert: PodAlert): void {
    if (alert === this.alert) return;
    this.alert = alert;
    if (alert !== 'none') this.applyAlertColour();
  }

  private applyAlertColour(): void {
    if (!this.palette) return;
    const colour = this.alert === 'danger' ? this.palette.danger : this.palette.caution;
    if (this.alert !== 'none') this.alertColour = colour;
    this.rim.color.set(this.alertColour || colour);
  }

  /** The alert line comes on and goes off slowly, and holds steady in between. */
  step(dt: number): void {
    const want = this.alert === 'none' ? 0 : 1;
    if (this.alertLevel === want) return;
    const stepSize = dt / 0.8;
    this.alertLevel =
      want > this.alertLevel
        ? Math.min(want, this.alertLevel + stepSize)
        : Math.max(want, this.alertLevel - stepSize);
    this.rim.opacity = this.alertLevel;
  }

  /** The instrument drew: send the picture to the glass. */
  drawn(): void {
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.texture.dispose();
    this.screen.dispose();
    this.rim.dispose();
  }
}
