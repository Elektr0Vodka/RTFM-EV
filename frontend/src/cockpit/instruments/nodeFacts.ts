import { compassPoint, shortAge } from '../data/nodeFacts';
import type { ScopeRole } from '../data/scopeModel';
import { clearGlass, fitText, font, num, title } from './drawKit';
import type { CockpitLabel, Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * Node facts: what is stored about the node the ship is heading for, has
 * stopped at, or last left. Stored data only: the node is never asked.
 */

const ROLE_LABELS: Record<ScopeRole, CockpitLabel> = {
  companion: 'cockpit_i_role_companion',
  repeater: 'cockpit_i_role_repeater',
  room: 'cockpit_i_role_room',
  sensor: 'cockpit_i_role_sensor',
  other: 'cockpit_i_role_other',
};

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = w / 100;
  const { jump, alerts } = state;
  const facts = jump.facts;
  const heading = !facts
    ? label('cockpit_i_facts_cruising')
    : !jump.current
      ? label('cockpit_i_facts_last')
      : jump.phase === 'hold'
        ? label('cockpit_i_facts_here')
        : label('cockpit_i_facts_next');
  title(frame, heading);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  let y = 21 * u;
  if (!facts) {
    // Nothing heard to go to yet: a quiet line of dots.
    ctx.fillStyle = style.glowDim;
    for (let i = 0; i < 5; i++) ctx.fillRect(5 * u + i * 6 * u, h * 0.5, 2.4 * u, 2.4 * u);
  } else {
    ctx.globalAlpha = jump.current ? 1 : 0.6;
    ctx.font = font(frame, 8.6 * u, 700);
    ctx.fillStyle = style.glow;
    ctx.fillText(fitText(ctx, facts.name, w - 10 * u), 5 * u, y);
    y += 7.4 * u;
    ctx.font = font(frame, 4.6 * u, 600);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(fitText(ctx, label(ROLE_LABELS[facts.role]).toUpperCase(), w - 10 * u), 5 * u, y);
    y += 4 * u;

    const rows: [string, string][] = [];
    if (facts.heardAgoS !== null)
      rows.push([label('cockpit_i_facts_heard'), shortAge(facts.heardAgoS)]);
    if (facts.hops !== null) {
      rows.push([
        label('cockpit_i_facts_hops'),
        facts.hops === 0 ? label('cockpit_i_facts_direct') : String(facts.hops),
      ]);
    }
    // The line is left out when the app holds no signal for this node.
    if (facts.signal) {
      const parts = [
        facts.signal.snr === null ? '' : `${num(facts.signal.snr, 1)} dB`,
        facts.signal.rssi === null ? '' : `${num(facts.signal.rssi)} dBm`,
      ].filter(Boolean);
      rows.push([label('cockpit_i_facts_signal'), parts.join('  ')]);
    }
    if (facts.bearing !== null && facts.distanceKm !== null) {
      const km = facts.distanceKm < 10 ? facts.distanceKm.toFixed(1) : facts.distanceKm.toFixed(0);
      rows.push([compassPoint(facts.bearing), `${km} km${facts.guessed ? ' ?' : ''}`]);
    }
    const rowH = Math.min(
      8.4 * u,
      (h - y - (alerts.watch ? 11 : 3) * u) / Math.max(1, rows.length)
    );
    for (const [name, value] of rows) {
      y += rowH;
      ctx.font = font(frame, 4.6 * u, 600);
      ctx.fillStyle = style.glowAt(0.8);
      ctx.textAlign = 'left';
      ctx.fillText(fitText(ctx, name.toUpperCase(), w * 0.42), 5 * u, y);
      ctx.font = font(frame, 5.8 * u, 700);
      ctx.fillStyle = style.glow;
      ctx.textAlign = 'right';
      ctx.fillText(fitText(ctx, value, w * 0.5), w - 5 * u, y);
    }
    if (facts.guessed) {
      ctx.font = font(frame, 3.5 * u, 600);
      ctx.fillStyle = style.glowDim;
      ctx.textAlign = 'left';
      const noteY = Math.min(h - (alerts.watch ? 12 : 3.5) * u, y + 5.5 * u);
      ctx.fillText(fitText(ctx, label('cockpit_i_facts_guessed'), w - 10 * u), 5 * u, noteY);
    }
    ctx.globalAlpha = 1;
  }

  if (alerts.watch) {
    // A node watch condition: a steady band along the bottom.
    const kind: CockpitLabel =
      alerts.watch.kind === 'battery'
        ? 'cockpit_i_watch_battery'
        : alerts.watch.kind === 'snr'
          ? 'cockpit_i_watch_snr'
          : 'cockpit_i_watch_silent';
    ctx.fillStyle = style.caution;
    ctx.fillRect(0, h - 9.5 * u, w, 9.5 * u);
    ctx.fillStyle = style.screen;
    ctx.font = font(frame, 4.3 * u, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = `${label('cockpit_i_watch')}: ${alerts.watch.name} ${label(kind)}`;
    ctx.fillText(fitText(ctx, text.toUpperCase(), w - 6 * u), w / 2, h - 4.6 * u);
  }
}

class NodeFactsScreen implements Instrument {
  draw = draw;
  news(state: InstrumentFrame['state']): string {
    return `${state.jump.current ? (state.jump.facts?.key ?? '') : ''}|${state.alerts.watch?.name ?? ''}`;
  }
  alert(state: InstrumentFrame['state']) {
    return state.alerts.watch ? ('caution' as const) : ('none' as const);
  }
}

export const nodeFactsInstrument: InstrumentDef = {
  id: 'node-facts',
  nameKey: 'cockpit_instrument_node_facts',
  fits: ['small', 'medium', 'large'],
  face: 'rect',
  intervalMs: 1000,
  create: () => new NodeFactsScreen(),
};
