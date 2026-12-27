// The nodes: all of them in one draw, each a flat mark that faces the camera. The shapes
// are worked out per pixel (distance to the outline), so they are sharp at any size.
import * as THREE from 'three';

import { NODE_ROLES, SHAPES, type NodeRole } from './nodeRoles';
import type { Rgb } from './sceneColors';
import { growFloat32Buffer } from './shared';

const n = (value: number) => value.toFixed(4);
const { square, openRing, self } = SHAPES;
/** The farthest that any shape reaches, on the scale of SHAPES. */
const REACH = Math.max(SHAPES.triangle, SHAPES.diamond, square.half * Math.SQRT2);
/** Pixels of background around a mark, so that a line does not run into its shape. */
const RIM = 1.5;
/** The ring around the node pointed at or tapped: how far off the mark, and how wide. */
const HALO = { off: 3, width: 2 };

const VERTEX = `
  attribute vec3 tint;
  attribute vec3 look;
  uniform float ratio;
  varying vec3 vTint;
  varying vec3 vLook;
  varying float vHalf;
  void main() {
    vTint = tint;
    vLook = vec3(look.x * ratio, look.yz);
    vHalf = vLook.x * ${n(REACH)} + (${n(RIM)} + look.z * ${n(HALO.off + HALO.width)} + 1.0) * ratio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = 2.0 * vHalf;
  }`;

// Colours are the bytes that end up on the page, so they are mixed as CSS mixes them.
const FRAGMENT = `
  uniform vec3 back;
  uniform vec3 accent;
  uniform float ratio;
  varying vec3 vTint;
  varying vec3 vLook;
  varying float vHalf;
  float inside(float d) { return clamp(0.5 - d, 0.0, 1.0); }
  float around(float len, float radius, float halfWidth) { return abs(len - radius) - halfWidth; }
  void main() {
    vec2 p = (gl_PointCoord * 2.0 - 1.0) * vHalf;
    p.y = -p.y;
    float r = vLook.x;
    float len = length(p);
    float outline = len - r;
    float mark = outline;
    int shape = int(vLook.y + 0.5);
    if (shape == ${NODE_ROLES.indexOf('companion')}) {
      float corner = r * ${n(square.corner)};
      vec2 q = abs(p) - (r * ${n(square.half)} - corner);
      mark = outline = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
    } else if (shape == ${NODE_ROLES.indexOf('room')}) {
      mark = outline = (abs(p.x) + abs(p.y) - r * ${n(SHAPES.diamond)}) * 0.70711;
    } else if (shape == ${NODE_ROLES.indexOf('sensor')}) {
      float side = r * ${n(SHAPES.triangle / 2)};
      mark = outline = max(-p.y, abs(p.x) * 0.86603 + p.y * 0.5) - side;
    } else if (shape == ${NODE_ROLES.indexOf('unknown')}) {
      mark = around(len, r * ${n(openRing.radius)}, r * ${n(openRing.half)});
    } else if (shape == ${NODE_ROLES.indexOf('self')}) {
      mark = min(len - r * ${n(self.dot)}, around(len, r * ${n(self.radius)}, r * ${n(self.half)}));
    }
    vec3 color = mix(back, vTint, inside(mark));
    float alpha = inside(outline - ${n(RIM)} * ratio);
    if (vLook.z > 0.5) {
      float reach = r * ${n(REACH)} + ${n(HALO.off + HALO.width / 2)} * ratio;
      float halo = inside(around(len, reach, ${n(HALO.width / 2)} * ratio));
      color = mix(color, accent, halo);
      alpha = max(alpha, halo);
    }
    if (alpha <= 0.0) discard;
    gl_FragColor = vec4(color, alpha);
  }`;

export interface MarkLook {
  role: NodeRole;
  color: Rgb;
  /** Radius on the screen, in CSS pixels. */
  radius: number;
  active: boolean;
}

export class NodeMarks {
  readonly object: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private places: Float32Array = new Float32Array(0);
  private tints: Float32Array = new Float32Array(0);
  private looks: Float32Array = new Float32Array(0);
  private count = 0;

  constructor(
    private readonly scene: THREE.Scene,
    order: number
  ) {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ratio: { value: 1 },
        back: { value: new THREE.Vector3() },
        accent: { value: new THREE.Vector3() },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.object = new THREE.Points(new THREE.BufferGeometry(), material);
    this.object.frustumCulled = false;
    this.object.renderOrder = order;
    scene.add(this.object);
  }

  begin(colors: { background: Rgb; active: Rgb }, pixelRatio: number) {
    this.count = 0;
    const { back, accent, ratio } = this.object.material.uniforms;
    (back.value as THREE.Vector3).fromArray(colors.background);
    (accent.value as THREE.Vector3).fromArray(colors.active);
    ratio.value = pixelRatio;
  }

  /** A later one is drawn over an earlier one. */
  add(at: THREE.Vector3, { role, color, radius, active }: MarkLook) {
    const i = this.count * 3;
    if (i + 3 > this.places.length) {
      const bigger = (old: Float32Array) => {
        const next = growFloat32Buffer(old, i + 3);
        next.set(old);
        return next;
      };
      this.places = bigger(this.places);
      this.tints = bigger(this.tints);
      this.looks = bigger(this.looks);
      for (const [name, values] of [
        ['position', this.places],
        ['tint', this.tints],
        ['look', this.looks],
      ] as const) {
        const attribute = new THREE.BufferAttribute(values, 3).setUsage(THREE.DynamicDrawUsage);
        this.object.geometry.setAttribute(name, attribute);
      }
    }
    at.toArray(this.places, i);
    this.tints.set(color, i);
    this.looks.set([radius, NODE_ROLES.indexOf(role), active ? 1 : 0], i);
    this.count++;
  }

  finish() {
    const { geometry } = this.object;
    for (const name of ['position', 'tint', 'look']) {
      const attribute = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (attribute) attribute.needsUpdate = true;
    }
    geometry.setDrawRange(0, this.count);
    this.object.visible = this.count > 0;
  }

  dispose() {
    this.scene.remove(this.object);
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
