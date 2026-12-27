import type { DeviceConfigHistoryEntry, DeviceConfigKind } from '../types';

/** Pane order of the repeater dashboard (room ACL last); kinds render in this order. */
export const DEVICE_CONFIG_KINDS: DeviceConfigKind[] = [
  'node_info',
  'radio_settings',
  'advert_intervals',
  'owner_info',
  'regions',
  'acl',
];

export interface ConfigFieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface ConfigSnapshotView {
  timestamp: number;
  data: Record<string, unknown>;
  /** Fields that differ from the previous (older) snapshot; null = oldest stored one. */
  changes: ConfigFieldChange[] | null;
}

export interface ConfigKindHistory {
  kind: DeviceConfigKind;
  /** Newest first. */
  snapshots: ConfigSnapshotView[];
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Group stored pane snapshots by kind (dashboard pane order, empty kinds
 * dropped) and diff each snapshot against the previous one of the same kind.
 */
export function buildConfigHistory(entries: DeviceConfigHistoryEntry[]): ConfigKindHistory[] {
  const result: ConfigKindHistory[] = [];
  for (const kind of DEVICE_CONFIG_KINDS) {
    const ofKind = entries.filter((e) => e.kind === kind).sort((a, b) => b.timestamp - a.timestamp);
    if (ofKind.length === 0) continue;
    const snapshots = ofKind.map((entry, i): ConfigSnapshotView => {
      const previous = ofKind[i + 1];
      if (!previous) return { timestamp: entry.timestamp, data: entry.data, changes: null };
      const fields = [...new Set([...Object.keys(previous.data), ...Object.keys(entry.data)])];
      const changes = fields
        .filter((field) => !sameValue(previous.data[field], entry.data[field]))
        .map((field) => ({ field, before: previous.data[field], after: entry.data[field] }));
      return { timestamp: entry.timestamp, data: entry.data, changes };
    });
    result.push({ kind, snapshots });
  }
  return result;
}

/** One region or one ACL entry of a stored list, in words. */
export interface ConfigListItem {
  /** The same in every snapshot for the same region or key. */
  id: string;
  name: string;
  /** What is set for it, such as "Home" and "Flood". */
  details: string[];
  /** Steps to the right, for a region under another one. */
  depth: number;
  /** The region above it: a move to another one is a change too. */
  parent: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const ACL_PERMISSIONS = ['Guest', 'Read-only', 'Read-write', 'Admin'];

/**
 * A stored list in words: the regions of a repeater, the ACL of a room. Null for
 * any other field, and for a list that does not look as expected.
 */
export function configListItems(
  field: string,
  value: unknown,
  t: (key: string) => string
): ConfigListItem[] | null {
  if (!Array.isArray(value) || !value.every(isRecord)) return null;
  if (field === 'regions') {
    if (!value.every((region) => typeof region.name === 'string')) return null;
    const above: string[] = [];
    return value.map((region) => {
      const id = String(region.name);
      const depth = Math.max(0, Number(region.depth) || 0);
      const name = id === '*' ? t('repeater_regions_all_regions') : id;
      above.length = Math.min(above.length, depth);
      const parent = above[above.length - 1] ?? null;
      above.push(name);
      const details = [
        t(region.flood_allowed ? 'repeater_flood_label' : 'repeater_regions_blocked_badge'),
      ];
      if (region.is_home) details.unshift(t('repeater_regions_home_badge'));
      return { id, name, details, depth, parent };
    });
  }
  if (field === 'acl') {
    if (!value.every((entry) => typeof entry.pubkey_prefix === 'string')) return null;
    return value.map((entry) => ({
      id: String(entry.pubkey_prefix),
      name: String(entry.pubkey_prefix),
      details: [ACL_PERMISSIONS[Number(entry.permission)] ?? String(entry.permission)],
      depth: 0,
      parent: null,
    }));
  }
  return null;
}

export interface ConfigListChange {
  /** Null: it was not there before. */
  before: ConfigListItem | null;
  /** Null: it is gone. */
  after: ConfigListItem | null;
}

/** What is different between two stored lists, in the order of the newer one, gone ones last. */
export function diffConfigLists(
  before: ConfigListItem[],
  after: ConfigListItem[]
): ConfigListChange[] {
  const old = new Map(before.map((item) => [item.id, item]));
  const now = new Set(after.map((item) => item.id));
  const same = (a: ConfigListItem, b: ConfigListItem) =>
    a.parent === b.parent && a.details.join() === b.details.join();
  return [
    ...after.flatMap((item) => {
      const was = old.get(item.id) ?? null;
      return was && same(was, item) ? [] : [{ before: was, after: item }];
    }),
    ...before.filter((item) => !now.has(item.id)).map((item) => ({ before: item, after: null })),
  ];
}

/** Display a stored field value: '-' for empty, compact JSON for lists/objects. */
export function formatConfigValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
