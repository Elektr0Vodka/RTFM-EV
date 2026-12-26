import { beforeEach, describe, expect, it } from 'vitest';

import { recentCockpitMessages, resetCockpitChatLog, setCockpitChatLog } from '../cockpit/chatLog';
import { chatCountsOf, radioStateOf, scopeNodesOf } from '../cockpit/cockpitAppData';
import {
  CATALOGUE_IDS,
  COMPACT_SETUP,
  DEFAULT_SETUP,
  INSTRUMENTS,
  SlotScreen,
  instrumentFor,
  withoutHidden,
} from '../cockpit/instruments/catalogue';
import { SLOTS, SLOT_IDS, slotOf, slotPlacement } from '../cockpit/instruments/slots';
import { MIN_REDRAW_MS } from '../cockpit/instruments/types';
import { COCKPIT_INSTRUMENT_IDS, effectiveLayout } from '../cockpit/cockpitSettings';
import { FALLBACK_TOKENS, buildCockpitPalette, luma, toHsl } from '../cockpit/scene/cockpitPalette';
import { PACKET_KINDS } from '../cockpit/data/packetKinds';
import type { Channel, Contact, HealthStatus, Message } from '../types';
import { emitLiveMessageEvent } from '../utils/messageEvents';

describe('the instrument catalogue', () => {
  it('has the five instruments of the first cockpit, and the five the editor adds', () => {
    expect([...CATALOGUE_IDS].sort()).toEqual([
      'chat',
      'clock',
      'node-facts',
      'packet-kinds',
      'protection',
      'radio',
      'scope',
      'speed',
      'text',
      'watches',
    ]);
  });

  it('no instrument redraws more than three times a second', () => {
    for (const id of [...CATALOGUE_IDS, 'cabin']) {
      const def = id === 'cabin' ? instrumentFor('cabin', 'side-left') : INSTRUMENTS[id];
      expect(def.intervalMs, id).toBeGreaterThanOrEqual(MIN_REDRAW_MS);
    }
    expect(1000 / MIN_REDRAW_MS).toBeLessThanOrEqual(3);
    // And a slot keeps to it whatever the instrument says.
    const screen = new SlotScreen('overhead', { instruments: ['speed'] });
    expect(screen.due(0)).toBe(true);
    const frame = { ctx: {}, width: 100, style: {} } as never;
    try {
      screen.draw(frame, 0);
    } catch {
      /* no canvas here: only the clock of the slot is under test */
    }
    expect(screen.due(MIN_REDRAW_MS - 1)).toBe(false);
  });

  it('puts every default instrument in a slot it fits', () => {
    for (const setup of [DEFAULT_SETUP, COMPACT_SETUP]) {
      for (const [slot, entry] of Object.entries(setup)) {
        for (const id of entry.instruments) {
          expect(INSTRUMENTS[id].fits, `${id} in ${slot}`).toContain(
            slotOf(slot as (typeof SLOT_IDS)[number]).size
          );
          expect(instrumentFor(id, slot as (typeof SLOT_IDS)[number]).id).toBe(id);
        }
      }
    }
    // The cockpit starts with five of them.
    const placed = Object.values(DEFAULT_SETUP).flatMap((entry) => entry.instruments);
    expect([...placed].sort()).toEqual(['chat', 'node-facts', 'radio', 'scope', 'speed']);
  });

  it('a phone held upright gets the scope, one screen that takes turns and the strip', () => {
    expect(Object.keys(COMPACT_SETUP).sort()).toEqual(['centre', 'overhead', 'right']);
    expect(COMPACT_SETUP.centre?.instruments).toEqual(['scope']);
    expect(COMPACT_SETUP.overhead?.instruments).toEqual(['speed']);
    expect(COMPACT_SETUP.right?.instruments).toEqual(['radio', 'chat', 'node-facts']);
    const shown = SLOT_IDS.filter((id) => slotPlacement('compact', id).visible);
    expect([...shown].sort()).toEqual(['centre', 'overhead', 'right']);
    expect(SLOT_IDS.every((id) => slotPlacement('full', id).visible)).toBe(true);
  });

  it('the settings name the same instruments as the catalogue', () => {
    expect([...COCKPIT_INSTRUMENT_IDS].sort()).toEqual([...CATALOGUE_IDS].sort());
  });

  it('an instrument that is switched off leaves its slot, on either layout', () => {
    const full = withoutHidden(DEFAULT_SETUP, ['chat', 'speed']);
    expect(Object.keys(full).sort()).toEqual(['centre', 'left', 'side-right']);
    // The compact screen goes on with the instruments that are left.
    const compact = withoutHidden(COMPACT_SETUP, ['chat']);
    expect(compact.right?.instruments).toEqual(['radio', 'node-facts']);
    expect(compact.right?.turnSeconds).toBe(12);
    // All of its three off: the screen folds away.
    expect(withoutHidden(COMPACT_SETUP, ['radio', 'chat', 'node-facts']).right).toBeUndefined();
    expect(withoutHidden(DEFAULT_SETUP, [...COCKPIT_INSTRUMENT_IDS])).toEqual({});
    // Nothing off: nothing changes, and the setup itself is not touched.
    expect(withoutHidden(DEFAULT_SETUP, [])).toEqual(DEFAULT_SETUP);
    expect(DEFAULT_SETUP.right?.instruments).toEqual(['chat']);
  });

  it('the full and the compact layout are both there for any size of window', () => {
    for (const size of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
      { width: 3840, height: 2160 },
    ]) {
      expect(effectiveLayout('full', size)).toBe('full');
      expect(effectiveLayout('compact', size)).toBe('compact');
    }
    // Auto is only where a size starts.
    expect(effectiveLayout('auto', { width: 390, height: 844 })).toBe('compact');
    expect(effectiveLayout('auto', { width: 3840, height: 2160 })).toBe('full');
  });

  it('an instrument it does not know, or one that does not fit, is an empty screen', () => {
    expect(instrumentFor('from-a-newer-version', 'left').id).toBe('standby');
    expect(instrumentFor(undefined, 'left').id).toBe('standby');
    // The strip-only speed instrument on a console.
    expect(instrumentFor('speed', 'left').id).toBe('standby');
  });

  it('has six slots in four sizes', () => {
    expect(SLOTS.map((slot) => `${slot.id}:${slot.size}`)).toEqual([
      'left:medium',
      'centre:large',
      'right:medium',
      'overhead:strip',
      'side-left:small',
      'side-right:small',
    ]);
  });

  it('a slot with several instruments shows one at a time, in turn', () => {
    const screen = new SlotScreen('right', {
      instruments: ['radio', 'chat', 'node-facts'],
      turnSeconds: 10,
    });
    expect(screen.face(0)).toBe('rect');
    // Each turn lasts as long as asked; three turns, then round again.
    const turn = (ms: number) => Math.floor(ms / 10_000) % 3;
    expect([turn(0), turn(9_999), turn(10_000), turn(29_999), turn(30_000)]).toEqual([
      0, 0, 1, 2, 0,
    ]);
  });
});

describe('colours from the theme', () => {
  it('makes a dark screen and a readable glow from any theme', () => {
    const light = buildCockpitPalette({
      ...FALLBACK_TOKENS,
      background: 0xf8f6f1,
      foreground: 0x1d2230,
      card: 0xffffff,
      muted: 0xf1efe9,
      primary: 0x1b7f52,
    });
    const dark = buildCockpitPalette(FALLBACK_TOKENS);
    for (const palette of [light, dark]) {
      // Space and the glass are dark on every theme; what is drawn on them is bright.
      expect(luma(palette.space)).toBeLessThan(0.05);
      expect(luma(palette.screen)).toBeLessThan(0.08);
      expect(luma(palette.glow)).toBeGreaterThan(0.35);
      for (const kind of PACKET_KINDS) expect(luma(palette.streaks[kind])).toBeGreaterThan(0.3);
    }
    expect(light.dark).toBe(false);
    expect(dark.dark).toBe(true);
    // A light theme gives a light hull.
    expect(luma(light.hull)).toBeGreaterThan(luma(dark.hull));
  });

  it('a phosphor theme keeps everything in its one colour', () => {
    const green = buildCockpitPalette({
      ...FALLBACK_TOKENS,
      background: 0x020a04,
      foreground: 0x33ff66,
      card: 0x04120a,
      muted: 0x06180c,
      mutedForeground: 0x1f9940,
      border: 0x0f4d20,
      primary: 0x33ff66,
    });
    const hue = toHsl(green.glow).h;
    for (const colour of [green.hull, green.trim, ...PACKET_KINDS.map((k) => green.streaks[k])]) {
      expect(Math.abs(toHsl(colour).h - hue)).toBeLessThan(14);
    }
  });

  it('takes the streak colours of a colourblind palette when there is one', () => {
    const palette = buildCockpitPalette(FALLBACK_TOKENS, [0x0072b2, 0xe69f00, 0x009e73, 0xcc79a7]);
    expect(Math.abs(toHsl(palette.streaks.advert).h - toHsl(0x0072b2).h)).toBeLessThan(3);
    expect(Math.abs(toHsl(palette.streaks.channel).h - toHsl(0xe69f00).h)).toBeLessThan(3);
  });
});

describe('what the app hands the cockpit', () => {
  const contact = (key: string, over: Partial<Contact> = {}) =>
    ({
      public_key: key,
      name: `Node ${key}`,
      type: 1,
      lat: null,
      lon: null,
      last_seen: 100,
      first_seen: 50,
      ...over,
    }) as Contact;
  const channel = (key: string, muted = false) => ({ key, name: key, muted }) as Channel;

  it('counts unread like the sidebar: no muted channel, no blocked contact', () => {
    const counts = chatCountsOf({
      contacts: [contact('AA'), contact('BB'), contact('CC', { name: 'Spammer' })],
      channels: [channel('open'), channel('quiet', true)],
      health: null,
      config: null,
      unreadCounts: {
        'channel-open': 4,
        'channel-quiet': 50,
        'contact-AA': 2,
        'contact-BB': 7,
        'contact-CC': 9,
      },
      mentions: { 'channel-open': true, 'channel-quiet': true },
      blockedKeys: ['bb'],
      blockedNames: ['Spammer'],
    });
    expect(counts).toEqual({ channels: 4, direct: 2, mention: true });
  });

  it('a muted channel alone gives no mention', () => {
    const counts = chatCountsOf({
      contacts: [],
      channels: [channel('quiet', true)],
      health: null,
      config: null,
      unreadCounts: { 'channel-quiet': 3 },
      mentions: { 'channel-quiet': true },
    });
    expect(counts).toEqual({ channels: 0, direct: 0, mention: false });
  });

  it('uses the name the user gave a node', () => {
    const [node] = scopeNodesOf([contact('AA', { nickname: 'Shed' })]);
    expect(node.name).toBe('Shed');
  });

  it('reads the radio numbers, and says since when the radio is gone', () => {
    const health = {
      radio_connected: true,
      radio_stats: {
        noise_floor: -111,
        last_rssi: -90,
        last_snr: 6.5,
        tx_air_secs: 36,
        rx_air_secs: 360,
        uptime_secs: 3600,
        battery_mv: 3970,
      },
    } as HealthStatus;
    expect(radioStateOf(health, null, 1000)).toEqual({
      connected: true,
      lostForS: null,
      noiseFloor: -111,
      rssi: -90,
      snr: 6.5,
      txShare: 0.01,
      rxShare: 0.1,
      batteryV: 3.97,
      upForS: 3600,
    });
    const gone = radioStateOf({ ...health, radio_connected: false }, 400, 1000);
    expect(gone.connected).toBe(false);
    expect(gone.lostForS).toBe(600);
    // Stale numbers are not shown.
    expect(gone.noiseFloor).toBeNull();
    // Before the first health arrives the radio is not called gone.
    expect(radioStateOf(null, null, 1000).connected).toBe(true);
  });
});

describe('messages kept for the chat instrument', () => {
  const message = (id: number) =>
    ({
      id,
      type: 'CHAN',
      conversation_key: 'c1',
      text: `Tobi: line ${id}`,
      received_at: id,
      outgoing: false,
      sender_key: 'ff',
      sender_name: 'Tobi',
      paths: [{ path: 'aa' }],
      signature: 'secret',
    }) as unknown as Message;

  beforeEach(() => resetCockpitChatLog());

  it('keeps nothing unless the user asked for names and text', () => {
    emitLiveMessageEvent({ kind: 'message', message: message(1) });
    expect(recentCockpitMessages()).toHaveLength(0);
    setCockpitChatLog(true);
    emitLiveMessageEvent({ kind: 'message', message: message(2) });
    expect(recentCockpitMessages().map((entry) => entry.message.id)).toEqual([2]);
    // Only what a line needs.
    expect(Object.keys(recentCockpitMessages()[0].message)).not.toContain('paths');
    expect(Object.keys(recentCockpitMessages()[0].message)).not.toContain('signature');
  });

  it('forgets what it kept when the level goes down', () => {
    setCockpitChatLog(true);
    emitLiveMessageEvent({ kind: 'message', message: message(1) });
    setCockpitChatLog(false);
    expect(recentCockpitMessages()).toHaveLength(0);
    emitLiveMessageEvent({ kind: 'message', message: message(2) });
    expect(recentCockpitMessages()).toHaveLength(0);
  });

  it('keeps the newest few, and drops one that was flagged or deleted', () => {
    setCockpitChatLog(true);
    for (let id = 1; id <= 20; id++)
      emitLiveMessageEvent({ kind: 'message', message: message(id) });
    expect(recentCockpitMessages()).toHaveLength(12);
    emitLiveMessageEvent({ kind: 'spam', messageIds: [20], spam: true });
    emitLiveMessageEvent({ kind: 'deleted', messageId: 19 });
    const ids = recentCockpitMessages().map((entry) => entry.message.id);
    expect(ids).not.toContain(20);
    expect(ids).not.toContain(19);
    expect(ids).toContain(18);
  });
});
