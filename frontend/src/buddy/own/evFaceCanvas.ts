import type { EvFaceGrid } from './evFace';
import { EV_CELL_H, EV_CELL_W, evGlyph } from './evFont';
import { cssColour, EV_FIXED, type EvColour } from './evPalette';

/** Canvas pixels per font dot. 4 gives a 384 x 288 texture for the 16 x 9 grid. */
export const EV_FACE_DOT_PX = 4;

const LEVEL_SCALE = [0, 0.34, 0.78, 1];

export function evFaceCanvasSize(grid: { cols: number; rows: number }, dot = EV_FACE_DOT_PX) {
  return { width: grid.cols * EV_CELL_W * dot, height: grid.rows * EV_CELL_H * dot };
}

/**
 * Draw a face grid: every lit font dot is one square of `dot` pixels, a
 * double-size character uses squares twice as large. The glass colour, a soft
 * glow and the vignette are part of the picture, so the same canvas serves as
 * the 3D screen texture and as a flat copy.
 */
export function drawEvFace(
  ctx: CanvasRenderingContext2D,
  grid: EvFaceGrid,
  colour: EvColour,
  dot = EV_FACE_DOT_PX
): void {
  const { width, height } = evFaceCanvasSize(grid, dot);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  ctx.fillStyle = cssColour(EV_FIXED.screenGlass);
  ctx.fillRect(0, 0, width, height);
  // A faint lit centre, as on a tube that is switched on.
  const glow = ctx.createRadialGradient(
    width / 2,
    height / 2,
    0,
    width / 2,
    height / 2,
    width * 0.62
  );
  glow.addColorStop(0, cssColour(colour, 0.1));
  glow.addColorStop(1, cssColour(colour, 0));
  ctx.fillStyle = glow;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillRect(0, 0, width, height);

  const dots = (ch: string, x0: number, y0: number, size: number) => {
    const glyph = evGlyph(ch);
    for (let y = 0; y < EV_CELL_H; y++) {
      let run = 0;
      for (let x = 0; x <= EV_CELL_W; x++) {
        const lit = x < EV_CELL_W && glyph[y * EV_CELL_W + x] === 1;
        if (lit) run++;
        else if (run > 0) {
          ctx.fillRect(x0 + (x - run) * size, y0 + y * size, run * size, size);
          run = 0;
        }
      }
    }
  };
  const pass = (blur: number, alpha: number) => {
    ctx.shadowColor = cssColour(colour);
    ctx.shadowBlur = blur;
    ctx.globalAlpha = alpha;
    grid.cells.forEach((cell, i) => {
      if (cell.level === 0 || cell.ch === ' ') return;
      ctx.fillStyle = cssColour(colour, LEVEL_SCALE[cell.level]);
      dots(
        cell.ch,
        (i % grid.cols) * EV_CELL_W * dot,
        Math.floor(i / grid.cols) * EV_CELL_H * dot,
        dot
      );
    });
    for (const glyph of grid.big) {
      if (glyph.level === 0) continue;
      ctx.fillStyle = cssColour(colour, LEVEL_SCALE[glyph.level]);
      dots(glyph.ch, glyph.col * EV_CELL_W * dot, glyph.row * EV_CELL_H * dot, dot * 2);
    }
  };
  ctx.globalCompositeOperation = 'source-over';
  pass(dot * 2.5, 0.55);
  pass(0, 1);
  ctx.restore();
}
