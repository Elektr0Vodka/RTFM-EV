// The one winter layer of this browser tab: the choices, what was won in the
// game, and the engine that draws it. The settings, the tool buttons and the
// dialogs all read this state and call these actions. The engine and the lines
// load only once something winter is on screen; nothing here talks to the radio.

import { useSyncExternalStore } from 'react';

import type { Locale, TFn } from '../i18n';
import { toast } from '../components/ui/sonner';
import { isOwnSetting, onSharedChange, type RawValues } from '../utils/sharedSettings';
import type { PartType, Snowfall, SnowLines, SnowmanPart } from './engine';
import { loadWinterLines, listWinterLines, type WinterLines } from './lines';
import {
  WINTER_STEPS,
  inSnowSeason,
  isFirstWinterVisit,
  keepWinter,
  readAlbum,
  readCount,
  readDaily,
  readDesign,
  readParts,
  readStep,
  readSwitch,
  readWinter,
  writeWinter,
  type ChallengeKind,
  type WinterKey,
  type WinterStepKind,
} from './prefs';

export type WinterTool = 'blower' | 'ball';
/** What a press in the window does: a tool, the shovel, nothing at all, or a plain hand. */
export type InHand = WinterTool | 'shovel' | 'unarmed' | 'none';
export type WinterSwitch = 'talk' | 'passers' | 'swearing' | 'sound';

export interface WinterState {
  /** The switch over all of it. */
  winter: boolean;
  fall: boolean;
  pile: boolean;
  intensity: string;
  buildup: string;
  frost: string;
  pace: string;
  snowman: boolean;
  talk: boolean;
  passers: boolean;
  swearing: boolean;
  sound: boolean;
  gentle: boolean;
  shovel: boolean;
  ball: boolean;
  blower: boolean;
  tool: WinterTool | null;
  toolbarOpen: boolean;
  hunting: boolean;
  dialog: 'editor' | 'game' | null;
  /** The last note the snowman said, for a screen reader (the canvas has no text). */
  said: string;
  thrown: number;
  thrownNow: number;
  hits: number;
  hitsNow: number;
  bestCombo: number;
  bestHunt: number;
}

/** Stacking: over the page, under the Atlas status bar (40) and the dialogs (50). */
export const WINTER_Z_INDEX = 35;
const HUNT_SECONDS = 60;
const BLOWER_AFTER_HITS = 50;
const INTRO_MS = 60_000;
const FLOOR_CHECK_MS = 400;
/** Snow stays visible, however little room the message box leaves under it. */
const MIN_PILE_ROOM = 12;
/** Elements the snow lies on instead of over: the message box, the phone's tab bar. */
const FLOOR_SELECTOR = '[data-winter-floor]';
/** Typed in the message search: everything unlocked. */
const CHEAT = 'letitsnow';

/** The choices that can come from elsewhere; the rest of the state is this browser's. */
const CHOICES = [
  'winter',
  'fall',
  'pile',
  'snowman',
  'intensity',
  'buildup',
  'frost',
  'pace',
  'talk',
  'passers',
  'swearing',
  'gentle',
  'sound',
] as const satisfies readonly (keyof WinterState & WinterKey)[];

let state: WinterState | null = null;
const listeners = new Set<() => void>();
let engine: Snowfall | null = null;
let loading: Promise<Snowfall | null> | null = null;
/** Set while WinterLayer is mounted: without it nothing is drawn. */
let host: { t: TFn; locale: Locale } | null = null;
let lines: WinterLines | null = null;
let linePlaces = new Map<string, string>();
let floorTimer: ReturnType<typeof setInterval> | null = null;
let themeWatch: MutationObserver | null = null;
let saidTimer: ReturnType<typeof setTimeout> | undefined;

// With reduced motion Winter stays off until the visitor turns it on: whoever
// switches snow on asks for snow that falls. `still` is reduced motion without
// such a choice; turning Winter on clears it. A shared "on" is not that choice:
// it may come from another device, so this one remembers its own yes (`motion`).
const prefersReduced = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let still = false;

const motionWanted = () =>
  isOwnSetting('winter')
    ? readWinter('winter') === '1' || readWinter('fall') === '1'
    : readWinter('motion') === '1';

function initial(): WinterState {
  still = prefersReduced() && !motionWanted();
  const season = !still && inSnowSeason();
  const ball = readWinter('ball') === '1';
  const blower = readWinter('blower') === '1';
  const stored = readWinter('tool');
  const gentle = readSwitch('gentle', false);
  const tool = stored === 'ball' && ball ? 'ball' : stored === 'blower' && blower ? 'blower' : null;
  const something = ['fall', 'pile', 'snowman'] as const;
  return {
    winter: !still && readSwitch('winter', season || something.some((k) => readSwitch(k, false))),
    fall: readSwitch('fall', season),
    pile: readSwitch('pile', season),
    intensity: readStep('intensity'),
    buildup: readStep('buildup'),
    frost: readStep('frost'),
    pace: readStep('pace'),
    // Once he walked in here he stays for the season, also where that is not stored.
    snowman: readSwitch(
      'snowman',
      !still && (isFirstWinterVisit() || (season && readWinter('intro') === '1'))
    ),
    talk: readSwitch('talk', true),
    passers: readSwitch('passers', !still),
    swearing: readSwitch('swearing', false),
    sound: readSwitch('sound', true),
    gentle,
    shovel: readSwitch('shovel', false),
    ball,
    blower,
    tool,
    toolbarOpen: readSwitch('toolbar', false),
    hunting: false,
    dialog: null,
    said: '',
    thrown: readCount('thrown'),
    thrownNow: 0,
    hits: readCount('hits'),
    hitsNow: 0,
    bestCombo: readCount('combo'),
    bestHunt: readCount('hunt'),
  };
}

export function getWinterState(): WinterState {
  if (!state) state = initial();
  return state;
}

export function subscribeWinter(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useWinter(): WinterState {
  return useSyncExternalStore(subscribeWinter, getWinterState);
}

function update(patch: Partial<WinterState>) {
  state = { ...getWinterState(), ...patch };
  for (const fn of listeners) fn();
}

/** Store a choice. */
function choose(key: WinterKey, value: string) {
  // One made while the first snowman is still on his way: he stays wanted, also
  // after a reload, when this is no longer a first visit.
  // The same goes for one who stays without a stored choice.
  const shown = getWinterState().snowman && readWinter('snowman') === null;
  if ((entrance === 'first' || shown) && key !== 'snowman') writeWinter('snowman', '1');
  writeWinter(key, value);
}

const flag = (on: boolean) => (on ? '1' : '0');

/** The tool a press uses, or null. */
const toolInHand = (s: WinterState) => (s.gentle ? null : s.tool);
/** Rude words, and the scenes they set off, come only with both tools won. */
const maySwear = (s: WinterState) => s.swearing && s.ball && s.blower;
const needed = (s: WinterState) =>
  s.winter && (s.fall || s.pile || s.snowman || toolInHand(s) === 'ball');

export function inHand(s: WinterState): InHand {
  if (s.gentle) return 'unarmed';
  return s.tool ?? (s.shovel && s.pile ? 'shovel' : 'none');
}

/* ---- notes ------------------------------------------------------------------ */

/** The snowman says it when he is there; otherwise it is an ordinary toast. */
function note(key: string, params: Record<string, string | number> = {}, ms = 9000) {
  if (!host) return;
  const text = host.t(key, params);
  if (engine?.announce(text)) {
    clearTimeout(saidTimer);
    update({ said: text });
    saidTimer = setTimeout(() => update({ said: '' }), ms);
  } else toast(text, { duration: ms });
}

export const partNameKey = (type: PartType, variant: number) => `winter_part_${type}_${variant}`;

/* ---- the floor -------------------------------------------------------------- */

/**
 * Where the snow lies. `floor`: how many px at the bottom of the window it stays
 * off, for the marked bars stacked there that span the whole window (on a phone
 * the message box and the tab bar). A message box beside a sidebar does not lift
 * it: the snow then lies on the bottom of the window, no higher than `pileRoom`,
 * the free strip under the text field, so it never covers what is being typed.
 */
export function measureWinterFloor(): { floor: number; pileRoom?: number } {
  const height = window.innerHeight;
  const marked = [...document.querySelectorAll(FLOOR_SELECTOR)]
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .filter(({ rect }) => rect.height > 0 && rect.width > 0)
    .sort((a, b) => b.rect.bottom - a.rect.bottom);
  let floor = 0;
  let pileRoom: number | undefined;
  for (const { el, rect } of marked) {
    if (rect.bottom < height - floor - 48) continue;
    if (rect.width >= window.innerWidth - 2) {
      floor = Math.max(floor, height - rect.top);
      continue;
    }
    const field = el.querySelector('textarea')?.getBoundingClientRect();
    if (field) pileRoom = Math.max(MIN_PILE_ROOM, Math.round(height - floor - field.bottom - 4));
  }
  return { floor: Math.round(Math.min(Math.max(0, floor), height * 0.45)), pileRoom };
}

function checkFloor() {
  if (!engine || document.hidden) return;
  const { floor, pileRoom } = measureWinterFloor();
  engine.setFloor(floor, pileRoom);
}

/* ---- the game --------------------------------------------------------------- */

function progress(kind: ChallengeKind, amount: number, best = false) {
  const d = readDaily();
  if (d.kind !== kind || d.done || !getWinterState().ball) return;
  const got = Math.min(d.need, best ? Math.max(d.got, amount) : d.got + amount);
  writeWinter('daily', JSON.stringify({ day: d.day, n: got }));
  if (got < d.need) return;
  writeWinter('streak', JSON.stringify({ day: d.day, n: d.streak + 1 }));
  note('winter_daily_won', { n: d.streak + 1 });
}

function unlock(tool: WinterTool) {
  const s = getWinterState();
  if (s[tool]) return;
  writeWinter(tool, '1');
  update({ [tool]: true });
  setWinterTool(tool);
  engine?.setSwearing(maySwear(getWinterState()));
  note(tool === 'ball' ? 'winter_ball_won' : 'winter_blower_won', {}, 10_000);
}

function foundPart(type: PartType, variant: number) {
  const key = `${type}:${variant}`;
  const parts = readParts();
  if (!parts.includes(key)) writeWinter('parts', JSON.stringify([...parts, key]));
}

function seen(kind: 'who' | 'line', id: string) {
  const place = kind === 'line' ? linePlaces.get(id) : id;
  if (!place) return;
  const album = readAlbum();
  if (album[kind].includes(place)) return;
  writeWinter('album', JSON.stringify({ ...album, [kind]: [...album[kind], place] }));
}

function applyLines(next: WinterLines) {
  lines = next;
  linePlaces = new Map(listWinterLines(next).map((l) => [l.text, l.id]));
}

/* ---- the engine ------------------------------------------------------------- */

function load(): Promise<Snowfall | null> {
  if (loading) return loading;
  const wanted = host;
  if (!wanted || !getWinterState().winter) return Promise.resolve(null);
  const run = Promise.all([import('./engine'), loadWinterLines(wanted.locale)])
    .then(([m, pack]) => {
      // Switched off, or the page gone, while it was loading.
      if (loading !== run) return null;
      applyLines(pack);
      const s = getWinterState();
      const made = m.createSnowfall({
        zIndex: WINTER_Z_INDEX,
        reduced: still,
        ...measureWinterFloor(),
        intensity: s.intensity,
        buildup: s.buildup,
        frost: s.frost,
        pace: s.pace,
        lines: pack as unknown as SnowLines,
        excuses: () => (lines ?? pack).excuses,
        talk: s.talk,
        swearing: maySwear(s),
        sound: s.sound,
        gentle: s.gentle,
        shovel: s.shovel,
        design: readDesign(),
        unlocked: readParts(),
        dry: readCount('santaDry'),
        waiting: readCount('present'),
        onShovel: () => {
          writeWinter('shovel', '1');
          update({ shovel: true });
        },
        onDesign: (d) => writeWinter('design', JSON.stringify(d)),
        onSanta: (n) => writeWinter('santaDry', String(n)),
        onPresent: (count) => {
          writeWinter('present', String(count));
          note('winter_present');
        },
        onUnlock: (type, v, fresh, left) => {
          writeWinter('present', String(left));
          if (!fresh) return;
          foundPart(type, v);
          const wig = type === 'hat' && v === 7;
          const part = wanted.t(partNameKey(type, v));
          note(wig ? 'winter_gift_wig' : 'winter_gift', { part }, 12_000);
        },
        onRare: (kind, type, v, fresh) => {
          if (fresh) foundPart(type, v);
          note(`winter_rare_${kind}${fresh ? '' : '_again'}`, { part: partName(type, v) }, 12_000);
        },
        onIntro: () => note('winter_intro'),
        onSeen: seen,
        onFeed: () => progress('feed', 1),
        onDestroyed: () => {
          progress('down', 1);
          unlock('ball');
        },
        onPasserHit: () => {
          const now = getWinterState();
          writeWinter('hits', String(now.hits + 1));
          update({ hits: now.hits + 1, hitsNow: now.hitsNow + 1 });
          progress('passers', 1);
          if (now.blower || !now.ball) return;
          const n = readCount('blowerHits') + 1;
          writeWinter('blowerHits', String(n));
          if (n >= BLOWER_AFTER_HITS) unlock('blower');
        },
        onThrow: () => {
          const now = getWinterState();
          writeWinter('thrown', String(now.thrown + 1));
          update({ thrown: now.thrown + 1, thrownNow: now.thrownNow + 1 });
        },
        onCombo: (n) => {
          progress('combo', n, true);
          if (n <= getWinterState().bestCombo) return;
          writeWinter('combo', String(n));
          update({ bestCombo: n });
        },
        onHunt: (running) => update({ hunting: running }),
        onHuntEnd: (points) => {
          progress('hunt', points, true);
          const best = Math.max(points, getWinterState().bestHunt);
          writeWinter('hunt', String(best));
          update({ bestHunt: best });
          note('winter_hunt_end', { points, best });
        },
      });
      engine = made;
      made.start({ fall: s.fall, pile: s.pile });
      made.setTool(toolInHand(s));
      made.setSnowman(onScreen());
      made.setRunner(onScreen() && s.passers);
      floorTimer = setInterval(checkFloor, FLOOR_CHECK_MS);
      // The snow's colours follow the theme (--snow-* in themes.css).
      themeWatch = new MutationObserver(() => engine?.setPalette());
      themeWatch.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-tone'],
      });
      return made;
    })
    .catch((err: unknown) => {
      if (loading === run) loading = null;
      console.error('Winter layer did not load', err);
      return null;
    });
  loading = run;
  return run;
}

const partName = (type: PartType, v: number) => host?.t(partNameKey(type, v)) ?? '';

function unload() {
  if (engine) engine.stop(); // ends a hunt too: its score is kept
  engine = null;
  loading = null;
  if (floorTimer) clearInterval(floorTimer);
  floorTimer = null;
  themeWatch?.disconnect();
  themeWatch = null;
  clearTimeout(saidTimer);
  const s = getWinterState();
  if (s.hunting || s.dialog || s.said) update({ hunting: false, dialog: null, said: '' });
}

/* ---- the snowman's entrance --------------------------------------------------- */
// Someone new gets him after a minute with the tab in view: he walks in and hands
// over the shovel. Someone who already has him sees him come late, 5 to 15 s
// after the page opens, with an excuse.

type Entrance = 'first' | 'late';
let entrance: Entrance | null = null;
let entranceLeft = 0;
let entranceSince = 0;
let entranceTimer: ReturnType<typeof setTimeout> | undefined;

/** The switch is on, but he may still be on his way. */
const onScreen = () => getWinterState().snowman && entrance === null;

function pauseEntrance() {
  clearTimeout(entranceTimer);
  if (entranceSince) entranceLeft = Math.max(0, entranceLeft - (Date.now() - entranceSince));
  entranceSince = 0;
}

function runEntrance() {
  pauseEntrance();
  if (!entrance || document.hidden) return;
  entranceSince = Date.now();
  entranceTimer = setTimeout(() => void arrive(), entranceLeft);
}

function cancelEntrance() {
  pauseEntrance();
  entrance = null;
}

function planEntrance() {
  cancelEntrance();
  const s = getWinterState();
  if (!host || !s.winter || !s.snowman) return;
  if (readWinter('snowman') === null && readWinter('intro') === null) {
    entrance = 'first';
    entranceLeft = INTRO_MS;
  } else {
    entrance = 'late';
    entranceLeft = 5000 + Math.random() * 10_000;
  }
  runEntrance();
}

async function arrive() {
  const how = entrance;
  cancelEntrance();
  const made = await load();
  if (!made || made !== engine || !getWinterState().snowman) return;
  if (how === 'first') {
    writeWinter('intro', '1');
    keepWinter('snowman', '1');
    if (readWinter('pile') !== '0') {
      // The shovel he brings is for the settled snow.
      keepWinter('pile', '1');
      update({ pile: true });
      made.setPile(true);
    }
    made.welcome();
  } else made.arriveLate();
  made.setRunner(getWinterState().passers);
}

/* ---- mounting --------------------------------------------------------------- */

/** WinterLayer's mount: from here on the layer may draw. Returns the unmount. */
export function mountWinter(t: TFn, locale: Locale): () => void {
  host = { t, locale };
  const s = getWinterState();
  document.addEventListener('visibilitychange', runEntrance);
  planEntrance();
  if (needed(s)) void load();
  const stopFollowing = onSharedChange((ids) => {
    if (ids.includes('winter')) refreshWinter();
  });
  return () => {
    stopFollowing();
    document.removeEventListener('visibilitychange', runEntrance);
    cancelEntrance();
    unload();
    host = null;
  };
}

/** The app's language changed: new lines, same snow. */
export function setWinterLanguage(t: TFn, locale: Locale): void {
  if (!host) return;
  const changed = host.locale !== locale;
  host.t = t;
  host.locale = locale;
  if (!changed || !engine) return;
  void loadWinterLines(locale).then((pack) => {
    if (host?.locale !== locale || !engine) return;
    applyLines(pack);
    engine.setLines(pack as unknown as SnowLines);
  });
}

/* ---- the choices ------------------------------------------------------------ */

/** The choices changed elsewhere (the server, another tab): show them as they are now. */
export function refreshWinter(): void {
  const was = getWinterState();
  // Winter was on here, so falling snow was asked for here.
  if (was.winter && prefersReduced()) writeWinter('motion', '1');
  const now = initial();
  const patch: Partial<WinterState> = {};
  for (const key of CHOICES) if (now[key] !== was[key]) Object.assign(patch, { [key]: now[key] });
  if (Object.keys(patch).length === 0) return;
  update(patch);
  if (patch.winter === false) {
    cancelEntrance();
    unload();
    return;
  }
  if (!now.winter) return;
  if (patch.winter || patch.snowman !== undefined) planEntrance();
  if (!engine) {
    if (needed(getWinterState())) void load();
    return;
  }
  if ('fall' in patch) engine.setFall(now.fall);
  if ('pile' in patch) engine.setPile(now.pile);
  if ('intensity' in patch) engine.setIntensity(now.intensity);
  if ('buildup' in patch) engine.setBuildup(now.buildup);
  if ('frost' in patch) engine.setFrost(now.frost);
  if ('pace' in patch) engine.setPace(now.pace);
  if ('talk' in patch) engine.setTalk(now.talk);
  if ('sound' in patch) engine.setSound(now.sound);
  if ('swearing' in patch) engine.setSwearing(maySwear(now));
  if ('gentle' in patch) {
    engine.setGentle(now.gentle);
    engine.setTool(toolInHand(getWinterState()));
  }
  if ('snowman' in patch && !now.snowman) engine.setSnowman(false);
  if ('snowman' in patch || 'passers' in patch) engine.setRunner(onScreen() && now.passers);
}

/** What "This device only" starts from: Winter as it is here, still or not. */
export function ownWinterValues(): RawValues {
  const values = Object.fromEntries(CHOICES.map((key) => [key, readWinter(key)]));
  if (!getWinterState().winter && readWinter('winter') !== null) values.winter = '0';
  return values;
}

export function setWinter(on: boolean): void {
  if (on === getWinterState().winter) return;
  if (on && still) writeWinter('motion', '1');
  writeWinter('winter', flag(on));
  if (!on) {
    // Everything stored stays, and comes back when it is turned on again.
    cancelEntrance();
    update({ winter: false });
    unload();
    return;
  }
  const patch: Partial<WinterState> = { winter: true };
  if (still) {
    still = false;
    patch.passers = readSwitch('passers', true);
  }
  const s = getWinterState();
  if (!s.fall && !s.pile && !s.snowman) {
    // Nothing to see under it: what was never chosen comes on.
    for (const k of ['fall', 'pile', 'snowman'] as const) {
      if (readWinter(k) !== null) continue;
      patch[k] = true;
      writeWinter(k, '1');
    }
  }
  update(patch);
  planEntrance();
  if (needed(getWinterState())) void load();
}

export function setSnow(kind: 'fall' | 'pile', on: boolean): void {
  choose(kind, flag(on));
  update({ [kind]: on });
  if (engine) {
    if (kind === 'fall') engine.setFall(on);
    else engine.setPile(on);
  } else if (needed(getWinterState())) void load();
}

export function setWinterStep(kind: WinterStepKind, step: string): void {
  if (!(WINTER_STEPS[kind] as readonly string[]).includes(step)) return;
  choose(kind, step);
  update({ [kind]: step });
  if (!engine) return;
  if (kind === 'intensity') engine.setIntensity(step);
  else if (kind === 'buildup') engine.setBuildup(step);
  else if (kind === 'frost') engine.setFrost(step);
  else engine.setPace(step);
}

export function setSnowman(on: boolean): void {
  cancelEntrance(); // their own choice: no walk-in
  writeWinter('snowman', flag(on));
  update({ snowman: on });
  if (engine) {
    engine.setSnowman(on);
    engine.setRunner(on && getWinterState().passers);
  } else if (needed(getWinterState())) void load();
}

export function setWinterSwitch(kind: WinterSwitch, on: boolean): void {
  choose(kind, flag(on));
  update({ [kind]: on });
  if (!engine) return;
  if (kind === 'talk') engine.setTalk(on);
  else if (kind === 'passers') engine.setRunner(onScreen() && on);
  else if (kind === 'swearing') engine.setSwearing(maySwear(getWinterState()));
  else engine.setSound(on);
}

/** Unarmed: touching the snow or the snowman does nothing. */
export function setGentle(on: boolean): void {
  choose('gentle', flag(on));
  update({ gentle: on });
  engine?.setGentle(on);
  engine?.setTool(toolInHand(getWinterState()));
}

/** Take a won tool in hand, or put it away (null). */
export function setWinterTool(tool: WinterTool | null): void {
  const next = tool && getWinterState()[tool] ? tool : null;
  choose('tool', next ?? 'off');
  update({ tool: next });
  if (getWinterState().gentle) setGentle(false);
  else engine?.setTool(next);
  if (!engine && needed(getWinterState())) void load();
}

export function setToolbarOpen(open: boolean): void {
  writeWinter('toolbar', flag(open));
  update({ toolbarOpen: open });
}

export function openWinterDialog(dialog: 'editor' | 'game' | null): void {
  update({ dialog });
}

/** The engine for a dialog that draws with it; null when Winter is off. */
export function winterEngine(): Promise<Snowfall | null> {
  return load();
}

export async function startNodeHunt(): Promise<void> {
  if (!getWinterState().ball) return;
  (await load())?.startHunt(HUNT_SECONDS);
}

export function stopNodeHunt(): void {
  engine?.stopHunt();
}

/** The lines as loaded, for the album. */
export function winterLines(): WinterLines | null {
  return lines;
}

/** Message search hands over every query; only the cheat code does anything. */
export function tryWinterCheat(query: string): void {
  if (query.trim().toLowerCase() !== CHEAT || !host) return;
  setWinter(true); // a deliberate act: Winter comes on
  void load().then((made) => {
    if (!made) return;
    void import('./engine').then(({ SNOW_PARTS }) => {
      const keys = (Object.keys(SNOW_PARTS) as PartType[]).flatMap((type) =>
        Array.from({ length: SNOW_PARTS[type] }, (_, v) => `${type}:${v}`)
      );
      writeWinter('parts', JSON.stringify(keys));
      made.addFound(keys);
      unlock('blower');
      unlock('ball');
      note('winter_cheat');
    });
  });
}

/** For tests: forget the state, as on a fresh page load. */
export function resetWinterForTests(): void {
  cancelEntrance();
  if (state) unload();
  state = null;
  host = null;
  lines = null;
}

export type { SnowmanPart };
