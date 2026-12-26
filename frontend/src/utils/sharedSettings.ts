// Interface settings that follow the user across browsers. Each one resolves as:
//
//   this browser's own value  ->  the shared value on the server  ->  the app's default
//
// The default is the caller's business (`null` here). A setting is "own" while
// it is on this browser's list ("This device only" in Settings); then the
// localStorage keys from before sharing existed hold its value. Otherwise the
// shared value counts, of which this browser keeps a copy for the first paint.
//
// Upgrade rule (see frontend/AGENTS.md, "Shared interface settings"): a browser
// that was used before sharing existed keeps all its look settings as its own
// until its user says otherwise. Nothing on screen changes unasked.
//
// No React, no API client: the wardrive page loads this too. Who can save to
// the server registers it with `setSharedSaver`.

import { radioKey } from '../gateway/context';
import type { AppSettingsUpdate, InterfaceSettings } from '../types';

export const SHARED_SETTING_IDS = [
  'theme',
  'crt',
  'map_tint',
  'winter',
  'sounds',
  'buddy',
  'event_marks',
] as const;
export type SharedSettingId = (typeof SHARED_SETTING_IDS)[number];
/** Sounds live in app settings of their own; the rest is `interface_settings`. */
type LookId = Exclude<SharedSettingId, 'sounds'>;
const LOOK_IDS: readonly LookId[] = ['theme', 'crt', 'map_tint', 'winter', 'buddy', 'event_marks'];
/** The ones that existed before sharing did: only these can be left from that time. */
const LOOK_IDS_BEFORE_SHARING: readonly LookId[] = ['theme', 'crt', 'map_tint', 'winter', 'buddy'];

/** Values as localStorage holds them; `null` is "not chosen". */
export type RawValues = Record<string, string | null>;

/** The localStorage key behind every field of a setting. */
export const OWN_KEYS: Record<SharedSettingId, Record<string, string>> = {
  theme: { theme: 'remoteterm-theme' },
  crt: {
    scanlines: 'remoteterm-crt-scanlines',
    glow: 'remoteterm-crt-glow',
    curvature: 'remoteterm-crt-curvature',
    flicker: 'remoteterm-crt-flicker',
  },
  map_tint: { map_tint: 'remoteterm-crt-map-tint' },
  // The choices of the winter layer. Scores, won tools and the built snowman
  // are not in here: they stay in the browser.
  winter: {
    winter: 'rtfm-winter',
    fall: 'rtfm-winter-fall',
    pile: 'rtfm-winter-pile',
    snowman: 'rtfm-winter-snowman',
    intensity: 'rtfm-winter-intensity',
    buildup: 'rtfm-winter-buildup',
    frost: 'rtfm-winter-frost',
    pace: 'rtfm-winter-pace',
    talk: 'rtfm-winter-talk',
    passers: 'rtfm-winter-passers',
    swearing: 'rtfm-winter-swearing',
    gentle: 'rtfm-winter-gentle',
    sound: 'rtfm-winter-sound',
  },
  sounds: { events: 'rtfm-own-sound-events', volume: 'rtfm-own-sound-volume' },
  buddy: { buddy: 'rtfm-buddy-agent' },
  event_marks: {
    enabled: 'rtfm-event-marks',
    all_graphs: 'rtfm-event-marks-all-graphs',
    graphs: 'rtfm-event-marks-graphs',
  },
};

/** Fields the server holds as text; the others are switches ('1'/'0' here). */
const TEXT_FIELDS = new Set(['theme', 'buddy', 'intensity', 'buildup', 'frost', 'pace']);

/** Fields that are an object, kept as JSON here. */
const JSON_FIELDS = new Set(['graphs']);
/** Settings whose fields sit in an object of their own on the server. */
const GROUPS = ['crt', 'winter', 'event_marks'] as const;

/** Which settings this browser keeps to itself. */
export const OWN_LIST_KEY = 'rtfm-own-settings';
/** This browser's copy of the shared look settings. */
export const SHARED_COPY_KEY = 'rtfm-shared-settings';
/** Filled in by the server as it serves the page (app/shared_look.py). */
const PAGE_META = 'meta[name="rtfm-shared-settings"]';

interface Choice {
  own: SharedSettingId[];
  /** Upgraded browser: ask once, at the first change, whether to follow from now on. */
  ask: boolean;
}

export type SharedSaver = (
  update: AppSettingsUpdate
) => Promise<{ interface_settings?: InterfaceSettings }>;

type ChangeListener = (ids: readonly SharedSettingId[]) => void;

// Only used when localStorage refuses: what was set then lasts this visit.
const memory = new Map<string, string>();
let pageRead = false;
let saver: SharedSaver | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** Saves on their way per setting: until they are done the server's copy is older than ours. */
const saving = new Map<SharedSettingId, number>();
const listeners = new Set<ChangeListener>();
const questionListeners = new Set<() => void>();
const errorListeners = new Set<(error: unknown) => void>();
/** Changed since the question became due: the answer "follow" shares these. */
let changedBeforeAnswer = new Set<SharedSettingId>();

function getItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function setItem(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
}

/**
 * Multi-radio mode: every radio has its own server settings, so the list and
 * the copy are per radio. The plain key keeps the last one too; the radios page
 * has no server settings and shows that.
 */
function setPerRadio(key: string, value: string): void {
  setItem(radioKey(key), value);
  if (radioKey(key) !== key) setItem(key, value);
}

const isId = (value: unknown): value is SharedSettingId =>
  (SHARED_SETTING_IDS as readonly unknown[]).includes(value);

function readChoice(): Choice {
  const raw = getItem(radioKey(OWN_LIST_KEY));
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw) as { own?: unknown; ask?: unknown } | null;
      return {
        own: Array.isArray(parsed?.own) ? parsed.own.filter(isId) : [],
        ask: parsed?.ask === true,
      };
    } catch {
      return { own: [], ask: false };
    }
  }
  // No list yet. Used before sharing existed: everything stays as it is here.
  // (That version stored the theme on every start, so its browsers always match.)
  // Otherwise a fresh browser, which follows; nothing needs to be written for that.
  const used = LOOK_IDS_BEFORE_SHARING.some((id) =>
    Object.values(OWN_KEYS[id]).some((k) => getItem(k) !== null)
  );
  if (!used) return { own: [], ask: false };
  const choice: Choice = { own: [...LOOK_IDS_BEFORE_SHARING], ask: true };
  writeChoice(choice);
  return choice;
}

function writeChoice(choice: Choice): void {
  setPerRadio(OWN_LIST_KEY, JSON.stringify(choice));
}

function parseLook(raw: string | null): InterfaceSettings {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as InterfaceSettings)
      : {};
  } catch {
    return {};
  }
}

function readShared(): InterfaceSettings {
  if (!pageRead) {
    pageRead = true;
    const fromPage =
      typeof document === 'undefined'
        ? null
        : document.querySelector(PAGE_META)?.getAttribute('content');
    if (fromPage) {
      const copy = parseLook(getItem(radioKey(SHARED_COPY_KEY)));
      const look: InterfaceSettings & { made_theme?: unknown } = parseLook(fromPage);
      // Comes along for lib/themes/madeThemes.ts; it is not a setting.
      delete look.made_theme;
      writeShared({ ...copy, ...look });
    }
  }
  return parseLook(getItem(radioKey(SHARED_COPY_KEY)));
}

function writeShared(look: InterfaceSettings): void {
  const raw = JSON.stringify(look);
  if (raw !== getItem(radioKey(SHARED_COPY_KEY))) setPerRadio(SHARED_COPY_KEY, raw);
}

/** One field of the shared look, the way localStorage would hold it. */
function rawShared(look: InterfaceSettings, id: LookId, field: string): string | null {
  const group = look[id];
  const value: unknown =
    group && typeof group === 'object' ? (group as Record<string, unknown>)[field] : group;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (JSON_FIELDS.has(field)) return value ? JSON.stringify(value) : null;
  return typeof value === 'string' ? value : null;
}

/** `values` of one setting as the server takes them. */
function toLook(id: LookId, values: RawValues): InterfaceSettings {
  const wire = Object.fromEntries(
    Object.entries(values).map(([field, value]) => {
      if (value === null || TEXT_FIELDS.has(field)) return [field, value];
      return [field, JSON_FIELDS.has(field) ? parseLook(value) : value === '1'];
    })
  );
  const grouped = (GROUPS as readonly string[]).includes(id);
  return (grouped ? { [id]: wire } : wire) as InterfaceSettings;
}

function mergeLook(into: InterfaceSettings, patch: InterfaceSettings): InterfaceSettings {
  const next = { ...into, ...patch };
  for (const id of GROUPS) {
    if (patch[id]) Object.assign(next, { [id]: { ...into[id], ...patch[id] } });
  }
  return next;
}

function ownValues(id: SharedSettingId): RawValues {
  return Object.fromEntries(
    Object.entries(OWN_KEYS[id]).map(([field, key]) => [field, getItem(key)])
  );
}

function writeOwn(id: SharedSettingId, values: RawValues): void {
  for (const [field, value] of Object.entries(values)) {
    const key = OWN_KEYS[id][field];
    if (key) setItem(key, value);
  }
}

function soundUpdate(values: RawValues): AppSettingsUpdate {
  const update: AppSettingsUpdate = {};
  if (values.events) update.sound_events = JSON.parse(values.events);
  if (values.volume) update.mention_sound_volume = Number(values.volume);
  return update;
}

function announce(ids: readonly SharedSettingId[]): void {
  if (ids.length === 0) return;
  for (const listener of [...listeners]) listener(ids);
}

/** Send to the server, one after the other. A failed save undoes what it was for. */
function save(update: AppSettingsUpdate, ids: SharedSettingId[], undo: () => void): void {
  const send = saver;
  if (!send) return;
  for (const id of ids) saving.set(id, (saving.get(id) ?? 0) + 1);
  const done = () => {
    for (const id of ids) saving.set(id, (saving.get(id) ?? 1) - 1);
  };
  queue = queue.then(() =>
    send(update).then(
      (answer) => {
        done();
        if (answer?.interface_settings) receiveSharedSettings(answer.interface_settings);
      },
      (error: unknown) => {
        done();
        undo();
        announce(ids);
        for (const listener of [...errorListeners]) listener(error);
      }
    )
  );
}

/* ---- reading and writing one setting ---------------------------------------- */

/** Whether this browser keeps its own value ("This device only"). */
export function isOwnSetting(id: SharedSettingId): boolean {
  return readChoice().own.includes(id);
}

/** The value in force here, or null when nobody chose one. For sounds: only the own value. */
export function readSetting(id: SharedSettingId, field: string): string | null {
  if (isOwnSetting(id)) return getItem(OWN_KEYS[id][field]);
  return id === 'sounds' ? null : rawShared(readShared(), id, field);
}

/**
 * The user changed fields of a setting: stored where this browser gets it from.
 * Repainting this window is the caller's job, as it was before.
 */
export function writeSetting(id: LookId, values: RawValues): void {
  if (isOwnSetting(id)) {
    writeOwn(id, values);
  } else {
    const before = readShared();
    const patch = toLook(id, values);
    writeShared(mergeLook(before, patch));
    save({ interface_settings: patch }, [id], () =>
      writeShared({ ...readShared(), [id]: before[id] })
    );
  }
  // The question is about the look that was here before sharing.
  if (LOOK_IDS_BEFORE_SHARING.includes(id)) noteUserChange(id);
}

/** The own sound settings of this browser changed. */
export function writeOwnSounds(values: RawValues): void {
  writeOwn('sounds', values);
  announce(['sounds']);
}

/** Something the app does by itself, not the user: kept in an own setting, never shared. */
export function writeUnasked(id: LookId, values: RawValues): void {
  if (isOwnSetting(id)) writeOwn(id, values);
}

/* ---- who decides: this browser or the server ---------------------------------- */

/** The "This device only" box. Using it also answers the question of the upgrade. */
export function setThisDeviceOnly(id: SharedSettingId, own: boolean, values?: RawValues): void {
  answered();
  if (own) keepOwnSetting(id, values);
  else followSharedSettings([id]);
}

/** Start from what is in force now (or `values`), and stop following. */
function keepOwnSetting(id: SharedSettingId, values?: RawValues): void {
  const choice = readChoice();
  if (choice.own.includes(id)) return;
  const look = readShared();
  writeOwn(
    id,
    values ??
      Object.fromEntries(
        Object.keys(OWN_KEYS[id]).map((field) => [
          field,
          id === 'sounds' ? null : rawShared(look, id, field),
        ])
      )
  );
  writeChoice({ ...choice, own: [...choice.own, id] });
  announce([id]);
}

const nothingShared = (look: InterfaceSettings, id: SharedSettingId): boolean =>
  id !== 'sounds' && Object.keys(OWN_KEYS[id]).every((f) => rawShared(look, id, f) === null);

/**
 * Follow the shared value again for `ids`. This browser's value goes to the
 * server for the ones in `share`, and for the ones nobody shared yet: following
 * nothing would throw the look away. The old own values stay in localStorage,
 * unread.
 */
function followSharedSettings(
  ids: readonly SharedSettingId[],
  share: readonly SharedSettingId[] = []
): void {
  const choice = readChoice();
  const back = ids.filter((id) => choice.own.includes(id));
  if (back.length === 0) return;
  const before = readShared();
  const sent: SharedSettingId[] = [];
  let look: InterfaceSettings = {};
  let update: AppSettingsUpdate = {};
  for (const id of back) {
    if (!share.includes(id) && !nothingShared(before, id)) continue;
    const values = ownValues(id);
    if (Object.values(values).every((value) => value === null)) {
      // Nothing chosen here either. Clearing a value others follow is only for `share`.
      if (nothingShared(before, id)) continue;
    }
    sent.push(id);
    if (id === 'sounds') update = { ...update, ...soundUpdate(values) };
    else look = mergeLook(look, toLook(id, values));
  }
  if (Object.keys(look).length > 0) {
    update.interface_settings = look;
    writeShared(mergeLook(before, look));
  }
  writeChoice({ ...choice, own: choice.own.filter((id) => !back.includes(id)) });
  if (sent.length > 0) {
    save(update, sent, () => {
      writeShared(before);
      const now = readChoice();
      writeChoice({ ...now, own: [...new Set([...now.own, ...back])] });
    });
  }
  announce(back);
}

/** "Use these settings on all my devices": this browser's values become the shared ones. */
export function shareSettingsFromHere(): void {
  answered();
  followSharedSettings(SHARED_SETTING_IDS, SHARED_SETTING_IDS);
}

/** "Follow the shared settings here": this browser's own values no longer count. */
export function followAllSharedSettings(): void {
  answered();
  followSharedSettings(SHARED_SETTING_IDS);
}

/** The settings this browser keeps to itself, in display order. */
export function ownSettings(): SharedSettingId[] {
  const { own } = readChoice();
  return SHARED_SETTING_IDS.filter((id) => own.includes(id));
}

/* ---- the one question after the upgrade --------------------------------------- */

/** The user changed `id` here. The first time after the upgrade that raises the question. */
export function noteUserChange(id: SharedSettingId): void {
  if (!readChoice().ask) return;
  changedBeforeAnswer.add(id);
  for (const listener of [...questionListeners]) listener();
}

function answered(): void {
  changedBeforeAnswer = new Set();
  const choice = readChoice();
  if (choice.ask) writeChoice({ ...choice, ask: false });
}

/** Still to be asked: nobody answered it in another tab meanwhile. */
export function isQuestionOpen(): boolean {
  return readChoice().ask;
}

/** The answer. Yes: follow, with what was just changed here as the shared value. */
export function answerFollowQuestion(follow: boolean): void {
  const changed = [...changedBeforeAnswer];
  answered();
  if (follow) followSharedSettings(SHARED_SETTING_IDS, changed);
}

/* ---- the server and the other tabs -------------------------------------------- */

/** The shared look as the server has it: from the settings, an answer or the live event. */
export function receiveSharedSettings(look: InterfaceSettings): void {
  const before = readShared();
  const next = { ...before, ...look };
  // Our own change is still on its way: the server's copy is the older one.
  for (const id of LOOK_IDS) {
    if ((saving.get(id) ?? 0) > 0) Object.assign(next, { [id]: before[id] });
  }
  writeShared(next);
  announceDifferences(before, next);
}

function announceDifferences(before: InterfaceSettings, after: InterfaceSettings): void {
  const { own } = readChoice();
  announce(
    LOOK_IDS.filter(
      (id) =>
        !own.includes(id) &&
        Object.keys(OWN_KEYS[id]).some(
          (field) => rawShared(before, id, field) !== rawShared(after, id, field)
        )
    )
  );
}

export function setSharedSaver(next: SharedSaver | null): void {
  saver = next;
}

/** Called with the settings that changed other than by `writeSetting` in this window. */
export function onSharedChange(listener: ChangeListener): () => void {
  if (listeners.size === 0 && typeof window !== 'undefined') {
    // What the page carries is new now; read later, it would undo what came since.
    readShared();
    window.addEventListener('storage', onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

export function onFollowQuestion(listener: () => void): () => void {
  questionListeners.add(listener);
  return () => questionListeners.delete(listener);
}

export function onSharedSaveError(listener: (error: unknown) => void): () => void {
  errorListeners.add(listener);
  return () => errorListeners.delete(listener);
}

/** Another tab or popup of this browser changed something. */
function onStorage(event: StorageEvent): void {
  if (event.key === radioKey(OWN_LIST_KEY)) {
    announce(SHARED_SETTING_IDS);
  } else if (event.key === radioKey(SHARED_COPY_KEY)) {
    announceDifferences(parseLook(event.oldValue), parseLook(event.newValue));
  } else {
    announce(
      SHARED_SETTING_IDS.filter(
        (id) => Object.values(OWN_KEYS[id]).some((key) => key === event.key) && isOwnSetting(id)
      )
    );
  }
}

/** For tests: forget everything outside localStorage, as on a fresh page load. */
export function resetSharedSettingsForTests(): void {
  memory.clear();
  pageRead = false;
  saver = null;
  queue = Promise.resolve();
  saving.clear();
  listeners.clear();
  questionListeners.clear();
  errorListeners.clear();
  changedBeforeAnswer = new Set();
}
