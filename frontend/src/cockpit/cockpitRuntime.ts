import { evPropsOf } from '../buddy/own/evOptions';
import { effectiveLayout, effectiveMotion, type CockpitPrefs } from './cockpitSettings';
import {
  buildChatView,
  ChatFeed,
  openChatNews,
  type ChatContext,
  type ChatCounts,
  type ChatLine,
  type ChatMessageLike,
} from './data/chatModel';
import {
  EMPTY_RADIO,
  type AlertState,
  type GuardState,
  type CabinPicture,
  type CockpitState,
  type RadioState,
} from './data/cockpitState';
import { JumpPlanner, type JumpState, type JumpTarget } from './data/jumpPlanner';
import { buildNodeFacts, type NodeFacts, type NodeSignal } from './data/nodeFacts';
import { PACKET_KINDS, PacketRate, type PacketKind } from './data/packetKinds';
import { buildScope, type LatLon, type ScopeNode, type ScopeView } from './data/scopeModel';
import { WarpSampler } from './data/warpSampler';
import { CABIN_SLOT, SlotScreen, withoutHidden } from './instruments/catalogue';
import { SLOTS, slotOf, type CockpitArrangement, type SlotId } from './instruments/slots';
import type { InstrumentStyle, LabelFn } from './instruments/types';
import { CockpitPilot } from './pilot/cockpitPilot';
import { css, type CockpitPalette } from './scene/cockpitPalette';
import { CockpitScene, type PilotKind } from './scene/cockpitScene';
import { hullStyleOf } from './scene/hullStyles';
import { warpStyleOf } from './scene/warp';
import { setupFromCockpit, withOwnColours } from './setup/applyCockpit';
import type { CockpitDocument } from './setup/parseCockpit';

/**
 * The cockpit while it runs: it listens to what the app hears, keeps the small
 * models up to date (rate, scope, chat lines, jumps, the pilot) and hands the
 * scene one frame at a time. It reads; it has no way to send anything.
 */

/** A packet the own radio heard. */
export interface HeardPacket {
  kind: PacketKind;
  /** 0..1, from how well it was heard. */
  brightness: number;
  /** Lower-case key of the sender, when known, and the signal it arrived with. */
  sourceKey: string | null;
  snr: number | null;
  rssi: number | null;
  /** Heard straight from the sender, not through a repeater. */
  direct: boolean;
}

export type CockpitEvent =
  /** `replay`: it came in before the cockpit started (a line to show, not news). */
  | { type: 'message'; message: ChatMessageLike; hidden: boolean; replay?: boolean }
  | { type: 'messages-gone'; ids: number[] }
  /** A channel message mentions the user, or a direct message came in. */
  | { type: 'mention' }
  | { type: 'direct' }
  /** `enabled`: whether Spam Guard is switched on at all, when the sender knows. */
  | { type: 'lockdown'; on: boolean; enabled?: boolean }
  /** `known`: whether the node watch state could be read at all, when the sender knows. */
  | { type: 'watch'; watch: AlertState['watch']; known?: boolean }
  | { type: 'distress'; distress: AlertState['distress'] };

/** Where the cockpit's live data comes from: the app, or made-up data on the preview page. */
export interface CockpitSource {
  onPacket(handler: (packet: HeardPacket) => void): () => void;
  onEvent(handler: (event: CockpitEvent) => void): () => void;
}

/** What the app holds that the cockpit shows; handed over whenever it changes. */
export interface CockpitContext {
  nodes: readonly ScopeNode[];
  own: LatLon | null;
  /** Lower-case key of the own radio, left out of the scope and the jumps. */
  ownKey: string | null;
  hops: ReadonlyMap<string, number>;
  guessed: ReadonlyMap<string, LatLon>;
  radio: RadioState;
  chat: ChatContext;
  counts: ChatCounts;
}

export interface CockpitRuntimeOptions {
  canvas: HTMLCanvasElement;
  source: CockpitSource;
  prefs: CockpitPrefs;
  reducedMotion: boolean;
  palette: CockpitPalette;
  /** The cockpit the user set up; null for the one the app starts with. */
  cockpit?: CockpitDocument | null;
  /** Font family for the glass. */
  font: string;
  label: LabelFn;
  pilot: PilotKind;
  /** The cabin screen's picture, for a pilot of type `screen`. */
  cabin?: () => CabinPicture | null;
  /** Called when the WebGL context is lost and the scene cannot go on. */
  onLost?: () => void;
  /**
   * Called when a direct message or a mention lands in the chat that is open
   * under the screensaver: news the app tells nobody about.
   */
  onNews?: () => void;
}

/** With no packet for this long he nods off. */
const QUIET_FOR_SLEEP_S = 240;
/** Nodes heard this recently are places to jump to. */
const JUMP_HEARD_WITHIN_S = 6 * 3600;
/** He looks at an instrument at most this often. */
const GLANCE_GAP_S = 5;
const SIGNAL_KEEP = 400;

export function instrumentStyle(palette: CockpitPalette, font: string): InstrumentStyle {
  const kinds = {} as Record<PacketKind, string>;
  for (const kind of PACKET_KINDS) kinds[kind] = css(palette.streaks[kind]);
  return {
    glow: css(palette.glow),
    glowDim: css(palette.glowDim),
    glowAt: (alpha) => css(palette.glow, alpha),
    screen: css(palette.screen),
    screenLine: css(palette.screenLine),
    caution: css(palette.caution),
    danger: css(palette.danger),
    good: css(palette.good),
    kinds,
    font,
  };
}

export interface CockpitStats {
  frames: number;
  /** Mean and worst time of one frame's work, in ms, since the last reset. */
  meanMs: number;
  maxMs: number;
  /** Streaks sampled away so far. */
  sampledAway: number;
}

export class CockpitRuntime {
  readonly scene: CockpitScene;
  private readonly source: CockpitSource;
  private prefs: CockpitPrefs;
  private reducedMotion: boolean;
  private style: InstrumentStyle;
  private label: LabelFn;
  private readonly cabin?: () => CabinPicture | null;
  private readonly onLost?: () => void;
  private readonly onNews?: () => void;
  private readonly unsubscribe: (() => void)[] = [];

  private context: CockpitContext = {
    nodes: [],
    own: null,
    ownKey: null,
    hops: new Map(),
    guessed: new Map(),
    radio: { ...EMPTY_RADIO },
    chat: {
      blockedKeys: new Set(),
      blockedNames: new Set(),
      mutedChannels: new Set(),
      channelNames: new Map(),
      contactNames: new Map(),
    },
    counts: { channels: 0, direct: 0, mention: false },
  };
  private readonly rate = new PacketRate(60);
  private sampler: WarpSampler;
  private readonly planner = new JumpPlanner({ firstCruiseS: 22 });
  private pilot: CockpitPilot | null = null;
  private pilotKind: PilotKind;
  private screens = new Map<SlotId, SlotScreen>();
  private arrangement: CockpitArrangement = 'full';
  private size = { width: 1, height: 1 };

  private readonly feed = new ChatFeed();
  /** The lines of the feed under the lists the app holds now; built again when either changes. */
  private lines: ChatLine[] = [];
  private linesStale = false;
  /** Until the app has handed over its lists no line is shown: nothing is known to be allowed. */
  private hasContext = false;
  /** New messages in the chat that is open under the screensaver: the app does not count those. */
  private openChatUnread = { channels: 0, direct: 0, mention: false };
  private alerts: AlertState = { lockdown: false, watch: null, distress: null };
  private guard: GuardState = 'unknown';
  private watchKnown = false;
  private editing = false;
  private cockpit: CockpitDocument | null;
  private basePalette: CockpitPalette;
  private font: string;
  private readonly signals = new Map<string, NodeSignal>();
  private lastPacketAt: number;
  private lastGlanceAt = -Infinity;
  private lastFacts: NodeFacts | null = null;
  private scope: ScopeView = { dots: [], placed: 0, unknown: 0, hidden: 0, ownKnown: false };
  private scopeBuiltAt = -Infinity;
  private candidates: JumpTarget[] = [];
  private candidatesAt = -Infinity;
  private jump: JumpState = {
    phase: 'cruise',
    progress: 0,
    target: null,
    speed: 1,
    arrival: 0,
    entered: false,
  };
  private shownSpeed = 1;
  private intensity = 0;

  private raf = 0;
  private running = false;
  private lastFrameMs = 0;
  private time = 0;
  private stats = { frames: 0, totalMs: 0, maxMs: 0 };
  private readonly onVisibility = () => this.syncLoop();

  constructor(options: CockpitRuntimeOptions) {
    this.source = options.source;
    this.prefs = options.prefs;
    this.reducedMotion = options.reducedMotion;
    this.label = options.label;
    this.cabin = options.cabin;
    this.onLost = options.onLost;
    this.onNews = options.onNews;
    this.pilotKind = options.pilot;
    this.cockpit = options.cockpit ?? null;
    this.basePalette = options.palette;
    this.font = options.font;
    const palette = withOwnColours(options.palette, this.cockpit?.colors);
    this.style = instrumentStyle(palette, options.font);
    this.scene = new CockpitScene(options.canvas, options.prefs.quality);
    this.scene.setPalette(palette);
    this.scene.setHull(hullStyleOf(this.cockpit?.hull));
    this.scene.setWarpStyle(warpStyleOf(this.cockpit?.warp?.style));
    this.sampler = this.makeSampler();
    this.lastPacketAt = Date.now() / 1000;
    this.setPilot(options.pilot);
    this.rebuildScreens();

    this.unsubscribe.push(
      this.source.onPacket((packet) => this.heard(packet)),
      this.source.onEvent((event) => this.happened(event))
    );
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private get calm(): boolean {
    return effectiveMotion(this.prefs, this.reducedMotion) === 'calm';
  }

  private makeSampler(): WarpSampler {
    return new WarpSampler({ maxPerSecond: this.scene.quality.packets / 3 });
  }

  // ---- what the host tells it ---------------------------------------------

  setContext(context: CockpitContext): void {
    this.context = context;
    this.hasContext = true;
    // The lists may have changed: a muted channel or a blocked contact loses its lines.
    this.linesStale = true;
    this.planner.setHalted(!context.radio.connected);
    this.scopeBuiltAt = -Infinity;
    this.candidatesAt = -Infinity;
  }

  /** Quality is fixed for the life of a runtime: the host makes a new one for another. */
  setPrefs(prefs: CockpitPrefs, reducedMotion: boolean): void {
    const instrumentsChanged = prefs.hidden.join() !== this.prefs.hidden.join();
    this.prefs = prefs;
    this.reducedMotion = reducedMotion;
    this.pilot?.setCalm(this.calm);
    this.applyArrangement();
    if (instrumentsChanged) this.rebuildScreens();
  }

  /** The theme's palette; the cockpit's own colours go over it. */
  setPalette(palette: CockpitPalette, font: string): void {
    this.basePalette = palette;
    this.font = font;
    this.applyPalette();
  }
  private applyPalette(): void {
    const palette = withOwnColours(this.basePalette, this.cockpit?.colors);
    this.style = instrumentStyle(palette, this.font);
    this.scene.setPalette(palette);
    this.redrawAll();
  }
  /** While the editor is open an empty slot shows its screen too, on standby. */
  setEditing(editing: boolean): void {
    if (editing === this.editing) return;
    this.editing = editing;
    this.rebuildScreens();
  }
  /** Another cockpit, or a change to this one in the editor: shown at once. */
  setCockpit(cockpit: CockpitDocument | null): void {
    const colours = (of: CockpitDocument | null) => JSON.stringify(of?.colors ?? null);
    const repaint = colours(cockpit) !== colours(this.cockpit);
    this.cockpit = cockpit;
    this.scene.setHull(hullStyleOf(cockpit?.hull));
    this.scene.setWarpStyle(warpStyleOf(cockpit?.warp?.style));
    // New colours repaint the scene, the backdrop included; a typed letter or
    // another instrument only needs the screens made again.
    if (repaint) this.applyPalette();
    else this.rebuildScreens();
  }

  setLabel(label: LabelFn): void {
    this.label = label;
    this.redrawAll();
  }

  setPilot(kind: PilotKind): void {
    this.pilotKind = kind;
    this.scene.setPilot(kind);
    this.pilot =
      kind.type === 'own'
        ? new CockpitPilot({
            carry: evPropsOf(kind.character.options),
            calm: this.calm,
            // Round to where the viewer is: a little to one side of straight back.
            turnYaw: 0.1,
          })
        : null;
    this.rebuildScreens();
  }

  resize(width: number, height: number, devicePixelRatio: number): void {
    this.size = { width, height };
    this.scene.resize(width, height, devicePixelRatio);
    this.applyArrangement();
  }

  private applyArrangement(): void {
    const next = effectiveLayout(this.prefs.layout, this.size);
    if (next === this.arrangement) return;
    this.arrangement = next;
    this.scene.setArrangement(next);
    this.rebuildScreens();
  }

  private rebuildScreens(): void {
    for (const screen of this.screens.values()) screen.dispose();
    this.screens = new Map();
    const setup = withoutHidden(
      setupFromCockpit(this.cockpit, this.arrangement),
      this.prefs.hidden
    );
    const cabinSlot = this.pilotKind.type === 'screen' ? CABIN_SLOT[this.arrangement] : null;
    for (const slot of SLOTS) {
      const slotSetup = slot.id === cabinSlot ? { instruments: ['cabin'] } : setup[slot.id];
      // A slot with nothing in it folds its screen away, except in the editor.
      const shown = slotSetup !== undefined || this.editing;
      this.scene.setSlotUsed(slot.id, shown);
      if (shown) this.screens.set(slot.id, new SlotScreen(slot.id, slotSetup));
    }
  }

  private redrawAll(): void {
    this.rebuildScreens();
  }

  // ---- what it hears ---------------------------------------------------------

  private heard(packet: HeardPacket): void {
    const nowS = Date.now() / 1000;
    this.lastPacketAt = nowS;
    this.rate.add(packet.kind, nowS);
    this.sampler.push({ kind: packet.kind, brightness: packet.brightness });
    if (packet.direct && packet.sourceKey && (packet.snr !== null || packet.rssi !== null)) {
      // The newest goes last, so the oldest falls out first.
      this.signals.delete(packet.sourceKey);
      this.signals.set(packet.sourceKey, { snr: packet.snr, rssi: packet.rssi });
      if (this.signals.size > SIGNAL_KEEP) {
        const oldest = this.signals.keys().next().value;
        if (oldest !== undefined) this.signals.delete(oldest);
      }
    }
    this.pilot?.setAsleep(false);
  }

  private happened(event: CockpitEvent): void {
    switch (event.type) {
      case 'message': {
        const fresh = this.feed.add(event.message, event.hidden);
        this.linesStale = true;
        if (!fresh || event.replay) break;
        const news = openChatNews(event.message, event.hidden, this.context.chat);
        if (!news) break;
        const unread = this.openChatUnread;
        if (news.kind === 'direct') unread.direct += 1;
        else unread.channels += 1;
        if (news.mention) unread.mention = true;
        if (news.kind === 'direct' || news.mention) {
          this.pilot?.turnRound({ expr: 'message', count: 1 }, 5);
          // A buddy on the cabin screen has no seat to turn in: the host shows it there.
          this.onNews?.();
        }
        break;
      }
      case 'messages-gone':
        this.feed.drop(event.ids);
        this.linesStale = true;
        break;
      case 'mention':
      case 'direct':
        // He turns round with the news on his screen: a count, never the text.
        this.pilot?.turnRound({ expr: 'message', count: 1 }, 5);
        break;
      case 'lockdown':
        if (event.on && !this.alerts.lockdown) this.pilot?.brace();
        this.alerts = { ...this.alerts, lockdown: event.on };
        if (event.enabled !== undefined) this.guard = event.enabled ? 'on' : 'off';
        break;
      case 'watch':
        if (event.watch && !this.alerts.watch) this.pilot?.brace();
        this.alerts = { ...this.alerts, watch: event.watch };
        // A condition that is reported is a state that is known.
        this.watchKnown = event.known ?? true;
        break;
      case 'distress':
        if (event.distress && !this.alerts.distress) this.pilot?.brace();
        this.alerts = { ...this.alerts, distress: event.distress };
        break;
    }
  }

  // ---- the loop ----------------------------------------------------------------

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameMs = 0;
    this.syncLoop();
  }

  stop(): void {
    this.running = false;
    this.syncLoop();
  }

  /** Draw only while it runs and the tab is visible. */
  private syncLoop(): void {
    const want = this.running && document.visibilityState === 'visible';
    if (want && !this.raf) {
      this.lastFrameMs = 0;
      this.raf = requestAnimationFrame(this.tick);
    } else if (!want && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private readonly tick = (nowMs: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    const interval = 1000 / this.scene.quality.fps;
    if (this.lastFrameMs && nowMs - this.lastFrameMs < interval - 1) return;
    const dt = this.lastFrameMs ? Math.min(0.25, (nowMs - this.lastFrameMs) / 1000) : 0;
    this.lastFrameMs = nowMs;
    const started = performance.now();
    this.step(dt);
    const took = performance.now() - started;
    this.stats.frames += 1;
    this.stats.totalMs += took;
    this.stats.maxMs = Math.max(this.stats.maxMs, took);
  };

  /** One frame: `dt` seconds on. Public so a screenshot script can step time by hand. */
  step(dt: number): void {
    if (this.scene.isLost) {
      this.stop();
      this.onLost?.();
      return;
    }
    this.time += dt;
    const nowS = Date.now() / 1000;
    const calm = this.calm;
    const { radio } = this.context;

    const warp = this.sampler.step(this.time);
    this.intensity = warp.intensity;

    // Jumps: only to nodes this server heard lately, never the own radio.
    if (this.time - this.candidatesAt >= 1) {
      this.candidatesAt = this.time;
      this.candidates = [];
      for (const node of this.context.nodes) {
        if (node.lastSeen === null || nowS - node.lastSeen > JUMP_HEARD_WITHIN_S) continue;
        const key = node.key.toLowerCase();
        if (key === this.context.ownKey) continue;
        this.candidates.push({ key, lastSeen: node.lastSeen });
      }
    }
    const candidates = this.candidates;
    this.jump = this.planner.step(dt, candidates);
    // The engines wind down and up; they never cut.
    this.shownSpeed += (this.jump.speed - this.shownSpeed) * (1 - Math.exp(-dt * 2.2));

    const state = this.buildState(nowS, calm);

    // The pilot: asleep when the mesh is quiet, a look at what changed.
    let pilotFrame = null;
    if (this.pilot) {
      if (radio.connected && nowS - this.lastPacketAt > QUIET_FOR_SLEEP_S) {
        this.pilot.setAsleep(true);
      }
      for (const [id, screen] of this.screens) {
        if (!screen.hasNews(state)) continue;
        if (this.time - this.lastGlanceAt < GLANCE_GAP_S) continue;
        this.lastGlanceAt = this.time;
        this.pilot.setAsleep(false);
        this.pilot.glance(slotOf(id).glance);
      }
      pilotFrame = this.pilot.tick(dt);
    }

    // Instruments: each at its own slow pace, two at most in one frame.
    const nowMs = this.time * 1000;
    let drawn = 0;
    let alert: 'none' | 'caution' | 'danger' = 'none';
    for (const [id, screen] of this.screens) {
      const pod = this.scene.pods[id];
      const podAlert = screen.alert(state);
      pod.setAlert(podAlert);
      if (podAlert === 'danger') alert = 'danger';
      else if (podAlert === 'caution' && alert === 'none') alert = 'caution';
      if (!pod.group.visible || !pod.ctx || drawn >= 2 || !screen.due(nowMs)) continue;
      pod.setFace(screen.face(nowMs));
      screen.draw(
        {
          ctx: pod.ctx,
          width: pod.canvas.width,
          height: pod.canvas.height,
          size: pod.slot.size,
          style: this.style,
          state,
          label: this.label,
          compact: this.arrangement === 'compact',
        },
        nowMs
      );
      pod.drawn();
      drawn += 1;
    }
    // The radio being gone dims the cabin; it is not an alarm.
    const cabinAlert = this.alerts.distress
      ? 'danger'
      : this.alerts.lockdown || this.alerts.watch
        ? 'caution'
        : 'none';

    this.scene.frame({
      dt,
      time: this.time,
      warp: {
        speed: this.shownSpeed,
        intensity: warp.intensity,
        gain: (this.cockpit?.warp?.intensity ?? this.prefs.warp) / 100,
        calm,
        arrival: this.jump.arrival,
      },
      spawn: calm ? [] : warp.spawn,
      pilot: pilotFrame,
      power: radio.connected ? 1 : 0.22,
      alert: cabinAlert === 'none' && alert === 'danger' ? 'danger' : cabinAlert,
    });
  }

  private buildState(nowS: number, calm: boolean): CockpitState {
    const ctx = this.context;
    if (this.time - this.scopeBuiltAt >= 1) {
      this.scopeBuiltAt = this.time;
      const nodes = ctx.ownKey
        ? ctx.nodes.filter((n) => n.key.toLowerCase() !== ctx.ownKey)
        : ctx.nodes;
      this.scope = buildScope({
        nodes,
        own: ctx.own,
        hops: ctx.hops,
        guessed: ctx.guessed,
        nowS,
        maxDots: this.arrangement === 'compact' ? 40 : 60,
      });
    }
    let facts = this.lastFacts;
    let current = false;
    if (this.jump.target) {
      const node = ctx.nodes.find((n) => n.key.toLowerCase() === this.jump.target);
      if (node) {
        facts = buildNodeFacts({
          node,
          own: ctx.own,
          hops: ctx.hops,
          guessed: ctx.guessed,
          signals: this.signals,
          nowS,
        });
        this.lastFacts = facts;
        current = true;
      }
    }
    if (this.linesStale) {
      this.linesStale = false;
      this.lines = this.hasContext ? this.feed.lines(ctx.chat) : [];
    }
    const extra = this.openChatUnread;
    return {
      nowS,
      radio: ctx.radio,
      rate: this.rate.perMinute(nowS),
      intensity: this.intensity,
      scope: this.scope,
      chat: buildChatView({
        level: this.prefs.chat,
        dmText: this.prefs.dmText,
        lines: this.lines,
        counts: {
          channels: ctx.counts.channels + extra.channels,
          direct: ctx.counts.direct + extra.direct,
          mention: ctx.counts.mention || extra.mention,
        },
        maxRows: 4,
      }),
      jump: { phase: this.jump.phase, facts, current },
      alerts: this.alerts,
      guard: this.guard,
      watchKnown: this.watchKnown,
      cabin: this.cabin?.() ?? null,
      calm,
    };
  }

  // ---- for the preview page and the numbers in a review ------------------------

  /** Head for a node now (the preview page's button). */
  jumpNow(): void {
    this.planner.jumpNow();
  }

  get pilotControl(): CockpitPilot | null {
    return this.pilot;
  }

  readStats(reset = false): CockpitStats {
    const { frames, totalMs, maxMs } = this.stats;
    if (reset) this.stats = { frames: 0, totalMs: 0, maxMs: 0 };
    return {
      frames,
      meanMs: frames ? totalMs / frames : 0,
      maxMs,
      sampledAway: this.sampler.sampledAway,
    };
  }

  dispose(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    document.removeEventListener('visibilitychange', this.onVisibility);
    for (const stop of this.unsubscribe) stop();
    for (const screen of this.screens.values()) screen.dispose();
    this.scene.dispose();
  }
}
