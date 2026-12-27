import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

import { THEME_CHANGE_EVENT } from '../../utils/theme';
import { buildLinkKey, getLinkId } from '../../utils/visualizerUtils';
import type { VisualizerData3D } from './useVisualizerData3D';
import {
  arraysEqual,
  getBaseNodeColor,
  getSceneNodeLabel,
  growFloat32Buffer,
  readSceneColors,
  type NodeMeshData,
  type SceneColors,
} from './shared';

/** With reduced motion a moving layout is redrawn at most this often, and when it is done. */
const STILL_MS = 4000;
const MIN_FIT_DISTANCE = 300;
const MAX_DISTANCE = 8000;
/** Room around the outermost nodes for their labels, in pixels. */
const FIT_MARGIN_PX = 40;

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

interface UseVisualizer3DSceneArgs {
  containerRef: RefObject<HTMLDivElement | null>;
  data: VisualizerData3D;
  autoOrbit: boolean;
  threeD: boolean;
  reducedMotion: boolean;
}

interface UseVisualizer3DSceneResult {
  hoveredNodeId: string | null;
  hoveredNeighborIds: string[];
  pinnedNodeId: string | null;
  /** Close the card of the node pointed at or tapped. */
  clearActiveNode: () => void;
  /** Show the whole graph, and keep it in view until the user moves the picture. */
  fit: () => void;
}

export function useVisualizer3DScene({
  containerRef,
  data,
  autoOrbit,
  threeD,
  reducedMotion,
}: UseVisualizer3DSceneArgs): UseVisualizer3DSceneResult {
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cssRendererRef = useRef<CSS2DRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const nodeMeshesRef = useRef<Map<string, NodeMeshData>>(new Map());
  const raycastTargetsRef = useRef<THREE.Mesh[]>([]);
  const linkLineRef = useRef<THREE.LineSegments | null>(null);
  const dashedLinkLineRef = useRef<THREE.LineSegments | null>(null);
  const highlightLineRef = useRef<THREE.LineSegments | null>(null);
  const particlePointsRef = useRef<THREE.Points | null>(null);
  const particleTextureRef = useRef<THREE.Texture | null>(null);
  const linkPositionBufferRef = useRef<Float32Array>(new Float32Array(0));
  const dashedLinkPositionBufferRef = useRef<Float32Array>(new Float32Array(0));
  const highlightPositionBufferRef = useRef<Float32Array>(new Float32Array(0));
  const particlePositionBufferRef = useRef<Float32Array>(new Float32Array(0));
  const particleColorBufferRef = useRef<Float32Array>(new Float32Array(0));
  const raycasterRef = useRef(new THREE.Raycaster());
  // null: the mouse is not over the graph, so nothing is pointed at.
  const mouseRef = useRef<THREE.Vector2 | null>(null);
  // Where each node is drawn. Its layout position, but held still for a while
  // with reduced motion.
  const drawnRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const colorsRef = useRef<SceneColors | null>(null);
  // Draw a frame only when something changed.
  const dirtyRef = useRef(true);
  const fittingRef = useRef(true);
  // The user has hold of the picture.
  const heldRef = useRef(false);
  const threeDRef = useRef(threeD);
  const reducedMotionRef = useRef(reducedMotion);
  const dataRef = useRef(data);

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
    reducedMotionRef.current = reducedMotion;
    dirtyRef.current = true;
  }, [reducedMotion]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const colors = readSceneColors();
    colorsRef.current = colors;
    scene.background = new THREE.Color(colors.background);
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

    const cssRenderer = new CSS2DRenderer();
    cssRenderer.domElement.style.position = 'absolute';
    cssRenderer.domElement.style.top = '0';
    cssRenderer.domElement.style.left = '0';
    cssRenderer.domElement.style.pointerEvents = 'none';
    cssRenderer.domElement.style.zIndex = '1';
    container.appendChild(cssRenderer.domElement);
    cssRendererRef.current = cssRenderer;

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

    const linkGeometry = new THREE.BufferGeometry();
    const linkMaterial = new THREE.LineBasicMaterial({
      color: colors.muted,
      transparent: true,
      opacity: 0.45,
    });
    const linkSegments = new THREE.LineSegments(linkGeometry, linkMaterial);
    linkSegments.visible = false;
    scene.add(linkSegments);
    linkLineRef.current = linkSegments;

    const dashedLinkGeometry = new THREE.BufferGeometry();
    const dashedLinkMaterial = new THREE.LineDashedMaterial({
      color: colors.muted,
      transparent: true,
      opacity: 0.85,
      dashSize: 16,
      gapSize: 10,
    });
    const dashedLinkSegments = new THREE.LineSegments(dashedLinkGeometry, dashedLinkMaterial);
    dashedLinkSegments.visible = false;
    scene.add(dashedLinkSegments);
    dashedLinkLineRef.current = dashedLinkSegments;

    const highlightGeometry = new THREE.BufferGeometry();
    const highlightMaterial = new THREE.LineBasicMaterial({
      color: colors.active,
      transparent: true,
      opacity: 1,
      linewidth: 2,
    });
    const highlightSegments = new THREE.LineSegments(highlightGeometry, highlightMaterial);
    highlightSegments.visible = false;
    scene.add(highlightSegments);
    highlightLineRef.current = highlightSegments;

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
    scene.add(particlePoints);
    particlePointsRef.current = particlePoints;

    const setSize = (width: number, height: number) => {
      // Hidden (the packet feed is open on a phone): no size, so no aspect either.
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height);
      cssRenderer.setSize(width, height);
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

    const followTheme = () => {
      const next = readSceneColors();
      colorsRef.current = next;
      scene.background = new THREE.Color(next.background);
      linkMaterial.color.set(next.muted);
      dashedLinkMaterial.color.set(next.muted);
      highlightMaterial.color.set(next.active);
      dirtyRef.current = true;
    };
    const systemTheme = window.matchMedia('(prefers-color-scheme: light)');
    window.addEventListener(THEME_CHANGE_EVENT, followTheme);
    systemTheme.addEventListener?.('change', followTheme);

    const nodeMeshes = nodeMeshesRef.current;
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, followTheme);
      systemTheme.removeEventListener?.('change', followTheme);
      observer.disconnect();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
      if (cssRenderer.domElement.parentNode) {
        cssRenderer.domElement.parentNode.removeChild(cssRenderer.domElement);
      }
      for (const nd of nodeMeshes.values()) {
        nd.mesh.remove(nd.label);
        nd.labelDiv.remove();
        scene.remove(nd.mesh);
        nd.mesh.geometry.dispose();
        (nd.mesh.material as THREE.Material).dispose();
      }
      nodeMeshes.clear();
      raycastTargetsRef.current = [];

      if (linkLineRef.current) {
        scene.remove(linkLineRef.current);
        linkLineRef.current.geometry.dispose();
        (linkLineRef.current.material as THREE.Material).dispose();
        linkLineRef.current = null;
      }
      if (dashedLinkLineRef.current) {
        scene.remove(dashedLinkLineRef.current);
        dashedLinkLineRef.current.geometry.dispose();
        (dashedLinkLineRef.current.material as THREE.Material).dispose();
        dashedLinkLineRef.current = null;
      }
      if (highlightLineRef.current) {
        scene.remove(highlightLineRef.current);
        highlightLineRef.current.geometry.dispose();
        (highlightLineRef.current.material as THREE.Material).dispose();
        highlightLineRef.current = null;
      }
      if (particlePointsRef.current) {
        scene.remove(particlePointsRef.current);
        particlePointsRef.current.geometry.dispose();
        (particlePointsRef.current.material as THREE.Material).dispose();
        particlePointsRef.current = null;
      }
      particleTexture.dispose();
      particleTextureRef.current = null;
      linkPositionBufferRef.current = new Float32Array(0);
      dashedLinkPositionBufferRef.current = new Float32Array(0);
      highlightPositionBufferRef.current = new Float32Array(0);
      particlePositionBufferRef.current = new Float32Array(0);
      particleColorBufferRef.current = new Float32Array(0);
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
      cssRendererRef.current = null;
      controlsRef.current = null;
    };
  }, [containerRef]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.autoRotate = autoOrbit && threeD && !reducedMotion;
    controls.autoRotateSpeed = -0.5;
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
    setPinnedNodeId(null);
    setHoveredNodeId(null);
    dirtyRef.current = true;
  }, []);

  const fit = useCallback(() => {
    fittingRef.current = true;
    dirtyRef.current = true;
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    if (!renderer || !camera) return;

    // A finger does not hover: a tap is a click, below.
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouseRef.current = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );
      dirtyRef.current = true;
    };
    const onPointerLeave = () => {
      mouseRef.current = null;
      dirtyRef.current = true;
    };

    let mouseDownPos = { x: 0, y: 0 };

    const onMouseDown = (event: MouseEvent) => {
      mouseDownPos = { x: event.clientX, y: event.clientY };
    };

    const onMouseUp = (event: MouseEvent) => {
      const dx = event.clientX - mouseDownPos.x;
      const dy = event.clientY - mouseDownPos.y;
      if (dx * dx + dy * dy > 25) return;

      const rect = renderer.domElement.getBoundingClientRect();
      const clickMouse = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );

      const raycaster = raycasterRef.current;
      raycaster.setFromCamera(clickMouse, camera);
      const intersects = raycaster.intersectObjects(raycastTargetsRef.current, false);
      const clickedObject = intersects[0]?.object as THREE.Mesh | undefined;
      const clickedId = (clickedObject?.userData?.nodeId as string | undefined) ?? null;

      if (clickedId === pinnedNodeIdRef.current) {
        pinnedNodeIdRef.current = null;
        setPinnedNodeId(null);
      } else if (clickedId) {
        pinnedNodeIdRef.current = clickedId;
        setPinnedNodeId(clickedId);
      } else {
        pinnedNodeIdRef.current = null;
        setPinnedNodeId(null);
      }
      dirtyRef.current = true;
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    renderer.domElement.addEventListener('mouseup', onMouseUp);
    return () => {
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    const cssRenderer = cssRendererRef.current;
    const controls = controlsRef.current;
    if (!scene || !camera || !renderer || !cssRenderer || !controls) return;

    let running = true;
    let wasMoving = false;
    let heldSince = 0;

    const animate = () => {
      if (!running) return;
      requestAnimationFrame(animate);

      const colors = colorsRef.current;
      // Hidden by the packet feed on a phone: nothing to draw, and no dots to
      // save up for when it is back.
      if (!colors || !renderer.domElement.parentElement?.clientWidth) {
        dataRef.current.particles.length = 0;
        return;
      }

      const { nodes, links, particles, litLinks, isMoving } = dataRef.current;
      const now = Date.now();
      const moving = isMoving();
      const cameraMoved = controls.update();
      if (
        !dirtyRef.current &&
        !moving &&
        !wasMoving &&
        !cameraMoved &&
        particles.length === 0 &&
        litLinks.size === 0
      ) {
        return;
      }
      dirtyRef.current = false;

      for (const [key, until] of litLinks) if (until < now) litLinks.delete(key);

      const drawn = drawnRef.current;
      const hold = reducedMotionRef.current && moving && now - heldSince < STILL_MS;
      if (!hold) heldSince = now;
      wasMoving = moving;
      for (const node of nodes.values()) {
        const at = drawn.get(node.id);
        if (!at) drawn.set(node.id, new THREE.Vector3(node.x ?? 0, node.y ?? 0, node.z ?? 0));
        else if (!hold) at.set(node.x ?? 0, node.y ?? 0, node.z ?? 0);
      }
      for (const id of drawn.keys()) if (!nodes.has(id)) drawn.delete(id);

      if (fittingRef.current && !heldRef.current && drawn.size > 0) {
        const goal = fitView(
          drawn.values(),
          camera,
          renderer.domElement.clientHeight,
          threeDRef.current
        );
        const offset = camera.position.clone().sub(controls.target);
        const wanted = goal.center.clone().add(offset.clone().setLength(goal.distance));
        const off = Math.max(
          wanted.distanceTo(camera.position),
          goal.center.distanceTo(controls.target)
        );
        // Glide there, or be there at once with reduced motion.
        const step = reducedMotionRef.current || off < 1 ? 1 : 0.12;
        controls.target.lerp(goal.center, step);
        camera.position.lerp(wanted, step);
        controls.update();
        if (step < 1) dirtyRef.current = true;
      }

      const currentNodeIds = new Set<string>();

      for (const node of nodes.values()) {
        currentNodeIds.add(node.id);

        let nd = nodeMeshesRef.current.get(node.id);
        if (!nd) {
          const isSelf = node.type === 'self';
          const radius = isSelf ? 12 : 6;
          const geometry = new THREE.SphereGeometry(radius, 16, 12);
          const material = new THREE.MeshBasicMaterial({
            color: getBaseNodeColor(node, colors),
          });
          const mesh = new THREE.Mesh(geometry, material);
          mesh.userData.nodeId = node.id;
          scene.add(mesh);

          const labelDiv = document.createElement('div');
          labelDiv.style.fontSize = '11px';
          labelDiv.style.fontFamily = 'sans-serif';
          labelDiv.style.textAlign = 'center';
          labelDiv.style.whiteSpace = 'nowrap';
          labelDiv.style.textShadow =
            '0 0 4px hsl(var(--background)), 0 0 2px hsl(var(--background))';
          const label = new CSS2DObject(labelDiv);
          label.position.set(0, -(radius + 6), 0);
          mesh.add(label);

          nd = { mesh, label, labelDiv };
          nodeMeshesRef.current.set(node.id, nd);
          raycastTargetsRef.current.push(mesh);
        }

        nd.mesh.position.copy(drawn.get(node.id)!);
        const labelColor = node.isAmbiguous
          ? 'hsl(var(--muted-foreground))'
          : 'hsl(var(--foreground))';
        if (nd.labelDiv.style.color !== labelColor) {
          nd.labelDiv.style.color = labelColor;
        }
        const labelText = getSceneNodeLabel(node);
        if (nd.labelDiv.textContent !== labelText) {
          nd.labelDiv.textContent = labelText;
        }
      }

      for (const [id, nd] of nodeMeshesRef.current) {
        if (!currentNodeIds.has(id)) {
          nd.mesh.remove(nd.label);
          nd.labelDiv.remove();
          scene.remove(nd.mesh);
          nd.mesh.geometry.dispose();
          (nd.mesh.material as THREE.Material).dispose();
          const meshIdx = raycastTargetsRef.current.indexOf(nd.mesh);
          if (meshIdx >= 0) raycastTargetsRef.current.splice(meshIdx, 1);
          nodeMeshesRef.current.delete(id);
        }
      }

      let hitObject: THREE.Mesh | undefined;
      if (mouseRef.current) {
        raycasterRef.current.setFromCamera(mouseRef.current, camera);
        const intersects = raycasterRef.current.intersectObjects(raycastTargetsRef.current, false);
        hitObject = intersects[0]?.object as THREE.Mesh | undefined;
      }
      const hitId = (hitObject?.userData?.nodeId as string | undefined) ?? null;
      if (hitId !== hoveredNodeIdRef.current) {
        hoveredNodeIdRef.current = hitId;
        setHoveredNodeId(hitId);
      }
      const activeId = pinnedNodeIdRef.current ?? hoveredNodeIdRef.current;

      const solidLinks = [];
      const dashedLinks = [];
      for (const link of links.values()) {
        const { sourceId, targetId } = getLinkId(link);
        if (currentNodeIds.has(sourceId) && currentNodeIds.has(targetId)) {
          if (link.hasDirectObservation || !link.hasHiddenIntermediate) {
            solidLinks.push(link);
          } else {
            dashedLinks.push(link);
          }
        }
      }

      const connectedIds = activeId ? new Set<string>([activeId]) : null;

      const linkLine = linkLineRef.current;
      if (linkLine) {
        const geometry = linkLine.geometry as THREE.BufferGeometry;
        const requiredLength = solidLinks.length * 6;
        const highlightRequiredLength = (solidLinks.length + dashedLinks.length) * 6;
        if (linkPositionBufferRef.current.length < requiredLength) {
          linkPositionBufferRef.current = growFloat32Buffer(
            linkPositionBufferRef.current,
            requiredLength
          );
          geometry.setAttribute(
            'position',
            new THREE.BufferAttribute(linkPositionBufferRef.current, 3).setUsage(
              THREE.DynamicDrawUsage
            )
          );
        }

        const highlightLine = highlightLineRef.current;
        if (highlightLine && highlightPositionBufferRef.current.length < highlightRequiredLength) {
          highlightPositionBufferRef.current = growFloat32Buffer(
            highlightPositionBufferRef.current,
            highlightRequiredLength
          );
          (highlightLine.geometry as THREE.BufferGeometry).setAttribute(
            'position',
            new THREE.BufferAttribute(highlightPositionBufferRef.current, 3).setUsage(
              THREE.DynamicDrawUsage
            )
          );
        }

        const positions = linkPositionBufferRef.current;
        const hlPositions = highlightPositionBufferRef.current;
        let idx = 0;
        let hlIdx = 0;

        for (const link of solidLinks) {
          const { sourceId, targetId } = getLinkId(link);
          const sNode = drawn.get(sourceId);
          const tNode = drawn.get(targetId);
          if (!sNode || !tNode) continue;

          const { x: sx, y: sy, z: sz } = sNode;
          const { x: tx, y: ty, z: tz } = tNode;

          positions[idx++] = sx;
          positions[idx++] = sy;
          positions[idx++] = sz;
          positions[idx++] = tx;
          positions[idx++] = ty;
          positions[idx++] = tz;

          const active = !!activeId && (sourceId === activeId || targetId === activeId);
          if (active) connectedIds?.add(sourceId === activeId ? targetId : sourceId);
          if (active || (litLinks.size > 0 && litLinks.has(buildLinkKey(sourceId, targetId)))) {
            hlPositions[hlIdx++] = sx;
            hlPositions[hlIdx++] = sy;
            hlPositions[hlIdx++] = sz;
            hlPositions[hlIdx++] = tx;
            hlPositions[hlIdx++] = ty;
            hlPositions[hlIdx++] = tz;
          }
        }

        for (const link of dashedLinks) {
          const { sourceId, targetId } = getLinkId(link);
          const active = !!activeId && (sourceId === activeId || targetId === activeId);
          if (active || (litLinks.size > 0 && litLinks.has(buildLinkKey(sourceId, targetId)))) {
            const sNode = drawn.get(sourceId);
            const tNode = drawn.get(targetId);
            if (!sNode || !tNode) continue;

            if (active) connectedIds?.add(sourceId === activeId ? targetId : sourceId);
            hlPositions[hlIdx++] = sNode.x;
            hlPositions[hlIdx++] = sNode.y;
            hlPositions[hlIdx++] = sNode.z;
            hlPositions[hlIdx++] = tNode.x;
            hlPositions[hlIdx++] = tNode.y;
            hlPositions[hlIdx++] = tNode.z;
          }
        }

        const positionAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        if (positionAttr) {
          positionAttr.needsUpdate = true;
        }
        geometry.setDrawRange(0, idx / 3);
        linkLine.visible = idx > 0;

        if (highlightLine) {
          const hlGeometry = highlightLine.geometry as THREE.BufferGeometry;
          const hlAttr = hlGeometry.getAttribute('position') as THREE.BufferAttribute | undefined;
          if (hlAttr) {
            hlAttr.needsUpdate = true;
          }
          hlGeometry.setDrawRange(0, hlIdx / 3);
          highlightLine.visible = hlIdx > 0;
        }
      }

      const dashedLinkLine = dashedLinkLineRef.current;
      if (dashedLinkLine) {
        const geometry = dashedLinkLine.geometry as THREE.BufferGeometry;
        const requiredLength = dashedLinks.length * 6;
        if (dashedLinkPositionBufferRef.current.length < requiredLength) {
          dashedLinkPositionBufferRef.current = growFloat32Buffer(
            dashedLinkPositionBufferRef.current,
            requiredLength
          );
          geometry.setAttribute(
            'position',
            new THREE.BufferAttribute(dashedLinkPositionBufferRef.current, 3).setUsage(
              THREE.DynamicDrawUsage
            )
          );
        }

        const positions = dashedLinkPositionBufferRef.current;
        let idx = 0;

        for (const link of dashedLinks) {
          const { sourceId, targetId } = getLinkId(link);
          const sNode = drawn.get(sourceId);
          const tNode = drawn.get(targetId);
          if (!sNode || !tNode) continue;

          positions[idx++] = sNode.x;
          positions[idx++] = sNode.y;
          positions[idx++] = sNode.z;
          positions[idx++] = tNode.x;
          positions[idx++] = tNode.y;
          positions[idx++] = tNode.z;
        }

        const positionAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        if (positionAttr) {
          positionAttr.needsUpdate = true;
        }
        geometry.setDrawRange(0, idx / 3);
        dashedLinkLine.visible = idx > 0;
        if (idx > 0 && positionAttr) {
          dashedLinkLine.computeLineDistances();
        }
      }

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
        const color = new THREE.Color();
        let visibleCount = 0;

        for (const p of particles) {
          if (p.progress < 0) continue;
          if (!currentNodeIds.has(p.fromNodeId) || !currentNodeIds.has(p.toNodeId)) continue;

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

          color.set(p.color);
          pColors[visibleCount * 3] = color.r;
          pColors[visibleCount * 3 + 1] = color.g;
          pColors[visibleCount * 3 + 2] = color.b;
          visibleCount++;
        }

        const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        const colorAttr = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
        if (posAttr) posAttr.needsUpdate = true;
        if (colorAttr) colorAttr.needsUpdate = true;
        geometry.setDrawRange(0, visibleCount);
        particlePoints.visible = visibleCount > 0;
      }

      const nextNeighbors = connectedIds
        ? Array.from(connectedIds)
            .filter((id) => id !== activeId)
            .sort()
        : [];
      if (!arraysEqual(hoveredNeighborIdsRef.current, nextNeighbors)) {
        hoveredNeighborIdsRef.current = nextNeighbors;
        setHoveredNeighborIds(nextNeighbors);
      }

      for (const [id, nd] of nodeMeshesRef.current) {
        const node = nodes.get(id);
        if (!node) continue;
        const mat = nd.mesh.material as THREE.MeshBasicMaterial;
        if (id === activeId) {
          mat.color.set(colors.active);
        } else if (connectedIds?.has(id)) {
          mat.color.set(colors.neighbor);
        } else {
          mat.color.set(getBaseNodeColor(node, colors));
        }
      }

      renderer.render(scene, camera);
      cssRenderer.render(scene, camera);
    };

    animate();
    return () => {
      running = false;
    };
  }, []);

  return { hoveredNodeId, hoveredNeighborIds, pinnedNodeId, clearActiveNode, fit };
}
