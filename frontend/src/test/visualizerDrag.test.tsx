import { act, renderHook } from '@testing-library/react';
import {
  Vector3,
  type BufferGeometry,
  type Camera,
  type Color,
  type Points,
  type Scene,
} from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readSceneColors, type SceneColors } from '../components/visualizer/sceneColors';
import {
  freeOfCard,
  nodeAt,
  useVisualizer3DScene,
} from '../components/visualizer/useVisualizer3DScene';
import type { VisualizerData3D } from '../components/visualizer/useVisualizerData3D';

// The real scene and its real mouse and touch controls. Only the drawing itself,
// which needs WebGL, is replaced.
const drawn = vi.hoisted(() => ({
  camera: null as Camera | null,
  canvas: null as HTMLCanvasElement | null,
  scene: null as Scene | null,
  renders: 0,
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
    getPixelRatio() {
      return 1;
    }
    setSize() {}
    dispose() {}
    render(scene: Scene, camera: Camera) {
      drawn.camera = camera;
      drawn.scene = scene;
      drawn.renders++;
    }
  }
  return { ...actual, WebGLRenderer };
});

let frames: FrameRequestCallback[] = [];
let clock = 0;
/** `ms`: how long each frame takes, for what moves by the clock. */
const frame = (count = 1, ms = 0) =>
  act(() => {
    for (let i = 0; i < count; i++) {
      clock += ms;
      for (const run of frames.splice(0)) run(clock);
    }
  });

function send(type: string, x: number, pointerType: string, pointerId = 1, y = 350) {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, {
    pointerId,
    pointerType,
    button: 0,
    clientX: x,
    clientY: y,
    pageX: x,
    pageY: y,
  });
  act(() => void drawn.canvas!.dispatchEvent(event));
}

const at = () => drawn.camera!.position.clone();

const roleOf = () => 'repeater' as const;

function openScene({ autoOrbit = false, threeD = false, steadyNames = false } = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  Object.defineProperty(container, 'clientWidth', { value: 1000 });
  container.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 1000, height: 700 }) as DOMRect;
  const node = (id: string, x: number, y: number) => [id, { id, type: 'repeater', name: id, x, y }];
  const data = {
    nodes: new Map([node('a', 400, 300), node('b', -400, -300), node('c', 400, -300)] as [
      string,
      object,
    ][]),
    links: new Map([['a->b', { source: 'a', target: 'b', count: 3, isGuess: false }]]),
    particles: [],
    litLinks: new Map(),
    moment: { version: 0, drawn: 0 },
    rings: [],
    folded: new Map(),
    isMoving: () => false,
    canonicalNeighborIds: new Map(),
  } as unknown as VisualizerData3D;
  const containerRef = { current: container };
  const view = renderHook(
    ({ colors }: { colors: SceneColors }) =>
      useVisualizer3DScene({
        containerRef,
        data,
        colors,
        roleOf,
        autoOrbit,
        threeD,
        steadyNames,
        reducedMotion: false,
        ringLabel: String,
      }),
    { initialProps: { colors: readSceneColors() } }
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
      measureText: (text: string) => ({ width: 6 * text.length }),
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

describe('the orbit', () => {
  beforeEach(() => {
    frames = [];
    clock = performance.now();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const angle = () => Math.atan2(at().x, at().z);
  const turned = (from: number) => {
    const by = Math.abs(angle() - from);
    return (Math.min(by, 2 * Math.PI - by) * 180) / Math.PI;
  };

  it.each([30, 60, 144])('takes two minutes for a circle, at %i frames a second', (hz) => {
    openScene({ autoOrbit: true, threeD: true });
    frame(hz, 1000 / hz);
    const from = angle();
    frame(10 * hz, 1000 / hz);
    expect(turned(from)).toBeCloseTo(30, 0);
  });

  it('does not jump after a time in which nothing was drawn', () => {
    openScene({ autoOrbit: true, threeD: true });
    frame(60, 1000 / 60);
    const from = angle();
    frame(1, 60_000);
    frame(60, 1000 / 60);
    expect(turned(from)).toBeLessThan(5);
  });
});

describe('names and pointing', () => {
  // The same stand-ins as above.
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
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const written = () =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="visualizer-names"] > div')]
      .filter((name) => name.style.display !== 'none')
      .map((name) => ({
        text: name.textContent,
        at: name.style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number],
      }));
  const click = (x: number, y: number, pointerType: string) => {
    send('pointerdown', x, pointerType, 1, y);
    send('mousedown', x, pointerType, 1, y);
    send('pointerup', x, pointerType, 1, y);
    send('mouseup', x, pointerType, 1, y);
    frame();
  };

  it('writes both names, and opens a node by a click on its name', () => {
    const { result } = openScene();
    const names = written();
    expect(names.map((name) => name.text).sort()).toEqual(['a', 'b', 'c']);
    const [x, y] = names.find((name) => name.text === 'a')!.at;
    click(x + 2, y + 5, 'mouse');
    expect(result.current.pinnedNodeId).toBe('a');
    expect(result.current.hoveredNeighborIds).toEqual(['b']);
  });

  it('goes to a node that is looked for, writes only it and its neighbours, and back', () => {
    const { result } = openScene();
    const whole = at();
    act(() => result.current.focusNode('c'));
    frame(200);
    // In the middle of what the card leaves free, not nearer than 1.2 pixels per unit.
    expect(500 + (400 - at().x) * 1.2).toBeCloseTo((1000 - 304) / 2, 0);
    expect(freeOfCard(390)).toEqual({ x: 1, y: 0.55 });
    expect(at().z).toBeLessThan(whole.z);
    expect(written().map((name) => name.text)).toEqual(['c']);
    act(() => result.current.clearActiveNode());
    frame(200);
    expect(at().distanceTo(whole)).toBeLessThan(2);
    expect(written()).toHaveLength(3);
  });

  it('takes the node itself, then the name, then what is near', () => {
    const nodes = new Map([
      ['under', { x: 100, y: 100, r: 4 }],
      ['near', { x: 120, y: 100, r: 4 }],
    ]);
    const named = { nodeAt: () => 'named' };
    expect(nodeAt({ x: 102, y: 101 }, nodes, named, 18)).toBe('under');
    expect(nodeAt({ x: 110, y: 100 }, nodes, named, 18)).toBe('named');
    expect(nodeAt({ x: 112, y: 100 }, nodes, null, 18)).toBe('near');
    expect(nodeAt({ x: 200, y: 100 }, nodes, null, 18)).toBeNull();
  });

  it('lets a finger miss a node by more than a mouse', () => {
    const { result } = openScene();
    // Where b is on the screen, and well to the side of it and of its name.
    const b = new Vector3(-400, -300, 0).project(drawn.camera!);
    const [besideX, besideY] = [((b.x + 1) * 1000) / 2 + 18, ((1 - b.y) * 700) / 2];
    click(besideX, besideY, 'mouse');
    expect(result.current.pinnedNodeId).toBeNull();
    click(besideX, besideY, 'touch');
    expect(result.current.pinnedNodeId).toBe('b');
  });
});

describe('other colours', () => {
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
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const nodes = () =>
    (drawn.scene!.children as Points<BufferGeometry>[]).find((one) =>
      one.geometry?.getAttribute('tint')
    )!.geometry;
  const places = () => [...nodes().getAttribute('position').array].slice(0, 9);

  it('are drawn at once, in the same scene, with every node and the camera where they were', () => {
    const { rerender } = openScene();
    const before = { scene: drawn.scene, places: places(), camera: at() };
    const colors = readSceneColors();
    rerender({
      colors: {
        ...colors,
        background: '#ffffff',
        nodes: { ...colors.nodes, repeater: '#ff0000' },
      },
    });
    frame();
    expect([...nodes().getAttribute('tint').array].slice(0, 3)).toEqual([1, 0, 0]);
    expect((drawn.scene!.background as Color).getHexString()).toBe('ffffff');
    expect(drawn.scene).toBe(before.scene);
    expect(places()).toEqual(before.places);
    expect(at().equals(before.camera)).toBe(true);
    // And then it rests again.
    const { renders } = drawn;
    frame(5);
    expect(drawn.renders).toBe(renders);
  });

  it('marks the node that was found, and keeps its own colour and those of its neighbours', () => {
    const { result } = openScene();
    act(() => result.current.focusNode('a'));
    frame(200);
    const look = [...nodes().getAttribute('look').array];
    const tint = [...nodes().getAttribute('tint').array];
    // Drawn last: over the others.
    expect([look[2], look[5], look[8]]).toEqual([0, 0, 1]);
    const [b, c, a] = [0, 3, 6].map((i) => tint.slice(i, i + 3));
    expect(b).toEqual(a);
    expect(c).not.toEqual(a);
  });
});
