import { PACKET_KINDS, type PacketKind } from '../data/packetKinds';
import { clearGlass, fitText, font, title } from './drawKit';
import type { CockpitLabel, Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * Packet kinds: what the radio heard in the last minute, one bar for each
 * kind in the colour its streak has outside the window.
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
  const u = w / 100;
  title(frame, label('cockpit_i_kinds'));
  const { rate, radio } = state;
  const top = 21 * u;
  const bottom = h - 12 * u;
  const room = bottom - top;
  const cell = (w - 10 * u) / PACKET_KINDS.length;
  const most = Math.max(1, ...PACKET_KINDS.map((kind) => rate.byKind[kind]));
  PACKET_KINDS.forEach((kind, i) => {
    const x = 5 * u + i * cell;
    const count = radio.connected ? rate.byKind[kind] : 0;
    const bar = room * (count / most);
    // The room a bar has: a faint track, so an empty one still has its place.
    ctx.fillStyle = style.glowAt(0.08);
    ctx.fillRect(x + cell * 0.2, top, cell * 0.6, room);
    ctx.globalAlpha = radio.connected ? 1 : 0.3;
    ctx.fillStyle = style.kinds[kind];
    // A sliver stays when there is none, so each colour is always there.
    ctx.fillRect(
      x + cell * 0.2,
      bottom - Math.max(0.8 * u, bar),
      cell * 0.6,
      Math.max(0.8 * u, bar)
    );
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(frame, 4.6 * u, 700);
    ctx.fillStyle = style.glow;
    ctx.fillText(
      radio.connected ? String(Math.min(9999, count)) : '--',
      x + cell / 2,
      top - 1.6 * u
    );
    ctx.font = font(frame, 3.6 * u, 600);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(fitText(ctx, label(KIND_LABELS[kind]), cell - 1.5 * u), x + cell / 2, h - 5 * u);
  });
}

class PacketKinds implements Instrument {
  draw = draw;
}

export const packetKindsInstrument: InstrumentDef = {
  id: 'packet-kinds',
  nameKey: 'cockpit_instrument_packet_kinds',
  fits: ['small', 'medium', 'large'],
  face: 'rect',
  intervalMs: 1000,
  create: () => new PacketKinds(),
};
