import * as THREE from 'three';
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { describe, expect, it } from 'vitest';

import { LinkLines } from '../components/visualizer/linkLines';

const white = new THREE.Color(1, 1, 1);
const look = { width: 1, dashed: true, order: 0 };

function draw(scene: THREE.Scene, lines: LinkLines, count: number) {
  lines.begin();
  for (let i = 1; i <= count; i++) {
    lines.add(look, new THREE.Vector3(), new THREE.Vector3(i, 0, 0), white);
  }
  lines.finish(2);
  return scene.children[0] as LineSegments2;
}

describe('LinkLines', () => {
  it('has room for every line in every buffer, however many there are', () => {
    for (let count = 1; count <= 60; count++) {
      const scene = new THREE.Scene();
      const { geometry } = draw(scene, new LinkLines(scene), count);
      expect(geometry.instanceCount).toBe(count);
      for (const name of ['instanceStart', 'instanceColorStart', 'instanceDistanceStart']) {
        expect(geometry.getAttribute(name).count).toBeGreaterThanOrEqual(count);
      }
      expect(geometry.getAttribute('instanceDistanceEnd').getX(count - 1)).toBe(count);
      expect(geometry.getAttribute('instanceEnd').getX(count - 1)).toBe(count);
    }
  });

  it('keeps the lines of a round apart by look, and hides a look without lines', () => {
    const scene = new THREE.Scene();
    const lines = new LinkLines(scene);
    draw(scene, lines, 3);
    lines.begin();
    lines.add(
      { width: 3, dashed: false, order: 1 },
      new THREE.Vector3(),
      new THREE.Vector3(),
      white
    );
    lines.finish(1);
    expect(scene.children.map((set) => set.visible)).toEqual([false, true]);
    lines.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
