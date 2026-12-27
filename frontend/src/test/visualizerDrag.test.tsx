import { act, renderHook } from '@testing-library/react';
import type { Camera } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useVisualizer3DScene } from '../components/visualizer/useVisualizer3DScene';
import type { VisualizerData3D } from '../components/visualizer/useVisualizerData3D';

// The real scene and its real mouse and touch controls. Only the drawing itself,
// which needs WebGL, is replaced.
const drawn = vi.hoisted(() => ({
  camera: null as Camera | null,
  canvas: null as HTMLCanvasElement | null,
}));
vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');
  class WebGLRenderer {
    domElement = document.createElement('canvas');
    constructor() {
      Object.defineProperties(this.domElement, {
        clientWidth: { value: 1000 },
        clientHeight: { value: 700 },
        setPointerCapture: { value: () => {} },
        releasePointerCapture: { value: () => {} },
      });
      drawn.canvas = this.domElement;
    }
    setPixelRatio() {}
    setSize() {}
    dispose() {}
    render(_scene: unknown, camera: Camera) {
      drawn.camera = camera;
    }
  }
  return { ...actual, WebGLRenderer };
});

let frames: FrameRequestCallback[] = [];
const frame = (count = 1) =>
  act(() => {
    for (let i = 0; i < count; i++) for (const run of frames.splice(0)) run(0);
  });

function send(type: string, x: number, pointerType: string, pointerId = 1) {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, {
    pointerId,
    pointerType,
    button: 0,
    clientX: x,
    clientY: 350,
    pageX: x,
    pageY: 350,
  });
  act(() => void drawn.canvas!.dispatchEvent(event));
}

const at = () => drawn.camera!.position.clone();

function openScene() {
  const container = document.createElement('div');
  document.body.append(container);
  Object.defineProperty(container, 'clientWidth', { value: 1000 });
  container.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 1000, height: 700 }) as DOMRect;
  const node = (id: string, x: number, y: number) => [id, { id, type: 'repeater', name: id, x, y }];
  const data = {
    nodes: new Map([node('a', 400, 300), node('b', -400, -300)] as [string, object][]),
    links: new Map(),
    particles: [],
    litLinks: new Map(),
    isMoving: () => false,
    canonicalNeighborIds: new Map(),
  } as unknown as VisualizerData3D;
  const containerRef = { current: container };
  const view = renderHook(() =>
    useVisualizer3DScene({
      containerRef,
      data,
      autoOrbit: false,
      threeD: false,
      reducedMotion: false,
    })
  );
  frame(200);
  return view;
}

/** 300 pixels in 30 frames, and then held still for 30 more. */
function drag(pointerType: string) {
  send('pointerdown', 300, pointerType);
  for (let x = 310; x <= 600; x += 10) {
    send('pointermove', x, pointerType);
    frame();
  }
  frame(30);
  const held = at();
  send('pointerup', 600, pointerType);
  frame(60);
  return held;
}

describe('moving the fitted graph', () => {
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    );
    HTMLCanvasElement.prototype.getContext = (() => ({
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {},
    })) as never;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it.each(['mouse', 'touch'])('follows the very first drag, by %s', (pointerType) => {
    openScene();
    const start = at();
    const first = drag(pointerType);
    expect(Math.abs(first.x - start.x)).toBeGreaterThan(200);
    // It stays where it was put.
    expect(at().distanceTo(first)).toBeLessThan(5);
    // And the next drag goes just as far.
    const second = drag(pointerType);
    expect(Math.abs(second.x - first.x)).toBeCloseTo(Math.abs(first.x - start.x), -1);
  });

  it('follows the first drag after Fit as well', () => {
    const { result } = openScene();
    const start = at();
    drag('mouse');
    act(() => result.current.fit());
    frame(200);
    expect(at().distanceTo(start)).toBeLessThan(2);
    expect(Math.abs(drag('mouse').x - start.x)).toBeGreaterThan(200);
  });

  it('keeps a move made before a second finger came down', () => {
    openScene();
    const start = at();
    send('pointerdown', 300, 'touch', 1);
    for (let x = 310; x <= 500; x += 10) {
      send('pointermove', x, 'touch', 1);
      frame();
    }
    send('pointerdown', 700, 'touch', 2);
    send('pointerup', 700, 'touch', 2);
    send('pointerup', 500, 'touch', 1);
    frame(200);
    expect(Math.abs(at().x - start.x)).toBeGreaterThan(100);
  });

  it('goes on fitting after a click that moved nothing', () => {
    const { result } = openScene();
    const start = at();
    drag('mouse');
    act(() => result.current.fit());
    send('pointerdown', 300, 'mouse');
    frame(5);
    send('pointerup', 300, 'mouse');
    frame(200);
    expect(at().distanceTo(start)).toBeLessThan(2);
  });
});
