import { shortAge } from '../data/nodeFacts';
import { clearGlass, fitText, font, title, wrapText } from './drawKit';
import type { Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The chat instrument. What it shows is the user's choice: nothing, counts
 * only, or names and text (see `chatModel.ts` for what may never appear). It
 * also carries the two alerts that are about messages: Spam Guard in lockdown
 * and a distress call.
 */

function banner(frame: InstrumentFrame): { text: string; colour: string } | null {
  const { alerts } = frame.state;
  if (alerts.distress) {
    // Who calls is a name from a message: only at the level that shows names.
    const named = frame.state.chat.mode === 'text' && alerts.distress.sender;
    return {
      text: named
        ? frame.label('cockpit_i_chat_distress_from', { name: alerts.distress.sender })
        : frame.label('cockpit_i_chat_distress'),
      colour: frame.style.danger,
    };
  }
  if (alerts.lockdown) {
    return { text: frame.label('cockpit_i_chat_lockdown'), colour: frame.style.caution };
  }
  return null;
}

function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, state, label } = frame;
  const u = w / 100;
  const view = state.chat;
  const alert = banner(frame);
  title(frame, label('cockpit_i_chat'), alert?.colour);

  let top = 13 * u;
  if (alert) {
    // A steady band under the title.
    ctx.fillStyle = alert.colour;
    ctx.fillRect(5 * u, top, w - 10 * u, 8.6 * u);
    ctx.fillStyle = style.screen;
    ctx.font = font(frame, 4.8 * u, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, alert.text.toUpperCase(), w - 14 * u), w / 2, top + 4.5 * u);
    top += 12 * u;
  }

  if (view.mode === 'off') {
    // A closed shutter: the chat is not shown on this screen.
    const cx = w / 2;
    const cy = (top + h) / 2 - 3 * u;
    ctx.strokeStyle = style.glowDim;
    ctx.lineWidth = Math.max(1, 0.7 * u);
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx - 16 * u, cy + i * 3.4 * u);
      ctx.lineTo(cx + 16 * u, cy + i * 3.4 * u);
      ctx.stroke();
    }
    ctx.fillStyle = style.glowDim;
    ctx.font = font(frame, 4.8 * u, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, label('cockpit_i_chat_hidden'), w - 12 * u), cx, cy + 14 * u);
    return;
  }

  const last =
    view.lastAt === null
      ? label('cockpit_i_chat_quiet')
      : label('cockpit_i_chat_last', { age: shortAge(Math.max(0, state.nowS - view.lastAt)) });

  if (view.mode === 'counts') {
    const { counts } = view;
    const colW = (w - 10 * u) / 2;
    const cell = (col: number, name: string, value: number, lit: boolean) => {
      const x = 5 * u + col * colW;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = font(frame, 4 * u, 600);
      ctx.fillStyle = style.glowDim;
      ctx.fillText(fitText(ctx, name.toUpperCase(), colW - 3 * u), x, top + 5 * u);
      ctx.font = font(frame, 19 * u, 700);
      ctx.fillStyle = lit ? style.glow : style.glowDim;
      ctx.fillText(value > 999 ? '999+' : String(value), x, top + 25 * u);
    };
    cell(0, label('cockpit_i_chat_channels'), counts.channels, counts.channels > 0);
    cell(1, label('cockpit_i_chat_direct'), counts.direct, counts.direct > 0);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let y = top + 35 * u;
    if (counts.mention) {
      ctx.font = font(frame, 5 * u, 700);
      ctx.fillStyle = style.glow;
      ctx.fillText(fitText(ctx, `@ ${label('cockpit_i_chat_mention')}`, w - 10 * u), 5 * u, y);
      y += 7 * u;
    }
    if (y < h - 3 * u) {
      ctx.font = font(frame, 4.2 * u, 600);
      ctx.fillStyle = style.glowDim;
      ctx.fillText(fitText(ctx, last, w - 10 * u), 5 * u, Math.min(y, h - 4 * u));
    }
    return;
  }

  // Names and text. The newest row is at the bottom; older ones are dimmer.
  const rows = view.rows;
  const rowH = 15.2 * u;
  const room = Math.max(1, Math.floor((h - top - 2 * u) / rowH));
  const shown = rows.slice(-room);
  if (shown.length === 0) {
    ctx.font = font(frame, 4.6 * u, 600);
    ctx.fillStyle = style.glowDim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(fitText(ctx, last, w - 10 * u), 5 * u, top + 7 * u);
    return;
  }
  shown.forEach((row, i) => {
    const y = top + i * rowH;
    const newest = i === shown.length - 1;
    ctx.globalAlpha = newest ? 1 : 0.62;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(frame, 4.5 * u, 700);
    ctx.fillStyle = style.glow;
    const who = fitText(ctx, row.sender || '?', w * 0.5);
    ctx.fillText(who, 5 * u, y + 4.6 * u);
    const whoWidth = ctx.measureText(who).width;
    ctx.font = font(frame, 3.6 * u, 600);
    ctx.fillStyle = style.glowDim;
    const where =
      row.kind === 'direct'
        ? label('cockpit_i_chat_direct')
        : row.where || label('cockpit_i_chat_channels');
    ctx.fillText(fitText(ctx, where, w - 12 * u - whoWidth), 7 * u + whoWidth, y + 4.6 * u);
    ctx.font = font(frame, 4.3 * u, 400);
    ctx.fillStyle = row.text === null ? style.glowDim : style.glow;
    const body =
      row.text === null
        ? [label('cockpit_i_chat_direct_new', { count: row.count })]
        : wrapText(ctx, row.text, w - 10 * u, 2);
    body.forEach((line, n) => ctx.fillText(line, 5 * u, y + 9.6 * u + n * 4.8 * u));
    ctx.globalAlpha = 1;
  });
}

class Chat implements Instrument {
  draw = draw;
  news(state: InstrumentFrame['state']): string {
    const view = state.chat;
    const alerts = `${state.alerts.lockdown ? 'L' : ''}${state.alerts.distress ? 'D' : ''}`;
    if (view.mode === 'off') return alerts;
    return `${alerts}|${view.lastAt ?? ''}|${view.counts.channels}|${view.counts.direct}`;
  }
  alert(state: InstrumentFrame['state']) {
    if (state.alerts.distress) return 'danger' as const;
    return state.alerts.lockdown ? ('caution' as const) : ('none' as const);
  }
}

export const chatInstrument: InstrumentDef = {
  id: 'chat',
  nameKey: 'cockpit_instrument_chat',
  fits: ['medium', 'large'],
  face: 'rect',
  intervalMs: 1000,
  create: () => new Chat(),
};
