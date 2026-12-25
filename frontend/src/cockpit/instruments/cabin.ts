import { clearGlass, fitText, font, title } from './drawKit';
import type { Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The cabin screen: a buddy that is a flat picture has no back view, so he is
 * shown facing the viewer on a small screen, as a camera in the cabin would
 * show him. His own animation frames are drawn as they are.
 */

let scratchCtx: CanvasRenderingContext2D | null = null;

/** A small canvas the picture is put together on before it goes on the glass. */
function scratch(width: number, height: number): CanvasRenderingContext2D | null {
  if (!scratchCtx) scratchCtx = document.createElement('canvas').getContext('2d');
  if (!scratchCtx) return null;
  const { canvas } = scratchCtx;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return scratchCtx;
}

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = w / 100;
  title(frame, label('cockpit_i_cabin'));
  const picture = state.cabin;
  if (picture && picture.layers.length > 0) {
    const top = 12 * u;
    const room = h - top - 3 * u;
    // Whole pixels up, so a small sprite stays crisp.
    const scale = Math.max(
      1,
      Math.floor(Math.min((w - 8 * u) / picture.width, room / picture.height))
    );
    const dw = picture.width * scale;
    const dh = picture.height * scale;
    const dx = Math.round((w - dw) / 2);
    const dy = Math.round(top + (room - dh));
    // Put together at its own size first: a mouth replaces that part of the picture.
    const sprite = scratch(picture.width, picture.height);
    if (sprite) {
      sprite.clearRect(0, 0, picture.width, picture.height);
      for (const [sx, sy] of picture.layers) {
        sprite.drawImage(
          picture.image,
          sx,
          sy,
          picture.width,
          picture.height,
          0,
          0,
          picture.width,
          picture.height
        );
      }
      const mouth = picture.mouth;
      if (mouth) {
        const [mx, my, mw, mh] = mouth.box;
        sprite.clearRect(mx, my, mw, mh);
        sprite.drawImage(mouth.image, 0, mouth.patch * mouth.patchHeight, mw, mh, mx, my, mw, mh);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite.canvas, 0, 0, picture.width, picture.height, dx, dy, dw, dh);
    }
    ctx.imageSmoothingEnabled = true;
  } else {
    ctx.fillStyle = style.glowDim;
    ctx.font = font(frame, 4.6 * u, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, label('cockpit_i_standby'), w - 10 * u), w / 2, h * 0.56);
  }
  // Faint lines across the picture: it is a screen showing a camera.
  ctx.fillStyle = style.glowAt(0.05);
  for (let y = 12 * u; y < h; y += Math.max(3, 1.1 * u))
    ctx.fillRect(0, y, w, Math.max(1, 0.3 * u));
}

export const cabinInstrument: InstrumentDef = {
  id: 'cabin',
  nameKey: 'cockpit_instrument_cabin',
  fits: ['small', 'medium'],
  face: 'rect',
  intervalMs: 334,
  create: (): Instrument => ({ draw }),
};

/** An empty slot: the screen is on, with nothing to show. */
function drawStandby(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, label } = frame;
  const u = Math.min(w, h * 1.4) / 100;
  ctx.strokeStyle = style.screenLine;
  ctx.lineWidth = Math.max(1, 0.4 * u);
  const step = 9 * u;
  for (let x = step / 2; x < w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = step / 2; y < h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.fillStyle = style.screen;
  ctx.font = font(frame, 6 * u, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = fitText(ctx, label('cockpit_i_standby').toUpperCase(), w - 12 * u);
  const width = ctx.measureText(text).width + 8 * u;
  ctx.fillRect(w / 2 - width / 2, h / 2 - 6 * u, width, 12 * u);
  ctx.fillStyle = style.glowDim;
  ctx.fillText(text, w / 2, h / 2);
}

export const standbyInstrument: InstrumentDef = {
  id: 'standby',
  nameKey: 'cockpit_instrument_standby',
  fits: ['large', 'medium', 'small', 'strip'],
  face: 'rect',
  intervalMs: 5000,
  create: (): Instrument => ({ draw: drawStandby }),
};
