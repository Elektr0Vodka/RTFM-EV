import { PACKET_KINDS } from '../data/packetKinds';
import { INSTRUMENTS, setupFor, type CockpitSetup, type SlotSetup } from '../instruments/catalogue';
import { SLOT_IDS, slotOf, type CockpitArrangement, type SlotId } from '../instruments/slots';
import { luma, mix, type CockpitPalette, type Rgb } from '../scene/cockpitPalette';
import type { CockpitDocument } from './parseCockpit';

/**
 * From a cockpit file to what the scene is built from. Everything here is
 * pure: a checked file in (`parseCockpit.ts`), plain values out. A file only
 * says what differs from the cockpit the app starts with, so a slot, a colour
 * or a hull that it does not name keeps its usual value.
 */

/**
 * Which instruments stand where. A slot the file names replaces that slot of
 * the starting setup; a slot it names with no instruments stays empty.
 */
export function setupFromCockpit(
  cockpit: CockpitDocument | null,
  arrangement: CockpitArrangement
): CockpitSetup {
  const slots = cockpit?.slots;
  if (slots && arrangement === 'compact') return compactSetup(setupFromCockpit(cockpit, 'full'));
  const setup: CockpitSetup = { ...setupFor(arrangement) };
  if (!slots) return setup;
  for (const id of SLOT_IDS) {
    const slot = slots[id];
    if (!slot) continue;
    if (slot.instruments.length === 0) {
      delete setup[id];
      continue;
    }
    const entry: SlotSetup = { instruments: [...slot.instruments] };
    if (slot.turnSeconds !== undefined) entry.turnSeconds = slot.turnSeconds;
    if (slot.text !== undefined) entry.text = slot.text;
    setup[id] = entry;
  }
  return setup;
}

/** The screen of the compact layout that takes turns. */
export const COMPACT_TURNS: SlotId = 'right';
/**
 * The places whose instruments share that screen, in the order they take
 * their turn: left to right across the cockpit. All but the right one have no
 * screen of their own in the compact layout.
 */
const COMPACT_ORDER: readonly SlotId[] = ['left', 'right', 'side-left', 'side-right'];

/**
 * A cockpit as a narrow upright window shows it. That window has three
 * screens (centre, right and the overhead strip), so nothing the user placed
 * is dropped: the instruments of the places it has no screen for take turns
 * on the right screen with that screen's own. For the cockpit the app starts
 * with this gives the compact cockpit of before: radio, chat, node facts.
 */
function compactSetup(full: Readonly<CockpitSetup>): CockpitSetup {
  const size = slotOf(COMPACT_TURNS).size;
  const turns: string[] = [];
  let text: string | undefined;
  for (const slot of COMPACT_ORDER) {
    for (const id of full[slot]?.instruments ?? []) {
      if (!turns.includes(id) && INSTRUMENTS[id]?.fits.includes(size)) turns.push(id);
    }
    if (text === undefined && full[slot]?.instruments.includes('text')) text = full[slot]?.text;
  }
  const setup: CockpitSetup = {};
  if (full.centre) setup.centre = full.centre;
  if (full.overhead) setup.overhead = full.overhead;
  if (turns.length > 0) {
    setup[COMPACT_TURNS] = {
      instruments: turns,
      turnSeconds: full[COMPACT_TURNS]?.turnSeconds ?? 12,
      ...(text !== undefined ? { text } : {}),
    };
  }
  return setup;
}

/** The instruments a setup shows in a slot, for the editor. */
export function instrumentsIn(setup: Readonly<CockpitSetup>, slot: SlotId): readonly string[] {
  return setup[slot]?.instruments ?? [];
}

export function hexToRgb(hex: string): Rgb | null {
  return /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : null;
}

export function rgbToHex(colour: Rgb): string {
  return `#${(colour & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** The colours of a cockpit file by the name the palette has for them. */
const STREAK_PREFIX = 'streak-';

/**
 * The palette with the file's own colours over the theme's. A colour that
 * goes with another one (the shaded hull, the dim glow, the lines on a
 * screen) follows the one that was set.
 */
export function withOwnColours(
  palette: CockpitPalette,
  colours: Readonly<Record<string, string>> | undefined
): CockpitPalette {
  if (!colours) return palette;
  return keptReadable(ownColours(palette, colours));
}

/** The colours as they were picked, before anything is put right. */
function ownColours(
  palette: CockpitPalette,
  colours: Readonly<Record<string, string>>
): CockpitPalette {
  const own = (name: string): Rgb | null => {
    const value = colours[name];
    return value === undefined ? null : hexToRgb(value);
  };
  const next: CockpitPalette = { ...palette, streaks: { ...palette.streaks } };
  const hull = own('hull');
  if (hull !== null) {
    next.hull = hull;
    next.hullShade = mix(hull, 0x000000, 0.5);
  }
  const trim = own('trim');
  if (trim !== null) next.trim = trim;
  const cabinLight = own('cabin-light');
  if (cabinLight !== null) next.cabinLight = cabinLight;
  // The padding of the seat and the dashboard goes with the hull and its light.
  if (hull !== null || cabinLight !== null) {
    next.seat = mix(mix(next.hull, next.cabinLight, 0.3), 0x000000, 0.5);
  }
  const glow = own('glow');
  if (glow !== null) {
    next.glow = glow;
    next.glowDim = mix(glow, 0x000000, 0.38);
  }
  const screen = own('screen');
  if (screen !== null) next.screen = screen;
  if (screen !== null || glow !== null) next.screenLine = mix(next.screen, next.glow, 0.16);
  const space = own('space');
  if (space !== null) {
    next.space = space;
    next.dark = luma(space) < 0.4;
  }
  for (const kind of PACKET_KINDS) {
    const streak = own(`${STREAK_PREFIX}${kind}`);
    if (streak !== null) next.streaks[kind] = streak;
  }
  return next;
}

/** The value each colour of the file has right now, set or not, as `#rrggbb`. */
export function coloursOf(palette: CockpitPalette): Record<string, string> {
  const out: Record<string, string> = {
    hull: rgbToHex(palette.hull),
    trim: rgbToHex(palette.trim),
    'cabin-light': rgbToHex(palette.cabinLight),
    glow: rgbToHex(palette.glow),
    screen: rgbToHex(palette.screen),
    space: rgbToHex(palette.space),
  };
  for (const kind of PACKET_KINDS) out[`${STREAK_PREFIX}${kind}`] = rgbToHex(palette.streaks[kind]);
  return out;
}

const channel = (value: number) => {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const relativeLuminance = (colour: Rgb) =>
  0.2126 * channel((colour >> 16) & 0xff) +
  0.7152 * channel((colour >> 8) & 0xff) +
  0.0722 * channel(colour & 0xff);

/** Contrast of two colours as WCAG counts it, 1 (none) to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Text on a screen reads well from this contrast up. */
export const SCREEN_CONTRAST_MIN = 4.5;
/**
 * What has to stay readable whatever a cockpit file says: what the
 * instruments draw with, and the colours of an alert (a lost radio, a
 * lockdown, a distress call). Under this contrast with the screen the cockpit
 * shows another shade of the colour.
 */
export const SCREEN_SAFE_MIN = 3;
const SAFE_ON_SCREEN = ['glow', 'caution', 'danger', 'good'] as const;
/** What the editor warns about: those, and the dimmer instrument colour. */
const WARNED_ON_SCREEN = [...SAFE_ON_SCREEN, 'glowDim'] as const;

/** `colour`, or the nearest lighter or darker shade of it that can be told from `ground`. */
export function readableOn(colour: Rgb, ground: Rgb, ratio = SCREEN_SAFE_MIN): Rgb {
  if (contrastRatio(colour, ground) >= ratio) return colour;
  // Away from the ground first: lighter on a dark screen, darker on a light one.
  const ends = luma(ground) < 0.5 ? [0xffffff, 0x000000] : [0x000000, 0xffffff];
  for (const end of ends) {
    for (let share = 0.1; share <= 1.001; share += 0.1) {
      const shade = mix(colour, end, share);
      if (contrastRatio(shade, ground) >= ratio) return shade;
    }
  }
  return ends[0];
}

/** The palette with what must stay readable put right against the screen colour. */
function keptReadable(palette: CockpitPalette): CockpitPalette {
  const next = { ...palette };
  for (const name of SAFE_ON_SCREEN) next[name] = readableOn(palette[name], palette.screen);
  // The dim colour draws titles, dates and the user's own text: the same floor.
  next.glowDim = readableOn(
    next.glow === palette.glow ? palette.glowDim : mix(next.glow, 0x000000, 0.38),
    palette.screen
  );
  if (next.glow !== palette.glow) next.screenLine = mix(palette.screen, next.glow, 0.16);
  return next;
}

/** Whether what the instruments draw with can be read on their screens. */
export function screenReadable(palette: Pick<CockpitPalette, 'glow' | 'screen'>): boolean {
  return contrastRatio(palette.glow, palette.screen) >= SCREEN_CONTRAST_MIN;
}

/**
 * Whether a cockpit's own colours leave everything on a screen readable as it
 * was picked: the instruments well, and every alert colour at all. The editor
 * warns when this is false; the cockpit itself then shows other shades.
 */
export function ownColoursReadable(
  palette: CockpitPalette,
  colours: Readonly<Record<string, string>> | undefined
): boolean {
  const picked = colours ? ownColours(palette, colours) : palette;
  return (
    screenReadable(picked) &&
    WARNED_ON_SCREEN.every((name) => contrastRatio(picked[name], picked.screen) >= SCREEN_SAFE_MIN)
  );
}
