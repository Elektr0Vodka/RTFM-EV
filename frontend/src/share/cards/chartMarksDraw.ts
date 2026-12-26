import type { ChartMarkSnapshot, PxBox } from './chartCapture';

// Event marks on a shared graph: on screen they are HTML over the chart, so the
// card draws them itself, from the places and colours the large panel reports.

/** Size of a flag's shape on the card. */
const SHAPE = 14;
const GAP = 18;
const LABEL_MAX = 220;

/** The outline of a shape, as its CSS clip-path says it (see --mark-shape-* in index.css). */
function tracePath(
  ctx: CanvasRenderingContext2D,
  clip: string,
  x: number,
  y: number,
  size: number
): void {
  ctx.beginPath();
  const polygon = /polygon\(([^)]*)\)/.exec(clip);
  if (polygon) {
    polygon[1].split(',').forEach((point, i) => {
      const [px, py] = point.trim().split(/\s+/).map(parseFloat);
      const to = [x + (px / 100) * size, y + (py / 100) * size] as const;
      if (i === 0) ctx.moveTo(...to);
      else ctx.lineTo(...to);
    });
    ctx.closePath();
    return;
  }
  const inset = /inset\(([\d.]+)%/.exec(clip);
  if (inset) {
    const by = (parseFloat(inset[1]) / 100) * size;
    ctx.rect(x + by, y + by, size - 2 * by, size - 2 * by);
    return;
  }
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, 2 * Math.PI);
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  flag: ChartMarkSnapshot['flags'][number],
  x: number,
  y: number
): void {
  ctx.fillStyle = flag.colour;
  tracePath(ctx, flag.clip, x, y, SHAPE);
  ctx.fill();
}

/** Bands, lines and flags over the plot, as far as the animation has come. */
export function drawPlotMarks(
  ctx: CanvasRenderingContext2D,
  marks: ChartMarkSnapshot,
  plot: PxBox,
  progress: number
): void {
  ctx.save();
  for (const band of marks.bands) {
    const width = Math.min(band.width, progress - band.x);
    if (width <= 0) continue;
    ctx.globalAlpha = marks.opacity;
    ctx.fillStyle = band.colour;
    ctx.fillRect(plot.x + band.x * plot.w, plot.y, width * plot.w, plot.h);
  }
  ctx.globalAlpha = 1;
  for (const flag of marks.flags) {
    if (flag.x > progress) continue;
    const x = plot.x + flag.x * plot.w;
    ctx.strokeStyle = flag.colour;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
    ctx.stroke();
    ctx.setLineDash([]);
    drawShape(ctx, flag, x - SHAPE / 2, plot.y);
  }
  ctx.restore();
}

/**
 * The line that names the marks: "Events  <shape> Antenna  <shape> Storm  +3 more".
 * `y` is the text's baseline.
 */
export function drawMarksLine(
  ctx: CanvasRenderingContext2D,
  marks: ChartMarkSnapshot,
  {
    x,
    y,
    right,
    colour,
    heading,
    more,
  }: {
    x: number;
    y: number;
    right: number;
    colour: string;
    heading: string;
    more: (count: number) => string;
  }
): void {
  const measure = (s: string) => ctx.measureText(s).width;
  const clipped = (label: string) => {
    if (measure(label) <= LABEL_MAX) return label;
    const chars = Array.from(label);
    while (chars.length > 1 && measure(`${chars.join('')}…`) > LABEL_MAX) chars.pop();
    return `${chars.join('')}…`;
  };
  ctx.fillStyle = colour;
  ctx.fillText(heading, x, y);
  let at = x + measure(heading) + GAP;
  const total = marks.flags.length;
  for (let i = 0; i < total; i += 1) {
    const flag = marks.flags[i];
    const label = clipped(flag.label);
    const width = SHAPE + 6 + measure(label);
    // Keep room to say how many are left out.
    const rest = i < total - 1 ? measure(more(total - i - 1)) + GAP : 0;
    if (at + width + rest > right) {
      ctx.fillStyle = colour;
      ctx.fillText(more(total - i), at, y);
      return;
    }
    drawShape(ctx, flag, at, y - SHAPE + 2);
    ctx.fillStyle = colour;
    ctx.fillText(label, at + SHAPE + 6, y);
    at += width + GAP;
  }
}
