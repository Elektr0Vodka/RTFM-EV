import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { watchAccessibility } from '../../utils/accessibility';
import { THEME_CHANGE_EVENT } from '../../utils/theme';
import { getLinkId, type PacketLabel } from '../../utils/visualizerUtils';
import type { VisualizerData3D } from './useVisualizerData3D';
import { LinkLines } from './linkLines';
import { NameLayer, type SceneName } from './nameLayer';
import { NodeMarks } from './nodeMarks';
import type { NodeRole } from './nodeRoles';
import { RingLines } from './ringLines';
import { blend, toRgb, type Rgb, type SceneColors } from './sceneColors';
import {
  AGE_SHADES,
  arraysEqual,
  getSceneNodeLabel,
  growFloat32Buffer,
  LINK_WIDTHS,
  LIVE_SHADES,
  shadeColor,
  type GraphNode,
} from './shared';

/** With reduced motion a moving layout is redrawn at most this often, and when it is done. */
const STILL_MS = 4000;
const MIN_FIT_DISTANCE = 300;
const MAX_DISTANCE = 8000;
/** Room around the outermost nodes for their labels, in pixels. */
const FIT_MARGIN_PX = 40;
/** While one node is shown with its neighbours, the rest keeps this much of its colour. */
const DIMMED = 0.22;
/** A close-up goes no nearer than this many pixels per unit. */
const CLOSE_UP_SCALE = 1.2;
/** Over every link, and over that. */
const HIGHLIGHT_ORDER = 50;
const PARTICLE_ORDER = 60;
const NODE_ORDER = 70;
/** Radius of a node, in units of the layout. */
const NODE_SIZE = 6;
const SELF_SIZE = 12;
/** From however far, a node stays at least this large on the screen: its radius in pixels. */
const MIN_NODE_PX = 4;
const MIN_SELF_PX = 8;
/** How far beside a node still counts as on it, in pixels. */
const MOUSE_REACH = 6;
const TOUCH_REACH = 18;
/** On the rings a node that gets another place goes there in steps of this part. */
const GLIDE = 0.18;
/** Of OrbitControls, which takes a minute at 1: two minutes for a circle. */
const ORBIT_SPEED = -0.5;
/** After a pause, in a hidden tab for one, the orbit goes on and does not catch up. */
const MAX_FRAME_SECONDS = 0.25;

/** Where the camera has to look, and from how far, to have every point in view. */
export function fitView(
  points: Iterable<THREE.Vector3>,
  camera: { fov: number; aspect: number },
  heightPx: number,
  threeD: boolean
): { center: THREE.Vector3; distance: number } {
  const all = [...points];
  const box = new THREE.Box3().setFromPoints(all);
  const center = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const usable = Math.max(0.4, 1 - (2 * FIT_MARGIN_PX) / Math.max(heightPx, 1));
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * usable;
  const usableX = Math.max(0.4, 1 - (2 * FIT_MARGIN_PX) / Math.max(heightPx * camera.aspect, 1));
  const tanX = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * usableX;
  let distance = Math.max(half.y / tan, half.x / tanX);
  if (threeD) {
    // The ball around every node, so turning never loses one: the edge of the
    // view touches it.
    const radius = Math.max(0, ...all.map((point) => point.distanceTo(center)));
    distance = radius / Math.sin(Math.atan(Math.min(tan, tanX)));
  }
  return { center, distance: Math.min(MAX_DISTANCE, Math.max(MIN_FIT_DISTANCE, distance)) };
}

/** The node at a place in the picture: right there, or its name is, or the nearest in reach. */
export function nodeAt(
  at: { x: number; y: number },
  onScreen: Map<string, { x: number; y: number; r: number }>,
  names: Pick<NameLayer, 'nodeAt'> | null,
  reach: number
): string | null {
  let nearest: string | null = null;
  let best = reach;
  for (const [id, { x, y, r }] of onScreen) {
    const beside = Math.hypot(x - at.x, y - at.y) - r;
    if (beside <= best) [nearest, best] = [id, beside];
  }
  if (best <= 0) return nearest;
  return names?.nodeAt(at) ?? nearest;
}

/**
 * The part of the picture that the card of a node leaves free, as shares of its width and
 * height: left of the card, or above it in a narrow picture. See VisualizerTooltip.
 */
export function freeOfCard(widthPx: number): { x: number; y: number } {
  return widthPx >= 672 ? { x: 1 - 304 / widthPx, y: 1 } : { x: 1, y: 0.55 };
}

function neighboursOf(id: string, links: VisualizerData3D['links']): string[] {
  const found: string[] = [];
  for (const link of links.values()) {
    const { sourceId, targetId } = getLinkId(link);
    if (sourceId === id) found.push(targetId);
    else if (targetId === id) found.push(sourceId);
  }
  return found;
}

interface UseVisualizer3DSceneArgs {
  containerRef: RefObject<HTMLDivElement | null>;
  data: VisualizerData3D;
  /** Another object when a colour changed: the picture is drawn again, nothing moves. */
  colors: SceneColors;
  roleOf: (node: GraphNode) => NodeRole;
  autoOrbit: boolean;
  threeD: boolean;
  reducedMotion: boolean;
  /** Every name under its node, also over another, so none comes and goes. */
  steadyNames: boolean;
  /** What is written at a ring: "2 hops". */
  ringLabel: (hop: number, loose: boolean) => string;
}

interface UseVisualizer3DSceneResult {
  hoveredNodeId: string | null;
  hoveredNeighborIds: string[];
  pinnedNodeId: string | null;
  /** Close the card of the node pointed at or tapped, and show the rest again. */
  clearActiveNode: () => void;
  /** Show a node with its neighbours: the card, the rest dimmed, and the picture goes there. */
  focusNode: (id: string) => void;
  /** Show the whole graph, and keep it in view until the user moves the picture. */
  fit: () => void;
}

export function useVisualizer3DScene({
  containerRef,
  data,
  colors: sceneColors,
  roleOf,
  autoOrbit,
  threeD,
  reducedMotion,
  steadyNames,
  ringLabel,
}: UseVisualizer3DSceneArgs): UseVisualizer3DSceneResult {
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const namesRef = useRef<NameLayer | null>(null);
  const ringLinesRef = useRef<RingLines | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const nodeMarksRef = useRef<NodeMarks | null>(null);
  const linkLinesRef = useRef<LinkLines | null>(null);
  const particlePointsRef = useRef<THREE.Points | null>(null);
  const particleTextureRef = useRef<THREE.Texture | null>(null);
  const particlePositionBufferRef = useRef<Float32Array>(new Float32Array(0));
  const particleColorBufferRef = useRef<Float32Array>(new Float32Array(0));
  // In pixels. null: the mouse is not over the graph, so nothing is pointed at.
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  // Where each node is on the screen, and its radius there.
  const onScreenRef = useRef<Map<string, { x: number; y: number; r: number }>>(new Map());
  // Where each node is drawn. Its layout position, but held still for a while
  // with reduced motion.
  const drawnRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const colorsRef = useRef(sceneColors);
  const roleOfRef = useRef(roleOf);
  // Draw a frame only when something changed.
  const dirtyRef = useRef(true);
  const fittingRef = useRef(true);
  // The user has hold of the picture.
  const heldRef = useRef(false);
  const threeDRef = useRef(threeD);
  const reducedMotionRef = useRef(reducedMotion);
  const steadyNamesRef = useRef(steadyNames);
  const dataRef = useRef(data);
  const ringLabelRef = useRef(ringLabel);
  // Fit the pinned node and its neighbours, not the whole graph.
  const closeUpRef = useRef(false);

  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const hoveredNodeIdRef = useRef<string | null>(null);
  const [hoveredNeighborIds, setHoveredNeighborIds] = useState<string[]>([]);
  const hoveredNeighborIdsRef = useRef<string[]>([]);
  const pinnedNodeIdRef = useRef<string | null>(null);
  const [pinnedNodeId, setPinnedNodeId] = useState<string | null>(null);

  useEffect(() => {
    dataRef.current = data;
    dirtyRef.current = true;
  }, [data]);

  useEffect(() => {
    ringLabelRef.current = ringLabel;
    dirtyRef.current = true;
  }, [ringLabel]);

  useEffect(() => {
    roleOfRef.current = roleOf;
    dirtyRef.current = true;
  }, [roleOf]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
    dirtyRef.current = true;
  }, [reducedMotion]);

  useEffect(() => {
    steadyNamesRef.current = steadyNames;
    dirtyRef.current = true;
  }, [steadyNames]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(colorsRef.current.background);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(60, 1, 1, 2 * MAX_DISTANCE);
    camera.position.set(0, 0, 400);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const texSize = 64;
    const texCanvas = document.createElement('canvas');
    texCanvas.width = texSize;
    texCanvas.height = texSize;
    const texCtx = texCanvas.getContext('2d');
    if (!texCtx) {
      renderer.dispose();
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
      return;
    }
    const gradient = texCtx.createRadialGradient(
      texSize / 2,
      texSize / 2,
      0,
      texSize / 2,
      texSize / 2,
      texSize / 2
    );
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.8)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    texCtx.fillStyle = gradient;
    texCtx.fillRect(0, 0, texSize, texSize);
    const particleTexture = new THREE.CanvasTexture(texCanvas);
    particleTextureRef.current = particleTexture;

    const names = new NameLayer(container);
    namesRef.current = names;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.1;
    controls.minDistance = 50;
    controls.maxDistance = MAX_DISTANCE;
    controlsRef.current = controls;
    // A drag, pan or zoom by the user ends the fitting; a click on a node does not.
    // It rests from the first touch, or it would pull the picture back while it
    // is dragged. A second finger is another start of the same move.
    const before = new THREE.Vector3();
    controls.addEventListener('start', () => {
      if (!heldRef.current) before.copy(camera.position);
      heldRef.current = true;
    });
    controls.addEventListener('end', () => {
      heldRef.current = false;
      // Under one unit is the last of an earlier move that fades out.
      if (before.distanceTo(camera.position) > 1) fittingRef.current = false;
      dirtyRef.current = true;
    });

    linkLinesRef.current = new LinkLines(scene);
    nodeMarksRef.current = new NodeMarks(scene, NODE_ORDER);
    ringLinesRef.current = new RingLines(scene);

    const particleGeometry = new THREE.BufferGeometry();
    const particleMaterial = new THREE.PointsMaterial({
      size: 20,
      map: particleTexture,
      vertexColors: true,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const particlePoints = new THREE.Points(particleGeometry, particleMaterial);
    particlePoints.visible = false;
    particlePoints.renderOrder = PARTICLE_ORDER;
    scene.add(particlePoints);
    particlePointsRef.current = particlePoints;

    const setSize = (width: number, height: number) => {
      // Hidden (the packet feed is open on a phone): no size, so no aspect either.
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      dirtyRef.current = true;
    };
    const rect = container.getBoundingClientRect();
    setSize(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(container);

    // The font of the names: of the theme or for reading, and once its file is here.
    const followFont = () => {
      names.fontChanged();
      dirtyRef.current = true;
    };
    window.addEventListener(THEME_CHANGE_EVENT, followFont);
    const stopWatching = watchAccessibility(followFont);
    document.fonts?.addEventListener('loadingdone', followFont);

    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, followFont);
      stopWatching();
      document.fonts?.removeEventListener('loadingdone', followFont);
      observer.disconnect();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
      names.dispose();
      nodeMarksRef.current?.dispose();
      nodeMarksRef.current = null;
      linkLinesRef.current?.dispose();
      linkLinesRef.current = null;
      ringLinesRef.current?.dispose();
      ringLinesRef.current = null;
      if (particlePointsRef.current) {
        scene.remove(particlePointsRef.current);
        particlePointsRef.current.geometry.dispose();
        (particlePointsRef.current.material as THREE.Material).dispose();
        particlePointsRef.current = null;
      }
      particleTexture.dispose();
      particleTextureRef.current = null;
      particlePositionBufferRef.current = new Float32Array(0);
      particleColorBufferRef.current = new Float32Array(0);
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
      namesRef.current = null;
      controlsRef.current = null;
    };
  }, [containerRef]);

  useEffect(() => {
    colorsRef.current = sceneColors;
    if (sceneRef.current) sceneRef.current.background = new THREE.Color(sceneColors.background);
    dirtyRef.current = true;
  }, [sceneColors]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.autoRotate = autoOrbit && threeD && !reducedMotion;
    controls.autoRotateSpeed = ORBIT_SPEED;
    dirtyRef.current = true;
  }, [autoOrbit, threeD, reducedMotion]);

  // Flat is the same scene seen straight from above: dragging moves the picture.
  useEffect(() => {
    threeDRef.current = threeD;
    const controls = controlsRef.current;
    const camera = cameraRef.current;
    if (!controls || !camera) return;
    controls.enableRotate = threeD;
    controls.mouseButtons.LEFT = threeD ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    controls.touches.ONE = threeD ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN;
    if (!threeD) {
      // Without damping an update drops what is left of a turn.
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = true;
      const distance = camera.position.distanceTo(controls.target);
      controls.target.z = 0;
      camera.position.copy(controls.target).setZ(distance);
      controls.update();
    }
    fittingRef.current = true;
    dirtyRef.current = true;
  }, [threeD]);

  const clearActiveNode = useCallback(() => {
    mouseRef.current = null;
    pinnedNodeIdRef.current = null;
    hoveredNodeIdRef.current = null;
    closeUpRef.current = false;
    setPinnedNodeId(null);
    setHoveredNodeId(null);
    dirtyRef.current = true;
  }, []);

  const focusNode = useCallback((id: string) => {
    pinnedNodeIdRef.current = id;
    setPinnedNodeId(id);
    closeUpRef.current = true;
    fittingRef.current = true;
    dirtyRef.current = true;
  }, []);

  const fit = useCallback(() => {
    closeUpRef.current = false;
    fittingRef.current = true;
    dirtyRef.current = true;
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    if (!renderer || !camera) return;

    const inPicture = (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    // A finger does not hover: a tap is a click, below.
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      mouseRef.current = inPicture(event);
      dirtyRef.current = true;
    };
    const onPointerLeave = () => {
      mouseRef.current = null;
      dirtyRef.current = true;
    };

    let mouseDownPos = { x: 0, y: 0 };
    let reach = MOUSE_REACH;
    const onPointerDown = (event: PointerEvent) => {
      reach = event.pointerType === 'mouse' ? MOUSE_REACH : TOUCH_REACH;
    };

    const onMouseDown = (event: MouseEvent) => {
      mouseDownPos = { x: event.clientX, y: event.clientY };
    };

    const onMouseUp = (event: MouseEvent) => {
      const dx = event.clientX - mouseDownPos.x;
      const dy = event.clientY - mouseDownPos.y;
      if (dx * dx + dy * dy > 25) return;

      const at = inPicture(event);
      const clickedId = nodeAt(at, onScreenRef.current, namesRef.current, reach);

      const next = clickedId === pinnedNodeIdRef.current ? null : clickedId;
      pinnedNodeIdRef.current = next;
      setPinnedNodeId(next);
      if (!next) closeUpRef.current = false;
      dirtyRef.current = true;
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    renderer.domElement.addEventListener('mouseup', onMouseUp);
    return () => {
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    const names = namesRef.current;
    const controls = controlsRef.current;
    if (!scene || !camera || !renderer || !names || !controls) return;

    let running = true;
    let wasMoving = false;
    let heldSince = 0;
    let gliding = false;
    let lastFrame = performance.now();

    const drawParticles = () => {
      const { particles } = dataRef.current;
      const drawn = drawnRef.current;
      let writeIdx = 0;
      for (let readIdx = 0; readIdx < particles.length; readIdx++) {
        const particle = particles[readIdx];
        particle.progress += particle.speed;
        if (particle.progress <= 1) {
          particles[writeIdx++] = particle;
        }
      }
      particles.length = writeIdx;

      const particlePoints = particlePointsRef.current;
      if (particlePoints) {
        const geometry = particlePoints.geometry as THREE.BufferGeometry;
        const requiredLength = particles.length * 3;

        if (particlePositionBufferRef.current.length < requiredLength) {
          particlePositionBufferRef.current = growFloat32Buffer(
            particlePositionBufferRef.current,
            requiredLength
          );
          geometry.setAttribute(
            'position',
            new THREE.BufferAttribute(particlePositionBufferRef.current, 3).setUsage(
              THREE.DynamicDrawUsage
            )
          );
        }
        if (particleColorBufferRef.current.length < requiredLength) {
          particleColorBufferRef.current = growFloat32Buffer(
            particleColorBufferRef.current,
            requiredLength
          );
          geometry.setAttribute(
            'color',
            new THREE.BufferAttribute(particleColorBufferRef.current, 3).setUsage(
              THREE.DynamicDrawUsage
            )
          );
        }

        const pPositions = particlePositionBufferRef.current;
        const pColors = particleColorBufferRef.current;
        const { packets } = colorsRef.current;
        const colorOf = new Map<PacketLabel, THREE.Color>();
        for (const [label, color] of Object.entries(packets)) {
          colorOf.set(label as PacketLabel, new THREE.Color(color));
        }
        const other = colorOf.get('?')!;
        let visibleCount = 0;

        for (const p of particles) {
          if (p.progress < 0) continue;
          // The dot of a node that is not drawn has no place, so it is not drawn either.
          const fromNode = drawn.get(p.fromNodeId);
          const toNode = drawn.get(p.toNodeId);
          if (!fromNode || !toNode) continue;

          const t = p.progress;
          const x = fromNode.x + (toNode.x - fromNode.x) * t;
          const y = fromNode.y + (toNode.y - fromNode.y) * t;
          const z = fromNode.z + (toNode.z - fromNode.z) * t;

          pPositions[visibleCount * 3] = x;
          pPositions[visibleCount * 3 + 1] = y;
          pPositions[visibleCount * 3 + 2] = z;

          (colorOf.get(p.label) ?? other).toArray(pColors, visibleCount * 3);
          visibleCount++;
        }

        const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        const colorAttr = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
        if (posAttr) posAttr.needsUpdate = true;
        if (colorAttr) colorAttr.needsUpdate = true;
        geometry.setDrawRange(0, visibleCount);
        particlePoints.visible = visibleCount > 0;
      }
    };

    const animate = (time = performance.now()) => {
      if (!running) return;
      requestAnimationFrame(animate);
      const seconds = Math.min(Math.max(time - lastFrame, 0) / 1000, MAX_FRAME_SECONDS);
      lastFrame = time;

      const colors = colorsRef.current;
      // Hidden by the packet feed on a phone: nothing to draw, and no dots to
      // save up for when it is back.
      if (!renderer.domElement.parentElement?.clientWidth) {
        dataRef.current.particles.length = 0;
        return;
      }

      const { nodes, links, particles, litLinks, rings, folded, isMoving, moment } =
        dataRef.current;
      const now = Date.now();
      const moving = isMoving();
      // With the time, or the orbit takes a fixed step a frame and is faster on a faster screen.
      const cameraMoved = controls.update(seconds);
      let changed = dirtyRef.current || moving || wasMoving || cameraMoved || gliding;
      dirtyRef.current = false;
      if (litLinks.size > 0 || moment.drawn !== moment.version) changed = true;
      moment.drawn = moment.version;
      for (const [key, until] of litLinks) if (until < now) litLinks.delete(key);
      if (!changed && particles.length === 0) return;
      // Only dots travel: what stands still does not have to be worked out again.
      if (!changed) {
        drawParticles();
        renderer.render(scene, camera);
        return;
      }

      const drawn = drawnRef.current;
      const hold = reducedMotionRef.current && moving && now - heldSince < STILL_MS;
      if (!hold) heldSince = now;
      wasMoving = moving;
      gliding = false;
      const goal = new THREE.Vector3();
      for (const node of nodes.values()) {
        const at = drawn.get(node.id);
        goal.set(node.x ?? 0, node.y ?? 0, node.z ?? 0);
        if (!at) drawn.set(node.id, goal.clone());
        else if (rings.length > 0 && !reducedMotionRef.current && at.distanceTo(goal) > 1) {
          at.lerp(goal, GLIDE);
          gliding = true;
        } else if (!hold) at.copy(goal);
      }
      for (const id of drawn.keys()) if (!nodes.has(id)) drawn.delete(id);

      if (fittingRef.current && !heldRef.current && drawn.size > 0) {
        const id = pinnedNodeIdRef.current;
        const closeUp = closeUpRef.current && !!id && drawn.has(id);
        const points = closeUp
          ? [id, ...neighboursOf(id, links)].flatMap((one) => drawn.get(one) ?? [])
          : drawn.values();
        const { clientWidth, clientHeight } = renderer.domElement;
        const free = closeUp && !threeDRef.current ? freeOfCard(clientWidth) : { x: 1, y: 1 };
        const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const whole = fitView(
          points,
          {
            fov: 2 * THREE.MathUtils.radToDeg(Math.atan(half * free.y)),
            aspect: (camera.aspect * free.x) / free.y,
          },
          clientHeight * free.y,
          threeDRef.current
        );
        // Two nodes side by side need not fill the picture.
        if (closeUp) {
          whole.distance = Math.max(whole.distance, clientHeight / (2 * CLOSE_UP_SCALE * half));
        }
        whole.center.x += (1 - free.x) * whole.distance * half * camera.aspect;
        whole.center.y -= (1 - free.y) * whole.distance * half;
        const offset = camera.position.clone().sub(controls.target);
        const wanted = whole.center.clone().add(offset.clone().setLength(whole.distance));
        const off = Math.max(
          wanted.distanceTo(camera.position),
          whole.center.distanceTo(controls.target)
        );
        // Glide there, or be there at once with reduced motion.
        const step = reducedMotionRef.current || off < 1 ? 1 : 0.12;
        controls.target.lerp(whole.center, step);
        camera.position.lerp(wanted, step);
        // The time of this frame has been used above: without the 0 the orbit turns twice.
        controls.update(0);
        if (step < 1) dirtyRef.current = true;
      }

      // Pixels for one unit, at one unit from the camera.
      const width = renderer.domElement.clientWidth;
      const height = renderer.domElement.clientHeight;
      const pixels = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      camera.updateMatrixWorld();
      const onScreen = onScreenRef.current;
      onScreen.clear();
      const farOff = new Map<string, number>();
      for (const { id, type } of nodes.values()) {
        const away = -goal.copy(drawn.get(id)!).applyMatrix4(camera.matrixWorldInverse).z;
        if (away < camera.near) continue;
        const [size, least] = type === 'self' ? [SELF_SIZE, MIN_SELF_PX] : [NODE_SIZE, MIN_NODE_PX];
        const r = Math.max((size * pixels) / away, least);
        farOff.set(id, away);
        goal.applyMatrix4(camera.projectionMatrix);
        onScreen.set(id, { x: ((goal.x + 1) * width) / 2, y: ((1 - goal.y) * height) / 2, r });
      }

      const hitId = mouseRef.current && nodeAt(mouseRef.current, onScreen, names, MOUSE_REACH);
      if (hitId !== hoveredNodeIdRef.current) {
        hoveredNodeIdRef.current = hitId;
        setHoveredNodeId(hitId);
      }
      const activeId = pinnedNodeIdRef.current ?? hoveredNodeIdRef.current;

      const connectedIds = activeId ? new Set<string>([activeId]) : null;
      // Pointing at a node only lights it up; a click, a tap or a search dims the rest.
      const pinnedId = pinnedNodeIdRef.current;
      const alone = pinnedId !== null && nodes.has(pinnedId);
      const left = alone ? DIMMED : 1;

      const lines = linkLinesRef.current;
      if (lines) {
        const ages = AGE_SHADES.map((shade) => shadeColor(shade, colors, left));
        const live = LIVE_SHADES.map((shade) => shadeColor(shade, colors, left));
        const highlight = new THREE.Color(colors.active);
        lines.begin();
        for (const [key, link] of links) {
          const { sourceId, targetId } = getLinkId(link);
          const from = drawn.get(sourceId);
          const to = drawn.get(targetId);
          if (!from || !to) continue;

          const active = !!activeId && (sourceId === activeId || targetId === activeId);
          if (active) connectedIds?.add(sourceId === activeId ? targetId : sourceId);
          const { stored, isGuess } = link;
          if (stored?.quiet) continue;
          lines.add(
            {
              width: LINK_WIDTHS[stored?.widthStep ?? 0],
              dashed: isGuess,
              // Recent over old, and a wide line over a thin one.
              order: stored ? (2 - stored.ageStep) * LINK_WIDTHS.length + stored.widthStep : 0,
            },
            from,
            to,
            stored ? ages[stored.ageStep] : live[isGuess ? 1 : 0]
          );

          if (active || litLinks.has(key)) {
            lines.add({ width: 2, dashed: false, order: HIGHLIGHT_ORDER }, from, to, highlight);
          }
        }
        const distance = camera.position.distanceTo(controls.target);
        lines.finish(pixels / distance);
      }

      drawParticles();

      const nextNeighbors = connectedIds
        ? Array.from(connectedIds)
            .filter((id) => id !== activeId)
            .sort()
        : [];
      if (!arraysEqual(hoveredNeighborIdsRef.current, nextNeighbors)) {
        hoveredNeighborIdsRef.current = nextNeighbors;
        setHoveredNeighborIds(nextNeighbors);
      }

      const marks = nodeMarksRef.current;
      if (marks) {
        const background = toRgb(colors.background);
        marks.begin({ background, active: toRgb(colors.active) }, renderer.getPixelRatio());
        const lit = Object.fromEntries(
          Object.entries(colors.nodes).map(([role, color]) => [role, toRgb(color)])
        ) as Record<NodeRole, Rgb>;
        const faint = Object.fromEntries(
          Object.entries(lit).map(([role, color]) => [role, blend(color, background, left)])
        ) as Record<NodeRole, Rgb>;
        // What is nearer over what is behind it, and the node that it is about over all.
        const order = [...farOff.keys()];
        if (threeDRef.current) order.sort((a, b) => farOff.get(b)! - farOff.get(a)!);
        const last = (id: string) => (id === activeId ? 2 : id === 'self' ? 1 : 0);
        for (const step of [0, 1, 2]) {
          for (const id of order) {
            if (last(id) !== step) continue;
            const role = roleOfRef.current(nodes.get(id)!);
            marks.add(drawn.get(id)!, {
              role,
              color: (!connectedIds || connectedIds.has(id) ? lit : faint)[role],
              radius: onScreen.get(id)!.r,
              active: id === activeId,
            });
          }
        }
        marks.finish();
      }

      ringLinesRef.current?.draw(rings, colors);
      const uses = new Map<string, number>();
      for (const link of links.values()) {
        const { sourceId, targetId } = getLinkId(link);
        uses.set(sourceId, (uses.get(sourceId) ?? 0) + link.count);
        uses.set(targetId, (uses.get(targetId) ?? 0) + link.count);
      }
      const rank = (node: GraphNode) =>
        node.id === activeId
          ? 0
          : node.type === 'self'
            ? 1
            : connectedIds?.has(node.id)
              ? 2
              : node.type === 'repeater'
                ? 3
                : 4;
      const sceneNames: SceneName[] = [];
      for (const node of nodes.values()) {
        const at = onScreen.get(node.id);
        // Beside a node that is shown alone the other names would only be in the way.
        if (!at || (alone && node.type !== 'self' && !connectedIds?.has(node.id))) continue;
        sceneNames.push({
          ...at,
          id: node.id,
          text: getSceneNodeLabel(node),
          away: farOff.get(node.id)!,
          folded: folded.get(node.id)?.length ?? 0,
          muted: node.isAmbiguous,
          rank: rank(node),
          uses: uses.get(node.id) ?? 0,
        });
      }
      const ringNames = rings.map(({ hop, radius, loose }) => ({
        text: ringLabelRef.current(hop, loose),
        // Up from the middle of the picture: the rings are only drawn flat.
        at: (angle: number) => {
          goal.set(radius * Math.sin(angle), radius * Math.cos(angle), 0).project(camera);
          return { x: ((goal.x + 1) * width) / 2, y: ((1 - goal.y) * height) / 2 };
        },
      }));
      names.draw(sceneNames, ringNames, { width, height }, steadyNamesRef.current);
      renderer.render(scene, camera);
    };

    animate();
    return () => {
      running = false;
    };
  }, []);

  return { hoveredNodeId, hoveredNeighborIds, pinnedNodeId, clearActiveNode, focusNode, fit };
}
