import { fireEvent, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PacketVisualizer3D } from '../components/PacketVisualizer3D';
import { fitView } from '../components/visualizer/useVisualizer3DScene';
import { readSceneColors } from '../components/visualizer/shared';
import type { RadioConfig, RawPacket } from '../types';

const clearActiveNode = vi.hoisted(() => vi.fn());
const fit = vi.hoisted(() => vi.fn());
// The scene itself needs WebGL, which jsdom does not provide.
vi.mock('../components/visualizer/useVisualizer3DScene', async () => {
  const actual = await vi.importActual<
    typeof import('../components/visualizer/useVisualizer3DScene')
  >('../components/visualizer/useVisualizer3DScene');
  return {
    ...actual,
    useVisualizer3DScene: () => ({
      hoveredNodeId: null,
      hoveredNeighborIds: [],
      pinnedNodeId: null,
      clearActiveNode,
      fit,
    }),
  };
});
vi.mock('../api', () => ({
  api: {
    getRepeaterAdvertPaths: () => Promise.resolve([]),
    listPartialResolutions: () => Promise.resolve([]),
  },
}));

/** Every point on the screen, in -1 to 1 from edge to edge, seen by a fitted camera. */
function onScreen(points: THREE.Vector3[], w: number, h: number, threeD: boolean) {
  const camera = new THREE.PerspectiveCamera(60, w / h, 1, 20_000);
  const { center, distance } = fitView(points, camera, h, threeD);
  camera.position.copy(center).add(new THREE.Vector3(0, 0, distance));
  camera.lookAt(center);
  camera.updateMatrixWorld();
  return points.map((p) => p.clone().project(camera));
}

describe('fitView', () => {
  const wide = [new THREE.Vector3(-900, 40, 0), new THREE.Vector3(1200, -80, 0)];
  const tall = [new THREE.Vector3(10, 700, 0), new THREE.Vector3(-30, -650, 0)];
  const deep = [new THREE.Vector3(0, 0, 500), new THREE.Vector3(400, 300, -500)];

  it.each([
    ['wide, on a desktop', wide, 1100, 700, false],
    ['wide, on a phone', wide, 390, 600, false],
    ['tall, on a desktop', tall, 1100, 700, false],
    ['deep, in 3D', deep, 1100, 700, true],
    ['deep, in 3D on a phone', deep, 390, 600, true],
  ])('has every node in view, with room for labels: %s', (_name, points, w, h, threeD) => {
    for (const p of onScreen(points, w, h, threeD)) {
      expect(Math.abs(p.x)).toBeLessThan(1 - 40 / w);
      expect(Math.abs(p.y)).toBeLessThan(1 - 40 / h);
    }
  });

  it('fills the view in 3D too, from every side', () => {
    const ball: THREE.Vector3[] = [];
    for (let i = 0; i < 300; i++) {
      const up = 1 - (2 * i) / 299;
      const around = i * 2.4;
      const flat = Math.sqrt(1 - up * up);
      ball.push(new THREE.Vector3(Math.cos(around) * flat, up, Math.sin(around) * flat));
    }
    ball.forEach((p) => p.multiplyScalar(500));
    const seen = onScreen(ball, 900, 750, true);
    const top = Math.max(...seen.map((p) => Math.abs(p.y)));
    expect(top).toBeGreaterThan(0.8);
    expect(top).toBeLessThan(1 - 40 / 750);
  });

  it('does not blow up a graph of one node', () => {
    expect(fitView([new THREE.Vector3()], { fov: 60, aspect: 1 }, 600, false).distance).toBe(300);
  });
});

describe('scene colours', () => {
  afterEach(() => document.documentElement.removeAttribute('style'));
  it('follow the theme, in a form three.js reads', () => {
    const root = document.documentElement.style;
    root.setProperty('--background', '40 20% 97%');
    root.setProperty('--foreground', '220 30% 12%');
    root.setProperty('--muted-foreground', '220 10% 40%');
    const colors = readSceneColors();
    expect(
      new THREE.Color(colors.background).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l
    ).toBeCloseTo(0.97);
    expect(
      new THREE.Color(colors.text).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l
    ).toBeCloseTo(0.12);
  });
});

describe('the line that says whose view it is', () => {
  const config = { name: 'Base', public_key: 'f0'.repeat(32) } as unknown as RadioConfig;
  const packet = (ageSec: number) =>
    ({
      id: 1,
      observation_id: 1,
      data: '0d0001020304',
      timestamp: Date.now() / 1000 - ageSec,
    }) as unknown as RawPacket;
  const line = () => screen.getByTestId('visualizer-scope').textContent;
  const open = (packets: RawPacket[]) =>
    render(<PacketVisualizer3D packets={packets} contacts={[]} config={config} />);

  beforeEach(() => localStorage.clear());

  it('names the radio and the window once the page goes back that far', () => {
    open([packet(3600)]);
    expect(line()).toBe('What Base heard in the last 5 min. This is not the whole mesh.');
  });

  it('gives the real start when the packets do not go back that far', () => {
    open([packet(60)]);
    expect(line()).toMatch(/^What Base heard since .*\d:\d\d.*not the whole mesh\.$/);
  });

  it('starts at the click after Clear & reset, closes the card and fits the view', () => {
    open([packet(3600)]);
    fireEvent.click(screen.getByRole('button', { name: 'Clear & reset' }));
    expect(line()).toMatch(/^What Base heard since/);
    expect(clearActiveNode).toHaveBeenCalled();
    expect(fit).toHaveBeenCalled();
  });
});
