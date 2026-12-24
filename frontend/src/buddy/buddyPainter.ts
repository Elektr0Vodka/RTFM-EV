import { isDarkTheme, THEME_CHANGE_EVENT } from '../utils/theme';
import type { BuddyPicture, SpriteMouth } from './buddyFigure';

/**
 * Draws a sprite sheet character on a canvas inside the buddy element: all
 * characters about equally tall, sharp at any screen scale, readable on dark
 * themes and in the colour of a CRT theme.
 */

export type Layers = BuddyPicture['layers'];
type Size = { width: number; height: number };
type Rgb = readonly [number, number, number];

/** How tall a buddy stands (CSS px), and how wide a wide one may get. */
const BODY_HEIGHT_PX = 110;
const BODY_MAX_WIDTH_PX = 140;
/** This close to its own size the art is left alone, which is sharpest. */
const KEEP_SIZE_WITHIN = 0.15;
/** A cut from one pose to a very different one fades over this time. */
export const BLEND_MS = 120;
/** Room around the frame for the outline (CSS px). */
const PAD_PX = 2;
/** Outline a character on a dark theme when this share of its edge is dark. */
const DARK_EDGE_SHARE = 0.1;
/** Darker than this (0 to 255) disappears on a dark theme. */
const DARK_LUMA = 70;
/** Less opaque than this does not count as part of the figure. */
const SOLID_ALPHA = 128;

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** What the drawn pixels of a pose say about the character. */
export function measurePose({ data, width, height }: ImageData): Size & { darkEdge: number } {
  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] >= SOLID_ALPHA;
  let [left, top, right, bottom, edge, dark] = [width, height, -1, -1, 0, 0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!solid(x, y)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1)) continue;
      edge += 1;
      const i = (y * width + x) * 4;
      if (luma(data[i], data[i + 1], data[i + 2]) < DARK_LUMA) dark += 1;
    }
  }
  return {
    width: Math.max(0, right - left + 1),
    height: Math.max(0, bottom - top + 1),
    darkEdge: edge > 0 ? dark / edge : 0,
  };
}

/** The scale that makes a character as tall as the others. */
export function scaleFor({ width, height }: Size): number {
  if (width <= 0 || height <= 0) return 1;
  const scale = Math.min(BODY_HEIGHT_PX / height, BODY_MAX_WIDTH_PX / width);
  return Math.abs(scale - 1) <= KEEP_SIZE_WITHIN ? 1 : scale;
}

/**
 * Recolour to one phosphor colour by brightness, as a CRT does. Black keeps a
 * faint glow, and only the brightest parts go a little toward white, so the
 * hue stays that of the theme.
 */
export function toPhosphor(data: Uint8ClampedArray, colour: Rgb): void {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const light = luma(data[i], data[i + 1], data[i + 2]) / 255;
    const strength = 0.1 + 0.9 * light;
    const white = Math.max(0, light - 0.8) * 1.5;
    for (let c = 0; c < 3; c += 1) {
      data[i + c] = colour[c] * strength * (1 - white) + 255 * white;
    }
  }
}

/** Load a sprite sheet, ready to draw. */
export async function loadSheet(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/** A canvas to draw on; `ctx` is null where there is none (jsdom). */
function surface(width: number, height: number, read = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: read }) };
}

/** The patches of `mouth.png`, one above the other. */
export interface MouthSheet {
  image: CanvasImageSource;
  /** Height of one patch. */
  height: number;
}

type Surface = ReturnType<typeof surface>;

function clear({ canvas, ctx }: Surface): CanvasRenderingContext2D | null {
  ctx?.clearRect(0, 0, canvas.width, canvas.height);
  return ctx;
}

/** The colours themes.css sets for the buddy. */
function readTheme(): { outline: string | null; phosphor: Rgb | null } {
  const css = getComputedStyle(document.documentElement);
  const outline = isDarkTheme() ? css.getPropertyValue('--buddy-outline').trim() : '';
  const phosphor = css.getPropertyValue('--buddy-phosphor').trim();
  // Any CSS colour becomes numbers by painting one pixel with it.
  const { ctx } = surface(1, 1, true);
  if (!phosphor || !ctx) return { outline: outline || null, phosphor: null };
  ctx.fillStyle = phosphor;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return { outline: outline || null, phosphor: [r, g, b] };
}

export class BuddyPainter {
  /** The frame on screen (CSS px). */
  readonly size: Size;
  private readonly outlined: boolean;
  /** The frame as it is in the sheet. */
  private readonly frame: Surface;
  private readonly enlarged = surface(1, 1);
  private readonly screen = surface(1, 1);
  /** The picture to show, and what it takes over from during a blend. */
  private readonly next = surface(1, 1);
  private readonly last = surface(1, 1);
  /** Colours of the theme, read when they are first needed and when it changes. */
  private theme: { outline: string | null; phosphor: Rgb | null } | null = null;
  private pixelRatio = 0;
  private layers: Layers = [];
  private mouth: SpriteMouth | null = null;
  /** How the buddy element was mirrored when it was last painted. */
  private mirrored = '';
  private blendFrom = 0;
  private request = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly sheet: CanvasImageSource,
    private readonly native: Size,
    rest: Layers,
    private readonly mouths?: MouthSheet,
    /** Times the usual size. */
    times = 1
  ) {
    this.frame = surface(native.width, native.height, true);
    this.drawFrame(rest);
    const pose = this.frame.ctx?.getImageData(0, 0, native.width, native.height);
    const measured = pose ? measurePose(pose) : { width: 0, height: 0, darkEdge: 0 };
    const scale = scaleFor(measured) * times;
    this.outlined = measured.darkEdge >= DARK_EDGE_SHARE;
    this.size = {
      width: Math.round(native.width * scale),
      height: Math.round(native.height * scale),
    };
    const { style } = this.screen.canvas;
    style.position = 'absolute';
    style.left = style.top = `${-PAD_PX}px`;
    style.width = `${this.size.width + 2 * PAD_PX}px`;
    style.height = `${this.size.height + 2 * PAD_PX}px`;
    // Tailwind's reset caps the width of a canvas at that of its parent.
    style.maxWidth = 'none';
    style.pointerEvents = 'none';
    el.style.width = `${this.size.width}px`;
    el.style.height = `${this.size.height}px`;
    el.append(this.screen.canvas);
    window.addEventListener(THEME_CHANGE_EVENT, this.onTheme);
    window.addEventListener('resize', this.onResize);
  }

  /** Show these parts of the sheet; none hides the buddy but keeps its box. */
  paint(layers: Layers, cut: boolean, mouth: SpriteMouth | null = null): void {
    const sameMouth = mouth?.patch === this.mouth?.patch;
    this.mouth = mouth;
    if (String(layers) === String(this.layers)) {
      if (sameMouth || layers.length === 0) return;
      this.compose();
      // A blend that is on takes the new mouth along.
      if (!this.request) this.show(1);
      return;
    }
    const { visibility, scale } = this.el.style;
    // Not when it turned around: the old picture would flash the wrong way.
    const blend =
      cut && layers.length > 0 && visibility !== 'hidden' && this.layers.length > 0
        ? scale === this.mirrored && !document.hidden
        : false;
    this.stopBlend();
    this.layers = layers;
    this.mirrored = scale;
    this.el.style.visibility = layers.length > 0 ? '' : 'hidden';
    if (layers.length === 0) return;
    if (blend) {
      const { canvas } = this.screen;
      clear(this.last)?.drawImage(canvas, 0, 0);
    }
    this.compose();
    if (blend) {
      this.blendFrom = performance.now();
      this.request = requestAnimationFrame(this.blend);
    } else {
      this.show(1);
    }
  }

  dispose(): void {
    this.stopBlend();
    window.removeEventListener(THEME_CHANGE_EVENT, this.onTheme);
    window.removeEventListener('resize', this.onResize);
    this.screen.canvas.remove();
  }

  private readonly onTheme = (): void => {
    this.theme = null;
    this.repaint();
  };

  /** Zooming the page or moving it to another screen changes the pixel ratio. */
  private readonly onResize = (): void => {
    if (window.devicePixelRatio !== this.pixelRatio) this.repaint();
  };

  private readonly blend = (): void => {
    const part = Math.min(1, Math.max(0, (performance.now() - this.blendFrom) / BLEND_MS));
    this.show(part);
    this.request = part < 1 ? requestAnimationFrame(this.blend) : 0;
  };

  private repaint(): void {
    if (this.layers.length === 0) return;
    this.stopBlend();
    this.compose();
    this.show(1);
  }

  private stopBlend(): void {
    if (this.request) cancelAnimationFrame(this.request);
    this.request = 0;
  }

  private drawFrame(layers: Layers): void {
    const { width, height } = this.native;
    const ctx = clear(this.frame);
    for (const [x, y] of layers) {
      ctx?.drawImage(this.sheet, x, y, width, height, 0, 0, width, height);
    }
    if (!ctx || !this.mouth || !this.mouths) return;
    // The patch is that part of the picture as a whole, not something on top.
    const [x, y, w, h] = this.mouth.box;
    const { image, height: patchHeight } = this.mouths;
    ctx.clearRect(x, y, w, h);
    ctx.drawImage(image, 0, this.mouth.patch * patchHeight, w, h, x, y, w, h);
  }

  /** Give the canvases as many pixels as the screen has for them. */
  private fit(): void {
    const ratio = window.devicePixelRatio || 1;
    if (ratio === this.pixelRatio) return;
    this.pixelRatio = ratio;
    for (const { canvas } of [this.screen, this.next, this.last]) {
      canvas.width = Math.round((this.size.width + 2 * PAD_PX) * ratio);
      canvas.height = Math.round((this.size.height + 2 * PAD_PX) * ratio);
    }
  }

  /** Draw the current picture on `next`: colours, size, outline. */
  private compose(): void {
    this.fit();
    this.drawFrame(this.layers);
    const ctx = clear(this.next);
    if (!ctx) return;
    this.theme ??= readTheme();
    const { outline, phosphor } = this.theme;
    if (phosphor) this.recolour(phosphor);

    // Whole steps first, which keeps the pixels square, then down to size.
    const { canvas } = this.frame;
    const width = Math.round(this.size.width * this.pixelRatio);
    const height = Math.round(this.size.height * this.pixelRatio);
    const steps = Math.ceil(width / canvas.width);
    let source = canvas;
    if (steps > 1) {
      source = this.enlarged.canvas;
      // Setting the size also clears it.
      source.width = canvas.width * steps;
      source.height = canvas.height * steps;
      const big = this.enlarged.ctx;
      if (big) big.imageSmoothingEnabled = false;
      big?.drawImage(canvas, 0, 0, source.width, source.height);
    }
    ctx.imageSmoothingEnabled = source.width !== width;
    ctx.imageSmoothingQuality = 'high';
    const pad = Math.round(PAD_PX * this.pixelRatio);
    const draw = (dx: number, dy: number) =>
      ctx.drawImage(source, pad + dx, pad + dy, width, height);

    if (this.outlined && outline) {
      const line = Math.max(1, Math.round(this.pixelRatio));
      for (const dx of [-line, 0, line]) for (const dy of [-line, 0, line]) draw(dx, dy);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = outline;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    }
    draw(0, 0);
  }

  private recolour(phosphor: Rgb): void {
    const { ctx, canvas } = this.frame;
    const pixels = ctx?.getImageData(0, 0, canvas.width, canvas.height);
    if (!ctx || !pixels) return;
    toPhosphor(pixels.data, phosphor);
    ctx.putImageData(pixels, 0, 0);
  }

  /** Put `next` on screen, `part` of the way from the picture before it. */
  private show(part: number): void {
    const ctx = clear(this.screen);
    if (!ctx) return;
    if (part < 1) {
      ctx.globalAlpha = 1 - part;
      ctx.drawImage(this.last.canvas, 0, 0);
      // Adding up keeps what both pictures share fully opaque.
      ctx.globalCompositeOperation = 'lighter';
    }
    ctx.globalAlpha = part;
    ctx.drawImage(this.next.canvas, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}
