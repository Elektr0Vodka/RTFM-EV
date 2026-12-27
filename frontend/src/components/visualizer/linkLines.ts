// The links as drawn: lines of a chosen width, which plain WebGL lines cannot have,
// in one object per width and style, with a colour per link.
import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';

import { growFloat32Buffer } from './shared';

/** Of a guess, in pixels: they stay this size however far the graph is zoomed out. */
const DASH_PX = 7;
const GAP_PX = 5;
/** Part of its width that a line keeps however far the graph is zoomed out. */
const THINNEST = 0.55;

interface LineLook {
  width: number;
  dashed: boolean;
  /** Higher is drawn over lower. */
  order: number;
}

class LineSet {
  readonly object: LineSegments2;
  private positions: Float32Array = new Float32Array(0);
  private colors: Float32Array = new Float32Array(0);
  private lengths: Float32Array = new Float32Array(0);
  private count = 0;

  constructor(private readonly look: LineLook) {
    const material = new LineMaterial({
      linewidth: look.width,
      vertexColors: true,
      dashed: look.dashed,
      dashSize: DASH_PX,
      gapSize: GAP_PX,
      // Drawn after the nodes and tested against them, but never in each other's way.
      transparent: true,
      depthWrite: false,
    });
    this.object = new LineSegments2(new LineSegmentsGeometry(), material);
    this.object.frustumCulled = false;
    this.object.renderOrder = look.order;
  }

  clear() {
    this.count = 0;
  }

  add(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color) {
    const at = this.count * 6;
    if (this.positions.length < at + 6) this.grow(at + 6);
    from.toArray(this.positions, at);
    to.toArray(this.positions, at + 3);
    color.toArray(this.colors, at);
    color.toArray(this.colors, at + 3);
    this.lengths[this.count * 2 + 1] = from.distanceTo(to);
    this.count++;
  }

  private grow(needed: number) {
    const { geometry } = this.object;
    // Frees what the old, smaller buffers hold on the graphics card.
    geometry.dispose();
    const bigger = (old: Float32Array, length: number) => {
      const next = growFloat32Buffer(old, length);
      next.set(old);
      return next;
    };
    const attribute = (names: [string, string], values: Float32Array, size: number) => {
      const buffer = new THREE.InstancedInterleavedBuffer(values, size * 2, 1);
      buffer.setUsage(THREE.DynamicDrawUsage);
      names.forEach((name, i) =>
        geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, i * size))
      );
    };
    this.positions = bigger(this.positions, needed);
    this.colors = bigger(this.colors, needed);
    // As many lines as the positions have room for now, not as many as were asked for.
    this.lengths = bigger(this.lengths, this.positions.length / 3);
    attribute(['instanceStart', 'instanceEnd'], this.positions, 3);
    attribute(['instanceColorStart', 'instanceColorEnd'], this.colors, 3);
    attribute(['instanceDistanceStart', 'instanceDistanceEnd'], this.lengths, 1);
  }

  finish(pixelsPerUnit: number) {
    const { geometry, material } = this.object;
    this.object.visible = this.count > 0;
    geometry.instanceCount = this.count;
    if (this.count === 0) return;
    for (const name of ['instanceStart', 'instanceColorStart', 'instanceDistanceStart']) {
      (geometry.getAttribute(name) as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
    }
    // From afar the lines are close together, so all of them get thinner.
    material.linewidth = this.look.width * THREE.MathUtils.clamp(0.4 + pixelsPerUnit, THINNEST, 1);
    if (this.look.dashed) material.dashScale = pixelsPerUnit;
  }

  dispose() {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

export class LinkLines {
  private readonly sets = new Map<string, LineSet>();

  constructor(private readonly scene: THREE.Scene) {}

  begin() {
    for (const set of this.sets.values()) set.clear();
  }

  add(look: LineLook, from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color) {
    const key = `${look.order}|${look.width}|${look.dashed}`;
    let set = this.sets.get(key);
    if (!set) {
      set = new LineSet(look);
      this.sets.set(key, set);
      this.scene.add(set.object);
    }
    set.add(from, to, color);
  }

  /** `pixelsPerUnit`: on screen, at the middle of what the camera looks at. */
  finish(pixelsPerUnit: number) {
    for (const set of this.sets.values()) set.finish(pixelsPerUnit);
  }

  dispose() {
    for (const set of this.sets.values()) {
      this.scene.remove(set.object);
      set.dispose();
    }
    this.sets.clear();
  }
}
