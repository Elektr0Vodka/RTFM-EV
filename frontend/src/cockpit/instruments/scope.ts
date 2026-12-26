import { SCOPE_RING_RADII, type ScopeDot } from '../data/scopeModel';
import { clearGlass, fitText, font } from './drawKit';
import type { Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The scope: every node heard lately as a mark, by its real direction from the
 * own position (north is up) and on a ring for its hop count. A node whose
 * direction is unknown sits on the dashed arc under the rings. A hollow mark
 * is a direction that comes from a guessed position; a halo is a node first
 * seen just now.
 */

const DEG = Math.PI / 180;

/** One mark per role, so roles are told apart by shape and not by colour alone. */
function mark(
  ctx: CanvasRenderingContext2D,
  dot: ScopeDot,
  x: number,
  y: number,
  r: number,
  hollow: boolean
): void {
  ctx.beginPath();
  switch (dot.role) {
    case 'repeater':
      ctx.moveTo(x, y - r * 1.25);
      ctx.lineTo(x + r * 1.25, y);
      ctx.lineTo(x, y + r * 1.25);
      ctx.lineTo(x - r * 1.25, y);
      ctx.closePath();
      break;
    case 'room':
      ctx.rect(x - r, y - r, r * 2, r * 2);
      break;
    case 'sensor':
      ctx.moveTo(x, y - r * 1.25);
      ctx.lineTo(x + r * 1.15, y + r * 0.9);
      ctx.lineTo(x - r * 1.15, y + r * 0.9);
      ctx.closePath();
      break;
    default:
      ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  if (hollow) ctx.stroke();
  else ctx.fill();
}

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = w / 100;
  const { scope } = state;
  const cx = w / 2;
  const cy = h * 0.455;
  const radius = w * 0.358;
  const target = state.jump.current ? (state.jump.facts?.key ?? null) : null;

  // Rings: one per hop count, the outer one for three hops or more.
  ctx.lineWidth = Math.max(1, 0.28 * u);
  ctx.strokeStyle = scope.ownKnown ? style.screenLine : style.glowAt(0.1);
  for (const share of SCOPE_RING_RADII) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * share, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  // Cross hairs, and ticks every 30 degrees on the rim.
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = style.glowDim;
  for (let a = 0; a < 360; a += 30) {
    const sin = Math.sin(a * DEG);
    const cos = Math.cos(a * DEG);
    const inner = a % 90 === 0 ? 0.94 : 0.97;
    ctx.beginPath();
    ctx.moveTo(cx + sin * radius * inner, cy - cos * radius * inner);
    ctx.lineTo(cx + sin * radius, cy - cos * radius);
    ctx.stroke();
  }
  // North.
  ctx.fillStyle = style.glow;
  ctx.font = font(frame, 4.4 * u, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - radius - 3.6 * u);
  // Hop counts along the east arm.
  ctx.font = font(frame, 2.9 * u, 600);
  ctx.fillStyle = style.glowDim;
  ['0', '1', '2', '3+'].forEach((text, i) => {
    ctx.fillText(text, cx + radius * SCOPE_RING_RADII[i] - 2.6 * u, cy + 2.6 * u);
  });

  // The ship in the middle.
  ctx.fillStyle = style.glow;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 2 * u);
  ctx.lineTo(cx + 1.5 * u, cy + 1.6 * u);
  ctx.lineTo(cx, cy + 0.8 * u);
  ctx.lineTo(cx - 1.5 * u, cy + 1.6 * u);
  ctx.closePath();
  ctx.fill();

  // The arc for nodes whose direction is not known: wider when that is all of them.
  const arcRadius = w * 0.45;
  const arcHalf = (scope.ownKnown ? 48 : 112) * DEG;
  const unknown = scope.dots.filter((d) => d.place === 'unknown');
  const arcPoint = (dot: ScopeDot, row: number) => {
    // From the left end, under the scope, to the right end.
    const a = Math.PI / 2 + arcHalf - dot.arc * arcHalf * 2;
    const r = arcRadius - row * 3.4 * u;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  };
  if (unknown.length > 0 || !scope.ownKnown) {
    ctx.strokeStyle = style.glowDim;
    ctx.setLineDash([1.6 * u, 1.6 * u]);
    ctx.beginPath();
    ctx.arc(cx, cy, arcRadius + 2.4 * u, Math.PI / 2 - arcHalf, Math.PI / 2 + arcHalf);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const size = 1.25 * u;
  const place = (dot: ScopeDot, i: number) => {
    if (dot.place === 'bearing') {
      const a = (dot.bearing ?? 0) * DEG;
      return {
        x: cx + Math.sin(a) * radius * dot.radius,
        y: cy - Math.cos(a) * radius * dot.radius,
      };
    }
    // Two rows when there are many, so the marks do not run together.
    return arcPoint(dot, unknown.length > 22 ? i % 2 : 0);
  };
  let unknownIndex = 0;
  for (const dot of scope.dots) {
    const { x, y } = place(dot, dot.place === 'unknown' ? unknownIndex++ : 0);
    const level = 0.42 + 0.58 * dot.recent;
    if (dot.fresh > 0) {
      // First seen just now: a halo that shrinks away over minutes.
      ctx.strokeStyle = style.glowAt(0.25 + 0.55 * dot.fresh);
      ctx.lineWidth = Math.max(1, 0.5 * u);
      ctx.beginPath();
      ctx.arc(x, y, size * (2.2 + 1.4 * dot.fresh), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = dot.fresh > 0 ? 1 : level;
    ctx.fillStyle = style.glow;
    ctx.strokeStyle = style.glow;
    ctx.lineWidth = Math.max(1, 0.42 * u);
    const hollow = dot.guessed || dot.place === 'unknown';
    if (dot.guessed) ctx.setLineDash([0.7 * u, 0.55 * u]);
    mark(ctx, dot, x, y, dot.fresh > 0 ? size * 1.25 : size, hollow);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    if (dot.key === target) {
      // Where the ship is going: brackets round the mark.
      const b = size * 3;
      ctx.strokeStyle = style.glow;
      ctx.lineWidth = Math.max(1, 0.45 * u);
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(x + sx * b, y + sy * b * 0.45);
        ctx.lineTo(x + sx * b, y + sy * b);
        ctx.lineTo(x + sx * b * 0.45, y + sy * b);
        ctx.stroke();
      }
    }
  }

  // Under the scope: how many, and what the arc is.
  ctx.textAlign = 'center';
  ctx.font = font(frame, 3.3 * u, 600);
  ctx.fillStyle = style.glowDim;
  const noteY = cy + arcRadius - 9 * u;
  if (!scope.ownKnown) {
    ctx.fillStyle = style.glow;
    ctx.fillText(
      fitText(ctx, label('cockpit_i_scope_no_position'), w * 0.5),
      cx,
      cy + radius * 0.5
    );
    ctx.fillStyle = style.glowDim;
  }
  if (unknown.length > 0) {
    ctx.fillText(
      fitText(ctx, label('cockpit_i_scope_unknown', { count: unknown.length }), w * 0.56),
      cx,
      scope.ownKnown ? cy + arcRadius - 4.6 * u : noteY + 4 * u
    );
  }
}

class Scope implements Instrument {
  draw = draw;
  /** A node that is new, or a new place to go: worth a look. */
  news(state: InstrumentFrame['state']): string {
    const fresh = state.scope.dots.filter((d) => d.fresh > 0.9).map((d) => d.key);
    return `${fresh.join(',')}|${state.jump.current ? (state.jump.facts?.key ?? '') : ''}`;
  }
  alert(state: InstrumentFrame['state']) {
    return state.alerts.watch ? ('caution' as const) : ('none' as const);
  }
}

export const scopeInstrument: InstrumentDef = {
  id: 'scope',
  nameKey: 'cockpit_instrument_scope',
  fits: ['large', 'medium'],
  face: 'round',
  intervalMs: 1000,
  create: () => new Scope(),
};
