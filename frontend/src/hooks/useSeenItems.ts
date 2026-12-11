import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Conversation } from '../types';
import { getStateKey } from '../utils/conversationState';
import { radioKey } from '../gateway/context';

export const SIDEBAR_SEEN_ITEMS_KEY = 'remoteterm-sidebar-seen-items';

function loadSeen(): Set<string> | null {
  try {
    const raw = localStorage.getItem(radioKey(SIDEBAR_SEEN_ITEMS_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return new Set(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return null;
  }
}

/** Item kinds that get their own baseline (the prefix of getStateKey). */
const SEEN_KINDS = ['channel', 'contact'] as const;

/** Kinds whose baseline has not landed yet. Only stored while a fresh browser waits. */
export const SIDEBAR_SEEN_PENDING_KEY = 'remoteterm-sidebar-seen-pending';

function loadPending(seen: Set<string> | null): Set<string> {
  // No stored seen list: every kind still waits for its first list.
  if (seen === null) return new Set(SEEN_KINDS);
  try {
    const raw = localStorage.getItem(radioKey(SIDEBAR_SEEN_PENDING_KEY));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    // A stored seen list without this key (every browser before it existed) is complete.
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => SEEN_KINDS.includes(x)) : []);
  } catch {
    return new Set();
  }
}

function persistPending(pending: Set<string>): void {
  try {
    if (pending.size === 0) localStorage.removeItem(radioKey(SIDEBAR_SEEN_PENDING_KEY));
    else localStorage.setItem(radioKey(SIDEBAR_SEEN_PENDING_KEY), JSON.stringify([...pending]));
  } catch {
    // localStorage may be disabled; keep in-memory only.
  }
}

const kindOf = (identity: string): string => identity.slice(0, identity.indexOf('-'));

function persistSeen(seen: Set<string>): void {
  try {
    localStorage.setItem(radioKey(SIDEBAR_SEEN_ITEMS_KEY), JSON.stringify([...seen]));
  } catch {
    // localStorage may be disabled; keep in-memory only.
  }
}

export interface SeenItems {
  /** True when the identity is not in the seen set (and a baseline exists). */
  isNew: (identity: string) => boolean;
  /** Count of the given identities that are new. */
  countNew: (identities: string[]) => number;
  /** Mark the given identities seen (idempotent, persisted). */
  markSeen: (identities: string[]) => void;
}

/**
 * Tracks which sidebar items the client has already seen so newly discovered
 * items can be surfaced. Identity is the canonical conversation key from
 * getStateKey(type, id).
 *
 * On first run (no stored baseline) each kind (channels, contacts) records its
 * own baseline when its first non-empty list arrives, in whatever order the
 * lists load, so nothing is flagged new on initial load. Until a kind has its
 * baseline none of its items is new. Only items that appear after the baseline
 * are new until opened or explicitly cleared.
 */
export function useSeenItems(
  allIdentities: string[],
  activeConversation: Conversation | null
): SeenItems {
  const [seen, setSeen] = useState<Set<string> | null>(() => loadSeen());
  const seenRef = useRef<Set<string> | null>(seen);
  seenRef.current = seen;
  const [pending, setPending] = useState<Set<string>>(() => loadPending(seen));
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  // Baseline: for each kind still waiting, its first non-empty list seeds the set.
  useEffect(() => {
    const waiting = pendingRef.current;
    if (waiting.size === 0) return;
    const nextPending = new Set(waiting);
    const added: string[] = [];
    for (const kind of waiting) {
      const ofKind = allIdentities.filter((id) => kindOf(id) === kind);
      if (ofKind.length === 0) continue;
      added.push(...ofKind);
      nextPending.delete(kind);
    }
    if (added.length === 0) return;
    const baseline = new Set(seenRef.current ?? []);
    for (const id of added) baseline.add(id);
    persistSeen(baseline);
    persistPending(nextPending);
    seenRef.current = baseline;
    pendingRef.current = nextPending;
    setSeen(baseline);
    setPending(nextPending);
  }, [allIdentities]);

  // Mark the active channel/contact conversation seen when viewed. Deferred until
  // a baseline exists so it cannot pre-empt baseline seeding (the active item is
  // already part of the baseline snapshot).
  useEffect(() => {
    if (seenRef.current === null) return;
    if (!activeConversation) return;
    if (activeConversation.type !== 'channel' && activeConversation.type !== 'contact') return;
    const identity = getStateKey(activeConversation.type, activeConversation.id);
    setSeen((prev) => {
      if (!prev || prev.has(identity)) return prev;
      const next = new Set(prev);
      next.add(identity);
      persistSeen(next);
      return next;
    });
  }, [activeConversation]);

  const markSeen = useCallback((identities: string[]) => {
    setSeen((prev) => {
      const base = prev ?? new Set<string>();
      const next = new Set(base);
      let changed = false;
      for (const id of identities) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      if (!changed) return prev;
      persistSeen(next);
      return next;
    });
  }, []);

  const isNew = useCallback(
    (identity: string): boolean => {
      if (seen === null || pending.has(kindOf(identity))) return false;
      return !seen.has(identity);
    },
    [seen, pending]
  );

  const countNew = useCallback(
    (identities: string[]): number => {
      if (seen === null) return 0;
      let count = 0;
      for (const id of identities) if (!pending.has(kindOf(id)) && !seen.has(id)) count++;
      return count;
    },
    [seen, pending]
  );

  return useMemo(() => ({ isNew, countNew, markSeen }), [isNew, countNew, markSeen]);
}
