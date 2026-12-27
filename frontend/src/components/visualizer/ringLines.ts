// The rings of the calm layout: thin circles behind everything else.
import * as THREE from 'three';

import type { Ring } from './ringLayout';
import type { SceneColors } from './sceneColors';
import { shadeColor } from './shared';

const STEPS = 128;
const RING_SHADE = { token: 'muted-foreground', share: 0.28 } as const;

export class RingLines {
  private drawn: THREE.LineLoop[] = [];
  private key = '';

  constructor(private readonly scene: THREE.Scene) {}

  draw(rings: Ring[], colors: SceneColors) {
    const color = shadeColor(RING_SHADE, colors);
    const key = JSON.stringify([rings, color.getHex()]);
    if (key === this.key) return;
    this.dispose();
    this.key = key;
    for (const { radius, loose } of rings) {
      const geometry = new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: STEPS }, (_, i) => {
          const angle = (i / STEPS) * 2 * Math.PI;
          return new THREE.Vector3(radius * Math.sin(angle), radius * Math.cos(angle), 0);
        })
      );
      const line = new THREE.LineLoop(
        geometry,
        loose
          ? new THREE.LineDashedMaterial({ color, dashSize: 14, gapSize: 14, depthWrite: false })
          : new THREE.LineBasicMaterial({ color, depthWrite: false })
      );
      line.computeLineDistances();
      line.renderOrder = -1;
      this.scene.add(line);
      this.drawn.push(line);
    }
  }

  dispose() {
    for (const line of this.drawn) {
      this.scene.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.drawn = [];
    this.key = '';
  }
}
