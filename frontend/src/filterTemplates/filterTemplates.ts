/**
 * Ready-made packet filter settings for the host repeater.
 *
 * The files use the template format of the Dutch MeshCore toolbox
 * (`dmc-filter-template`, version 1; `FILTER_TEMPLATES.md` and
 * `src/lib/config/filterTemplates.ts` there), so one file works in both. The seven
 * `spam-*.json` files are copies of the toolbox's own.
 *
 * Nothing here talks to the server: a template becomes a change of the settings draft,
 * and the operator saves it.
 */
import type {
  HostRepeaterFlowClass,
  HostRepeaterFlowLimits,
  HostRepeaterSettings,
  HostRepeaterTypeLimits,
} from '../types';

import cityHub from './spam-city-hub.json';
import dmFloods from './spam-dm-floods.json';
import entryArea from './spam-entry-area.json';
import highSite from './spam-high-site.json';
import oneByteFloods from './spam-1-byte-floods.json';
import personaNames from './spam-persona-names.json';
import ruralRelay from './spam-rural-relay.json';

/** English, optionally with Dutch and German; a plain string is English. */
export type TemplateText = string | { en: string; nl?: string; de?: string };

interface TemplateRule {
  pattern: string;
  secs?: number;
  prob?: number;
}

/** The toolbox `FilterSettings` fields the host repeater's filter has too. */
interface TemplateSettings {
  enabled: boolean;
  dryrun?: boolean;
  malformed?: boolean;
  minHashBytes?: number;
  advertHours?: number;
  ageMins?: number;
  snrMin?: number | null;
  perType?: ({
    hops?: number;
    rateLimit?: number;
    rateSecs?: number;
    soft?: number;
    /** The radio did not send this rate limit, so the current one stays. */
    rateUnread?: boolean;
  } | null)[];
  channels?: string[];
  /** Names in `channels` matched on their hash byte alone. */
  hashOnly?: string[];
  paths?: string[];
  senders?: TemplateRule[];
  texts?: TemplateRule[];
  watch?: string[];
  allows?: { sender: string; channel?: string }[];
  loopCheck?: boolean;
  pathFirst?: number;
  forgedHops?: string[];
  forgedRun?: number;
  /** Direct messages too, not only channel traffic. */
  forgedDm?: boolean;
  airGate?: boolean;
  /** Percent of an hour; 0 = the legal limit. */
  airLimit?: number;
  /** Per payload type like `perType`; null = off. */
  unscopedHops?: (number | null)[];
  advertTime?: boolean;
  advertSkewMins?: number;
  whitelistEnabled?: boolean;
  /** `Public`, `#name`s and hash bytes (`5A` or `0x5a`). */
  whitelist?: string[];
  /** Names in `whitelist` matched on their hash byte alone. */
  whitelistHashOnly?: string[];
  whitelistLimit?: number;
  /** null = not read from the node: the default. */
  whitelistLimitHour?: number | null;
  /** `secs` 0 or left out = block. */
  keyRules?: { prefix: string; secs?: number }[];
  flow?: {
    enabled?: boolean;
    direct?: boolean;
    acl?: number;
    sweepTargets?: number;
    sweepMins?: number;
    deadRequests?: number;
    deadMins?: number;
    classes?: Partial<Record<HostRepeaterFlowClass, Partial<HostRepeaterFlowLimits>>>;
  };
  /** Lists the radio could not send whole: an import leaves them as they are. */
  clipped?: string[];
}

export interface FilterTemplate {
  id: string;
  name: TemplateText;
  description: TemplateText;
  author: string;
  settings: TemplateSettings;
  /** Settings the file switches on that the host repeater does not have. */
  unsupported: string[];
}

/** Payload types in the order of `perType`, with the filter's own default limits
 * (`default_filter_types` in app/services/host_repeater_settings.py). */
const TYPE_DEFAULTS: [string, HostRepeaterTypeLimits][] = [
  ['REQ', 8, 5],
  ['RESPONSE', 8, 5],
  ['TXT_MSG', 8, 20],
  ['ACK', 8, 5],
  ['ADVERT', 8, 10],
  ['GRP_TXT', 32, 20],
  ['GRP_DATA', 8, 5],
  ['ANON_REQ', 8, 5],
  ['PATH', 8, 5],
  ['TRACE', 8, 5],
  ['MULTIPART', 8, 5],
  ['CONTROL', 8, 5],
].map(([name, hops, rate]) => [
  name as string,
  { hops_max: hops as number, rate_limit: rate as number, rate_secs: 60, soft: 0 },
]);

/** Conversation budgets of a new installation (`default_flow_classes` on the server). */
export const FLOW_DEFAULTS: Record<HostRepeaterFlowClass, HostRepeaterFlowLimits> = {
  req: { burst: 3, secs: 60 },
  conv: { burst: 6, secs: 20 },
  group: { burst: 10, secs: 12 },
  anon: { burst: 4, secs: 150 },
};

const FIELDS = [
  'type',
  'version',
  'id',
  'name',
  'description',
  'author',
  'minFirmware',
  'tags',
  'settings',
];
const ID = /^(?=.{1,48}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TAG = /^(?=.{1,24}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIRMWARE = /^v\d+\.\d+(?:\.\d+){0,2}(?:-[a-z0-9.]+)?$/;
const PATH = /^(?:[0-9A-Fa-f]{2}){1,4}$/;
const HOP = /^(?:[0-9A-Fa-f]{2}){2,3}$/;
const KEY_PREFIX = /^(?:[0-9A-Fa-f]{2}){4,8}$/;
const HASHTAG = /^#\S+$/;
const HASH_BYTE = /^(?:0x)?([0-9A-Fa-f]{2})$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (min: number, max: number) => (v: unknown) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isBool = (v: unknown) => typeof v === 'boolean';
const isText = (max: number) => (v: unknown) =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const byteLength = (s: string) => new TextEncoder().encode(s).length;
/** One word of at most `max` bytes. */
const isWord = (max: number) => (v: unknown) =>
  typeof v === 'string' && /^\S+$/.test(v) && byteLength(v) <= max;
const isList = (max: number, item: (v: unknown) => boolean) => (v: unknown) =>
  Array.isArray(v) && v.length <= max && v.every(item);
const optional = (check: (v: unknown) => boolean) => (v: unknown) => v === undefined || check(v);

const isTemplateText = (v: unknown) =>
  isText(400)(v) ||
  (isObj(v) &&
    isText(400)(v.en) &&
    Object.keys(v).every((k) => ['en', 'nl', 'de'].includes(k) && isText(400)(v[k])));

const isRule = (max: number) => (v: unknown) =>
  isObj(v) &&
  isWord(max)(v.pattern) &&
  optional(isInt(0, 65535))(v.secs) &&
  optional(isInt(1, 100))(v.prob);

const isTypeLimits = (v: unknown) =>
  v === null ||
  (isObj(v) &&
    optional(isInt(0, 64))(v.hops) &&
    optional(isInt(0, 65535))(v.rateLimit) &&
    optional(isInt(0, 0xffffffff))(v.rateSecs) &&
    optional(isInt(0, 65535))(v.soft) &&
    optional(isBool)(v.rateUnread));

const isBucket = (v: unknown) =>
  isObj(v) &&
  optional(isInt(0, 255))(v.burst) &&
  optional(isInt(1, 3600))(v.secs) &&
  Object.keys(v).every((k) => k === 'burst' || k === 'secs');

const isFlow = (v: unknown) =>
  isObj(v) &&
  optional(isBool)(v.enabled) &&
  optional(isBool)(v.direct) &&
  optional(isInt(1, 16))(v.acl) &&
  optional(isInt(0, 8))(v.sweepTargets) &&
  optional(isInt(1, 1440))(v.sweepMins) &&
  optional(isInt(0, 50))(v.deadRequests) &&
  optional(isInt(1, 1440))(v.deadMins) &&
  optional(
    (c) => isObj(c) && Object.entries(c).every(([k, b]) => k in FLOW_DEFAULTS && isBucket(b))
  )(v.classes);

const isHashByte = (v: unknown) => typeof v === 'string' && HASH_BYTE.test(v);
const isChannel = (v: unknown) => isWord(31)(v) && (v === 'Public' || HASHTAG.test(v as string));

/** Settings the host filter has, with the limits of host_repeater_settings.py. */
const SUPPORTED: Record<string, (v: unknown) => boolean> = {
  enabled: isBool,
  dryrun: isBool,
  malformed: isBool,
  minHashBytes: isInt(1, 3),
  advertHours: isInt(0, 720),
  ageMins: isInt(0, 10080),
  snrMin: (v) => v === null || (typeof v === 'number' && v >= -30 && v <= 20),
  perType: isList(12, isTypeLimits),
  channels: isList(16, isChannel),
  hashOnly: isList(16, isText(31)),
  paths: isList(16, (v) => typeof v === 'string' && PATH.test(v)),
  senders: isList(8, isRule(15)),
  texts: isList(8, isRule(23)),
  // A private channel would need its key: see UNSUPPORTED.watchKeys.
  watch: isList(4, isWord(31)),
  allows: isList(
    8,
    (v) => isObj(v) && isWord(15)(v.sender) && optional((c) => c === '' || isWord(31)(c))(v.channel)
  ),
  loopCheck: isBool,
  pathFirst: isInt(0, 3),
  forgedHops: isList(128, (v) => typeof v === 'string' && HOP.test(v)),
  forgedRun: isInt(2, 8),
  forgedDm: isBool,
  airGate: isBool,
  airLimit: isInt(0, 100),
  keyRules: isList(
    16,
    (v) =>
      isObj(v) &&
      typeof v.prefix === 'string' &&
      KEY_PREFIX.test(v.prefix) &&
      optional(isInt(0, 65535))(v.secs)
  ),
  flow: isFlow,
  unscopedHops: isList(12, (v) => v === null || isInt(0, 64)(v)),
  advertTime: isBool,
  advertSkewMins: isInt(1, 10080),
  whitelistEnabled: isBool,
  whitelist: isList(16, (v) => isChannel(v) || isHashByte(v)),
  whitelistHashOnly: isList(16, isText(31)),
  whitelistLimit: isInt(0, 9999),
  whitelistLimitHour: (v) => v === null || isInt(0, 23)(v),
  // Every list kind of the toolbox; those without a counterpart here change nothing.
  clipped: isList(9, (v) =>
    [
      'channels',
      'whitelist',
      'paths',
      'watch',
      'senders',
      'texts',
      'allows',
      'keys',
      'forged',
    ].includes(v as string)
  ),
};

/** Toolbox settings without a counterpart here, and when a file really uses them. */
const isOn = (v: unknown) => v === true;
const UNSUPPORTED: Record<string, (v: unknown) => boolean> = {
  watchKeys: (v) => isObj(v) && Object.keys(v).length > 0,
  multipart: isOn,
};

/**
 * Check a parsed template file. `problems` names every field that is missing, unknown
 * or out of range; the template is null when there is any.
 */
export function checkFilterTemplate(data: unknown): {
  template: FilterTemplate | null;
  problems: string[];
} {
  if (!isObj(data)) return { template: null, problems: ['JSON'] };
  const checks: Record<string, (v: unknown) => boolean> = {
    type: (v) => v === 'dmc-filter-template',
    version: (v) => v === 1,
    id: (v) => typeof v === 'string' && ID.test(v),
    name: isTemplateText,
    description: isTemplateText,
    author: isText(80),
    minFirmware: (v) => typeof v === 'string' && FIRMWARE.test(v),
    tags: isList(8, (v) => typeof v === 'string' && TAG.test(v)),
    settings: isObj,
  };
  const problems = FIELDS.filter((f) => !checks[f](data[f]));
  problems.push(...Object.keys(data).filter((k) => k !== '$schema' && !FIELDS.includes(k)));

  const unsupported: string[] = [];
  if (isObj(data.settings)) {
    const s = data.settings;
    if (!('enabled' in s)) problems.push('settings.enabled');
    for (const [key, value] of Object.entries(s)) {
      if (Object.keys(SUPPORTED).includes(key)) {
        if (!SUPPORTED[key](value)) problems.push(`settings.${key}`);
      } else if (!Object.keys(UNSUPPORTED).includes(key)) {
        problems.push(`settings.${key}`);
      } else if (UNSUPPORTED[key](value)) {
        unsupported.push(key);
      }
    }
    // A private channel in the watch list cannot be read without its key.
    const isPrivate = (name: unknown) => typeof name === 'string' && !HASHTAG.test(name);
    if (Array.isArray(s.watch) && s.watch.some(isPrivate) && !unsupported.includes('watchKeys')) {
      unsupported.push('watchKeys');
    }
  }
  if (problems.length > 0) return { template: null, problems };
  return {
    template: {
      id: data.id as string,
      name: data.name as TemplateText,
      description: data.description as TemplateText,
      author: data.author as string,
      settings: data.settings as unknown as TemplateSettings,
      unsupported,
    },
    problems,
  };
}

export function parseFilterTemplate(text: string): ReturnType<typeof checkFilterTemplate> {
  try {
    return checkFilterTemplate(JSON.parse(text));
  } catch {
    return { template: null, problems: ['JSON'] };
  }
}

export function templateText(text: TemplateText, locale: string): string {
  if (typeof text === 'string') return text;
  return text[locale as 'en' | 'nl' | 'de'] ?? text.en;
}

/** The templates that ship with the app, in the toolbox's order. */
export const SPAM_TEMPLATE_FILES: unknown[] = [
  personaNames,
  dmFloods,
  oneByteFloods,
  entryArea,
  cityHub,
  highSite,
  ruralRelay,
];

export const SPAM_TEMPLATES: FilterTemplate[] = SPAM_TEMPLATE_FILES.flatMap(
  (file) => checkFilterTemplate(file).template ?? []
);

/**
 * Ordinary floods each template also stopped, in percent (lowest, highest): the app's
 * own forwarding engine over the stored receptions of four Dutch observers, 12 to 19
 * December 2026. The three templates for one kind of spam at all four, the others at
 * the place they are for. Measured before the host repeater had the loop check, so
 * without it.
 */
export const ORDINARY_STOPPED: Record<string, [number, number]> = {
  'spam-persona-names': [0.7, 1.1],
  'spam-dm-floods': [0.9, 1.3],
  'spam-1-byte-floods': [12, 15],
  'spam-entry-area': [1.4, 1.4],
  'spam-city-hub': [1.2, 1.2],
  'spam-high-site': [1.3, 1.3],
  'spam-rural-relay': [0.4, 0.4],
};

/** Everything a template replaces. Not here, so kept: the bypass for your contacts and
 * the keys of watched channels, which the server never shows again. */
export const TEMPLATE_KEYS = [
  'filter_enabled',
  'filter_dryrun',
  'filter_min_hash_bytes',
  'filter_malformed',
  'filter_types',
  'filter_channels',
  'filter_advert_hours',
  'filter_age_minutes',
  'filter_snr_min',
  'filter_paths',
  'filter_sender_rules',
  'filter_text_rules',
  'filter_watch',
  'filter_allow',
  'filter_loop_check',
  'filter_path_first',
  'filter_forged_hops',
  'filter_forged_run',
  'filter_forged_dm',
  'filter_air_gate',
  'filter_air_limit',
  'filter_keys',
  'filter_flow',
  'filter_flow_direct',
  'filter_flow_acl',
  'filter_flow_classes',
  'filter_sweep_targets',
  'filter_sweep_minutes',
  'filter_dead_requests',
  'filter_dead_minutes',
  'filter_unscoped_hops',
  'filter_advert_time',
  'filter_advert_skew_minutes',
  'filter_whitelist_enabled',
  'filter_whitelist',
  'filter_whitelist_limit',
  'filter_whitelist_limit_hour',
] as const satisfies (keyof HostRepeaterSettings)[];

export type FilterBlock = Pick<HostRepeaterSettings, (typeof TEMPLATE_KEYS)[number]>;

/** The checks an undo record from an older version does not mention: they were off. */
const LATER_CHECKS_OFF = {
  filter_loop_check: false,
  filter_path_first: 0,
  filter_forged_hops: [],
  filter_forged_run: 3,
  filter_forged_dm: false,
  filter_air_gate: false,
  filter_air_limit: 0,
  filter_keys: [],
  filter_flow: false,
  filter_flow_direct: false,
  filter_flow_acl: 4,
  filter_flow_classes: FLOW_DEFAULTS,
  filter_sweep_targets: 0,
  filter_sweep_minutes: 60,
  filter_dead_requests: 0,
  filter_dead_minutes: 10,
  filter_unscoped_hops: {},
  filter_advert_time: false,
  filter_advert_skew_minutes: 60,
  filter_whitelist_enabled: false,
  filter_whitelist: [],
  filter_whitelist_limit: 0,
  filter_whitelist_limit_hour: 0,
} satisfies Partial<FilterBlock>;

export function filterBlock(settings: HostRepeaterSettings): FilterBlock {
  return Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, settings[k]])) as unknown as FilterBlock;
}

export function sameFilter(a: FilterBlock, b: FilterBlock): boolean {
  return TEMPLATE_KEYS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/**
 * The filter with a template in place. Like in the toolbox a template sets the whole
 * filter, and what it leaves out goes back to the default. Only the operator's watched
 * channels and allow exceptions stay; the template's are added to them.
 */
export function applyTemplate(
  template: FilterTemplate,
  current: FilterBlock,
  dryRun: boolean
): FilterBlock {
  const s = template.settings;
  const rules = (list: TemplateRule[] = []) =>
    list.map((r) => ({ pattern: r.pattern, secs: r.secs ?? 0, prob: r.prob ?? 100 }));
  const watch = (s.watch ?? []).filter(
    (name) => HASHTAG.test(name) && !current.filter_watch.includes(name)
  );
  const allow = (s.allows ?? [])
    .map((a) => ({ pattern: a.sender, channel: a.channel === 'any' ? '' : (a.channel ?? '') }))
    .filter(
      (a) => !current.filter_allow.some((x) => x.pattern === a.pattern && x.channel === a.channel)
    );
  const named = (name: string, hashOnly: string[] = []) => ({
    hash: '',
    label: '',
    name,
    hash_only: hashOnly.includes(name),
  });
  const next: FilterBlock = {
    filter_enabled: s.enabled,
    filter_dryrun: dryRun,
    filter_min_hash_bytes: s.minHashBytes ?? 1,
    filter_malformed: s.malformed ?? false,
    filter_types: Object.fromEntries(
      TYPE_DEFAULTS.map(([name, limits], i) => {
        const own = s.perType?.[i];
        const kept = own?.rateUnread ? current.filter_types[name] : undefined;
        return [
          name,
          {
            hops_max: own?.hops ?? limits.hops_max,
            rate_limit: kept?.rate_limit ?? own?.rateLimit ?? limits.rate_limit,
            rate_secs: kept?.rate_secs ?? own?.rateSecs ?? limits.rate_secs,
            soft: kept?.soft ?? own?.soft ?? limits.soft,
          },
        ];
      })
    ),
    filter_channels: (s.channels ?? []).map((name) => named(name, s.hashOnly)),
    filter_advert_hours: s.advertHours ?? 0,
    filter_age_minutes: s.ageMins ?? 0,
    filter_snr_min: s.snrMin ?? null,
    filter_paths: (s.paths ?? []).map((p) => p.toUpperCase()),
    filter_sender_rules: rules(s.senders),
    filter_text_rules: rules(s.texts),
    filter_watch: [...current.filter_watch, ...watch],
    filter_allow: [...current.filter_allow, ...allow],
    filter_loop_check: s.loopCheck ?? false,
    filter_path_first: s.pathFirst ?? 0,
    filter_forged_hops: [...new Set((s.forgedHops ?? []).map((hop) => hop.toUpperCase()))],
    filter_forged_run: s.forgedRun ?? 3,
    filter_forged_dm: s.forgedDm ?? false,
    filter_air_gate: s.airGate ?? false,
    filter_air_limit: s.airLimit ?? 0,
    filter_keys: [
      ...new Map((s.keyRules ?? []).map((r) => [r.prefix.toUpperCase(), r.secs ?? 0])),
    ].map(([prefix, secs]) => ({ prefix, secs })),
    filter_flow: s.flow?.enabled ?? false,
    filter_flow_direct: s.flow?.direct ?? false,
    filter_flow_acl: s.flow?.acl ?? 4,
    filter_flow_classes: {
      req: { ...FLOW_DEFAULTS.req, ...s.flow?.classes?.req },
      conv: { ...FLOW_DEFAULTS.conv, ...s.flow?.classes?.conv },
      group: { ...FLOW_DEFAULTS.group, ...s.flow?.classes?.group },
      anon: { ...FLOW_DEFAULTS.anon, ...s.flow?.classes?.anon },
    },
    filter_sweep_targets: s.flow?.sweepTargets ?? 0,
    filter_sweep_minutes: s.flow?.sweepMins ?? 60,
    filter_dead_requests: s.flow?.deadRequests ?? 0,
    filter_dead_minutes: s.flow?.deadMins ?? 10,
    filter_unscoped_hops: Object.fromEntries(
      TYPE_DEFAULTS.flatMap(([name], i) => {
        const hops = s.unscopedHops?.[i];
        return hops == null ? [] : [[name, hops]];
      })
    ),
    filter_advert_time: s.advertTime ?? false,
    filter_advert_skew_minutes: s.advertSkewMins ?? 60,
    filter_whitelist_enabled: s.whitelistEnabled ?? false,
    filter_whitelist: (s.whitelist ?? []).map((entry) => {
      const hash = HASH_BYTE.exec(entry)?.[1].toLowerCase() ?? '';
      return hash
        ? { hash, label: '', name: '', hash_only: false }
        : named(entry, s.whitelistHashOnly);
    }),
    filter_whitelist_limit: s.whitelistLimit ?? 0,
    filter_whitelist_limit_hour: s.whitelistLimitHour ?? 0,
  };
  // Watched channels and exceptions are only ever added to, so they need no entry here.
  const lists = {
    channels: 'filter_channels',
    whitelist: 'filter_whitelist',
    paths: 'filter_paths',
    senders: 'filter_sender_rules',
    texts: 'filter_text_rules',
    forged: 'filter_forged_hops',
    keys: 'filter_keys',
  } as const;
  for (const [kind, key] of Object.entries(lists)) {
    if (s.clipped?.includes(kind)) Object.assign(next, { [key]: current[key] });
  }
  return next;
}

/** The filter as on a new installation (`filter reset`): off, with no lists or exceptions. */
export function defaultFilter(current: FilterBlock): FilterBlock {
  const empty = { ...current, filter_watch: [], filter_allow: [] };
  const template = { settings: { enabled: false } } as FilterTemplate;
  return applyTemplate(template, empty, false);
}

// ── undo ────────────────────────────────────────────────────────────────────

const UNDO_KEY = 'remoteterm-host-repeater-template-undo';

/** The filter as it was before a template. No channel keys in it. */
export interface TemplateUndo {
  name: TemplateText;
  before: FilterBlock;
}

export function loadTemplateUndo(): TemplateUndo | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(UNDO_KEY) ?? 'null');
    if (!isObj(value) || !isTemplateText(value.name) || !isObj(value.before)) return null;
    const before: Obj = { ...LATER_CHECKS_OFF, ...value.before };
    // Entries from before a name could match on its hash byte alone.
    for (const key of ['filter_channels', 'filter_whitelist']) {
      const entries = before[key];
      if (Array.isArray(entries))
        before[key] = entries.map((e) => ({ ...e, hash_only: e.hash_only ?? false }));
    }
    return TEMPLATE_KEYS.every((k) => k in before)
      ? ({ name: value.name, before } as unknown as TemplateUndo)
      : null;
  } catch {
    return null;
  }
}

export function storeTemplateUndo(undo: TemplateUndo): void {
  try {
    localStorage.setItem(UNDO_KEY, JSON.stringify(undo));
  } catch {
    // localStorage may be unavailable: undo then works until the page is reloaded
  }
}

// ── received messages ───────────────────────────────────────────────────────

/**
 * The persona names of the same study as patterns for **Hide by name pattern**
 * (`app/name_filter.py`): regular expressions on the whole name, so the trailing `*`
 * of a repeater rule becomes `.*`.
 */
export const PERSONA_NAME_PATTERNS: string[] = (personaNames.settings.senders ?? []).map((r) =>
  r.pattern.replace(/\*$/, '.*')
);
