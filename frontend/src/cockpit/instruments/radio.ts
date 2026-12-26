import { shortAge } from '../data/nodeFacts';
import { clearGlass, fitText, font, meter, num, title } from './drawKit';
import type { Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The radio: noise floor, the last signal, airtime and the battery. When the
 * connection to the radio is gone it says so in words, steady, and nothing
 * else: the numbers would be stale.
 */

/** A battery's charge as a share, from its voltage (a single lithium cell). */
function batteryShare(volts: number): number {
  return Math.max(0, Math.min(1, (volts - 3.2) / (4.2 - 3.2)));
}

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = w / 100;
  const { radio } = state;

  if (!radio.connected) {
    title(frame, label('cockpit_i_radio'), style.caution);
    // A broken link, drawn.
    const cx = w / 2;
    const cy = h * 0.36;
    ctx.strokeStyle = style.caution;
    ctx.lineWidth = 1.5 * u;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + side * 8.5 * u, cy, 6.5 * u, 3.6 * u, side * 0.5, 0.6, Math.PI * 2 - 0.6);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.fillStyle = style.caution;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(frame, 8.4 * u, 700);
    ctx.fillText(
      fitText(ctx, label('cockpit_i_radio_lost').toUpperCase(), w - 10 * u),
      cx,
      h * 0.6
    );
    ctx.font = font(frame, 4.6 * u, 600);
    ctx.fillStyle = style.glowDim;
    const lines = [
      radio.lostForS === null
        ? ''
        : label('cockpit_i_radio_lost_for', { age: shortAge(radio.lostForS) }),
      label('cockpit_i_radio_engines'),
    ].filter(Boolean);
    lines.forEach((line, i) => {
      ctx.fillText(fitText(ctx, line, w - 10 * u), cx, h * 0.74 + i * 6.6 * u);
    });
    return;
  }

  title(frame, label('cockpit_i_radio'));
  const colW = (w - 15 * u) / 2;
  const tile = (
    col: number,
    row: number,
    name: string,
    value: string,
    unit: string,
    extra?: (x: number, y: number, width: number) => void
  ) => {
    const x = 5 * u + col * (colW + 5 * u);
    const y = 14 * u + row * (h - 16 * u) * 0.5;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(frame, 3.7 * u, 600);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(fitText(ctx, name.toUpperCase(), colW), x, y + 3.4 * u);
    ctx.font = font(frame, 11.5 * u, 700);
    ctx.fillStyle = style.glow;
    ctx.fillText(value, x, y + 16.5 * u);
    const valueWidth = ctx.measureText(value).width;
    ctx.font = font(frame, 4.4 * u, 600);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(unit, x + valueWidth + 1.4 * u, y + 16.5 * u);
    extra?.(x, y + 20.5 * u, colW);
  };

  tile(0, 0, label('cockpit_i_radio_noise'), num(radio.noiseFloor), 'dBm', (x, y, width) => {
    // -120 dBm is a quiet band, -80 a noisy one.
    const share = radio.noiseFloor === null ? 0 : (radio.noiseFloor + 125) / 45;
    meter(frame, x, y, width, 1.8 * u, share, share > 0.7 ? style.caution : style.glow);
  });
  tile(1, 0, label('cockpit_i_radio_signal'), num(radio.rssi), 'dBm', (x, y, width) => {
    ctx.font = font(frame, 4.6 * u, 600);
    ctx.fillStyle = style.glow;
    ctx.fillText(fitText(ctx, `SNR ${num(radio.snr, 1)} dB`, width), x, y + 3.6 * u);
  });
  const percent = (share: number | null) => (share === null ? '--' : (share * 100).toFixed(1));
  tile(0, 1, label('cockpit_i_radio_airtime'), percent(radio.txShare), '% TX', (x, y, width) => {
    meter(frame, x, y, width, 1.8 * u, (radio.txShare ?? 0) * 10, style.glow);
    ctx.font = font(frame, 4.2 * u, 600);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(`${percent(radio.rxShare)} % RX`, x, y + 7.2 * u);
  });
  tile(1, 1, label('cockpit_i_radio_battery'), num(radio.batteryV, 2), 'V', (x, y, width) => {
    if (radio.batteryV === null) return;
    const share = batteryShare(radio.batteryV);
    meter(frame, x, y, width, 1.8 * u, share, share < 0.2 ? style.caution : style.good);
  });
}

class Radio implements Instrument {
  draw = draw;
  news(state: InstrumentFrame['state']): string {
    return state.radio.connected ? 'on' : 'lost';
  }
  alert(state: InstrumentFrame['state']) {
    return state.radio.connected ? ('none' as const) : ('caution' as const);
  }
}

export const radioInstrument: InstrumentDef = {
  id: 'radio',
  nameKey: 'cockpit_instrument_radio',
  fits: ['medium', 'large'],
  face: 'rect',
  intervalMs: 1000,
  create: () => new Radio(),
};
