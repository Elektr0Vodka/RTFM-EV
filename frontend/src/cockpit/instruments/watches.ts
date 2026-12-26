import { clearGlass, fitText, font, title } from './drawKit';
import type { CockpitLabel, Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * Watches: the node watch condition that is open, if any, and a distress call
 * nobody acknowledged. Names come from the mesh and are drawn as plain text.
 *
 * Who calls in distress is a name from a message, so it follows the chat
 * level like the chat instrument does: it shows only at "names and text". At
 * the other levels the call shows without its caller. The name of a watched
 * node is a node name, which the chat level does not cover (Node facts and
 * the scope show node names too).
 */
const KIND_LABELS: Record<'silent' | 'battery' | 'snr', CockpitLabel> = {
  silent: 'cockpit_i_watch_silent',
  battery: 'cockpit_i_watch_battery',
  snr: 'cockpit_i_watch_snr',
};

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = w / 100;
  const { watch, distress } = state.alerts;
  title(
    frame,
    label('cockpit_i_watches'),
    distress ? style.danger : watch ? style.caution : undefined
  );
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const rows: { head: string; name: string; colour: string }[] = [];
  if (distress) {
    rows.push({
      head: label('cockpit_i_chat_distress'),
      // Only at the level that shows names from messages.
      name: state.chat.mode === 'text' ? distress.sender : '',
      colour: style.danger,
    });
  }
  if (watch) {
    rows.push({
      head: `${label('cockpit_i_watch')}: ${label(KIND_LABELS[watch.kind])}`,
      name: watch.name,
      colour: style.caution,
    });
  }
  if (rows.length === 0) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(frame, 6 * u, 700);
    // "All quiet" only when the app could say so; a state that could not be read is not good news.
    const known = state.watchKnown;
    ctx.fillStyle = known ? style.good : style.glowDim;
    ctx.fillText(
      fitText(
        ctx,
        label(known ? 'cockpit_i_watches_quiet' : 'cockpit_i_watches_unknown').toUpperCase(),
        w - 10 * u
      ),
      w / 2,
      h * 0.55
    );
    return;
  }
  const rowH = Math.min(24 * u, (h - 16 * u) / rows.length);
  rows.forEach((row, i) => {
    const y = 15 * u + i * rowH;
    // A steady bar of the row's colour down its left side.
    ctx.fillStyle = row.colour;
    ctx.fillRect(5 * u, y, 1.4 * u, rowH - 4 * u);
    ctx.font = font(frame, 4.2 * u, 700);
    ctx.fillStyle = row.colour;
    ctx.fillText(fitText(ctx, row.head.toUpperCase(), w - 16 * u), 9 * u, y + 5.5 * u);
    if (!row.name) return;
    ctx.font = font(frame, 7 * u, 700);
    ctx.fillStyle = style.glow;
    ctx.fillText(fitText(ctx, row.name, w - 16 * u), 9 * u, y + 14.5 * u);
  });
}

class Watches implements Instrument {
  draw = draw;
  news(state: InstrumentFrame['state']): string {
    return `${state.alerts.watch?.name ?? ''}|${state.alerts.distress ? 'D' : ''}|${state.watchKnown}`;
  }
  alert(state: InstrumentFrame['state']) {
    if (state.alerts.distress) return 'danger' as const;
    return state.alerts.watch ? ('caution' as const) : ('none' as const);
  }
}

export const watchesInstrument: InstrumentDef = {
  id: 'watches',
  nameKey: 'cockpit_instrument_watches',
  fits: ['small', 'medium', 'large'],
  face: 'rect',
  intervalMs: 1000,
  create: () => new Watches(),
};
