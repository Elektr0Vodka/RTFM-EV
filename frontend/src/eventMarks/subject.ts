import type { EventMark } from '../types';

/** What a graph shows data of; decides which events belong on it. */
export type MarkSubject =
  | { type: 'install' }
  /** One or more nodes or channels, by key. */
  | { type: 'contact' | 'channel'; keys: readonly string[] }
  /** The own radio. Its key is not known to every graph; then any own radio counts. */
  | { type: 'radio'; keys?: readonly string[] };

/** The whole install: My Node, Mesh Trends, Mesh Health, Performance. */
export const INSTALL: MarkSubject = { type: 'install' };

export function contactSubject(...keys: (string | null | undefined)[]): MarkSubject {
  return { type: 'contact', keys: keys.filter((k): k is string => !!k) };
}

/**
 * An event about the whole install or about a region belongs on every graph, and
 * a graph of the whole install shows every event. Otherwise both must be about
 * the same thing.
 */
export function eventFitsSubject(event: EventMark, subject: MarkSubject): boolean {
  if (subject.type === 'install') return true;
  if (event.subject_type === 'install' || event.subject_type === 'region') return true;
  if (event.subject_type !== subject.type || !event.subject_key) return false;
  if (!subject.keys) return true;
  const key = event.subject_key.toLowerCase();
  return subject.keys.some((k) => k.toLowerCase() === key);
}

/** The same text for the same subject, for effect and memo dependencies. */
export const subjectId = (subject: MarkSubject): string =>
  `${subject.type}:${'keys' in subject ? (subject.keys?.join() ?? '') : ''}`;
