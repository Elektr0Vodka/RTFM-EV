import { clearGlass, fitText, font, title } from './drawKit';
import type { Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The clock: the time of this browser, the date, and how long the radio has
 * been connected. On the strip it is the time alone.
 */
const two = (value: number) => String(value).padStart(2, '0');

/** `3 d 4 h`, `4 h 12 m`, `12 m`: two parts at most. */
export function upTime(seconds: number): string {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes % 60} m`;
  return `${minutes} m`;
}

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const now = new Date(state.nowS * 1000);
  const time = `${two(now.getHours())}:${two(now.getMinutes())}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (frame.size === 'strip') {
    ctx.font = font(frame, h * 0.62, 700);
    ctx.fillStyle = style.glow;
    ctx.fillText(time, w / 2, h * 0.54);
    return;
  }
  const u = w / 100;
  title(frame, label('cockpit_i_clock'));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(frame, Math.min(30 * u, h * 0.4), 700);
  ctx.fillStyle = style.glow;
  ctx.fillText(time, w / 2, h * 0.44);
  ctx.font = font(frame, 5.2 * u, 600);
  ctx.fillStyle = style.glowDim;
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  ctx.fillText(date, w / 2, h * 0.68);
  const { radio } = state;
  const line = !radio.connected
    ? label('cockpit_i_clock_radio_down')
    : radio.upForS === null
      ? ''
      : label('cockpit_i_clock_radio_up', { time: upTime(radio.upForS) });
  if (line) {
    ctx.font = font(frame, 4.4 * u, 600);
    ctx.fillStyle = radio.connected ? style.glowAt(0.8) : style.caution;
    ctx.fillText(fitText(ctx, line.toUpperCase(), w - 10 * u), w / 2, h * 0.86);
  }
}

class Clock implements Instrument {
  draw = draw;
}

export const clockInstrument: InstrumentDef = {
  id: 'clock',
  nameKey: 'cockpit_instrument_clock',
  fits: ['small', 'medium', 'large', 'strip'],
  face: 'rect',
  intervalMs: 1000,
  create: () => new Clock(),
};
