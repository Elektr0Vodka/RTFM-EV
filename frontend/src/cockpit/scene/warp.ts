import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  type Material,
} from 'three';

import type { PacketKind } from '../data/packetKinds';
import { css, mix, type CockpitPalette, type Rgb } from './cockpitPalette';

/**
 * What is outside the window. Space with two clouds in the theme's colours, a
 * field of streaks that the ship flies through, one bright streak for each
 * packet the radio hears, and the beacon the ship stops at on a jump.
 *
 * The ship flies toward -z. A streak is a thin quad between two points on a
 * line along z, turned to the camera in the vertex shader.
 */

const STREAK_VERTEX = /* glsl */ `
attribute vec3 aOther;
attribute vec2 aCorner;
attribute vec4 aColour;
attribute float aWidth;
uniform vec2 uViewport;
varying vec4 vColour;
varying vec2 vCorner;
void main() {
  vec4 here = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 there = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vec2 a = here.xy / max(here.w, 0.0001);
  vec2 b = there.xy / max(there.w, 0.0001);
  vec2 dir = (b - a) * uViewport;
  float len = length(dir);
  dir = len > 0.0001 ? dir / len : vec2(0.0, 1.0);
  // The same side of the line for both ends.
  if (aCorner.x > 0.5) dir = -dir;
  vec2 normal = vec2(-dir.y, dir.x);
  // Closer streaks are wider, to a limit. uViewport.y is the picture's height:
  // a streak keeps its share of the picture on a large screen and a small one.
  float px = aWidth * clamp(70.0 / max(here.w, 1.0), 0.6, 3.2) * uViewport.y / 800.0;
  here.xy += normal * aCorner.y * px / uViewport * 2.0 * here.w;
  gl_Position = here;
  vColour = aColour;
  vCorner = aCorner;
}`;

const STREAK_FRAGMENT = /* glsl */ `
precision mediump float;
varying vec4 vColour;
varying vec2 vCorner;
void main() {
  float across = 1.0 - abs(vCorner.y);
  // Bright at the head, fading along the tail; soft at both edges.
  float along = vCorner.x;
  float a = vColour.a * across * across * (0.08 + 0.92 * along * along);
  gl_FragColor = vec4(vColour.rgb * a, 1.0);
  #include <colorspace_fragment>
}`;

interface Streak {
  x: number;
  y: number;
  z: number;
  /** Speed compared with the field (a packet's streak is faster). */
  pace: number;
  width: number;
  r: number;
  g: number;
  b: number;
  /** Peak brightness. */
  level: number;
  /** A packet's streak: it lives once; an ambient one is reused forever. */
  packet: boolean;
  alive: boolean;
}

/** The height the ship flies at: where the view looks from. */
const FLIGHT_Y = 3.9;
/** Where the beacon hangs once the ship has stopped: up and to the left, clear of the instruments. */
const BEACON_X = -16;
const BEACON_Y = FLIGHT_Y + 0.7;
const BEACON_Z = -40;
const FAR_Z = -260;
const NEAR_Z = 3.5;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgbOf = (colour: Rgb): [number, number, number] => [
  ((colour >> 16) & 0xff) / 255,
  ((colour >> 8) & 0xff) / 255,
  (colour & 0xff) / 255,
];

/** How much of the sky the backdrop covers, in radians: wide ahead, less up and down. */
const DOME_WIDTH = (150 * Math.PI) / 180;
const DOME_HEIGHT = (132 * Math.PI) / 180;

/**
 * The far backdrop, painted once per palette: the dark, faint clouds and still
 * stars. The middle of the picture is straight ahead of the ship and is kept
 * the darkest, so the tunnel has somewhere to go.
 */
function paintBackdrop(
  palette: CockpitPalette,
  size: number,
  random: () => number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = css(palette.space);
  ctx.fillRect(0, 0, w, h);
  const cloud = (cx: number, cy: number, radius: number, colour: Rgb, alpha: number) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    g.addColorStop(0, css(colour, alpha));
    g.addColorStop(0.5, css(colour, alpha * 0.4));
    g.addColorStop(1, css(colour, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  };
  ctx.globalCompositeOperation = 'lighter';
  // A band of cloud across the sky, off the middle, and a few loose ones.
  const tilt = 0.32;
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const cx = (0.04 + t * 0.92 + (random() - 0.5) * 0.06) * w;
    const cy = (0.2 + t * tilt + (random() - 0.5) * 0.14) * h;
    cloud(cx, cy, (0.1 + random() * 0.1) * w, i % 2 ? palette.cloudA : palette.cloudB, 0.11);
  }
  for (let i = 0; i < 6; i++) {
    const cx = (random() < 0.5 ? 0.06 + random() * 0.26 : 0.68 + random() * 0.26) * w;
    const cy = (0.55 + random() * 0.4) * h;
    cloud(cx, cy, (0.08 + random() * 0.12) * w, i % 2 ? palette.cloudB : palette.cloudA, 0.09);
  }
  const stars = Math.round(1100 * (size / 1024) ** 1.3);
  for (let i = 0; i < stars; i++) {
    const x = Math.floor(random() * w);
    const y = Math.floor(random() * h);
    const bright = random() ** 4;
    ctx.fillStyle = css(mix(palette.star, palette.cloudA, random() * 0.5), 0.3 + 0.7 * bright);
    ctx.fillRect(x, y, 1, 1);
    if (bright > 0.55) {
      // A few larger ones, with a small cross of light.
      ctx.fillStyle = css(palette.star, 0.3);
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x, y - 1, 1, 3);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

function paintGlow(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, css(0xffffff, 1));
  g.addColorStop(0.18, css(0xffffff, 0.55));
  g.addColorStop(0.5, css(0xffffff, 0.14));
  g.addColorStop(1, css(0xffffff, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return canvas;
}

/**
 * How space moves past the window. `streaks` is the tunnel: the field
 * stretches with the traffic. `stars` keeps the field as short points that
 * drift at a quarter of the pace. `field` is a star field that hardly moves.
 * In all three a packet is one bright streak of its own.
 */
export const WARP_STYLES = ['streaks', 'stars', 'field'] as const;
export type WarpStyle = (typeof WARP_STYLES)[number];

export function warpStyleOf(id: string | undefined): WarpStyle {
  return (WARP_STYLES as readonly string[]).includes(id ?? '') ? (id as WarpStyle) : 'streaks';
}

export interface WarpFieldOptions {
  /** Streaks of the field itself. */
  ambient: number;
  /** Room for packet streaks in flight. */
  packets: number;
  backdropSize: number;
}

export interface WarpFrame {
  dt: number;
  /** Flight speed: 0 stopped, 1 cruise, more on the surge before a drop. */
  speed: number;
  /** 0..1: how full the tunnel is (the smoothed packet rate). */
  intensity: number;
  /** 0..1: the user's setting for how much packets move the scene. */
  gain: number;
  /** Calm: no flying streaks, a slow drift of points. */
  calm: boolean;
  /** 0..1: how much of the beacon is in view. */
  arrival: number;
}

export class WarpField {
  readonly group = new Group();
  private readonly streaks: Streak[] = [];
  private readonly ambientCount: number;
  private readonly geometry = new BufferGeometry();
  private readonly positions: Float32Array;
  private readonly others: Float32Array;
  private readonly colours: Float32Array;
  private readonly widths: Float32Array;
  private readonly material: ShaderMaterial;
  private readonly random = mulberry32(0x57415250);
  private readonly backdrop: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly glow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly glowTexture: CanvasTexture;
  private backdropTexture: CanvasTexture | null = null;
  private readonly backdropSize: number;
  readonly beacon: Group;
  private readonly beaconParts: {
    body: MeshStandardMaterial;
    ring: MeshBasicMaterial;
    lamp: MeshBasicMaterial;
    halo: MeshBasicMaterial;
  };
  private readonly beaconGeometries: BufferGeometry[] = [];
  private palette: CockpitPalette | null = null;
  private spin = 0;
  /** Smoothed length of a streak, so a change of speed never snaps. */
  private stretch = 0;
  private style: WarpStyle = 'streaks';

  constructor(options: WarpFieldOptions) {
    this.ambientCount = options.ambient;
    this.backdropSize = options.backdropSize;
    const total = options.ambient + options.packets;
    for (let i = 0; i < total; i++) {
      const packet = i >= options.ambient;
      const streak: Streak = {
        x: 0,
        y: 0,
        z: 0,
        pace: 1,
        width: 1,
        r: 1,
        g: 1,
        b: 1,
        level: 0,
        packet,
        alive: !packet,
      };
      if (!packet) this.place(streak, true);
      this.streaks.push(streak);
    }

    this.positions = new Float32Array(total * 4 * 3);
    this.others = new Float32Array(total * 4 * 3);
    this.colours = new Float32Array(total * 4 * 4);
    this.widths = new Float32Array(total * 4);
    const corners = new Float32Array(total * 4 * 2);
    const indices: number[] = [];
    for (let i = 0; i < total; i++) {
      // tail-left, tail-right, head-left, head-right
      corners.set([0, -1, 0, 1, 1, -1, 1, 1], i * 8);
      const v = i * 4;
      indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    // A plain BufferAttribute keeps this array (Float32BufferAttribute copies it).
    const dynamic = (array: Float32Array, size: number) => {
      const attribute = new BufferAttribute(array, size);
      attribute.setUsage(DynamicDrawUsage);
      return attribute;
    };
    this.geometry.setAttribute('position', dynamic(this.positions, 3));
    this.geometry.setAttribute('aOther', dynamic(this.others, 3));
    this.geometry.setAttribute('aColour', dynamic(this.colours, 4));
    this.geometry.setAttribute('aWidth', dynamic(this.widths, 1));
    this.geometry.setAttribute('aCorner', new BufferAttribute(corners, 2));
    this.geometry.setIndex(indices);
    this.material = new ShaderMaterial({
      vertexShader: STREAK_VERTEX,
      fragmentShader: STREAK_FRAGMENT,
      uniforms: { uViewport: { value: new Vector2(1, 1) } },
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      // The quads are turned to the camera in the shader; their winding is not kept.
      side: DoubleSide,
    });
    const mesh = new Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;

    // Part of a sphere, ahead of the ship: the picture is spent where the view looks.
    this.backdrop = new Mesh(
      new SphereGeometry(
        900,
        40,
        24,
        Math.PI - DOME_WIDTH / 2,
        DOME_WIDTH,
        Math.PI / 2 - DOME_HEIGHT * 0.56,
        DOME_HEIGHT
      ),
      new MeshBasicMaterial({ side: BackSide, depthWrite: false, toneMapped: false, fog: false })
    );
    // The middle of the picture straight ahead of the ship.
    this.backdrop.rotation.y = Math.PI / 2;
    this.backdrop.renderOrder = 0;

    this.glowTexture = new CanvasTexture(paintGlow());
    this.glow = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({
        map: this.glowTexture,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.glow.position.set(0, FLIGHT_Y, -700);
    this.glow.renderOrder = 1;

    // The beacon: what a node looks like from the ship.
    this.beacon = new Group();
    const basic = (opacity = 1) =>
      new MeshBasicMaterial({ transparent: true, opacity, toneMapped: false, depthWrite: false });
    // The body takes the cabin's lights, so its facets show.
    const body = new MeshStandardMaterial({
      transparent: true,
      flatShading: true,
      roughness: 0.5,
      metalness: 0.3,
      depthWrite: false,
    });
    this.beaconParts = { body, ring: basic(), lamp: basic(), halo: basic() };
    this.beaconParts.halo.map = this.glowTexture;
    this.beaconParts.halo.blending = AdditiveBlending;
    const part = <T extends BufferGeometry>(geometry: T, material: Material) => {
      this.beaconGeometries.push(geometry);
      const m = new Mesh(geometry, material);
      this.beacon.add(m);
      return m;
    };
    part(new OctahedronGeometry(1.5, 0), this.beaconParts.body).scale.set(1, 1.5, 1);
    const ringA = part(new TorusGeometry(2.8, 0.09, 6, 48), this.beaconParts.ring);
    ringA.rotation.x = Math.PI / 2;
    ringA.name = 'ring-a';
    const ringB = part(new TorusGeometry(3.7, 0.05, 6, 48), this.beaconParts.ring);
    ringB.rotation.x = Math.PI / 2;
    ringB.name = 'ring-b';
    const mast = part(new CylinderGeometry(0.07, 0.07, 4.4, 6), this.beaconParts.ring);
    mast.position.y = 3.6;
    const dish = part(new ConeGeometry(0.75, 0.55, 14, 1, true), this.beaconParts.ring);
    dish.position.set(0, -2.6, 0);
    part(new SphereGeometry(0.28, 12, 10), this.beaconParts.lamp).position.y = 5.9;
    const halo = part(new PlaneGeometry(11, 11), this.beaconParts.halo);
    halo.renderOrder = 1;
    halo.name = 'halo';
    this.beacon.position.set(BEACON_X, BEACON_Y, BEACON_Z);
    this.beacon.scale.setScalar(1.15);
    // Drawn from the first frame, fully see-through: its shaders are then ready
    // when it first shows, instead of holding a frame up at the first jump.
    for (const material of Object.values(this.beaconParts)) material.opacity = 0;
    this.beacon.renderOrder = 1;

    this.group.add(this.backdrop, this.glow, this.beacon, mesh);
  }

  setPalette(palette: CockpitPalette): void {
    this.palette = palette;
    this.backdropTexture?.dispose();
    const texture = new CanvasTexture(
      paintBackdrop(palette, this.backdropSize, mulberry32(0x53544152))
    );
    texture.colorSpace = SRGBColorSpace;
    this.backdropTexture = texture;
    this.backdrop.material.map = texture;
    this.backdrop.material.needsUpdate = true;
    this.glow.material.color.set(mix(palette.cloudA, palette.star, 0.55));
    this.beaconParts.body.color.set(mix(palette.trim, palette.star, 0.35));
    this.beaconParts.ring.color.set(palette.glow);
    this.beaconParts.lamp.color.set(palette.star);
    this.beaconParts.halo.color.set(palette.glow);
    const [r, g, b] = rgbOf(palette.star);
    for (let i = 0; i < this.ambientCount; i++) {
      const s = this.streaks[i];
      // A few of the field's streaks carry the clouds' colour.
      const tint = i % 5 === 0 ? rgbOf(mix(palette.star, palette.cloudA, 0.6)) : [r, g, b];
      [s.r, s.g, s.b] = tint;
    }
  }

  setStyle(style: WarpStyle): void {
    this.style = style;
  }

  setViewport(width: number, height: number): void {
    (this.material.uniforms.uViewport.value as Vector2).set(width, height);
  }

  /** Put a streak somewhere in the tube round the flight path. */
  private place(streak: Streak, anywhere: boolean): void {
    const angle = this.random() * Math.PI * 2;
    const near = streak.packet;
    const radius = near ? 6 + this.random() * 15 : 7 + this.random() ** 0.7 * 60;
    streak.x = Math.cos(angle) * radius;
    // The flight path runs at the height of the view, so the tunnel ends where it looks.
    streak.y = FLIGHT_Y + Math.sin(angle) * radius * (near ? 0.8 : 0.85);
    streak.z = anywhere ? FAR_Z + this.random() * (NEAR_Z - FAR_Z) : FAR_Z - this.random() * 30;
    if (!near) {
      streak.pace = 0.55 + this.random() * 0.9;
      streak.width = 1.0 + this.random() * 1.1;
      streak.level = 0.3 + this.random() ** 2 * 0.6;
    }
  }

  /** A packet was heard: one streak of its kind's colour, as bright as it was heard. */
  spawn(kind: PacketKind, brightness: number): void {
    if (!this.palette) return;
    const streak = this.streaks.find((s) => s.packet && !s.alive);
    if (!streak) return;
    this.place(streak, false);
    streak.z = FAR_Z * (0.55 + this.random() * 0.3);
    [streak.r, streak.g, streak.b] = rgbOf(this.palette.streaks[kind]);
    streak.level = 0.55 + 0.75 * brightness;
    streak.width = 2.6 + 2.2 * brightness;
    streak.pace = 1.3 + this.random() * 0.5;
    streak.alive = true;
  }

  step(frame: WarpFrame): void {
    const { dt, calm } = frame;
    const push = frame.intensity * frame.gain;
    // Units a second: a quiet mesh drifts, a busy one is full warp.
    const tunnelSpeed = (13 + 210 * push) * frame.speed + 0.8;
    const still = calm || this.style === 'field';
    const fieldSpeed = still ? 2 : this.style === 'stars' ? tunnelSpeed * 0.25 + 1 : tunnelSpeed;
    const wantStretch = still
      ? 0
      : this.style === 'stars'
        ? Math.min(2.2, fieldSpeed * 0.05)
        : Math.min(30, fieldSpeed * 0.09);
    this.stretch += (wantStretch - this.stretch) * (1 - Math.exp(-dt * 2.5));
    // How many of the field's streaks show: more as the tunnel fills.
    const shown = calm ? 0.5 : 0.4 + 0.6 * Math.min(1, push * 1.5);

    for (let i = 0; i < this.streaks.length; i++) {
      const s = this.streaks[i];
      const v = i * 4;
      if (!s.alive || (calm && s.packet)) {
        if (calm && s.packet) s.alive = false;
        for (let k = 0; k < 4; k++) this.colours[(v + k) * 4 + 3] = 0;
        continue;
      }
      const speed = s.packet
        ? Math.max(75, tunnelSpeed * 1.3) * s.pace * Math.max(0.05, frame.speed)
        : fieldSpeed * s.pace;
      s.z += speed * dt;
      if (s.z > NEAR_Z) {
        if (s.packet) {
          s.alive = false;
          for (let k = 0; k < 4; k++) this.colours[(v + k) * 4 + 3] = 0;
          continue;
        }
        this.place(s, false);
      }
      const length = s.packet
        ? Math.max(4, Math.min(40, speed * 0.13))
        : Math.max(0.5, this.stretch * s.pace);
      // Fade in from the far end and out just before it passes the canopy.
      const fadeIn = Math.min(1, (s.z - FAR_Z) / 60);
      const fadeOut = Math.min(1, (NEAR_Z - s.z) / 6);
      // The field thins out and fills up one streak at a time, each fading.
      const hidden = s.packet ? 1 : Math.max(0, Math.min(1, (shown - i / this.ambientCount) * 12));
      const alpha = Math.max(0, s.level * fadeIn * fadeOut * hidden);
      for (let k = 0; k < 4; k++) {
        const head = k >= 2;
        const p = (v + k) * 3;
        this.positions[p] = s.x;
        this.positions[p + 1] = s.y;
        this.positions[p + 2] = head ? s.z : s.z - length;
        this.others[p] = s.x;
        this.others[p + 1] = s.y;
        this.others[p + 2] = head ? s.z - length : s.z;
        const c = (v + k) * 4;
        this.colours[c] = s.r;
        this.colours[c + 1] = s.g;
        this.colours[c + 2] = s.b;
        this.colours[c + 3] = alpha;
        this.widths[v + k] = s.width;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aOther.needsUpdate = true;
    this.geometry.attributes.aColour.needsUpdate = true;
    this.geometry.attributes.aWidth.needsUpdate = true;

    // The light at the end of the tunnel grows with the traffic.
    const size = 150 + 420 * push * (calm ? 0.3 : 1);
    this.glow.scale.set(size, size, 1);
    this.glow.material.opacity = 0.2 + 0.5 * push * (calm ? 0.3 : Math.min(1, frame.speed));

    // The beacon comes up out of the dark as the ship drops out of warp.
    const a = frame.arrival;
    {
      if (!calm) this.spin += dt * 0.35;
      const depth = calm ? 0 : (1 - a) * 150;
      this.beacon.position.set(BEACON_X - (1 - a) * 6, BEACON_Y, BEACON_Z - depth);
      this.beacon.rotation.y = this.spin * 0.4;
      const ringA = this.beacon.getObjectByName('ring-a');
      const ringB = this.beacon.getObjectByName('ring-b');
      if (ringA) ringA.rotation.z = this.spin;
      if (ringB) ringB.rotation.z = -this.spin * 0.6;
      const halo = this.beacon.getObjectByName('halo');
      if (halo) halo.rotation.y = -this.beacon.rotation.y;
      this.beaconParts.body.opacity = a;
      this.beaconParts.ring.opacity = a * 0.9;
      this.beaconParts.lamp.opacity = a;
      this.beaconParts.halo.opacity = a * 0.32;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.backdrop.geometry.dispose();
    this.backdrop.material.dispose();
    this.backdropTexture?.dispose();
    this.glow.geometry.dispose();
    this.glow.material.dispose();
    this.glowTexture.dispose();
    for (const geometry of this.beaconGeometries) geometry.dispose();
    for (const material of Object.values(this.beaconParts)) material.dispose();
  }
}
