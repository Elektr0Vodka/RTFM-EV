// Contacts page: the row model, filters, sort and the CSV/JSON export.
// Pure functions, so the page stays a thin view and the rules are tested here.
import type { Contact, ContactGroup, RadioPolicy } from '../types';
import { csvNumber, escapeCsvValue } from './csv';
import { getContactDisplayName } from './pubkey';
import { toLocalIsoString } from './timeStamp';
import { nameListed } from './meshNames';

export type BlockReason = 'key' | 'name' | 'both';

/** One table row: the contact plus the state that lives in app settings. */
export interface ContactRow {
  contact: Contact;
  key: string;
  /** What the app shows: the local nickname when set, else the advertised name. */
  label: string;
  /** The name the node advertises (null when none was heard). */
  advertisedName: string | null;
  blocked: boolean;
  /** Which block list hides it; null when it is not blocked. */
  blockedBy: BlockReason | null;
  /** Ids of the contact groups the contact is in. */
  groupIds: string[];
  /** Hops of the stored direct route; null when there is none (flood). */
  hops: number | null;
  lastHeard: number | null;
}

export type ContactTypeFilter = 'all' | 0 | 1 | 2 | 3 | 4;
export type ContactStateFilter =
  | 'all'
  | 'favorite'
  | 'not-favorite'
  | 'blocked'
  | 'not-blocked'
  | 'on-radio'
  | 'not-on-radio'
  | 'pinned'
  | 'excluded';
/** 'all', 'none' (in no group) or a group id. */
export type ContactGroupFilter = string;

export interface ContactFilters {
  search: string;
  type: ContactTypeFilter;
  state: ContactStateFilter;
  group: ContactGroupFilter;
}

export const DEFAULT_CONTACT_FILTERS: ContactFilters = {
  search: '',
  type: 'all',
  state: 'all',
  group: 'all',
};

export type ContactSortField =
  | 'name'
  | 'type'
  | 'key'
  | 'last_heard'
  | 'first_heard'
  | 'hops'
  | 'on_radio'
  | 'favorite'
  | 'blocked'
  | 'groups';
export type SortDir = 'asc' | 'desc';

/** The local nickname when one is set (trimmed), else null. */
export function contactNickname(contact: Pick<Contact, 'nickname'>): string | null {
  const nick = contact.nickname?.trim();
  return nick ? nick : null;
}

export function buildContactRows(
  contacts: Contact[],
  blockedKeys: string[],
  blockedNames: string[],
  groups: ContactGroup[]
): ContactRow[] {
  const blockedKeySet = new Set(blockedKeys.map((k) => k.toLowerCase()));
  const groupsByKey = new Map<string, string[]>();
  for (const group of groups) {
    for (const member of group.contact_keys) {
      const k = member.toLowerCase();
      const list = groupsByKey.get(k);
      if (list) list.push(group.id);
      else groupsByKey.set(k, [group.id]);
    }
  }
  return contacts.map((contact) => {
    const key = contact.public_key.toLowerCase();
    const byKey = blockedKeySet.has(key);
    const byName = nameListed(blockedNames, contact.name);
    return {
      contact,
      key,
      label:
        contactNickname(contact) ??
        getContactDisplayName(
          contact.name,
          contact.public_key,
          contact.last_advert,
          contact.nickname
        ),
      advertisedName: contact.name || null,
      blocked: byKey || byName,
      blockedBy: byKey && byName ? 'both' : byKey ? 'key' : byName ? 'name' : null,
      groupIds: groupsByKey.get(key) ?? [],
      hops: contact.direct_path_len >= 0 ? contact.direct_path_len : null,
      // A radio can report 0 for a time it does not have.
      lastHeard: contact.last_seen || contact.last_advert || null,
    };
  });
}

/** Block list entries that hide no stored contact, so no row can show them. */
export function unmatchedBlocks(
  contacts: Contact[],
  blockedKeys: string[],
  blockedNames: string[]
): { keys: string[]; names: string[] } {
  const keys = new Set(contacts.map((c) => c.public_key.toLowerCase()));
  // Exactly as saved first: a name with nothing visible in it has no key.
  const contactNames = contacts.flatMap((c) => (c.name ? [c.name] : []));
  return {
    keys: blockedKeys.filter((k) => !keys.has(k.toLowerCase())),
    names: blockedNames.filter((n) => !nameListed(contactNames, n)),
  };
}

function matchesState(row: ContactRow, state: ContactStateFilter): boolean {
  const c = row.contact;
  switch (state) {
    case 'all':
      return true;
    case 'favorite':
      return c.favorite;
    case 'not-favorite':
      return !c.favorite;
    case 'blocked':
      return row.blocked;
    case 'not-blocked':
      return !row.blocked;
    case 'on-radio':
      return c.on_radio;
    case 'not-on-radio':
      return !c.on_radio;
    case 'pinned':
      return c.radio_policy === 'pinned';
    case 'excluded':
      return c.radio_policy === 'excluded';
  }
}

/** Rows that pass every filter. Search matches the nickname, the advertised name and the key. */
export function filterContactRows(rows: ContactRow[], filters: ContactFilters): ContactRow[] {
  const needle = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.type !== 'all' && row.contact.type !== filters.type) return false;
    if (!matchesState(row, filters.state)) return false;
    if (filters.group === 'none') {
      if (row.groupIds.length > 0) return false;
    } else if (filters.group !== 'all' && !row.groupIds.includes(filters.group)) {
      return false;
    }
    if (!needle) return true;
    return (
      row.label.toLowerCase().includes(needle) ||
      (row.advertisedName?.toLowerCase().includes(needle) ?? false) ||
      row.key.includes(needle)
    );
  });
}

const POLICY_ORDER: Record<RadioPolicy, number> = { pinned: 0, auto: 1, excluded: 2 };

// One collator for every name compare: `localeCompare` with options builds a
// new one per call, which made sorting a few thousand rows take seconds.
export const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base' });
// Keys are lowercase hex: plain code-unit order.
const compareKeys = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compareNullable(a: number | null, b: number | null): number {
  // Missing values sort last in both directions (handled by the caller).
  return (a ?? 0) - (b ?? 0);
}

/** The names of a contact's groups, in the order the Groups sort compares them. */
export function contactGroupNames(row: ContactRow, groupNames: Map<string, string>): string[] {
  return row.groupIds
    .map((id) => groupNames.get(id) ?? '')
    .filter(Boolean)
    .sort();
}

/**
 * Name by name, so everyone with the same first group stands together. The
 * plain compare keeps names that differ only in capitals apart.
 */
function compareGroupNames(a: string[], b: string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = nameCollator.compare(a[i], b[i]) || compareKeys(a[i], b[i]);
    if (order) return order;
  }
  return a.length - b.length;
}

/**
 * Sort a copy of the rows. Missing numbers (never heard, no route) stay at the
 * end whatever the direction; ties fall back to the name, then the key.
 */
export function sortContactRows(
  rows: ContactRow[],
  field: ContactSortField,
  dir: SortDir,
  groupNames: Map<string, string> = new Map()
): ContactRow[] {
  const sign = dir === 'asc' ? 1 : -1;
  const namesOf = new Map(
    field === 'groups' ? rows.map((row) => [row, contactGroupNames(row, groupNames)]) : []
  );
  const numeric = (row: ContactRow): number | null => {
    switch (field) {
      case 'type':
        return row.contact.type;
      case 'last_heard':
        return row.lastHeard;
      case 'first_heard':
        return row.contact.first_seen || null;
      case 'hops':
        return row.hops;
      case 'on_radio':
        return (row.contact.on_radio ? 0 : 10) + POLICY_ORDER[row.contact.radio_policy];
      case 'favorite':
        return row.contact.favorite ? 1 : 0;
      case 'blocked':
        return row.blocked ? 1 : 0;
      default:
        return null;
    }
  };
  const byName = (a: ContactRow, b: ContactRow) =>
    nameCollator.compare(a.label, b.label) || compareKeys(a.key, b.key);
  return [...rows].sort((a, b) => {
    if (field === 'name') return sign * byName(a, b);
    if (field === 'key') return sign * compareKeys(a.key, b.key);
    if (field === 'groups') {
      const ga = namesOf.get(a) ?? [];
      const gb = namesOf.get(b) ?? [];
      if (!ga.length !== !gb.length) return ga.length ? -1 : 1;
      return sign * compareGroupNames(ga, gb) || byName(a, b);
    }
    const va = numeric(a);
    const vb = numeric(b);
    if ((va == null) !== (vb == null)) return va == null ? 1 : -1;
    return sign * compareNullable(va, vb) || byName(a, b);
  });
}

// --- Export ---

/** One exported contact. Public data and local notes only: contacts hold no secrets. */
export interface ContactExportRecord {
  public_key: string;
  name: string | null;
  nickname: string | null;
  type: number;
  last_heard: string | null;
  first_heard: string | null;
  hops: number | null;
  on_radio: boolean;
  radio_policy: RadioPolicy;
  favorite: boolean;
  blocked: boolean;
  groups: string[];
  notes: string | null;
  owner_info: string | null;
  owner_key: string | null;
  lat: number | null;
  lon: number | null;
  manual_lat: number | null;
  manual_lon: number | null;
  power_source: string | null;
}

const isoOrNull = (ts: number | null | undefined) =>
  ts ? toLocalIsoString(new Date(ts * 1000)) : null;

export function contactExportRecords(
  rows: ContactRow[],
  groupNames: Map<string, string>
): ContactExportRecord[] {
  return rows.map((row) => {
    const c = row.contact;
    return {
      public_key: c.public_key,
      name: row.advertisedName,
      nickname: contactNickname(c),
      type: c.type,
      last_heard: isoOrNull(row.lastHeard),
      first_heard: isoOrNull(c.first_seen),
      hops: row.hops,
      on_radio: c.on_radio,
      radio_policy: c.radio_policy,
      favorite: c.favorite,
      blocked: row.blocked,
      groups: row.groupIds.map((id) => groupNames.get(id) ?? id),
      notes: c.notes ?? null,
      owner_info: c.owner_info ?? null,
      owner_key: c.owner_key ?? null,
      // The advertised pair; the hand-set one has its own columns.
      lat: c.advert_lat !== undefined ? c.advert_lat : c.lat,
      lon: c.advert_lon !== undefined ? c.advert_lon : c.lon,
      manual_lat: c.manual_lat ?? null,
      manual_lon: c.manual_lon ?? null,
      power_source: c.power_source ?? null,
    };
  });
}

const CSV_COLUMNS: (keyof ContactExportRecord)[] = [
  'public_key',
  'name',
  'nickname',
  'type',
  'last_heard',
  'first_heard',
  'hops',
  'on_radio',
  'radio_policy',
  'favorite',
  'blocked',
  'groups',
  'notes',
  'owner_info',
  'owner_key',
  'lat',
  'lon',
  'manual_lat',
  'manual_lon',
  'power_source',
];

function csvCell(value: ContactExportRecord[keyof ContactExportRecord]): string {
  if (value == null) return '';
  if (typeof value === 'number') return csvNumber(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) return escapeCsvValue(value.join('; '));
  return escapeCsvValue(value);
}

export function contactsToCsv(records: ContactExportRecord[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const record of records) {
    lines.push(CSV_COLUMNS.map((col) => csvCell(record[col])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function contactsToJson(records: ContactExportRecord[], exportedAt: Date): string {
  return JSON.stringify(
    { exported_at: toLocalIsoString(exportedAt), count: records.length, contacts: records },
    null,
    2
  );
}
