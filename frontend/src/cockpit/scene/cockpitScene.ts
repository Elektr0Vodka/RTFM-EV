import {
  Color,
  DirectionalLight,
  HalfFloatType,
  HemisphereLight,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Scene,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import type { EvFrame } from '../../buddy/own/evAnimator';
import type { EvCharacter } from '../../buddy/own/evCharacters';
import { evFaceStyleOf } from '../../buddy/own/evCharacters';
import {
  applyEvFace,
  applyEvFaceStyle,
  applyEvFrame,
  applyEvOptions,
  buildEvRig,
  type EvRig,
} from '../../buddy/own/evModel';
import type { CockpitQuality } from '../cockpitSettings';
import type { WarpPacket } from '../data/warpSampler';
import { SLOTS, slotPlacement, type CockpitArrangement, type SlotId } from '../instruments/slots';
import { PILOT_FORWARD_YAW } from '../pilot/cockpitPilot';
import { mix, type CockpitPalette } from './cockpitPalette';
import {
  applyPaletteToMaterials,
  buildHull,
  createCockpitMaterials,
  type CockpitMaterials,
  type Hull,
} from './hull';
import { DEFAULT_HULL, type HullStyleId } from './hullStyles';
import { InstrumentPod } from './pods';
import { WarpField, type WarpFrame, type WarpStyle } from './warp';

/**
 * The cockpit as a three.js scene. It owns one WebGL context: taken when the
 * scene is made, given back in `dispose()`. The app's maps and the buddies hold
 * contexts of their own and a browser allows only so many per page.
 */

export interface QualityLevel {
  /** Frames a second at most. */
  fps: number;
  maxPixelRatio: number;
  bloom: boolean;
  /** Streaks of the field, and room for packet streaks. */
  ambient: number;
  packets: number;
  /** Scale of the instruments' drawing surfaces. */
  screenScale: number;
  backdropSize: number;
}

export const QUALITY: Record<CockpitQuality, QualityLevel> = {
  low: {
    fps: 24,
    maxPixelRatio: 1,
    bloom: false,
    ambient: 150,
    packets: 28,
    screenScale: 0.6,
    backdropSize: 512,
  },
  normal: {
    fps: 40,
    maxPixelRatio: 1.5,
    bloom: true,
    ambient: 460,
    packets: 56,
    screenScale: 1,
    backdropSize: 1024,
  },
};

/** Who is in the seat. */
export type PilotKind =
  | { type: 'own'; character: EvCharacter }
  /** A buddy without a back view: the seat hides him, the cabin screen shows him. */
  | { type: 'screen' }
  | { type: 'none' };

export interface SceneFrame {
  dt: number;
  /** Seconds since the scene started, for slow movements. */
  time: number;
  warp: Omit<WarpFrame, 'dt'>;
  /** New streaks to start. */
  spawn: readonly WarpPacket[];
  pilot: EvFrame | null;
  /** 0..1: the cabin's power. It falls when the radio is gone. */
  power: number;
  /** The cabin's alert light. */
  alert: 'none' | 'caution' | 'danger';
}

interface CameraPose {
  position: Vector3;
  target: Vector3;
}

const FULL_VIEWS: CameraPose[] = [
  { position: new Vector3(0.3, 3.9, 5.6), target: new Vector3(0, 2.27, -2.4) },
  { position: new Vector3(1.2, 3.8, 5.2), target: new Vector3(-0.2, 2.3, -2.4) },
  { position: new Vector3(-0.95, 4.0, 5.9), target: new Vector3(0.15, 2.27, -2.4) },
];
const COMPACT_VIEWS: CameraPose[] = [
  { position: new Vector3(0, 3.9, 6.1), target: new Vector3(0, 2.3, -2.4) },
];
/** A view is held this long, then the camera moves on to the next over `VIEW_MOVE_S`. */
const VIEW_HOLD_S = 70;
const VIEW_MOVE_S = 26;

const RAD = Math.PI / 180;
const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

export class CockpitScene {
  readonly pods = {} as Record<SlotId, InstrumentPod>;
  /** How many WebGL contexts this scene took: one. */
  readonly contextsTaken = 1;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40, 16 / 9, 0.3, 1200);
  private readonly materials: CockpitMaterials;
  private readonly hull: Hull;
  private readonly warp: WarpField;
  private readonly level: QualityLevel;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private target: WebGLRenderTarget | null = null;
  private readonly environment: Texture;
  private readonly hemi = new HemisphereLight(0xffffff, 0x000000, 1);
  private readonly key = new DirectionalLight(0xffffff, 1);
  private readonly fill = new DirectionalLight(0xffffff, 1);
  private readonly glowLight = new PointLight(0xffffff, 1, 10, 1.6);
  private readonly alertLight = new PointLight(0xffffff, 0, 16, 1.2);
  private palette: CockpitPalette | null = null;
  private arrangement: CockpitArrangement = 'full';
  private readonly unused = new Set<SlotId>();
  private hullStyle: HullStyleId = DEFAULT_HULL;
  /** How far the camera stands back from its usual place (1 = there). */
  private backOff = 1;
  private rig: EvRig | null = null;
  private alertLevel = 0;
  private alertColour = new Color();
  private alertRgb = 0;
  private shownAlert = -1;
  private shownPower = 1;
  private size = { width: 1, height: 1 };
  private lost = false;
  private readonly onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
  };
  private readonly lookAt = new Vector3();
  private readonly tmp = new Vector3();

  constructor(canvas: HTMLCanvasElement, quality: CockpitQuality) {
    this.level = QUALITY[quality];
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: !this.level.bloom,
      alpha: false,
      powerPreference: quality === 'low' ? 'low-power' : 'default',
      preserveDrawingBuffer: false,
    });
    canvas.addEventListener('webglcontextlost', this.onLost);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.setClearColor(0x000000, 1);

    // Something for the metal of the frame to reflect: a plain lit room, made in code.
    const pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = 0.3;

    this.materials = createCockpitMaterials();
    this.hull = buildHull(this.materials);
    this.warp = new WarpField({
      ambient: this.level.ambient,
      packets: this.level.packets,
      backdropSize: this.level.backdropSize,
    });
    this.scene.add(this.warp.group, this.hull.group);
    for (const slot of SLOTS) {
      const pod = new InstrumentPod(slot, this.materials, this.level.screenScale);
      this.pods[slot.id] = pod;
      this.hull.group.add(pod.group);
    }

    this.key.position.set(-2.5, 7, -9);
    this.fill.position.set(1.6, 5.2, 8);
    this.glowLight.position.set(0, 2.6, -1.5);
    this.alertLight.position.set(0, 4.6, -2.6);
    this.scene.add(this.hemi, this.key, this.fill, this.glowLight, this.alertLight);
    this.setArrangement('full');
  }

  get quality(): QualityLevel {
    return this.level;
  }

  /** The context was lost (the browser took it back): nothing can be drawn any more. */
  get isLost(): boolean {
    return this.lost;
  }

  setPalette(palette: CockpitPalette): void {
    this.palette = palette;
    applyPaletteToMaterials(this.materials, palette, this.shownPower);
    this.warp.setPalette(palette);
    for (const pod of Object.values(this.pods)) pod.setPalette(palette);
    this.hemi.color.set(mix(palette.cabinLight, 0xffffff, 0.55));
    this.hemi.groundColor.set(palette.hullShade);
    this.key.color.set(mix(palette.star, palette.cloudA, 0.35));
    this.fill.color.set(mix(palette.cabinLight, 0xfff1dc, 0.72));
    this.glowLight.color.set(palette.glow);
    this.renderer.setClearColor(palette.space, 1);
    this.applyLights();
  }

  private applyLights(): void {
    const p = this.shownPower;
    const dark = this.palette?.dark ?? true;
    this.hemi.intensity = (dark ? 0.55 : 0.45) * (0.3 + 0.7 * p);
    this.scene.environmentIntensity = (dark ? 0.34 : 0.3) * (0.35 + 0.65 * p);
    this.key.intensity = dark ? 1.1 : 0.9;
    this.fill.intensity = (dark ? 1.25 : 1.0) * (0.22 + 0.78 * p);
    this.glowLight.intensity = 1.3 * (0.4 + 0.6 * p);
  }

  /** Another canopy frame and nose. The slots stay where they are. */
  setHull(style: HullStyleId): void {
    if (style === this.hullStyle) return;
    this.hullStyle = style;
    this.hull.setStyle(style);
  }

  setWarpStyle(style: WarpStyle): void {
    this.warp.setStyle(style);
  }

  setArrangement(arrangement: CockpitArrangement): void {
    this.arrangement = arrangement;
    this.placePods();
    this.applyCameraLens();
  }

  /** A slot that holds no instrument shows no screen. */
  setSlotUsed(id: SlotId, used: boolean): void {
    if (used) this.unused.delete(id);
    else this.unused.add(id);
    this.placePods();
  }

  private placePods(): void {
    for (const slot of SLOTS) {
      const placement = slotPlacement(this.arrangement, slot.id);
      this.pods[slot.id].place(
        this.unused.has(slot.id) ? { ...placement, visible: false } : placement
      );
    }
  }

  setPilot(pilot: PilotKind): void {
    if (this.rig) {
      this.hull.pilotMount.remove(this.rig.root);
      this.rig.dispose();
      this.rig = null;
    }
    this.hull.tallSeat.visible = pilot.type === 'screen';
    if (pilot.type !== 'own') return;
    const rig = buildEvRig();
    applyEvOptions(rig, pilot.character.options);
    applyEvFaceStyle(rig, evFaceStyleOf(pilot.character, pilot.character.options));
    // The cabin has its own floor and lights; his page shadow stays off.
    rig.shadow.visible = false;
    this.hull.pilotMount.add(rig.root);
    this.rig = rig;
  }

  private applyCameraLens(): void {
    const aspect = this.size.width / Math.max(1, this.size.height);
    // Wide enough for the outer instruments, tall enough for the strip and the seat.
    const halfWidth = this.arrangement === 'compact' ? 0.262 : 0.62;
    const fov = (2 * Math.atan(halfWidth / aspect)) / RAD;
    // The full set in an upright window gets a wider lens before the camera steps back.
    const [min, max] = this.arrangement === 'compact' ? [42, 62] : [42, aspect < 1 ? 82 : 66];
    this.camera.fov = Math.max(min, Math.min(max, fov));
    this.camera.aspect = aspect;
    this.backOff = Math.max(1, halfWidth / (Math.tan((this.camera.fov * RAD) / 2) * aspect));
    this.camera.updateProjectionMatrix();
  }

  resize(width: number, height: number, devicePixelRatio: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.size = { width: w, height: h };
    const ratio = Math.min(this.level.maxPixelRatio, Math.max(1, devicePixelRatio));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.warp.setViewport(w * ratio, h * ratio);
    this.applyCameraLens();
    if (this.level.bloom) {
      const pw = Math.floor(w * ratio);
      const ph = Math.floor(h * ratio);
      if (!this.composer) {
        this.target = new WebGLRenderTarget(pw, ph, { samples: 4, type: HalfFloatType });
        this.composer = new EffectComposer(this.renderer, this.target);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        this.bloom = new UnrealBloomPass(new Vector2(pw / 2, ph / 2), 0.62, 0.55, 0.8);
        this.composer.addPass(this.bloom);
        this.composer.addPass(new OutputPass());
      }
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(w, h);
    }
  }

  private moveCamera(time: number, calm: boolean, speed: number): void {
    const views = this.arrangement === 'compact' ? COMPACT_VIEWS : FULL_VIEWS;
    let from = views[0];
    let to = views[0];
    let blend = 0;
    if (!calm && views.length > 1) {
      const cycle = VIEW_HOLD_S + VIEW_MOVE_S;
      const index = Math.floor(time / cycle) % views.length;
      from = views[index];
      to = views[(index + 1) % views.length];
      blend = smooth((time % cycle) / VIEW_MOVE_S - VIEW_HOLD_S / VIEW_MOVE_S);
    }
    this.camera.position.lerpVectors(from.position, to.position, blend);
    this.lookAt.lerpVectors(from.target, to.target, blend);
    // A window too narrow for the lens to take in the instruments (the full set
    // on a phone held upright): the camera steps back until they fit.
    if (this.backOff > 1) {
      this.camera.position.sub(this.lookAt).multiplyScalar(this.backOff).add(this.lookAt);
    }
    if (!calm) {
      // A slow sway, as of a ship that is under way.
      this.camera.position.x += 0.1 * Math.sin(time * 0.13) + 0.04 * Math.sin(time * 0.31);
      this.camera.position.y += 0.05 * Math.sin(time * 0.17 + 1);
      this.lookAt.x += 0.12 * Math.sin(time * 0.11 + 2);
      // The surge before a drop pushes the view back a little.
      this.camera.position.z += 0.5 * Math.max(0, speed - 1);
    }
    this.camera.lookAt(this.lookAt);
  }

  /** Step what moves and draw one picture. */
  frame(input: SceneFrame): void {
    if (this.lost) return;
    const { dt, time } = input;
    const calm = input.warp.calm;

    // The cabin's power moves slowly: lights dim, they never cut out.
    const powerStep = dt / 1.4;
    const before = this.shownPower;
    this.shownPower =
      input.power > before
        ? Math.min(input.power, before + powerStep)
        : Math.max(input.power, before - powerStep);

    // The alert light comes up slowly and holds: steady, never a strobe.
    const wantAlert = input.alert === 'none' ? 0 : 1;
    if (input.alert !== 'none' && this.palette) {
      this.alertRgb = input.alert === 'danger' ? this.palette.danger : this.palette.caution;
      this.alertColour.set(this.alertRgb);
    }
    const alertStep = dt / 1.2;
    this.alertLevel =
      wantAlert > this.alertLevel
        ? Math.min(1, this.alertLevel + alertStep)
        : Math.max(0, this.alertLevel - alertStep);
    this.alertLight.color.copy(this.alertColour);
    this.alertLight.intensity = 5 * this.alertLevel;
    if ((this.shownPower !== before || this.alertLevel !== this.shownAlert) && this.palette) {
      this.shownAlert = this.alertLevel;
      applyPaletteToMaterials(
        this.materials,
        this.palette,
        this.shownPower,
        this.alertLevel,
        this.alertRgb
      );
      this.applyLights();
    }

    for (const packet of input.spawn) this.warp.spawn(packet.kind, packet.brightness);
    this.warp.step({ ...input.warp, dt });
    for (const pod of Object.values(this.pods)) {
      pod.step(dt);
      pod.setPower(this.shownPower);
    }

    if (this.rig && input.pilot) {
      applyEvFace(this.rig, input.pilot.face);
      applyEvFrame(this.rig, input.pilot);
      // He turns with his seat: the swivel carries the heading, he faces forward in it.
      this.rig.root.rotation.y = PILOT_FORWARD_YAW;
      this.hull.seatSwivel.rotation.y = input.pilot.yaw - PILOT_FORWARD_YAW;
    } else {
      this.hull.seatSwivel.rotation.y = 0;
    }
    this.hull.whip.rotation.z = calm ? 0 : 0.035 * Math.sin(time * 1.3) * (0.3 + input.warp.speed);
    this.hull.whip.rotation.x = calm ? 0 : 0.05 * Math.min(1.5, input.warp.speed);

    this.moveCamera(time, calm, input.warp.speed);
    if (this.bloom) this.bloom.strength = 0.5 + 0.2 * input.warp.intensity;
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  /** Where a point of the cabin lands in the picture (CSS px from its top left). */
  project(x: number, y: number, z: number): { x: number; y: number } {
    this.tmp.set(x, y, z).project(this.camera);
    return {
      x: (this.tmp.x * 0.5 + 0.5) * this.size.width,
      y: (-this.tmp.y * 0.5 + 0.5) * this.size.height,
    };
  }

  /** Everything this scene made, and the WebGL context itself. */
  dispose(): void {
    this.setPilot({ type: 'none' });
    for (const pod of Object.values(this.pods)) pod.dispose();
    this.hull.dispose();
    this.warp.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.bloom?.dispose();
    this.composer?.dispose();
    this.target?.dispose();
    this.environment.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
