import { clearGlass, fitText, font, title } from './drawKit';
import type { CockpitLabel, Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * Protection: whether Spam Guard is on, and whether it is in lockdown. It
 * shows the state the app already holds and changes nothing.
 */
const WORDS: Record<'on' | 'off' | 'lockdown' | 'unknown', CockpitLabel> = {
  on: 'cockpit_i_protection_on',
  off: 'cockpit_i_protection_off',
  lockdown: 'cockpit_i_protection_lockdown',
  unknown: 'cockpit_i_protection_unknown',
};

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = w / 100;
  const guard = state.alerts.lockdown ? 'lockdown' : state.guard;
  title(frame, label('cockpit_i_protection'), guard === 'lockdown' ? style.caution : undefined);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // A shield: a steady shape, filled while the guard is on.
  const cx = w / 2;
  const cy = h * 0.42;
  const r = Math.min(w * 0.17, h * 0.22);
  ctx.beginPath();
  ctx.moveTo(cx - r, cy - r * 0.9);
  ctx.lineTo(cx + r, cy - r * 0.9);
  ctx.lineTo(cx + r, cy + r * 0.1);
  ctx.quadraticCurveTo(cx + r * 0.9, cy + r * 0.95, cx, cy + r * 1.3);
  ctx.quadraticCurveTo(cx - r * 0.9, cy + r * 0.95, cx - r, cy + r * 0.1);
  ctx.closePath();
  const colour = guard === 'lockdown' ? style.caution : guard === 'on' ? style.good : style.glowDim;
  ctx.lineWidth = Math.max(1.5, 1.2 * u);
  ctx.strokeStyle = colour;
  ctx.stroke();
  if (guard === 'on' || guard === 'lockdown') {
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.font = font(frame, 4.4 * u, 600);
  ctx.fillStyle = style.glowDim;
  ctx.fillText(
    fitText(ctx, label('cockpit_i_protection_guard').toUpperCase(), w - 10 * u),
    cx,
    h * 0.76
  );
  ctx.font = font(frame, 7 * u, 700);
  ctx.fillStyle = guard === 'unknown' || guard === 'off' ? style.glowDim : colour;
  ctx.fillText(fitText(ctx, label(WORDS[guard]).toUpperCase(), w - 10 * u), cx, h * 0.88);
}

class Protection implements Instrument {
  draw = draw;
  news(state: InstrumentFrame['state']): string {
    return state.alerts.lockdown ? 'lockdown' : state.guard;
  }
  alert(state: InstrumentFrame['state']) {
    return state.alerts.lockdown ? ('caution' as const) : ('none' as const);
  }
}

export const protectionInstrument: InstrumentDef = {
  id: 'protection',
  nameKey: 'cockpit_instrument_protection',
  fits: ['small', 'medium', 'large'],
  face: 'rect',
  intervalMs: 1000,
  create: () => new Protection(),
};
