import type { CockpitState } from '../data/cockpitState';
import { cabinInstrument, standbyInstrument } from './cabin';
import { chatInstrument } from './chat';
import { clockInstrument } from './clock';
import { nodeFactsInstrument } from './nodeFacts';
import { packetKindsInstrument } from './packetKinds';
import { protectionInstrument } from './protection';
import { radioInstrument } from './radio';
import { scopeInstrument } from './scope';
import { slotOf, type CockpitArrangement, type SlotId } from './slots';
import { speedInstrument } from './speed';
import { textInstrument } from './textLine';
import { watchesInstrument } from './watches';
import {
  MIN_REDRAW_MS,
  type Instrument,
  type InstrumentAlert,
  type InstrumentDef,
  type InstrumentFrame,
} from './types';

/**
 * The catalogue of instruments, and which one stands where. A cockpit starts
 * with five of them in fixed places; the editor fills a `CockpitSetup` from
 * this catalogue (`setup/applyCockpit.ts`).
 */

export const INSTRUMENTS: Readonly<Record<string, InstrumentDef>> = {
  [scopeInstrument.id]: scopeInstrument,
  [radioInstrument.id]: radioInstrument,
  [chatInstrument.id]: chatInstrument,
  [speedInstrument.id]: speedInstrument,
  [nodeFactsInstrument.id]: nodeFactsInstrument,
  [protectionInstrument.id]: protectionInstrument,
  [watchesInstrument.id]: watchesInstrument,
  [clockInstrument.id]: clockInstrument,
  [packetKindsInstrument.id]: packetKindsInstrument,
  [textInstrument.id]: textInstrument,
};

/** What a user can put in a slot. The cabin screen and standby are not in it. */
export const CATALOGUE_IDS = Object.keys(INSTRUMENTS);

/**
 * Which instruments a slot shows. More than one takes turns on the screen
 * (`turnSeconds` each), which is how a narrow window keeps three instruments
 * on one screen.
 */
export interface SlotSetup {
  instruments: readonly string[];
  turnSeconds?: number;
  /** The line of the text instrument. */
  text?: string;
}

export type CockpitSetup = Partial<Record<SlotId, SlotSetup>>;

/** The default cockpit: every slot of the wide arrangement. */
export const DEFAULT_SETUP: Readonly<CockpitSetup> = {
  centre: { instruments: ['scope'] },
  left: { instruments: ['radio'] },
  right: { instruments: ['chat'] },
  overhead: { instruments: ['speed'] },
  'side-right': { instruments: ['node-facts'] },
};

/** The default for a narrow upright window: the scope, one screen that takes turns, the strip. */
export const COMPACT_SETUP: Readonly<CockpitSetup> = {
  centre: { instruments: ['scope'] },
  right: { instruments: ['radio', 'chat', 'node-facts'], turnSeconds: 12 },
  overhead: { instruments: ['speed'] },
};

/** The slot the cabin screen takes when the buddy is a flat picture. */
export const CABIN_SLOT: Record<CockpitArrangement, SlotId | null> = {
  full: 'side-left',
  compact: null,
};

export function setupFor(arrangement: CockpitArrangement): Readonly<CockpitSetup> {
  return arrangement === 'compact' ? COMPACT_SETUP : DEFAULT_SETUP;
}

/**
 * A setup without the instruments the user switched off. A slot that has none
 * left is left out (its screen folds away); a slot whose instruments take
 * turns goes on with the ones that are left.
 */
export function withoutHidden(
  setup: Readonly<CockpitSetup>,
  hidden: readonly string[]
): CockpitSetup {
  if (hidden.length === 0) return { ...setup };
  const out: CockpitSetup = {};
  for (const [slot, entry] of Object.entries(setup) as [SlotId, SlotSetup][]) {
    const instruments = entry.instruments.filter((id) => !hidden.includes(id));
    if (instruments.length > 0) out[slot] = { ...entry, instruments };
  }
  return out;
}

/** The definition for an id; an unknown one, or one that does not fit, gives standby. */
export function instrumentFor(id: string | undefined, slot: SlotId): InstrumentDef {
  if (id === cabinInstrument.id) return cabinInstrument;
  const def = id ? INSTRUMENTS[id] : undefined;
  if (!def || !def.fits.includes(slotOf(slot).size)) return standbyInstrument;
  return def;
}

/** What stands in one slot: one instrument, or several that take turns. */
export class SlotScreen {
  private readonly parts: { def: InstrumentDef; instrument: Instrument }[];
  private readonly turnMs: number;
  private lastDraw = -Infinity;
  private lastNews: string | number | undefined;
  private shown = -1;
  private readonly text: string | undefined;

  constructor(
    readonly slot: SlotId,
    setup: SlotSetup | undefined
  ) {
    const ids = setup?.instruments.length ? setup.instruments : [undefined];
    this.parts = ids.map((id) => {
      const def = instrumentFor(id, slot);
      return { def, instrument: def.create() };
    });
    this.turnMs = Math.max(4, setup?.turnSeconds ?? 12) * 1000;
    this.text = setup?.text;
  }

  /** The instrument that raises an alert right now, or -1: it is shown instead of the turn. */
  private alerting = -1;

  private index(nowMs: number): number {
    if (this.parts.length === 1) return 0;
    if (this.alerting >= 0) return this.alerting;
    return Math.floor(nowMs / this.turnMs) % this.parts.length;
  }

  /** The window the instrument on screen wants. */
  face(nowMs: number): 'rect' | 'round' {
    return this.parts[this.index(nowMs)].def.face;
  }

  /** Whether it is time to draw again. Never more than three times a second. */
  due(nowMs: number): boolean {
    const { def } = this.parts[this.index(nowMs)];
    return nowMs - this.lastDraw >= Math.max(MIN_REDRAW_MS, def.intervalMs);
  }

  draw(frame: InstrumentFrame, nowMs: number): void {
    const index = this.index(nowMs);
    this.lastDraw = nowMs;
    this.shown = index;
    this.parts[index].instrument.draw(
      this.text === undefined ? frame : { ...frame, text: this.text }
    );
    if (this.parts.length > 1) {
      // Small marks in the corner: which of the turns is on.
      const { ctx, width: w, style } = frame;
      const u = w / 100;
      this.parts.forEach((_, i) => {
        ctx.fillStyle = i === index ? style.glow : style.screenLine;
        ctx.fillRect(w - 6 * u - (this.parts.length - 1 - i) * 3.4 * u, 2.6 * u, 2.2 * u, 2.2 * u);
      });
    }
  }

  /**
   * The strongest alert of the instruments in this slot. The instrument that
   * raises it comes forward and stays up while it does, so what the alert
   * colour round the glass is about can be read at once, however long the
   * turns are. The runtime asks this before every draw.
   */
  alert(state: CockpitState): InstrumentAlert {
    let worst: InstrumentAlert = 'none';
    let from = -1;
    this.parts.forEach(({ instrument }, index) => {
      const alert = instrument.alert?.(state) ?? 'none';
      if (alert === 'none' || worst === 'danger') return;
      if (alert === 'danger' || worst === 'none') {
        worst = alert;
        from = index;
      }
    });
    this.alerting = from;
    return worst;
  }

  /** True once when the instrument on screen has something new to look at. */
  hasNews(state: CockpitState): boolean {
    if (this.shown < 0) return false;
    const news = this.parts[this.shown].instrument.news?.(state);
    if (news === undefined) return false;
    const changed = this.lastNews !== undefined && news !== this.lastNews;
    this.lastNews = news;
    return changed;
  }

  dispose(): void {
    for (const { instrument } of this.parts) instrument.dispose?.();
  }
}
