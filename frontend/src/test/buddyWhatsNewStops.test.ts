import { describe, expect, it } from 'vitest';
import { BUDDY_ANCHORS } from '../buddy/buddyAnchors';
import { NO_BUDDY_TOUR_CONTEXT, canShowBuddyTourStep } from '../buddy/buddyTourSteps';
import {
  buildWhatsNewStops,
  capWhatsNew,
  unseenWhatsNew,
  whatsNewStops,
  WHATS_NEW_CAP,
  type WhatsNewEntry,
} from '../buddy/whatsnew';
import { SETTINGS_BLOCKS } from '../components/settings/settingsRegistry';

const LOCALES = ['en', 'nl', 'de'] as const;

function entry(): WhatsNewEntry {
  const words = { en: 'x', nl: 'x', de: 'x' };
  return { page: null, anchors: [], title: words, text: words };
}

function table(count: number) {
  const files: Record<string, WhatsNewEntry> = {};
  for (let i = count; i >= 1; i -= 1) {
    files[`./2026-01-${String(i).padStart(2, '0')}-change.ts`] = entry();
  }
  return buildWhatsNewStops(files);
}

/** Whether an element of the app can carry this anchor id. */
function isKnownAnchor(anchor: string): boolean {
  if ((Object.values(BUDDY_ANCHORS) as string[]).includes(anchor)) return true;
  const block = /^settings-block:(.+)$/.exec(anchor);
  if (block) return SETTINGS_BLOCKS.some((def) => def.id === block[1]);
  return /^(tab-(chats|map|node|more)|tool-[a-z0-9-]+|rail-group:[a-z0-9-]+|fanout:[a-z_]+)$/.test(
    anchor
  );
}

describe("the what's-new stops of this build", () => {
  it('has stops, each named after a dated file, once, oldest first', () => {
    const ids = whatsNewStops().map((stop) => stop.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(id).toMatch(/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort());
  });

  it('has a title and a text in every language, without an em dash', () => {
    for (const stop of whatsNewStops()) {
      for (const locale of LOCALES) {
        for (const words of [stop.title?.[locale], stop.text?.[locale]]) {
          expect(words?.trim(), `${stop.id} ${locale}`).toBeTruthy();
          expect(words, `${stop.id} ${locale}`).not.toContain('\u2014');
        }
      }
    }
  });

  it('points only at anchors the app can have', () => {
    for (const stop of whatsNewStops()) {
      for (const anchor of stop.anchors) {
        expect(isKnownAnchor(anchor), `${stop.id}: ${anchor}`).toBe(true);
      }
    }
  });
});

describe('a stop about observers', () => {
  it('waits until "Read observers" is on', () => {
    const stop = whatsNewStops().find(({ id }) => id === '2026-12-25-observer-pages')!;
    expect(canShowBuddyTourStep(stop, NO_BUDDY_TOUR_CONTEXT)).toBe(false);
    expect(canShowBuddyTourStep(stop, { ...NO_BUDDY_TOUR_CONTEXT, lanObservers: true })).toBe(true);
  });
});

describe('choosing stops', () => {
  it('takes the id from the file name and sorts by it', () => {
    expect(table(3).map((stop) => stop.id)).toEqual([
      '2026-01-01-change',
      '2026-01-02-change',
      '2026-01-03-change',
    ]);
  });

  it('leaves out what was seen', () => {
    const seen = new Set(['2026-01-02-change']);
    expect(unseenWhatsNew(table(3), seen).map((stop) => stop.id)).toEqual([
      '2026-01-01-change',
      '2026-01-03-change',
    ]);
  });

  it('keeps the newest ones, oldest first, and names the rest', () => {
    const { steps, more } = capWhatsNew(table(WHATS_NEW_CAP + 2));
    expect(steps).toHaveLength(WHATS_NEW_CAP);
    expect(steps[0].id).toBe('2026-01-03-change');
    expect(steps[WHATS_NEW_CAP - 1].id).toBe('2026-01-10-change');
    expect(more).toEqual(['2026-01-01-change', '2026-01-02-change']);
  });

  it('names no rest when everything fits', () => {
    expect(capWhatsNew(table(WHATS_NEW_CAP)).more).toEqual([]);
  });
});
