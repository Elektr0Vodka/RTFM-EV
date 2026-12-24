import {
  AmbientLight,
  DirectionalLight,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { EvFrame } from './evAnimator';
import { EV_BODY, evCamera } from './evDims';
import type { EvFaceStyle } from './evFace';
import {
  applyEvFace,
  applyEvFaceStyle,
  applyEvFrame,
  applyEvOptions,
  buildEvRig,
  type EvRig,
} from './evModel';
import type { EvOptions, EvOutline } from './evOptions';
import { EV_FIXED, type EvColour } from './evPalette';

/**
 * Draws the rig. The scene lives on the CPU for as long as the renderer
 * object does; the WebGL context is taken when a picture is asked for and can
 * be given back at any time (`release`), after which the next picture takes a
 * new one. The app's maps hold WebGL contexts of their own and a browser
 * allows only so many per page, so this one is never kept for nothing.
 *
 * Two passes: the figure into an off-screen target, then one full-frame pass
 * that adds the contour around his silhouette and converts to sRGB.
 */

const POST_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const POST_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uInnerRadius;
uniform float uOuterRadius;
uniform vec3 uInner;
uniform vec3 uOuter;
uniform float uInnerOn;
uniform float uOuterOn;
varying vec2 vUv;

float solid(vec2 uv) {
  return smoothstep(0.35, 0.75, texture2D(tMap, uv).a);
}
vec3 toSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
void main() {
  vec4 c = texture2D(tMap, vUv);
  float inner = 0.0;
  float outer = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 0.3926991;
    vec2 d = vec2(cos(a), sin(a)) * uTexel;
    inner = max(inner, solid(vUv + d * uInnerRadius));
    inner = max(inner, solid(vUv + d * uInnerRadius * 0.5));
    outer = max(outer, solid(vUv + d * uOuterRadius));
    outer = max(outer, solid(vUv + d * uOuterRadius * 0.75));
  }
  outer = max(outer, inner) * uOuterOn;
  inner *= uInnerOn;
  vec3 rgb = c.a > 0.001 ? toSrgb(c.rgb / c.a) : vec3(0.0);
  vec4 result = vec4(uOuter * outer, outer);
  result = vec4(uInner * inner, inner) + result * (1.0 - inner);
  result = vec4(rgb * c.a, c.a) + result * (1.0 - c.a);
  gl_FragColor = result;
}`;

const rgbOf = (colour: EvColour): [number, number, number] => [
  ((colour >> 16) & 0xff) / 255,
  ((colour >> 8) & 0xff) / 255,
  (colour & 0xff) / 255,
];

export interface EvScreenRect {
  /** Bounding box of his screen in the picture, in 0..1 from the top left. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** 1 when the screen faces the viewer squarely, 0 when edge-on or turned away. */
  facing: number;
}

export interface EvCellPixels {
  rgba: Uint8Array;
  cols: number;
  rows: number;
  screen: EvScreenRect;
}

export class EvRenderer {
  readonly rig: EvRig;
  /** How many WebGL contexts this renderer has taken so far. */
  contextsTaken = 0;

  private scene = new Scene();
  private camera = new PerspectiveCamera(evCamera().fovDeg, 1, 0.5, 40);
  private postScene = new Scene();
  private postCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private post: ShaderMaterial;
  private postQuad: Mesh;
  private gl: WebGLRenderer | null = null;
  private target: WebGLRenderTarget | null = null;
  private cellTarget: WebGLRenderTarget | null = null;
  private lost = false;
  private outline: EvOutline = 'dark';
  private onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
  };

  constructor() {
    this.rig = buildEvRig();
    this.scene.add(this.rig.root);
    this.scene.add(new AmbientLight(0xffffff, 1.55));
    const key = new DirectionalLight(0xffffff, 2.0);
    key.position.set(-2.6, 4.2, 5);
    this.scene.add(key);
    const cam = evCamera();
    this.camera.position.set(...cam.position);
    this.camera.lookAt(...cam.target);
    this.post = new ShaderMaterial({
      vertexShader: POST_VERTEX,
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      uniforms: {
        tMap: { value: null },
        uTexel: { value: new Vector2(1, 1) },
        uInnerRadius: { value: 1 },
        uOuterRadius: { value: 2 },
        uInner: { value: new Vector3() },
        uOuter: { value: new Vector3() },
        uInnerOn: { value: 1 },
        uOuterOn: { value: 0 },
      },
    });
    this.postQuad = new Mesh(new PlaneGeometry(2, 2), this.post);
    this.postQuad.frustumCulled = false;
    this.postScene.add(this.postQuad);
  }

  get hasContext(): boolean {
    return this.gl !== null && !this.lost;
  }

  /** The look, and with `style` the character's screen voice and eye shape. */
  setOptions(options: EvOptions, style?: EvFaceStyle): void {
    applyEvOptions(this.rig, options);
    if (style) applyEvFaceStyle(this.rig, style);
    this.outline = options.outline;
  }

  /** Give the WebGL context back. The scene stays; the next picture takes a new one. */
  release(): void {
    this.target?.dispose();
    this.cellTarget?.dispose();
    this.target = null;
    this.cellTarget = null;
    if (this.gl) {
      this.gl.domElement.removeEventListener('webglcontextlost', this.onLost);
      this.gl.dispose();
      this.gl.forceContextLoss();
      this.gl = null;
    }
    this.lost = false;
  }

  dispose(): void {
    this.release();
    this.rig.dispose();
    this.post.dispose();
    this.postQuad.geometry.dispose();
  }

  private context(): WebGLRenderer | null {
    if (this.gl && this.lost) this.release();
    if (this.gl) return this.gl;
    try {
      const gl = new WebGLRenderer({
        alpha: true,
        antialias: false,
        powerPreference: 'low-power',
        preserveDrawingBuffer: false,
      });
      gl.setClearColor(0x000000, 0);
      gl.autoClear = true;
      gl.domElement.addEventListener('webglcontextlost', this.onLost);
      this.gl = gl;
      this.contextsTaken++;
      return gl;
    } catch {
      this.gl = null;
      return null;
    }
  }

  /**
   * Draw one frame at `width` x `height` CSS pixels. Returns the canvas that
   * holds the picture (copy it out before the browser's next paint), or null
   * when no WebGL context could be had.
   */
  render(frame: EvFrame, width: number, height: number, dpr: number): HTMLCanvasElement | null {
    const gl = this.context();
    if (!gl) return null;
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    // Supersample: more on a 1x display, where edges need it most.
    const ss = dpr >= 2 ? 1.5 : 2;
    const tw = Math.round(w * ss);
    const th = Math.round(h * ss);
    if (gl.domElement.width !== w || gl.domElement.height !== h) gl.setSize(w, h, false);
    if (!this.target || this.target.width !== tw || this.target.height !== th) {
      this.target?.dispose();
      this.target = new WebGLRenderTarget(tw, th, {
        samples: 4,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
      });
    }
    applyEvFace(this.rig, frame.face);
    applyEvFrame(this.rig, frame);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(this.scene, this.camera);

    // The contour is about 1/80 of his height thick, never under a pixel.
    const nominal = height / 1.5;
    const thickness = Math.max(1.1, Math.min(3, nominal / 80)) * dpr * ss;
    const u = this.post.uniforms;
    u.tMap.value = this.target.texture;
    u.uTexel.value.set(1 / tw, 1 / th);
    const sticker = this.outline === 'sticker';
    u.uInnerRadius.value = thickness;
    u.uOuterRadius.value = thickness * 2.1;
    u.uInnerOn.value = this.outline === 'none' ? 0 : 1;
    u.uOuterOn.value = sticker ? 1 : 0;
    const inner = this.outline === 'light' ? EV_FIXED.outlineLight : EV_FIXED.outlineDark;
    u.uInner.value.set(...rgbOf(inner));
    u.uOuter.value.set(...rgbOf(EV_FIXED.outlineLight));
    gl.setRenderTarget(null);
    gl.clear();
    gl.render(this.postScene, this.postCamera);
    return gl.domElement;
  }

  /** Where his screen is in the picture, for a frame of the given aspect. */
  screenRect(aspect: number): EvScreenRect {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.rig.root.updateMatrixWorld(true);
    const hw = EV_BODY.screenW / 2;
    const hh = EV_BODY.screenH / 2;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const p = new Vector3();
    for (const [x, y] of [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ]) {
      p.set(x, y, 0);
      this.rig.screen.localToWorld(p).project(this.camera);
      const sx = p.x * 0.5 + 0.5;
      const sy = 0.5 - p.y * 0.5;
      minX = Math.min(minX, sx);
      maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy);
      maxY = Math.max(maxY, sy);
    }
    const normal = new Vector3(0, 0, 1).transformDirection(this.rig.screen.matrixWorld);
    const centre = this.rig.screen.getWorldPosition(new Vector3());
    const toCamera = this.camera.position.clone().sub(centre).normalize();
    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
      facing: Math.max(0, normal.dot(toCamera)),
    };
  }

  /**
   * The figure alone (no contour, shadow or rings) at `cols` x `rows * 2`
   * pixels, read back for the character-cell output. Linear colour,
   * premultiplied, rows bottom to top.
   */
  renderCells(frame: EvFrame, cols: number, rows: number): EvCellPixels | null {
    const gl = this.context();
    if (!gl) return null;
    const height = rows * 2;
    if (!this.cellTarget || this.cellTarget.width !== cols || this.cellTarget.height !== height) {
      this.cellTarget?.dispose();
      this.cellTarget = new WebGLRenderTarget(cols, height, { samples: 4 });
    }
    applyEvFace(this.rig, frame.face);
    applyEvFrame(this.rig, frame);
    const shadowWas = this.rig.shadow.visible;
    const ringsWere = this.rig.rings.map((ring) => ring.visible);
    this.rig.shadow.visible = false;
    for (const ring of this.rig.rings) ring.visible = false;
    const aspect = cols / height;
    const screen = this.screenRect(aspect);
    gl.setRenderTarget(this.cellTarget);
    gl.clear();
    gl.render(this.scene, this.camera);
    const rgba = new Uint8Array(cols * height * 4);
    gl.readRenderTargetPixels(this.cellTarget, 0, 0, cols, height, rgba);
    gl.setRenderTarget(null);
    this.rig.shadow.visible = shadowWas;
    this.rig.rings.forEach((ring, i) => (ring.visible = ringsWere[i]));
    return { rgba, cols, rows, screen };
  }

  /** Geometry, texture and program counts, for the cost report. */
  info(): { geometries: number; textures: number; calls: number; triangles: number } | null {
    if (!this.gl) return null;
    const { memory, render } = this.gl.info;
    return {
      geometries: memory.geometries,
      textures: memory.textures,
      calls: render.calls,
      triangles: render.triangles,
    };
  }
}
