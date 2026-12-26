import { PACKET_KINDS, type PacketKind } from '../data/packetKinds';
import { clearGlass, fitText, font } from './drawKit';
import type { CockpitLabel, Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The speed strip: packets a minute, and how they divide over the five kinds.
 * The colours are the ones of the streaks outside the window.
 */

const KIND_LABELS: Record<PacketKind, CockpitLabel> = {
  advert: 'cockpit_i_kind_advert',
  channel: 'cockpit_i_kind_channel',
  direct: 'cockpit_i_kind_direct',
  request: 'cockpit_i_kind_request',
  other: 'cockpit_i_kind_other',
};

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = h / 100;
  const { rate, radio } = state;
  const pad = 14 * u;

  // The number, large, with its unit under it.
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = font(frame, 62 * u, 700);
  ctx.fillStyle = radio.connected ? style.glow : style.glowDim;
  const total = radio.connected ? String(Math.min(9999, rate.total)) : '--';
  ctx.fillText(total, pad, 62 * u);
  const numberWidth = Math.max(ctx.measureText(total).width, 70 * u);
  ctx.font = font(frame, 17 * u, 600);
  ctx.fillStyle = style.glowDim;
  ctx.fillText(fitText(ctx, label('cockpit_i_speed_unit').toUpperCase(), 210 * u), pad, 86 * u);

  const left = pad + Math.max(numberWidth, 190 * u) + 26 * u;
  const right = w - pad;
  const width = right - left;
  if (!radio.connected) {
    ctx.font = font(frame, 34 * u, 700);
    ctx.fillStyle = style.caution;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      fitText(ctx, label('cockpit_i_speed_no_radio').toUpperCase(), width),
      left + width / 2,
      50 * u
    );
    return;
  }

  // One bar, split by kind; each kind keeps a sliver so its colour is always there.
  // A small window gets the bar alone, tall; the legend would be too small to read.
  const barY = frame.compact ? 24 * u : 20 * u;
  const barH = frame.compact ? 52 * u : 26 * u;
  const floor = 0.03;
  const shares = PACKET_KINDS.map((kind) =>
    rate.total > 0 ? rate.byKind[kind] / rate.total : 1 / PACKET_KINDS.length
  );
  const scale = 1 - floor * PACKET_KINDS.length;
  let x = left;
  ctx.fillStyle = style.screenLine;
  ctx.fillRect(left, barY, width, barH);
  PACKET_KINDS.forEach((kind, i) => {
    const part = width * (floor + shares[i] * scale);
    ctx.globalAlpha = rate.total > 0 ? 1 : 0.28;
    ctx.fillStyle = style.kinds[kind];
    ctx.fillRect(x + 1.5 * u, barY, Math.max(0, part - 3 * u), barH);
    x += part;
  });
  ctx.globalAlpha = 1;
  if (frame.compact) return;

  // The legend under it: a square of the colour, the kind, its count at the cell's right.
  const cellW = width / PACKET_KINDS.length;
  ctx.textBaseline = 'middle';
  PACKET_KINDS.forEach((kind, i) => {
    const cx = left + i * cellW;
    ctx.fillStyle = style.kinds[kind];
    ctx.fillRect(cx, 63 * u, 13 * u, 13 * u);
    ctx.font = font(frame, 16 * u, 700);
    ctx.fillStyle = style.glow;
    ctx.textAlign = 'right';
    const count = String(rate.byKind[kind]);
    ctx.fillText(count, cx + cellW - 12 * u, 70 * u);
    const room = cellW - 34 * u - ctx.measureText(count).width;
    ctx.font = font(frame, 15 * u, 600);
    ctx.fillStyle = style.glowDim;
    ctx.textAlign = 'left';
    ctx.fillText(fitText(ctx, label(KIND_LABELS[kind]), room), cx + 19 * u, 70 * u);
  });
}

class Speed implements Instrument {
  draw = draw;
  alert(state: InstrumentFrame['state']) {
    return state.radio.connected ? ('none' as const) : ('caution' as const);
  }
}

export const speedInstrument: InstrumentDef = {
  id: 'speed',
  nameKey: 'cockpit_instrument_speed',
  fits: ['strip'],
  face: 'rect',
  intervalMs: 500,
  create: () => new Speed(),
};
