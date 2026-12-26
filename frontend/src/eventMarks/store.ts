// The events and categories every graph on the page shares.
//
// Graphs ask for the time they show; the widest range asked for so far is
// fetched once and kept, so a page of graphs makes one request and zooming
// makes none. Nothing polls: a change reaches the page as the WebSocket event
// `event_marks` (utils/eventMarkEvents), after which it is read again.

import { api } from '../api';
import type { EventCategory, EventMark } from '../types';
import { subscribeEventMarksChanged } from '../utils/eventMarkEvents';

const DAY = 86400;
const PAGE = 1000;
/** Most events kept for the graphs, the latest first. */
const MAX_EVENTS = 5000;
/** A graph shows only the start of a note. */
const NOTE_MAX = 240;
/** Several changes in a row become one request. */
const RELOAD_DELAY_MS = 200;

const NO_EVENTS: EventMark[] = [];

let events: EventMark[] = NO_EVENTS;
let categories: EventCategory[] | null = null;
/** `categories` is from before a change; the next graph reads them again. */
let categoriesOld = false;
/** Everything from this time on is in `events`. */
let loadedFrom = Infinity;
/** The earliest time a graph asked for. */
let wantedFrom = Infinity;
let loadingEvents = false;
let loadingCategories = false;
let reloadTimer: ReturnType<typeof setTimeout> | null = null;
let startTimer: ReturnType<typeof setTimeout> | null = null;
/** Counts changes: an answer from before the last one is read again. */
let generation = 0;
const listeners = new Set<() => void>();

function announce(): void {
  for (const listener of [...listeners]) listener();
}

async function readEvents(from: number): Promise<EventMark[]> {
  const found: EventMark[] = [];
  for (;;) {
    const page = await api.getEventMarks({
      startTs: from,
      includeHidden: false,
      noteMax: NOTE_MAX,
      limit: PAGE,
      offset: found.length,
    });
    found.push(...page.items);
    if (page.items.length === 0 || found.length >= Math.min(page.total, MAX_EVENTS)) break;
  }
  return found.sort((a, b) => a.starts_at - b.starts_at || a.id - b.id);
}

async function loadEvents(): Promise<void> {
  if (loadingEvents) return;
  loadingEvents = true;
  const from = wantedFrom;
  const started = generation;
  let failed = false;
  try {
    const found = await readEvents(from);
    events = found;
    loadedFrom = from;
    announce();
  } catch (err) {
    // The graphs keep what they had; the next graph, zoom or change tries again.
    failed = true;
    loadedFrom = Infinity;
    console.error('event marks: failed to load events', err);
  } finally {
    loadingEvents = false;
  }
  if (started !== generation || (!failed && wantedFrom < loadedFrom)) void loadEvents();
}

async function loadCategories(): Promise<void> {
  if (loadingCategories) return;
  loadingCategories = true;
  const started = generation;
  try {
    const found = await api.getEventCategories();
    // Every graph reads this list: a wrong answer must not reach them.
    if (!Array.isArray(found)) throw new Error('not a list of categories');
    categories = found;
    categoriesOld = false;
    announce();
  } catch (err) {
    categoriesOld = true;
    console.error('event marks: failed to load categories', err);
  } finally {
    loadingCategories = false;
  }
  if (started !== generation) void loadCategories();
}

function onChanged(): void {
  generation += 1;
  if (listeners.size === 0) {
    // Nobody looks: read again when somebody does.
    categories = null;
    loadedFrom = Infinity;
    return;
  }
  if (reloadTimer !== null) return;
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    void loadCategories();
    if (wantedFrom < Infinity) void loadEvents();
  }, RELOAD_DELAY_MS);
}

let stopWatching: (() => void) | null = null;

export function subscribeEventStore(listener: () => void): () => void {
  stopWatching ??= subscribeEventMarksChanged(onChanged);
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Events the graphs may draw, by time. The same array until something changed. */
export const getEvents = (): EventMark[] => events;
export const getCategories = (): EventCategory[] | null => categories;

/** Have every event that is still going on or starts at `from` or later. */
export function ensureEventsFrom(from: number): void {
  const day = Math.floor(from / DAY) * DAY;
  wantedFrom = Math.min(wantedFrom, day);
  if (wantedFrom >= loadedFrom || startTimer !== null) return;
  // One tick later: the graphs of a page mount together and each asks its own.
  startTimer = setTimeout(() => {
    startTimer = null;
    if (wantedFrom < loadedFrom) void loadEvents();
  }, 0);
}

export function ensureCategories(): void {
  if (categories === null || categoriesOld) void loadCategories();
}

/** For tests: as on a fresh page load. */
export function resetEventStoreForTests(): void {
  if (reloadTimer !== null) clearTimeout(reloadTimer);
  if (startTimer !== null) clearTimeout(startTimer);
  reloadTimer = null;
  startTimer = null;
  events = NO_EVENTS;
  categories = null;
  categoriesOld = false;
  loadedFrom = Infinity;
  wantedFrom = Infinity;
  loadingEvents = false;
  loadingCategories = false;
  generation = 0;
  listeners.clear();
}
