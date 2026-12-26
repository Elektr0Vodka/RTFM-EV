import { beforeEach, describe, expect, it, vi } from 'vitest';

import { COCKPIT_INSTRUMENT_IDS } from '../cockpit/cockpitSettings';
import { EMPTY_RADIO, type CockpitState } from '../cockpit/data/cockpitState';
import {
  CATALOGUE_IDS,
  COMPACT_SETUP,
  DEFAULT_SETUP,
  INSTRUMENTS,
  SlotScreen,
} from '../cockpit/instruments/catalogue';
import { upTime } from '../cockpit/instruments/clock';
import { SLOT_PIXELS, SLOTS, slotOf, slotPlacement } from '../cockpit/instruments/slots';
import type { InstrumentFrame, InstrumentStyle } from '../cockpit/instruments/types';
import { buildCockpitPalette, FALLBACK_TOKENS } from '../cockpit/scene/cockpitPalette';
import { buildHull, createCockpitMaterials } from '../cockpit/scene/hull';
import { HULL_STYLE_IDS, HULL_STYLES, hullStyleOf } from '../cockpit/scene/hullStyles';
import { WARP_STYLES, warpStyleOf } from '../cockpit/scene/warp';
import {
  ACTIVE_COCKPIT_KEY,
  getActiveCockpit,
  instrumentsOfCockpit,
  setActiveCockpit,
} from '../cockpit/setup/activeCockpit';
import {
  coloursOf,
  contrastRatio,
  hexToRgb,
  ownColoursReadable,
  readableOn,
  rgbToHex,
  screenReadable,
  setupFromCockpit,
  withOwnColours,
} from '../cockpit/setup/applyCockpit';
import { checkCockpit, COCKPIT_SCHEMA, type CockpitDocument } from '../cockpit/setup/parseCockpit';
import { COCKPIT_PRESETS, COLOUR_PRESETS } from '../cockpit/setup/presets';

const doc = (over: Partial<CockpitDocument> = {}): CockpitDocument => ({
  format: 'rtfm-ev-cockpit',
  version: 1,
  name: 'Test',
  ...over,
});
const palette = buildCockpitPalette(FALLBACK_TOKENS);

describe('from a cockpit file to a setup', () => {
  it('without a file, or without slots in it, the cockpit is the one the app starts with', () => {
    expect(setupFromCockpit(null, 'full')).toEqual(DEFAULT_SETUP);
    expect(setupFromCockpit(doc(), 'full')).toEqual(DEFAULT_SETUP);
    expect(setupFromCockpit(doc({ slots: {} }), 'compact')).toEqual(COMPACT_SETUP);
    // A copy: changing it does not change the starting cockpit.
    expect(setupFromCockpit(null, 'full')).not.toBe(DEFAULT_SETUP);
  });

  it('a slot the file names replaces that slot, the others keep what they had', () => {
    const setup = setupFromCockpit(
      doc({ slots: { left: { instruments: ['clock', 'watches'], turnSeconds: 20 } } }),
      'full'
    );
    expect(setup.left).toEqual({ instruments: ['clock', 'watches'], turnSeconds: 20 });
    expect(setup.centre).toEqual(DEFAULT_SETUP.centre);
    expect(setup.right).toEqual(DEFAULT_SETUP.right);
  });

  it('a slot named with no instruments stays empty', () => {
    const setup = setupFromCockpit(doc({ slots: { centre: { instruments: [] } } }), 'full');
    expect('centre' in setup).toBe(false);
    expect(setup.left).toEqual(DEFAULT_SETUP.left);
  });

  it('the line of the text instrument goes with its slot, to the screen that draws it', () => {
    const setup = setupFromCockpit(
      doc({ slots: { overhead: { instruments: ['text'], text: 'PA0XYZ' } } }),
      'full'
    );
    expect(setup.overhead).toEqual({ instruments: ['text'], text: 'PA0XYZ' });
    const drawn = drawSlot('overhead', setup.overhead);
    expect(drawn).toContain('PA0XYZ');
  });

  it('in a narrow window the file changes the slots that window shows', () => {
    const setup = setupFromCockpit(
      doc({ slots: { right: { instruments: ['clock'] } } }),
      'compact'
    );
    // The right screen takes turns: its own instrument, and those of the places that have no screen here.
    expect(setup.right).toEqual({ instruments: ['radio', 'clock', 'node-facts'], turnSeconds: 12 });
    expect(setup.centre).toEqual(COMPACT_SETUP.centre);
    expect(setup.overhead).toEqual(COMPACT_SETUP.overhead);
  });

  it('the compact layout drops nothing the user placed: every instrument has a screen or a turn', () => {
    // The cockpit the app starts with, named slot by slot, is the compact cockpit of before.
    const starting = doc({
      slots: Object.fromEntries(
        Object.entries(DEFAULT_SETUP).map(([slot, entry]) => [
          slot,
          { instruments: [...entry.instruments] },
        ])
      ),
    });
    expect(setupFromCockpit(starting, 'compact')).toEqual(COMPACT_SETUP);
    // A ready-made cockpit with six places filled: three screens, and the rest in turns.
    const watch = COCKPIT_PRESETS.find((preset) => preset.id === 'watch');
    const result = checkCockpit({ ...watch?.cockpit, name: 'n' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const full = setupFromCockpit(result.cockpit, 'full');
    const compact = setupFromCockpit(result.cockpit, 'compact');
    expect(Object.keys(compact).sort()).toEqual(['centre', 'overhead', 'right']);
    const placed = (setup: typeof full) =>
      Object.values(setup).flatMap((entry) => [...(entry?.instruments ?? [])]);
    expect(placed(compact).sort()).toEqual(placed(full).sort());
    expect(compact.right?.instruments).toEqual(['protection', 'watches', 'clock', 'node-facts']);
    // The line of a text instrument that sits in a folded place goes with it.
    const noted = setupFromCockpit(
      doc({ slots: { left: { instruments: ['text'], text: 'CALL' }, right: { instruments: [] } } }),
      'compact'
    );
    expect(noted.right).toEqual({
      instruments: ['text', 'node-facts'],
      turnSeconds: 12,
      text: 'CALL',
    });
    // A file written by hand can name an instrument in a place it does not fit (the speed strip
    // on a side screen): it is not carried onto the turning screen, where it does not fit either.
    const misplaced = setupFromCockpit(
      doc({
        slots: { 'side-left': { instruments: ['speed', 'clock'] }, right: { instruments: [] } },
      }),
      'compact'
    );
    expect(misplaced.right?.instruments).toEqual(['radio', 'clock', 'node-facts']);
    // An instrument that does not fit the turning screen is not forced onto it.
    for (const id of compact.right?.instruments ?? []) {
      expect(INSTRUMENTS[id].fits).toContain(slotOf('right').size);
    }
  });
});

describe('own colours over the theme', () => {
  it('without own colours the palette is the theme one, the same object', () => {
    expect(withOwnColours(palette, undefined)).toBe(palette);
  });

  it('an empty set of own colours changes nothing', () => {
    expect(withOwnColours(palette, {})).toEqual(palette);
  });

  it('a colour that goes with another follows the one that was set', () => {
    const own = withOwnColours(palette, { hull: '#804020', glow: '#ffcc00', screen: '#000000' });
    expect(rgbToHex(own.hull)).toBe('#804020');
    expect(rgbToHex(own.hullShade)).toBe('#402010');
    expect(rgbToHex(own.glow)).toBe('#ffcc00');
    expect(own.glowDim).not.toBe(palette.glowDim);
    expect(own.screenLine).not.toBe(palette.screenLine);
    // The padding goes with the hull.
    expect(own.seat).not.toBe(palette.seat);
    expect(withOwnColours(palette, { glow: '#ffcc00' }).seat).toBe(palette.seat);
    // What was not set stays the theme's.
    expect(own.trim).toBe(palette.trim);
    expect(own.streaks).toEqual(palette.streaks);
    expect(palette.hull).not.toBe(own.hull);
  });

  it('each streak colour is its own', () => {
    const own = withOwnColours(palette, { 'streak-direct': '#ff00ff' });
    expect(rgbToHex(own.streaks.direct)).toBe('#ff00ff');
    expect(own.streaks.advert).toBe(palette.streaks.advert);
    expect(palette.streaks.direct).not.toBe(own.streaks.direct);
  });

  it('a name it does not know, or a value that is not a colour, changes nothing', () => {
    const own = withOwnColours(palette, {
      canopy: '#ffffff',
      hull: 'url(https://example.invalid)',
      glow: '#12345',
    });
    expect(own).toEqual(palette);
  });

  it('reads back as the colours it was given, for every name of the schema', () => {
    const values = coloursOf(palette);
    expect(Object.keys(values).sort()).toEqual([...COCKPIT_SCHEMA.colors].sort());
    for (const value of Object.values(values)) expect(value).toMatch(/^#[0-9a-f]{6}$/);
    const again = withOwnColours(palette, values);
    expect(coloursOf(again)).toEqual(values);
  });

  it('hex and number', () => {
    expect(hexToRgb('#0a0B0c')).toBe(0x0a0b0c);
    expect(hexToRgb('0a0b0c')).toBeNull();
    expect(hexToRgb('#0a0b0cff')).toBeNull();
    expect(rgbToHex(0x00000f)).toBe('#00000f');
  });

  it('warns when the instruments cannot be read on their screens', () => {
    expect(contrastRatio(0xffffff, 0x000000)).toBeCloseTo(21, 5);
    expect(contrastRatio(0x777777, 0x777777)).toBeCloseTo(1, 5);
    expect(screenReadable(palette)).toBe(true);
    expect(ownColoursReadable(palette, { glow: '#202020', screen: '#101010' })).toBe(false);
    expect(ownColoursReadable(palette, { glow: '#ffffff', screen: '#101010' })).toBe(true);
    expect(ownColoursReadable(palette, undefined)).toBe(true);
    // In between: a mid grey on a dark grey can be told apart, and still is not readable.
    const grey = { glow: 0x808080, screen: 0x404040 };
    expect(contrastRatio(grey.glow, grey.screen)).toBeGreaterThan(2);
    expect(contrastRatio(grey.glow, grey.screen)).toBeLessThan(4.5);
    expect(screenReadable(grey)).toBe(false);
    expect(ownColoursReadable(palette, { glow: '#808080', screen: '#404040' })).toBe(false);
  });

  it('own colours cannot hide an alert: a screen in the alert colour gets another shade of it', () => {
    const danger = rgbToHex(palette.danger);
    const caution = rgbToHex(palette.caution);
    for (const screen of [danger, caution, rgbToHex(palette.good), rgbToHex(palette.glow)]) {
      // The editor warns about it.
      expect(ownColoursReadable(palette, { screen }), screen).toBe(false);
      // And the cockpit shows every alert colour and the instruments so they can be told from the screen.
      const shown = withOwnColours(palette, { screen });
      for (const name of ['glow', 'caution', 'danger', 'good'] as const) {
        expect(
          contrastRatio(shown[name], shown.screen),
          `${name} on ${screen}`
        ).toBeGreaterThanOrEqual(3);
      }
      expect(rgbToHex(shown.screen)).toBe(screen);
    }
    // White and black screens, the ends of the range.
    for (const screen of ['#ffffff', '#000000', '#7f7f7f']) {
      const shown = withOwnColours(palette, { screen, glow: screen });
      for (const name of ['glow', 'caution', 'danger', 'good'] as const) {
        expect(contrastRatio(shown[name], shown.screen)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('the dimmer colour has the same floor, also when only the screen was changed', () => {
    // A purple screen under the theme's instrument colour: titles, dates and typed text are dim.
    const cases: Record<string, string>[] = [
      { screen: '#660066', glow: '#ff7733' },
      { screen: '#660066' },
      { screen: '#808080' },
    ];
    for (const colours of cases) {
      const shown = withOwnColours(palette, colours);
      expect(
        contrastRatio(shown.glowDim, shown.screen),
        JSON.stringify(colours)
      ).toBeGreaterThanOrEqual(3);
    }
    expect(ownColoursReadable(palette, { screen: '#660066', glow: '#ff7733' })).toBe(false);
    // Without own colours nothing is touched.
    expect(withOwnColours(palette, undefined).glowDim).toBe(palette.glowDim);
  });

  it('a colour that can be read is left exactly as it was picked', () => {
    expect(readableOn(0xffcc00, 0x000000)).toBe(0xffcc00);
    const own = withOwnColours(palette, { glow: '#ffcc00', screen: '#000000' });
    expect(rgbToHex(own.glow)).toBe('#ffcc00');
    expect(own.danger).toBe(palette.danger);
    // Put right by the smallest step that is enough, towards the far end from the screen.
    const fixed = readableOn(0x202020, 0x101010);
    expect(contrastRatio(fixed, 0x101010)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(fixed, 0x101010)).toBeLessThan(6);
  });
});

describe('the cockpit this browser shows', () => {
  beforeEach(() => localStorage.clear());

  it('is the starting one until something is set, and again after it is taken away', () => {
    expect(getActiveCockpit()).toBeNull();
    setActiveCockpit({ id: 'ab12', cockpit: doc({ hull: 'pod' }) });
    expect(getActiveCockpit()).toEqual({ id: 'ab12', cockpit: doc({ hull: 'pod' }) });
    // The same object until it changes.
    expect(getActiveCockpit()).toBe(getActiveCockpit());
    setActiveCockpit(null);
    expect(getActiveCockpit()).toBeNull();
    expect(localStorage.getItem(ACTIVE_COCKPIT_KEY)).toBeNull();
  });

  it('keeps the revision of the saved cockpit it started from, when it is one', () => {
    setActiveCockpit({ id: 'ab12', revision: 3, cockpit: doc() });
    expect(getActiveCockpit()).toEqual({ id: 'ab12', revision: 3, cockpit: doc() });
    for (const revision of [0, -1, 1.5, '3', null, 2 ** 60]) {
      localStorage.setItem(
        ACTIVE_COCKPIT_KEY,
        JSON.stringify({ id: 'ab12', revision, cockpit: doc() })
      );
      expect(getActiveCockpit(), String(revision)).toEqual({ id: 'ab12', cockpit: doc() });
    }
    // A cockpit that is tied to no saved one has no revision.
    localStorage.setItem(
      ACTIVE_COCKPIT_KEY,
      JSON.stringify({ id: null, revision: 3, cockpit: doc() })
    );
    expect(getActiveCockpit()).toEqual({ id: null, cockpit: doc() });
  });

  it('reads what is stored as a cockpit file: what it does not know is left out', () => {
    localStorage.setItem(
      ACTIVE_COCKPIT_KEY,
      JSON.stringify({
        id: '../../etc',
        cockpit: { ...doc(), onload: 'alert(1)', hull: 'barge' },
        extra: true,
      })
    );
    expect(getActiveCockpit()).toEqual({ id: null, cockpit: doc({ hull: 'barge' }) });
  });

  it('stored text that is not a cockpit gives the starting cockpit', () => {
    for (const stored of [
      '{not json',
      'null',
      '[]',
      JSON.stringify({ id: 'a', cockpit: { format: 'rtfm-ev-theme' } }),
      JSON.stringify({ id: 'a', cockpit: { ...doc(), hull: 3 } }),
    ]) {
      localStorage.setItem(ACTIVE_COCKPIT_KEY, stored);
      expect(getActiveCockpit(), stored).toBeNull();
    }
  });

  it('a stored hull of a newer app is left out, the cockpit stays', () => {
    localStorage.setItem(
      ACTIVE_COCKPIT_KEY,
      JSON.stringify({ id: 'a1', cockpit: { ...doc(), hull: 'saucer', warp: { style: 'field' } } })
    );
    expect(getActiveCockpit()).toEqual({ id: 'a1', cockpit: doc({ warp: { style: 'field' } }) });
  });

  it('the settings show a switch for the instruments this cockpit can have on screen', () => {
    expect(instrumentsOfCockpit(null)).toEqual(['scope', 'radio', 'chat', 'speed', 'node-facts']);
    expect(
      instrumentsOfCockpit(doc({ slots: { left: { instruments: ['clock', 'text'] } } }))
    ).toEqual(['scope', 'radio', 'chat', 'speed', 'node-facts', 'clock', 'text']);
  });
});

describe('ready-made cockpits and colour sets', () => {
  it('every ready-made cockpit is a cockpit file that passes the check as it is', () => {
    expect(COCKPIT_PRESETS.length).toBeGreaterThanOrEqual(3);
    for (const preset of COCKPIT_PRESETS) {
      const result = checkCockpit({ ...preset.cockpit, name: 'A name' });
      expect(result, preset.id).toMatchObject({ ok: true, ignored: [] });
      if (!result.ok) continue;
      expect(result.cockpit).toEqual({ ...preset.cockpit, name: 'A name' });
      for (const [slot, entry] of Object.entries(result.cockpit.slots ?? {})) {
        for (const id of entry?.instruments ?? []) {
          expect(INSTRUMENTS[id].fits, `${preset.id}: ${id} in ${slot}`).toContain(
            slotOf(slot as (typeof SLOTS)[number]['id']).size
          );
        }
      }
      expect(screenReadable(withOwnColours(palette, result.cockpit.colors)), preset.id).toBe(true);
    }
  });

  it('every colour set holds colours of the schema only, and can be read', () => {
    for (const preset of COLOUR_PRESETS) {
      for (const [name, value] of Object.entries(preset.colours)) {
        expect(COCKPIT_SCHEMA.colors, preset.id).toContain(name);
        expect(value).toMatch(/^#[0-9a-f]{6}$/);
      }
      expect(screenReadable(withOwnColours(palette, preset.colours)), preset.id).toBe(true);
    }
  });
});

describe('hull and warp styles', () => {
  it('are the ones the cockpit file knows', () => {
    expect([...HULL_STYLE_IDS]).toEqual(COCKPIT_SCHEMA.hulls);
    expect([...WARP_STYLES]).toEqual(COCKPIT_SCHEMA.warp.styles);
    expect(Object.keys(HULL_STYLES).sort()).toEqual([...HULL_STYLE_IDS].sort());
  });

  it('a name they do not know gives the starting one', () => {
    expect(hullStyleOf(undefined)).toBe('dart');
    expect(hullStyleOf('saucer')).toBe('dart');
    expect(hullStyleOf('pod')).toBe('pod');
    expect(warpStyleOf(undefined)).toBe('streaks');
    expect(warpStyleOf('vortex')).toBe('streaks');
    expect(warpStyleOf('field')).toBe('field');
  });

  it('a change of hull swaps the canopy and the nose and leaves the seat and the slots', () => {
    const hull = buildHull(createCockpitMaterials());
    const fixed = () => hull.group.children.length;
    const before = fixed();
    const placements = SLOTS.map((slot) => slotPlacement('full', slot.id));
    const shellOf = () => hull.group.children[hull.group.children.length - 1];
    const seen = new Set<number>();
    for (const style of [...HULL_STYLE_IDS, 'dart' as const]) {
      const old = shellOf();
      hull.setStyle(style);
      expect(fixed()).toBe(before);
      expect(shellOf()).not.toBe(old);
      expect(hull.group.children).toContain(hull.seatSwivel);
      seen.add(shellOf().children.length);
      expect(hull.whip.visible).toBe(HULL_STYLES[style].whip !== null);
    }
    // The three do not have the same parts.
    expect(seen.size).toBeGreaterThan(1);
    // What a change of hull takes away is given back: every geometry of the old canopy and nose.
    const old = shellOf();
    const geometries: { dispose: ReturnType<typeof vi.fn> }[] = [];
    old.traverse((part) => {
      const geometry = (part as { geometry?: { dispose: () => void } }).geometry;
      if (!geometry) return;
      const spy = vi.spyOn(geometry, 'dispose');
      geometries.push({ dispose: spy as unknown as ReturnType<typeof vi.fn> });
    });
    expect(geometries.length).toBeGreaterThan(5);
    hull.setStyle('pod');
    for (const geometry of geometries) expect(geometry.dispose).toHaveBeenCalledTimes(1);
    expect(SLOTS.map((slot) => slotPlacement('full', slot.id))).toEqual(placements);
    hull.dispose();
  });
});

// ---- the instruments the editor adds ------------------------------------------

const style: InstrumentStyle = {
  glow: 'glow',
  glowDim: 'dim',
  glowAt: (alpha) => `glow@${alpha}`,
  screen: 'screen',
  screenLine: 'line',
  caution: 'caution',
  danger: 'danger',
  good: 'good',
  kinds: { advert: 'a', channel: 'c', direct: 'd', request: 'r', other: 'o' },
  font: 'monospace',
};

/** A drawing surface that notes every text it is asked to draw. */
function glass(): { ctx: CanvasRenderingContext2D; texts: string[] } {
  const texts: string[] = [];
  const ctx = new Proxy(
    {
      fillText: (text: string) => void texts.push(String(text)),
      measureText: (text: string) => ({ width: String(text).length * 6 }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
    } as Record<string, unknown>,
    {
      get: (target, key: string) => (key in target ? target[key] : () => {}),
      set: () => true,
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const state = (over: Partial<CockpitState> = {}): CockpitState =>
  ({
    nowS: new Date(2026, 11, 26, 14, 5, 0).getTime() / 1000,
    radio: { ...EMPTY_RADIO, upForS: 3 * 3600 + 12 * 60 },
    rate: { total: 20, byKind: { advert: 7, channel: 6, direct: 4, request: 2, other: 1 } },
    intensity: 0.3,
    scope: { dots: [], placed: 0, unknown: 0, hidden: 0, ownKnown: false },
    chat: { mode: 'counts', counts: { channels: 0, direct: 0, mention: false }, lastAt: null },
    jump: { phase: 'cruise', facts: null, current: false },
    alerts: { lockdown: false, watch: null, distress: null },
    guard: 'unknown',
    watchKnown: true,
    cabin: null,
    calm: false,
    ...over,
  }) as CockpitState;

const label: InstrumentFrame['label'] = (key, vars) =>
  vars ? `${key}:${Object.values(vars).join(',')}` : key;

function drawSlot(
  slot: (typeof SLOTS)[number]['id'],
  setup: { instruments: readonly string[]; text?: string } | undefined,
  with_: Partial<CockpitState> = {}
): string[] {
  const { ctx, texts } = glass();
  const size = slotOf(slot).size;
  const screen = new SlotScreen(slot, setup);
  screen.draw(
    {
      ctx,
      width: SLOT_PIXELS[size].width,
      height: SLOT_PIXELS[size].height,
      size,
      style,
      state: state(with_),
      label,
      compact: false,
    },
    0
  );
  return texts;
}

describe('an instrument that raises an alert', () => {
  const frameOf = (texts: string[], ctx: CanvasRenderingContext2D, of: CockpitState) => ({
    ctx,
    width: SLOT_PIXELS.medium.width,
    height: SLOT_PIXELS.medium.height,
    size: 'medium' as const,
    style,
    state: of,
    label,
    compact: false,
  });

  it('comes forward at once and stays up while it alerts, however long the turns are', () => {
    // Four instruments, two minutes each: Watches has its turn after six minutes.
    const screen = new SlotScreen('right', {
      instruments: ['clock', 'protection', 'packet-kinds', 'watches'],
      turnSeconds: 120,
    });
    const shown = (of: CockpitState, nowMs: number) => {
      const { ctx, texts } = glass();
      const alert = screen.alert(of);
      screen.draw(frameOf(texts, ctx, of), nowMs);
      return { alert, texts };
    };
    const quiet = state();
    expect(shown(quiet, 1000).texts).toContain('COCKPIT_I_CLOCK');
    const calling = state({
      alerts: { lockdown: false, watch: null, distress: { sender: 'Ann' } },
    });
    const first = shown(calling, 2000);
    expect(first.alert).toBe('danger');
    expect(first.texts).toContain('COCKPIT_I_WATCHES');
    // Through what would be the turns of the others.
    for (const nowMs of [130_000, 250_000, 480_000, 610_000]) {
      expect(shown(calling, nowMs).texts).toContain('COCKPIT_I_WATCHES');
    }
    // Over: the turns go on where the clock says they are.
    expect(shown(quiet, 130_000).texts).toContain('COCKPIT_I_PROTECTION');
    // The stronger alert wins: a lockdown is a caution on Protection, the call a danger on Watches.
    const both = state({ alerts: { lockdown: true, watch: null, distress: { sender: 'Ann' } } });
    expect(shown(both, 1000).texts).toContain('COCKPIT_I_WATCHES');
    const lockdown = state({ alerts: { lockdown: true, watch: null, distress: null } });
    const locked = shown(lockdown, 1000);
    expect(locked.alert).not.toBe('none');
    expect(locked.texts).toContain('COCKPIT_I_PROTECTION');
  });
});

describe('the instruments the editor adds', () => {
  it('are in the catalogue and in the list the settings name them by', () => {
    expect([...CATALOGUE_IDS].sort()).toEqual([...COCKPIT_INSTRUMENT_IDS].sort());
    for (const id of CATALOGUE_IDS) expect(COCKPIT_SCHEMA.instruments).toContain(id);
  });

  it('every instrument draws at every size it fits, and only what the file may name', () => {
    for (const def of Object.values(INSTRUMENTS)) {
      for (const slot of SLOTS) {
        if (!def.fits.includes(slot.size)) continue;
        expect(
          () => drawSlot(slot.id, { instruments: [def.id] }),
          `${def.id} on ${slot.id}`
        ).not.toThrow();
      }
    }
  });

  it('the clock shows the time of this browser, the date and how long the radio is up', () => {
    const texts = drawSlot('side-left', { instruments: ['clock'] });
    expect(texts).toContain('14:05');
    expect(texts).toContain('2026-12-26');
    expect(texts).toContain('COCKPIT_I_CLOCK_RADIO_UP:3 H 12 M');
    // On the strip: the time alone.
    expect(drawSlot('overhead', { instruments: ['clock'] })).toEqual(['14:05']);
    // Without a radio it says so, and gives no time it does not have.
    const lost = drawSlot(
      'side-left',
      { instruments: ['clock'] },
      {
        radio: { ...EMPTY_RADIO, connected: false },
      }
    );
    expect(lost).toContain('COCKPIT_I_CLOCK_RADIO_DOWN');
    expect(lost.join(' ')).not.toContain('RADIO_UP');
  });

  it('writes an up time in two parts at most', () => {
    expect(upTime(59)).toBe('0 m');
    expect(upTime(12 * 60 + 5)).toBe('12 m');
    expect(upTime(4 * 3600 + 12 * 60)).toBe('4 h 12 m');
    expect(upTime(3 * 86400 + 4 * 3600 + 59 * 60)).toBe('3 d 4 h');
    expect(upTime(-5)).toBe('0 m');
  });

  it('the text instrument draws the line it was given, and says so when there is none', () => {
    expect(drawSlot('centre', { instruments: ['text'], text: 'Field day' }).join(' ')).toContain(
      'Field day'
    );
    expect(drawSlot('centre', { instruments: ['text'] })).toContain('cockpit_i_text_empty');
    expect(drawSlot('centre', { instruments: ['text'], text: '   ' })).toContain(
      'cockpit_i_text_empty'
    );
  });

  it('the text instrument always carries its mark, so a typed line cannot pass for a reading', () => {
    // What somebody could type to look like the clock, or like an alarm.
    for (const line of ['12:34', 'RADIO LOST', '']) {
      for (const slot of ['overhead', 'centre', 'left', 'side-left'] as const) {
        const texts = drawSlot(slot, { instruments: ['text'], text: line });
        expect(texts[0], `${slot}: ${line}`).toBe('COCKPIT_I_TEXT');
      }
    }
    // The clock on the strip is the bare time; the same text typed is not.
    expect(drawSlot('overhead', { instruments: ['clock'] })).toEqual(['14:05']);
    expect(drawSlot('overhead', { instruments: ['text'], text: '14:05' })).toEqual([
      'COCKPIT_I_TEXT',
      '14:05',
    ]);
  });

  it('the typed line is drawn in the dimmer colour, never in the colour of a reading or an alert', () => {
    const colours: string[] = [];
    const texts: string[] = [];
    let fill = '';
    const ctx = new Proxy(
      {
        fillText: (text: string) => {
          texts.push(String(text));
          colours.push(fill);
        },
        measureText: (text: string) => ({ width: String(text).length * 6 }),
        createRadialGradient: () => ({ addColorStop: () => {} }),
      } as Record<string, unknown>,
      {
        get: (target, key: string) => (key in target ? target[key] : () => {}),
        set: (_target, key: string, value) => {
          if (key === 'fillStyle') fill = String(value);
          return true;
        },
      }
    ) as unknown as CanvasRenderingContext2D;
    new SlotScreen('centre', { instruments: ['text'], text: 'RADIO LOST' }).draw(
      {
        ctx,
        width: 768,
        height: 768,
        size: 'large',
        style,
        state: state(),
        label,
        compact: false,
      },
      0
    );
    expect(texts).toContain('RADIO LOST');
    expect(colours[texts.indexOf('RADIO LOST')]).toBe('dim');
    expect(colours).not.toContain('danger');
    expect(colours).not.toContain('caution');
    expect(colours).not.toContain('glow');
  });

  it('packet kinds shows the count of each kind, and none without a radio', () => {
    const texts = drawSlot('left', { instruments: ['packet-kinds'] });
    for (const count of ['7', '6', '4', '2', '1']) expect(texts).toContain(count);
    const lost = drawSlot(
      'left',
      { instruments: ['packet-kinds'] },
      {
        radio: { ...EMPTY_RADIO, connected: false },
      }
    );
    expect(lost.filter((text) => text === '--')).toHaveLength(5);
    expect(lost).not.toContain('7');
  });

  it('protection says whether Spam Guard is on, and a lockdown goes over it', () => {
    const word = (over: Partial<CockpitState>) =>
      drawSlot('left', { instruments: ['protection'] }, over).pop();
    expect(word({ guard: 'unknown' })).toBe('COCKPIT_I_PROTECTION_UNKNOWN');
    expect(word({ guard: 'on' })).toBe('COCKPIT_I_PROTECTION_ON');
    expect(word({ guard: 'off' })).toBe('COCKPIT_I_PROTECTION_OFF');
    const lockdown = {
      guard: 'on' as const,
      alerts: { lockdown: true, watch: null, distress: null },
    };
    expect(word(lockdown)).toBe('COCKPIT_I_PROTECTION_LOCKDOWN');
    const screen = new SlotScreen('left', { instruments: ['protection'] });
    expect(screen.alert(state(lockdown))).toBe('caution');
    expect(screen.alert(state({ guard: 'off' }))).toBe('none');
  });

  it('who calls in distress is a name from a message: Watches shows it only at the chat level that shows names', () => {
    const alerts = { lockdown: false, watch: null, distress: { sender: 'Alice PA1ABC' } };
    const counts = { channels: 0, direct: 0, mention: false };
    const at = (chat: CockpitState['chat']) =>
      drawSlot('right', { instruments: ['watches'] }, { alerts, chat }).join(' | ');
    // The default level, and off: the call shows, the caller does not.
    for (const chat of [
      { mode: 'counts', counts, lastAt: null },
      { mode: 'off' },
    ] as CockpitState['chat'][]) {
      expect(at(chat)).toContain('COCKPIT_I_CHAT_DISTRESS');
      expect(at(chat)).not.toContain('Alice');
      expect(at(chat)).not.toContain('PA1ABC');
    }
    // Names and text: the caller is named, as on the chat instrument.
    const named = at({ mode: 'text', rows: [], counts, lastAt: null } as CockpitState['chat']);
    expect(named).toContain('Alice PA1ABC');
    // On every size it fits.
    for (const slot of ['left', 'centre', 'side-left'] as const) {
      const texts = drawSlot(slot, { instruments: ['watches'] }, { alerts });
      expect(texts.join(' '), slot).not.toContain('Alice');
    }
  });

  it('watches shows an open node watch and a distress call, and is quiet without', () => {
    expect(drawSlot('right', { instruments: ['watches'] })).toContain('COCKPIT_I_WATCHES_QUIET');
    // A state that could not be read is not "all quiet".
    const unknown = drawSlot('right', { instruments: ['watches'] }, { watchKnown: false });
    expect(unknown).toContain('COCKPIT_I_WATCHES_UNKNOWN');
    expect(unknown).not.toContain('COCKPIT_I_WATCHES_QUIET');
    const alerts = {
      lockdown: false,
      watch: { name: 'Hilltop', kind: 'battery' as const },
      distress: { sender: 'Ann' },
    };
    const texts = drawSlot('right', { instruments: ['watches'] }, { alerts });
    expect(texts).toContain('Hilltop');
    expect(texts.join(' ')).toContain('COCKPIT_I_CHAT_DISTRESS');
    expect(texts.join(' ')).not.toContain('QUIET');
    const screen = new SlotScreen('right', { instruments: ['watches'] });
    expect(screen.alert(state({ alerts }))).toBe('danger');
    expect(screen.alert(state({ alerts: { ...alerts, distress: null } }))).toBe('caution');
    expect(screen.alert(state())).toBe('none');
  });
});
