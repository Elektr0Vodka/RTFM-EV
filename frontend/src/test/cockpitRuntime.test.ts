import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EV_CHARACTERS } from '../buddy/own/evCharacters';
import { DEFAULT_COCKPIT_PREFS, type CockpitPrefs } from '../cockpit/cockpitSettings';
import type { ChatContext, ChatMessageLike } from '../cockpit/data/chatModel';
import { EMPTY_RADIO } from '../cockpit/data/cockpitState';
import { SLOTS } from '../cockpit/instruments/slots';
import { checkCockpit } from '../cockpit/setup/parseCockpit';
import { FALLBACK_TOKENS, buildCockpitPalette } from '../cockpit/scene/cockpitPalette';

/** Every string an instrument draws on its glass, in order. */
const drawn = vi.hoisted(() => ({
  texts: [] as string[],
  hulls: [] as string[],
  paints: 0,
  warps: [] as string[],
}));

// The scene needs WebGL. Its stand-in gives every slot a glass that notes what
// is written on it; the runtime and the instruments are the real ones.
vi.mock('../cockpit/scene/cockpitScene', () => {
  const glass = (): CanvasRenderingContext2D => {
    const sink: unknown = new Proxy(function () {}, {
      get: () => sink,
      apply: () => sink,
      set: () => true,
    });
    return new Proxy({} as CanvasRenderingContext2D, {
      get: (_target, prop) => {
        if (prop === 'fillText') return (text: string) => void drawn.texts.push(String(text));
        if (prop === 'measureText') return (text: string) => ({ width: String(text).length });
        return sink;
      },
      set: () => true,
    });
  };
  class CockpitScene {
    readonly quality = { fps: 40, packets: 60 };
    readonly isLost = false;
    readonly pods: Record<string, unknown> = {};
    constructor() {
      for (const slot of SLOTS) {
        this.pods[slot.id] = {
          slot,
          canvas: { width: 400, height: 260 },
          ctx: glass(),
          group: { visible: true },
          setAlert: () => {},
          setFace: () => {},
          drawn: () => {},
        };
      }
    }
    setPalette() {
      drawn.paints += 1;
    }
    setHull(style: string) {
      drawn.hulls.push(style);
    }
    setWarpStyle(style: string) {
      drawn.warps.push(style);
    }
    setPilot() {}
    setSlotUsed() {}
    setArrangement() {}
    resize() {}
    frame() {}
    dispose() {}
  }
  return { CockpitScene };
});

import {
  CockpitRuntime,
  type CockpitContext,
  type CockpitEvent,
  type CockpitSource,
} from '../cockpit/cockpitRuntime';

const QUIET = 'c0ffee00';
const OPEN = 'beef0001';
const ANN = 'a1'.repeat(32);

let nextId = 7000;
const channelMessage = (over: Partial<ChatMessageLike> = {}): ChatMessageLike => ({
  id: nextId++,
  type: 'CHAN',
  conversation_key: OPEN,
  text: 'Ben: openword hello',
  received_at: 1000 + nextId,
  outgoing: false,
  sender_key: null,
  sender_name: 'Ben',
  ...over,
});
const directMessage = (over: Partial<ChatMessageLike> = {}): ChatMessageLike => ({
  id: nextId++,
  type: 'PRIV',
  conversation_key: ANN,
  text: 'are you there',
  received_at: 1000 + nextId,
  outgoing: false,
  sender_key: ANN,
  sender_name: 'Ann',
  ...over,
});

const chat = (over: Partial<ChatContext> = {}): ChatContext => ({
  blockedKeys: new Set(),
  blockedNames: new Set(),
  mutedChannels: new Set(),
  channelNames: new Map([
    [QUIET, 'quiet'],
    [OPEN, 'open'],
  ]),
  contactNames: new Map([[ANN, 'Ann']]),
  ...over,
});
const context = (over: Partial<ChatContext> = {}): CockpitContext => ({
  nodes: [],
  own: null,
  ownKey: null,
  hops: new Map(),
  guessed: new Map(),
  radio: { ...EMPTY_RADIO },
  chat: chat(over),
  counts: { channels: 0, direct: 0, mention: false },
});

/** The app as the cockpit hears it: lines from before the start are handed over at once. */
class FakeSource implements CockpitSource {
  private handler: ((event: CockpitEvent) => void) | null = null;
  constructor(private readonly before: ChatMessageLike[] = []) {}
  onPacket() {
    return () => {};
  }
  onEvent(handler: (event: CockpitEvent) => void) {
    this.handler = handler;
    for (const message of this.before) {
      handler({ type: 'message', message, hidden: false, replay: true });
    }
    return () => {};
  }
  live(message: ChatMessageLike) {
    this.handler?.({ type: 'message', message, hidden: false });
  }
}

const onNews = vi.fn();

function runtimeOf(source: CockpitSource, prefs: Partial<CockpitPrefs> = {}) {
  return new CockpitRuntime({
    onNews,
    canvas: document.createElement('canvas'),
    source,
    prefs: { ...DEFAULT_COCKPIT_PREFS, ...prefs },
    reducedMotion: false,
    palette: buildCockpitPalette(FALLBACK_TOKENS),
    font: 'monospace',
    label: (key) => key,
    pilot: { type: 'none' },
  });
}

/** Let the instruments draw (they take turns, two a frame) and return what was written. */
function draw(runtime: CockpitRuntime, seconds = 6): string[] {
  drawn.texts = [];
  for (let t = 0; t < seconds; t += 0.25) runtime.step(0.25);
  return drawn.texts;
}
const shows = (texts: string[], word: string) =>
  texts.some((text) => text.toLowerCase().includes(word));
/** The number under a label of the chat instrument's counts. */
const countAt = (texts: string[], label: string) => {
  const at = texts.lastIndexOf(label.toUpperCase());
  return at < 0 ? null : texts[at + 1];
};

beforeEach(() => {
  drawn.texts = [];
  onNews.mockClear();
});

describe('chat lines are filtered when they are shown, not when they are kept', () => {
  const before = () => [
    channelMessage(),
    channelMessage({ conversation_key: QUIET, sender_name: 'Ann', text: 'Ann: mutedword' }),
    channelMessage({ sender_name: 'Mallory', text: 'Mallory: blockword' }),
  ];

  it('shows no line at all before the app has handed over its lists', () => {
    const runtime = runtimeOf(new FakeSource(before()), { chat: 'text' });
    const texts = draw(runtime);
    expect(shows(texts, 'openword')).toBe(false);
    expect(shows(texts, 'mutedword')).toBe(false);
    runtime.dispose();
  });

  it('a muted channel and a blocked name stay out, though their messages were kept before the lists were known', () => {
    // The lines from before the start arrive while the runtime knows no list yet.
    const runtime = runtimeOf(new FakeSource(before()), { chat: 'text' });
    runtime.setContext(
      context({ mutedChannels: new Set([QUIET]), blockedNames: new Set(['Mallory']) })
    );
    const texts = draw(runtime);
    expect(shows(texts, 'openword')).toBe(true);
    expect(shows(texts, 'mutedword')).toBe(false);
    expect(shows(texts, 'blockword')).toBe(false);
    expect(shows(texts, 'mallory')).toBe(false);
    runtime.dispose();
  });

  it('a channel muted, or a contact blocked, while the cockpit runs loses its lines', () => {
    const source = new FakeSource();
    const runtime = runtimeOf(source, { chat: 'text', dmText: true });
    runtime.setContext(context());
    source.live(channelMessage({ conversation_key: QUIET, text: 'Ben: mutedword' }));
    source.live(directMessage({ text: 'blockword from ann' }));
    let texts = draw(runtime);
    expect(shows(texts, 'mutedword')).toBe(true);
    expect(shows(texts, 'blockword')).toBe(true);

    runtime.setContext(context({ mutedChannels: new Set([QUIET]), blockedKeys: new Set([ANN]) }));
    texts = draw(runtime);
    expect(shows(texts, 'mutedword')).toBe(false);
    expect(shows(texts, 'blockword')).toBe(false);
    runtime.dispose();
  });
});

describe('a message in the chat that is open under the screensaver', () => {
  const own = { type: 'own', character: EV_CHARACTERS.elektrovodka } as const;

  it('a direct message raises the count and turns the buddy round', () => {
    const source = new FakeSource();
    const runtime = runtimeOf(source);
    runtime.setPilot(own);
    runtime.setContext(context({ openChat: { kind: 'direct', key: ANN.toUpperCase() } }));
    expect(countAt(draw(runtime), 'cockpit_i_chat_direct')).toBe('0');
    expect(runtime.pilotControl?.isTurned).toBe(false);

    const message = directMessage();
    source.live(message);
    expect(runtime.pilotControl?.isTurned).toBe(true);
    expect(countAt(draw(runtime), 'cockpit_i_chat_direct')).toBe('1');
    // The same message again (heard by a second path) is not a second one.
    source.live(message);
    expect(countAt(draw(runtime), 'cockpit_i_chat_direct')).toBe('1');
    runtime.dispose();
  });

  it('a channel message raises the count; only a mention turns him round', () => {
    const source = new FakeSource();
    const runtime = runtimeOf(source);
    runtime.setPilot(own);
    runtime.setContext(context({ openChat: { kind: 'channel', key: OPEN }, ownName: 'Skiff One' }));
    source.live(channelMessage());
    expect(runtime.pilotControl?.isTurned).toBe(false);
    expect(countAt(draw(runtime), 'cockpit_i_chat_channels')).toBe('1');
    source.live(channelMessage({ text: 'Ben: @[Skiff One] are you there' }));
    expect(runtime.pilotControl?.isTurned).toBe(true);
    expect(countAt(draw(runtime), 'cockpit_i_chat_channels')).toBe('2');
    runtime.dispose();
  });

  it('tells the host, so a buddy on the cabin screen reacts too (he has no seat to turn in)', () => {
    const source = new FakeSource();
    // No pilot in the seat: a sprite buddy lives on the cabin screen.
    const runtime = runtimeOf(source);
    runtime.setContext(context({ openChat: { kind: 'channel', key: OPEN }, ownName: 'Skiff One' }));
    source.live(channelMessage());
    expect(onNews).not.toHaveBeenCalled();
    source.live(channelMessage({ text: 'Ben: @[Skiff One] are you there' }));
    expect(onNews).toHaveBeenCalledTimes(1);
    runtime.setContext(context({ openChat: { kind: 'direct', key: ANN } }));
    source.live(directMessage());
    expect(onNews).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it('counts nothing for another chat (the app counts those), a blocked sender or a line from before the start', () => {
    const source = new FakeSource([directMessage()]);
    const runtime = runtimeOf(source);
    runtime.setPilot(own);
    runtime.setContext(
      context({ openChat: { kind: 'direct', key: ANN }, blockedNames: new Set(['Mallory']) })
    );
    source.live(channelMessage());
    source.live(directMessage({ conversation_key: 'b2'.repeat(32), sender_key: 'b2'.repeat(32) }));
    source.live(directMessage({ sender_name: 'Mallory', conversation_key: 'c3'.repeat(32) }));
    const texts = draw(runtime);
    expect(countAt(texts, 'cockpit_i_chat_direct')).toBe('0');
    expect(countAt(texts, 'cockpit_i_chat_channels')).toBe('0');
    expect(runtime.pilotControl?.isTurned).toBe(false);
    runtime.dispose();
  });
});

describe('the cockpit the user set up', () => {
  const file = (over: object) => ({ format: 'rtfm-ev-cockpit', version: 1, name: 't', ...over });
  const started = () => {
    const runtime = runtimeOf(new FakeSource());
    runtime.setContext(context());
    return runtime;
  };

  it('starts with the five instruments, and shows another cockpit at once when it is set', () => {
    const runtime = started();
    const first = draw(runtime);
    expect(shows(first, 'cockpit_i_radio')).toBe(true);
    expect(shows(first, 'cockpit_i_clock')).toBe(false);
    runtime.setCockpit(
      file({
        slots: {
          left: { instruments: ['clock'] },
          overhead: { instruments: ['text'], text: 'CALL SIGN' },
        },
      }) as never
    );
    const next = draw(runtime);
    expect(shows(next, 'cockpit_i_clock')).toBe(true);
    expect(shows(next, 'call sign')).toBe(true);
    // The radio instrument stood in the left place: it is gone. The others stay.
    expect(next).not.toContain('COCKPIT_I_RADIO');
    expect(shows(next, 'cockpit_i_chat')).toBe(true);
    // And back to the starting cockpit.
    runtime.setCockpit(null);
    const again = draw(runtime);
    expect(again).toContain('COCKPIT_I_RADIO');
    expect(shows(again, 'call sign')).toBe(false);
  });

  const last = (list: string[]) => list[list.length - 1];

  it('a cockpit without a hull or a warp style, or with one that was left out, gets the starting ones', () => {
    drawn.hulls = [];
    drawn.warps = [];
    const runtime = started();
    expect(drawn.hulls).toEqual(['dart']);
    expect(drawn.warps).toEqual(['streaks']);
    runtime.setCockpit(file({ hull: 'pod', warp: { style: 'field' } }) as never);
    expect(last(drawn.hulls)).toBe('pod');
    expect(last(drawn.warps)).toBe('field');
    // What the file check makes of a hull and a warp style of a newer app: they are not there.
    const later = checkCockpit(file({ hull: 'catamaran', warp: { style: 'ribbons' } }));
    expect(later).toMatchObject({ ok: true, ignored: ['hull: catamaran', 'warp.style: ribbons'] });
    if (!later.ok) return;
    expect(later.cockpit.hull).toBeUndefined();
    runtime.setCockpit(later.cockpit);
    expect(last(drawn.hulls)).toBe('dart');
    expect(last(drawn.warps)).toBe('streaks');
    // And a name that reaches the scene without the check does no more.
    runtime.setCockpit({ ...later.cockpit, hull: 'catamaran' });
    expect(last(drawn.hulls)).toBe('dart');
  });

  it('repaints the scene only when the colours change, not for every letter typed in the editor', () => {
    const runtime = started();
    drawn.paints = 0;
    const base = { slots: { overhead: { instruments: ['text'], text: 'A' } } };
    runtime.setCockpit(file(base) as never);
    runtime.setCockpit(
      file({ slots: { overhead: { instruments: ['text'], text: 'AB' } } }) as never
    );
    runtime.setCockpit(file({ ...base, hull: 'pod', warp: { style: 'field' } }) as never);
    expect(drawn.paints).toBe(0);
    // The screens still follow: the new line is drawn.
    expect(shows(draw(runtime), 'cockpit_i_text')).toBe(true);
    runtime.setCockpit(file({ ...base, colors: { glow: '#ffcc00' } }) as never);
    expect(drawn.paints).toBe(1);
    runtime.setCockpit(file({ ...base, colors: { glow: '#ffcc00' }, hull: 'barge' }) as never);
    expect(drawn.paints).toBe(1);
    runtime.setCockpit(file({ ...base, colors: { glow: '#ffcc01' } }) as never);
    expect(drawn.paints).toBe(2);
    runtime.setCockpit(null);
    expect(drawn.paints).toBe(3);
  });

  it('says "all quiet" on Watches only once the node watch state could be read', () => {
    let tell: (event: CockpitEvent) => void = () => {};
    const source: CockpitSource = {
      onPacket: () => () => {},
      onEvent: (handler) => {
        tell = handler;
        return () => {};
      },
    };
    const runtime = runtimeOf(source);
    runtime.setContext(context());
    runtime.setCockpit(file({ slots: { left: { instruments: ['watches'] } } }) as never);
    expect(shows(draw(runtime), 'cockpit_i_watches_unknown')).toBe(true);
    tell({ type: 'watch', watch: null, known: true });
    const quiet = draw(runtime);
    expect(shows(quiet, 'cockpit_i_watches_quiet')).toBe(true);
    expect(shows(quiet, 'cockpit_i_watches_unknown')).toBe(false);
    // A condition that is reported is a state that is known.
    tell({ type: 'watch', watch: { name: 'Hilltop', kind: 'silent' } });
    expect(shows(draw(runtime), 'hilltop')).toBe(true);
  });

  it('an instrument switched off in the settings stays off in a cockpit that names it', () => {
    const runtime = runtimeOf(new FakeSource(), { hidden: ['clock'] });
    runtime.setContext(context());
    runtime.setCockpit(file({ slots: { left: { instruments: ['clock'] } } }) as never);
    expect(shows(draw(runtime), 'cockpit_i_clock')).toBe(false);
  });

  it('an empty place shows nothing, and stands by while the editor is open', () => {
    const runtime = started();
    runtime.setCockpit(file({ slots: { left: { instruments: [] } } }) as never);
    const closed = draw(runtime);
    expect(closed).not.toContain('COCKPIT_I_RADIO');
    expect(shows(closed, 'cockpit_i_standby')).toBe(false);
    runtime.setEditing(true);
    expect(shows(draw(runtime), 'cockpit_i_standby')).toBe(true);
    runtime.setEditing(false);
    expect(shows(draw(runtime), 'cockpit_i_standby')).toBe(false);
  });

  it('Spam Guard state reaches the protection instrument as the app tells it', () => {
    let tell: (event: CockpitEvent) => void = () => {};
    const source: CockpitSource = {
      onPacket: () => () => {},
      onEvent: (handler) => {
        tell = handler;
        return () => {};
      },
    };
    const runtime = runtimeOf(source);
    runtime.setContext(context());
    runtime.setCockpit(file({ slots: { left: { instruments: ['protection'] } } }) as never);
    expect(shows(draw(runtime), 'cockpit_i_protection_unknown')).toBe(true);
    tell({ type: 'lockdown', on: false, enabled: true });
    expect(shows(draw(runtime), 'cockpit_i_protection_on')).toBe(true);
    tell({ type: 'lockdown', on: true, enabled: true });
    expect(shows(draw(runtime), 'cockpit_i_protection_lockdown')).toBe(true);
    tell({ type: 'lockdown', on: false, enabled: false });
    expect(shows(draw(runtime), 'cockpit_i_protection_off')).toBe(true);
  });
});
