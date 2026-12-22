/// <reference types="vite/types/importMeta.d.ts" />
import type { Locale } from '../../i18n';
import type { BuddyTourStep } from '../buddyTourSteps';

/**
 * The visible changes the buddy can show after an update: one file per change,
 * `YYYY-MM-DD-<slug>.ts` with a `WhatsNewEntry` as its default export, so two
 * branches never touch the same file. The file name is the stop's id, and what
 * a browser remembers as seen: never rename a file that has shipped.
 *
 * Like every tour stop it only opens a page and points; it never types, opens
 * a composer or sends.
 */
export interface WhatsNewEntry extends Pick<BuddyTourStep, 'page' | 'anchors' | 'needs'> {
  title: Readonly<Record<Locale, string>>;
  text: Readonly<Record<Locale, string>>;
}

/** The stops of one run; fixed when it starts. */
export interface WhatsNewRun {
  steps: readonly BuddyTourStep[];
  /** Ids of older unseen stops that did not fit. They count as seen when the run ends. */
  more: string[];
}

/** A run has at most this many stops. */
export const WHATS_NEW_CAP = 8;

/** The stops of a set of files, oldest first. */
export function buildWhatsNewStops(
  files: Readonly<Record<string, WhatsNewEntry>>
): BuddyTourStep[] {
  return Object.entries(files)
    .map(([path, entry]) => ({ ...entry, id: path.replace(/^.*\/|\.ts$/g, '') }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

const STOPS: readonly BuddyTourStep[] = buildWhatsNewStops(
  import.meta.glob<WhatsNewEntry>('./[0-9]*.ts', { eager: true, import: 'default' })
);

/** Every stop in this build, oldest first. */
export function whatsNewStops(): readonly BuddyTourStep[] {
  return STOPS;
}

export function unseenWhatsNew(
  stops: readonly BuddyTourStep[],
  seen: ReadonlySet<string>
): BuddyTourStep[] {
  return stops.filter((stop) => !seen.has(stop.id));
}

/** The newest stops that fit in one run, oldest first, and the ids of the rest. */
export function capWhatsNew(stops: readonly BuddyTourStep[]): WhatsNewRun {
  const from = Math.max(0, stops.length - WHATS_NEW_CAP);
  return { steps: stops.slice(from), more: stops.slice(0, from).map((stop) => stop.id) };
}
