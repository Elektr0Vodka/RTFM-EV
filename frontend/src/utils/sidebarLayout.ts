import type { ContactGroup, FavoriteSortOrder, SidebarFavoriteSortOrders } from '../types';
import {
  ALL_TOOL_KEYS,
  NAV_GROUPS,
  isToolAvailable,
  type NavGroupId,
  type SidebarToolKey,
} from '../navigation/pageRegistry';

// Sidebar layout preferences (section order, tool order, favorites-group order,
// favorites-group sort orders, rail collapse).
//
// The three drag-orders (section, tool, favorites-group) are persisted
// SERVER-SIDE in app_settings so they sync across devices. This module holds the
// pure reconcilers that turn a stored server value into a valid, complete order,
// plus a one-time reader for legacy localStorage orders so they can be migrated
// up to the server. Rail-collapse stays client-local (a per-device viewport
// preference), as does the legacy section/tool localStorage until migrated.

// Reorderable list sections (Mark-All-Read is a pinned action row, not reorderable).
// A user-defined contact group also becomes a reorderable section, keyed
// `group:<id>` so it slots into the same order/hide/collapse machinery as the
// four built-in sections below (see groupSectionKey/isGroupSectionKey).
export type SidebarSectionKey =
  'tools' | 'favorites' | 'owned' | 'channels' | 'contacts' | `group:${string}`;

// `owned` (plan 17 phase 3) lists contacts whose owner key is the radio's own
// public key; it renders only when non-empty but is always orderable/hideable.
export const ALL_SECTION_KEYS: SidebarSectionKey[] = [
  'favorites',
  'owned',
  'channels',
  'contacts',
  'tools',
];

const GROUP_SECTION_PREFIX = 'group:';

/** Section key for a user-defined contact group's sidebar section. */
export function groupSectionKey(groupId: string): SidebarSectionKey {
  return `${GROUP_SECTION_PREFIX}${groupId}`;
}

export function isGroupSectionKey(key: string): boolean {
  return key.startsWith(GROUP_SECTION_PREFIX);
}

/** Extracts the group id from a `group:<id>` section key. */
export function groupIdFromSectionKey(key: string): string {
  return key.slice(GROUP_SECTION_PREFIX.length);
}

// Tool rows (pages plus the Channel Finder toggle) come from the page registry,
// which also fixes their default order and groups.
export type { SidebarToolKey };
export { ALL_TOOL_KEYS, isToolAvailable };

// Favorite groups, orderable within the Favorites section: the chats by type,
// and the menu entries (Tools rows) marked as favorite.
export type FavoriteChatGroupKey = 'channels' | 'companions' | 'repeaters' | 'rooms' | 'sensors';
export type FavoriteGroupKey = FavoriteChatGroupKey | 'tools';

export const ALL_FAVORITE_CHAT_GROUP_KEYS: FavoriteChatGroupKey[] = [
  'channels',
  'companions',
  'repeaters',
  'rooms',
  'sensors',
];
export const ALL_FAVORITE_GROUP_KEYS: FavoriteGroupKey[] = [
  ...ALL_FAVORITE_CHAT_GROUP_KEYS,
  'tools',
];

// Customize-sidebar entries the user has hidden from the sidebar. Each list
// holds keys hidden from that list; entries remain in the Customize panel.
export type SidebarHidden = {
  sections: SidebarSectionKey[];
  tools: SidebarToolKey[];
  favorites: FavoriteGroupKey[];
};

// Legacy localStorage keys (pre server-side move). Kept only so a one-time shim
// can migrate any stored orders up to the backend, then clear them.
const SECTION_ORDER_KEY = 'remoteterm-sidebar-section-order';
const TOOL_ORDER_KEY = 'remoteterm-sidebar-tool-order';
const RAIL_KEY = 'remoteterm-sidebar-rail-collapsed';

// Reconcile a stored order against the canonical key list: keep stored keys that
// are still valid (in order), drop unknown ones, append any newly-added keys.
function reconcile<T extends string>(stored: unknown, all: T[]): T[] {
  if (!Array.isArray(stored)) return [...all];
  const valid = stored.filter((k): k is T => all.includes(k as T));
  const missing = all.filter((k) => !valid.includes(k));
  return [...valid, ...missing];
}

// The same, but a newly-added key goes right after its nearest default
// neighbour that is in the stored order (first when none is), so a new tool
// shows up where it belongs instead of at the bottom of a customised list.
function reconcileInPlace<T extends string>(stored: unknown, all: T[]): T[] {
  if (!Array.isArray(stored)) return [...all];
  const out = [...new Set(renameTools(stored, true))].filter((k): k is T => all.includes(k as T));
  all.forEach((key, i) => {
    if (out.includes(key)) return;
    const before = all
      .slice(0, i)
      .reverse()
      .find((k) => out.includes(k));
    out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, key);
  });
  return out;
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage write failures (private mode, disabled storage).
  }
}

// Server-value reconcilers: turn the app_settings order (possibly empty/unset,
// stale, or containing unknown keys) into a valid, complete order.
//
// `groupIds` are the current user-defined contact groups: their section keys
// are valid alongside the four built-in ones, and any not yet in the stored
// order are appended (same "append newly-added keys" rule as the built-ins),
// so a freshly-created group shows up without needing a manual reorder. A
// group deleted since the order was last saved is silently dropped, same as
// any other unknown key.
export function resolveSectionOrder(
  serverValue: unknown,
  groupIds: string[] = []
): SidebarSectionKey[] {
  // Contact groups hold chats, so by default they sit with the chat sections,
  // before Tools. A stored order is kept as it is.
  const all: SidebarSectionKey[] = [
    ...ALL_SECTION_KEYS.filter((k) => k !== 'tools'),
    ...groupIds.map(groupSectionKey),
    'tools',
  ];
  return reconcile<SidebarSectionKey>(serverValue, all);
}
// Tools that became one: the first old key takes the new key's place.
const RENAMED_TOOLS: Record<string, string> = {
  'wardrive-map': 'wardrive',
  'wardrive-reports': 'wardrive',
};

// Pages that became a tab of another page. In a stored order the first of the
// old keys takes the merged page's place; a hidden old key is dropped, so
// hiding one old page never hides the page that now holds several.
const MERGED_TOOLS: Record<string, string> = {
  'mesh-trends': 'mesh-health',
  'packet-history': 'raw',
  analyze: 'raw',
};

function renameTools(keys: unknown[], merged = false): unknown[] {
  return keys.map((k) =>
    typeof k === 'string' ? (RENAMED_TOOLS[k] ?? (merged ? MERGED_TOOLS[k] : undefined) ?? k) : k
  );
}

export function resolveToolOrder(serverValue: unknown): SidebarToolKey[] {
  return reconcileInPlace<SidebarToolKey>(serverValue, ALL_TOOL_KEYS);
}

// Tool group order. It lives in the same `sidebar_tool_order` list as
// `group:<id>` markers in front of the tool keys, so it needs no setting of
// its own and syncs the same way. resolveToolOrder ignores the markers (they
// are not tool keys); a list without markers (every order saved before group
// moving existed) gives the default NAV_GROUPS order, so it renders as before.
// Markers are only written while the order differs from the default.
const TOOL_GROUP_MARKER = 'group:';

export function resolveToolGroupOrder(serverValue: unknown): NavGroupId[] {
  const stored = Array.isArray(serverValue)
    ? serverValue
        .filter((k): k is string => typeof k === 'string' && k.startsWith(TOOL_GROUP_MARKER))
        .map((k) => k.slice(TOOL_GROUP_MARKER.length))
    : [];
  return reconcileInPlace<NavGroupId>(stored, [...NAV_GROUPS]);
}

/** The value to store for `sidebar_tool_order`: group markers (when not the default) + tools. */
export function serializeToolOrder(
  tools: readonly SidebarToolKey[],
  groups: readonly NavGroupId[]
): string[] {
  const isDefault = groups.every((g, i) => g === NAV_GROUPS[i]);
  return [...(isDefault ? [] : groups.map((g) => `${TOOL_GROUP_MARKER}${g}`)), ...tools];
}

/**
 * Put the reordered shown groups back into the full group order: they take
 * the slots they had, so groups that are not shown (no available tools, such
 * as Protection with Spam Guard off) keep their places.
 */
export function replaceShownGroupOrder(
  order: readonly NavGroupId[],
  shownOrder: readonly NavGroupId[]
): NavGroupId[] {
  return replaceShown(order, shownOrder);
}

/** Entries of `shownOrder` take the slots those entries had in `order`. */
function replaceShown<T>(order: readonly T[], shownOrder: readonly T[]): T[] {
  const shown = new Set(shownOrder);
  const queue = [...shownOrder];
  return order.map((key) => (shown.has(key) ? (queue.shift() ?? key) : key));
}
export function resolveFavoritesOrder(serverValue: unknown): FavoriteGroupKey[] {
  return reconcile<FavoriteGroupKey>(serverValue, ALL_FAVORITE_GROUP_KEYS);
}

// Favorite menu entries. They live in the same `sidebar_favorites_order` list as
// `tool:<key>` entries, in the user's order (as the group markers do in
// `sidebar_tool_order`), so they need no setting of their own and sync the same
// way. resolveFavoritesOrder ignores them (they are not group keys).
const FAVORITE_TOOL_MARKER = 'tool:';

/**
 * The favorite menu entries in the stored list, in order. Keys of a page that
 * no longer exists are dropped; one that became a tab of another page stands for
 * that page. Whether a page is available here is the caller's question
 * (isToolAvailable): the mark stays stored while its feature is off.
 */
export function resolveFavoriteTools(serverValue: unknown): SidebarToolKey[] {
  if (!Array.isArray(serverValue)) return [];
  const keys = serverValue
    .filter((k): k is string => typeof k === 'string' && k.startsWith(FAVORITE_TOOL_MARKER))
    .map((k) => k.slice(FAVORITE_TOOL_MARKER.length));
  return [...new Set(renameTools(keys, true))].filter((k): k is SidebarToolKey =>
    ALL_TOOL_KEYS.includes(k as SidebarToolKey)
  );
}

/** The value to store for `sidebar_favorites_order`: groups (when not the default) + entries. */
export function serializeFavoritesOrder(
  groups: readonly FavoriteGroupKey[],
  tools: readonly SidebarToolKey[]
): string[] {
  const isDefault = groups.every((g, i) => g === ALL_FAVORITE_GROUP_KEYS[i]);
  return [...(isDefault ? [] : groups), ...tools.map((k) => `${FAVORITE_TOOL_MARKER}${k}`)];
}

/**
 * Put the reordered shown favorites back into the full list: the ones that are
 * not available here (their feature is off) keep their places.
 */
export function replaceShownFavoriteTools(
  all: readonly SidebarToolKey[],
  shownOrder: readonly SidebarToolKey[]
): SidebarToolKey[] {
  return replaceShown(all, shownOrder);
}

// Default sort order applied to a favorite group with no stored preference.
export const DEFAULT_FAVORITE_SORT_ORDER: FavoriteSortOrder = 'recent';

// Normalise the server's sidebar_favorite_sort_orders object into a complete,
// valid map (one order per favorite group). Unknown keys are dropped and any
// value other than 'alpha' falls back to the default 'recent'.
export function resolveFavoriteSortOrders(serverValue: unknown): SidebarFavoriteSortOrders {
  const obj = (serverValue ?? {}) as Record<string, unknown>;
  const coerce = (value: unknown): FavoriteSortOrder =>
    value === 'alpha' ? 'alpha' : DEFAULT_FAVORITE_SORT_ORDER;
  return {
    channels: coerce(obj.channels),
    companions: coerce(obj.companions),
    repeaters: coerce(obj.repeaters),
    rooms: coerce(obj.rooms),
    sensors: coerce(obj.sensors),
  };
}

// Normalise the server's sidebar_hidden object: keep only valid keys per list,
// tolerate a missing/invalid object.
export function resolveHidden(serverValue: unknown): SidebarHidden {
  const obj = (serverValue ?? {}) as Record<string, unknown>;
  const keep = <T extends string>(value: unknown, all: T[]): T[] =>
    Array.isArray(value) ? value.filter((k): k is T => all.includes(k as T)) : [];
  return {
    sections: keep(obj.sections, ALL_SECTION_KEYS),
    tools: [
      ...new Set(
        keep(Array.isArray(obj.tools) ? renameTools(obj.tools) : obj.tools, ALL_TOOL_KEYS)
      ),
    ],
    favorites: keep(obj.favorites, ALL_FAVORITE_GROUP_KEYS),
  };
}

// One-time migration helpers: read any legacy localStorage orders so the app can
// PATCH them up to the server, then clear them. A missing/corrupt key -> null.
export function readLegacyLocalOrders(): {
  section: SidebarSectionKey[] | null;
  tool: SidebarToolKey[] | null;
} {
  const readKey = <T extends string>(key: string, all: T[]): T[] | null => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return reconcile<T>(JSON.parse(raw), all);
    } catch {
      return null;
    }
  };
  return {
    section: readKey(SECTION_ORDER_KEY, ALL_SECTION_KEYS),
    tool: readKey(TOOL_ORDER_KEY, ALL_TOOL_KEYS),
  };
}

export function clearLegacyLocalOrders(): void {
  try {
    localStorage.removeItem(SECTION_ORDER_KEY);
    localStorage.removeItem(TOOL_ORDER_KEY);
  } catch {
    // Ignore.
  }
}

export function loadRailCollapsed(): boolean {
  return loadRailPreference() === true;
}
/**
 * The user's explicit rail choice: true (rail), false (expanded) or null when
 * they never chose, in which case the width decides (tablets start as rail).
 */
export function loadRailPreference(): boolean | null {
  try {
    const raw = localStorage.getItem(RAIL_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}
export function saveRailCollapsed(collapsed: boolean): void {
  saveJson(RAIL_KEY, collapsed);
}

export function resetSidebarLayout(): void {
  try {
    localStorage.removeItem(RAIL_KEY);
    localStorage.removeItem(SECTION_ORDER_KEY);
    localStorage.removeItem(TOOL_ORDER_KEY);
  } catch {
    // Ignore.
  }
}

// Per-group collapse state (which group sections are collapsed), keyed by
// group id. Client-local, same as every other section's collapse state.
const GROUP_COLLAPSE_KEY = 'remoteterm-sidebar-group-collapse-state';

/** A stored "which of these are folded" map; anything not listed is open. */
function loadFolds(key: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(([, v]) => typeof v === 'boolean')
    ) as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function loadGroupCollapsed(): Record<string, boolean> {
  return loadFolds(GROUP_COLLAPSE_KEY);
}

export function saveGroupCollapsed(state: Record<string, boolean>): void {
  saveJson(GROUP_COLLAPSE_KEY, state);
}

// Which tool groups (Chat tools, Map, Monitor, ...) are collapsed inside the
// Tools section, keyed by group id. Client-local; a group not listed is open.
const TOOL_GROUP_COLLAPSE_KEY = 'rtfm-sidebar-tool-group-collapse-state';

export function loadToolGroupCollapsed(): Record<string, boolean> {
  return loadFolds(TOOL_GROUP_COLLAPSE_KEY);
}

export function saveToolGroupCollapsed(state: Record<string, boolean>): void {
  saveJson(TOOL_GROUP_COLLAPSE_KEY, state);
}

// Which node types are folded inside Contacts and Owned, keyed
// `<section>:<type>` (`contacts:repeaters`). Client-local; not listed is open.
const TYPE_GROUP_COLLAPSE_KEY = 'rtfm-sidebar-type-group-collapse-state';

export function loadTypeGroupCollapsed(): Record<string, boolean> {
  return loadFolds(TYPE_GROUP_COLLAPSE_KEY);
}

export function saveTypeGroupCollapsed(state: Record<string, boolean>): void {
  saveJson(TYPE_GROUP_COLLAPSE_KEY, state);
}

// --- Contact groups: pure state-transition helpers -------------------------
//
// Groups are stored server-side (app_settings.contact_groups) as a full list;
// every mutation below takes the current list and returns the next one, ready
// to hand to a full-list PATCH (see App.tsx handleSaveAppSettings). Keeping
// these pure and side-effect-free makes them independently testable and lets
// the same logic be shared by the Sidebar customize panel, ContactInfoBody
// and ChannelInfoPane.

function genGroupId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `grp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Longest group name, in characters. The server cuts at the same length. */
export const GROUP_NAME_MAX_LENGTH = 64;

/** Trimmed and cut to the limit; '' means the name cannot be used. */
export function normalizeGroupName(name: string): string {
  // Array.from, so the cut never splits an emoji.
  return Array.from(name.trim()).slice(0, GROUP_NAME_MAX_LENGTH).join('').trim();
}

/** The group already using this name, ignoring case and surrounding spaces. */
export function findGroupByName(
  groups: ContactGroup[],
  name: string,
  exceptId?: string
): ContactGroup | undefined {
  const wanted = normalizeGroupName(name).toLowerCase();
  if (!wanted) return undefined;
  return groups.find((g) => g.id !== exceptId && g.name.trim().toLowerCase() === wanted);
}

/** Builds a new, empty group with a fresh id and a trimmed name. */
export function createContactGroup(name: string): ContactGroup {
  return { id: genGroupId(), name: normalizeGroupName(name), contact_keys: [], channel_keys: [] };
}

export function renameContactGroup(
  groups: ContactGroup[],
  groupId: string,
  name: string
): ContactGroup[] {
  const trimmed = normalizeGroupName(name);
  if (!trimmed) return groups;
  return groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g));
}

/** Moves every member of `sourceId` into `targetId` and drops the source group. */
export function mergeContactGroups(
  groups: ContactGroup[],
  sourceId: string,
  targetId: string
): ContactGroup[] {
  const source = groups.find((g) => g.id === sourceId);
  if (!source || sourceId === targetId || !groups.some((g) => g.id === targetId)) return groups;
  return groups
    .filter((g) => g.id !== sourceId)
    .map((g) =>
      g.id === targetId
        ? {
            ...g,
            contact_keys: [...new Set([...g.contact_keys, ...source.contact_keys])],
            channel_keys: [...new Set([...g.channel_keys, ...source.channel_keys])],
          }
        : g
    );
}

/** Adds a member; a member already there stays. Contact keys are lowercased. */
export function addGroupMember(
  groups: ContactGroup[],
  groupId: string,
  kind: 'contact' | 'channel',
  key: string
): ContactGroup[] {
  const normalized = kind === 'contact' ? key.toLowerCase() : key;
  const field = kind === 'contact' ? 'contact_keys' : 'channel_keys';
  return groups.map((g) =>
    g.id === groupId && !g[field].includes(normalized)
      ? { ...g, [field]: [...g[field], normalized] }
      : g
  );
}

export function deleteContactGroup(groups: ContactGroup[], groupId: string): ContactGroup[] {
  return groups.filter((g) => g.id !== groupId);
}

/** Adds a member if absent, removes it if present. Contact keys are lowercased. */
export function toggleGroupMember(
  groups: ContactGroup[],
  groupId: string,
  kind: 'contact' | 'channel',
  key: string
): ContactGroup[] {
  const normalized = kind === 'contact' ? key.toLowerCase() : key;
  return groups.map((g) => {
    if (g.id !== groupId) return g;
    const field = kind === 'contact' ? 'contact_keys' : 'channel_keys';
    const current = g[field];
    const next = current.includes(normalized)
      ? current.filter((k) => k !== normalized)
      : [...current, normalized];
    return { ...g, [field]: next };
  });
}

/** Groups a contact currently belongs to (by lowercase public key). */
export function groupsContainingContact(
  groups: ContactGroup[],
  contactKey: string
): ContactGroup[] {
  const key = contactKey.toLowerCase();
  return groups.filter((g) => g.contact_keys.includes(key));
}

/** Groups a channel currently belongs to (by channel key). */
export function groupsContainingChannel(
  groups: ContactGroup[],
  channelKey: string
): ContactGroup[] {
  return groups.filter((g) => g.channel_keys.includes(channelKey));
}

export function isContactGrouped(groups: ContactGroup[], contactKey: string): boolean {
  return groupsContainingContact(groups, contactKey).length > 0;
}

export function isChannelGrouped(groups: ContactGroup[], channelKey: string): boolean {
  return groupsContainingChannel(groups, channelKey).length > 0;
}
