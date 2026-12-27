/**
 * Whose data the pages show: our own radio (the default at every start), one LAN
 * observer, or several sources merged. Kept in memory only, so a reload always
 * begins at our own radio; the choice of sources for Merged is remembered.
 *
 * Exists only while the user has Viewpoints on (LAN Observers > Broker). Without it
 * `available` is false, the view is our own radio, and nothing in the app changes.
 */
import { useMemo, useSyncExternalStore } from 'react';

import { api } from '../api';
import type { LanObserverOverview } from '../types';
import { snmpOnlyNodes, type SnmpOnlyNode } from '../utils/viewpointSnmp';

/** `snmp`: a node that answers SNMP only. It holds no LAN data: status and counters. */
export type Viewpoint =
  | { kind: 'own' }
  | { kind: 'observer'; key: string }
  | { kind: 'snmp'; key: string }
  | { kind: 'merged' };

export interface ViewpointObserver {
  public_key: string;
  name: string;
  color: string | null;
}

interface State {
  /** "Read observers" is on, with or without viewpoints. */
  reading: boolean;
  available: boolean;
  observers: ViewpointObserver[];
  /** How long the counts of observers are kept ("Keep history"). */
  historyDays: number;
  actions: ViewpointActions;
  /** Keys of our own radio, known without a connection too. */
  ownKeys: string[];
  view: Viewpoint;
  /** "Offer SNMP-only nodes": off unless this browser switched it on. */
  snmpOption: boolean;
  /** The nodes it offers; empty while it is off. */
  snmpNodes: SnmpOnlyNode[];
  /** Keys of every observer, switched on or not: those are no SNMP-only node. */
  observerKeys: string[];
  /** Sources left out of Merged: observer keys, or OWN_SOURCE. */
  leftOut: ReadonlySet<string>;
  /** The node Link walk is at while the view is not our own radio, else null. */
  walkNode: string | null;
}

/** What the user may do with something only an observer heard. All off by default. */
export interface ViewpointActions {
  addContacts: boolean;
  reply: boolean;
}

const NO_ACTIONS: ViewpointActions = { addContacts: false, reply: false };

/** Our own radio in the list of sources of Merged. */
export const OWN_SOURCE = 'own';
const LEFT_OUT_KEY = 'rtfm-viewpoint-left-out';
const SNMP_KEY = 'rtfm-viewpoint-snmp-nodes';
const OWN: Viewpoint = { kind: 'own' };

function loadSnmpOption(): boolean {
  try {
    return localStorage.getItem(SNMP_KEY) === '1';
  } catch {
    return false;
  }
}

function loadLeftOut(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(LEFT_OUT_KEY) ?? '[]');
    return new Set(
      Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : []
    );
  } catch {
    return new Set();
  }
}

const initial = (): State => ({
  reading: false,
  available: false,
  observers: [],
  historyDays: 1,
  actions: NO_ACTIONS,
  ownKeys: [],
  view: OWN,
  snmpOption: loadSnmpOption(),
  snmpNodes: [],
  observerKeys: [],
  leftOut: loadLeftOut(),
  walkNode: null,
});

const SNMP_REFRESH_MS = 30_000;
/** When SNMP was last asked, and about which observers. */
const snmpAsked = { at: 0, about: '' };

let state = initial();
const listeners = new Set<() => void>();

function update(changes: Partial<State>): void {
  state = { ...state, ...changes };
  if (state.view.kind === 'own') state.walkNode = null;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Take over what the LAN Observers settings say now. */
export function applyViewpointOverview({
  settings,
  observers,
  own_keys,
}: LanObserverOverview): void {
  const usable = observers
    .filter((o) => o.enabled && !o.own_radio)
    .map(({ public_key, name, color }) => ({ public_key, name, color }));
  const available =
    settings.enabled && settings.read_packets && settings.viewpoints && usable.length > 0;
  const { view } = state;
  const gone =
    !available ||
    (view.kind === 'observer' && !usable.some((observer) => observer.public_key === view.key));
  const next: Partial<State> = {
    reading: settings.enabled,
    available,
    observers: available ? usable : [],
    historyDays: settings.history_days,
    actions: available ? { addContacts: settings.add_contacts, reply: settings.reply } : NO_ACTIONS,
    ownKeys: own_keys,
    observerKeys: observers.map((o) => o.public_key),
    snmpNodes: available ? state.snmpNodes : [],
    view: gone ? OWN : view,
  };
  // This runs with every refresh of the LAN Observers page; mostly nothing changed.
  const same = (Object.keys(next) as (keyof State)[]).every(
    (key) => JSON.stringify(next[key]) === JSON.stringify(state[key])
  );
  if (!same) update(next);
  // This runs with every observer message, and each question costs the server a query
  // per SNMP node: ask again only for other observers, or after a while.
  const about = JSON.stringify([state.available, [...state.observerKeys, ...state.ownKeys].sort()]);
  if (about !== snmpAsked.about || Date.now() - snmpAsked.at >= SNMP_REFRESH_MS) {
    snmpAsked.about = about;
    void refreshSnmpViewpoints();
  }
}

/** Ask which nodes answer SNMP, while the option is on. It reads stored polls only. */
export async function refreshSnmpViewpoints(): Promise<void> {
  if (!state.snmpOption || !state.available) return;
  snmpAsked.at = Date.now();
  try {
    const nodes = await api.snmpNodes();
    // The answer can come after the option or the viewpoints were switched off.
    if (!state.snmpOption || !state.available) return;
    const snmpNodes = snmpOnlyNodes(nodes, [...state.observerKeys, ...state.ownKeys]);
    const { view } = state;
    const gone = view.kind === 'snmp' && !snmpNodes.some((node) => node.public_key === view.key);
    if (!gone && JSON.stringify(snmpNodes) === JSON.stringify(state.snmpNodes)) return;
    update({ snmpNodes, view: gone ? OWN : view });
  } catch {
    // Stays as it is.
  }
}

export function setSnmpViewpoints(on: boolean): void {
  try {
    localStorage.setItem(SNMP_KEY, on ? '1' : '0');
  } catch {
    // Not remembered then.
  }
  if (on) {
    update({ snmpOption: true });
    void refreshSnmpViewpoints();
  } else {
    update({
      snmpOption: false,
      snmpNodes: [],
      view: state.view.kind === 'snmp' ? OWN : state.view,
    });
  }
}

/** What the user allows now: another browser may have changed it since this page read it. */
export async function currentActions(): Promise<ViewpointActions> {
  applyViewpointOverview(await api.lanObservers());
  return state.actions;
}

export async function loadViewpoints(): Promise<void> {
  try {
    applyViewpointOverview(await api.lanObservers());
  } catch {
    // Stays as it is: without an answer there is no switch.
  }
}

export function setViewpoint(view: Viewpoint): void {
  if (state.available) update({ view });
}

/**
 * Walk to a node in a viewpoint. Our own Link walk keeps its node in the address. Not
 * here: the key of a node that only an observer heard would then reach our own page, and
 * its request and the log, after "Back to My radio" or a reload.
 */
export function setViewpointWalk(nodeKey: string): void {
  update({ walkNode: nodeKey });
}

/** Let a source take part in Merged or not. The last one stays in. */
export function setMergedSource(source: string, on: boolean): void {
  const leftOut = new Set(state.leftOut);
  if (on) leftOut.delete(source);
  else leftOut.add(source);
  const sources = [OWN_SOURCE, ...state.observers.map((observer) => observer.public_key)];
  if (sources.every((key) => leftOut.has(key))) return;
  try {
    localStorage.setItem(LEFT_OUT_KEY, JSON.stringify([...leftOut]));
  } catch {
    // Not remembered then.
  }
  update({ leftOut });
}

export function resetViewpointStore(): void {
  state = initial();
  Object.assign(snmpAsked, { at: 0, about: '' });
  for (const listener of listeners) listener();
}

export interface ViewpointInfo {
  /** The app reads LAN observers, with or without viewpoints. */
  reading: boolean;
  /** Viewpoints are on and there is an observer to look through. */
  available: boolean;
  observers: ViewpointObserver[];
  /** How many days back the counts of observers go. */
  historyDays: number;
  actions: ViewpointActions;
  ownKeys: string[];
  view: Viewpoint;
  /** The pages show our own radio, as they do without viewpoints. */
  isOwn: boolean;
  /** Our own radio takes part in what is shown. */
  ownRadio: boolean;
  /** The observers whose data is shown. */
  shown: ViewpointObserver[];
  /** Where Link walk is in this viewpoint; null is its start. */
  walkNode: string | null;
  snmpOption: boolean;
  snmpNodes: SnmpOnlyNode[];
  /** The node looked at while the view is `snmp`, else null. */
  snmpNode: SnmpOnlyNode | null;
}

function describe({
  reading,
  available,
  observers,
  historyDays,
  actions,
  ownKeys,
  view,
  leftOut,
  walkNode,
  snmpOption,
  snmpNodes,
}: State): ViewpointInfo {
  const snmpNode =
    view.kind === 'snmp' ? (snmpNodes.find((node) => node.public_key === view.key) ?? null) : null;
  const shown =
    view.kind === 'own' || view.kind === 'snmp'
      ? []
      : observers.filter(({ public_key }) =>
          view.kind === 'observer' ? public_key === view.key : !leftOut.has(public_key)
        );
  const ownRadio = view.kind === 'own' || (view.kind === 'merged' && !leftOut.has(OWN_SOURCE));
  return {
    reading,
    available,
    observers,
    historyDays,
    actions,
    ownKeys,
    view,
    isOwn: view.kind === 'own',
    ownRadio,
    shown,
    walkNode,
    snmpOption,
    snmpNodes,
    snmpNode,
  };
}

export function useViewpoint(): ViewpointInfo {
  const current = useSyncExternalStore(subscribe, () => state);
  return useMemo(() => describe(current), [current]);
}
