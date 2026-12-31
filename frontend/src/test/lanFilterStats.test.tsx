import { act, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LanObserversView } from '../components/lanObservers/LanObserversView';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { I18nProvider } from '../i18n';
import type { LanFilter, LanFilterRate } from '../types';
import { addRates, filterDrops, mixedTotals, rateLine } from '../utils/lanObserverStats';
import { ATTIC, lanFilter, lanOverview, lanTraffic } from './viewpointFixtures';

const mocks = vi.hoisted(() => ({
  lanObservers: vi.fn(),
  lanFilterHistory: vi.fn(),
  lanObserverHistory: vi.fn(async () => []),
  lanTraffic: vi.fn(),
  lanPackets: vi.fn(async () => ({ packets: [], next_cursor: null })),
  getEventCategories: async () => [],
}));
vi.mock('../api', async (load) => ({ ...(await load<object>()), api: mocks }));

const NOW = Math.floor(Date.now() / 1000);
/** The 5 minutes up to `at`. */
const rate = (at: number, changes: Partial<LanFilterRate> = {}): LanFilterRate => ({
  data_source: 'lan_observer',
  bucket: at,
  start: at - 300,
  time: at,
  reset: null,
  switched: null,
  dry_run: false,
  dropped: 0,
  forged: 0,
  forged_dm: 0,
  air_gate: 0,
  ...changes,
});

/** Firmware without the two new rules. */
const OLDER: Parameters<typeof lanFilter>[0] = {
  totals: { forged: null, forged_dm: null, air_gate: null },
  forged: { listed: null, run: null, dm: null },
  rules: { senders: null, senders_max: null, texts: null, texts_max: null, cut: null },
  air_gate: { enabled: null, limit: null, no_limit: null, over: null },
};

async function show(filter: LanFilter | null, settings = {}) {
  const overview = lanOverview(settings);
  overview.observers[0].filter = filter && {
    data_source: 'lan_observer',
    received_at: NOW - 60,
    reported_at: null,
    data: filter,
  };
  mocks.lanObservers.mockResolvedValue(overview);
  render(
    <I18nProvider>
      <ConfirmProvider>
        <LanObserversView observerKey={ATTIC} contacts={[]} onOpen={() => {}} />
      </ConfirmProvider>
    </I18nProvider>
  );
  return screen.findByRole('region', { name: 'Packet filter' });
}
const rule = (id: string) => screen.getByTestId(`lan-filter-rule-${id}`).textContent;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.lanTraffic.mockResolvedValue(lanTraffic());
  mocks.lanFilterHistory.mockResolvedValue([]);
});

describe('the packet filter of an observer', () => {
  it('shows the two new rules with their settings', async () => {
    const section = await show(lanFilter());
    expect(rule('forged')).toContain('52 hashes listed, run 3');
    expect(rule('forged')).toContain('Dropped: 1,017');
    expect(rule('air_gate')).toContain('on, limit 10.5 % of an hour');
    expect(rule('air_gate')).toContain('Neighbours at the limit: 1');
    expect(rule('air_gate')).toContain('Dropped: 11');
    expect(section).toHaveTextContent('a repeater relays less than it hears');
  });

  it('shows what each rule dropped, the most first', async () => {
    const section = await show(lanFilter());
    const rows = within(within(section).getByTestId('lan-filter-drops')).getAllByRole('listitem');
    expect(rows.slice(0, 3).map((row) => row.textContent)).toEqual([
      'Rate limit1,200',
      'Made-up hops1,017',
      'Path-prefix block412',
    ]);
    // Everything but the exceptions, which were relayed.
    expect(section).toHaveTextContent('3,438');
    expect(section).toHaveTextContent('Relayed because of an exception: 900');
    expect(section).toHaveTextContent('Other rules that dropped nothing: 2');
  });

  it('counts direct messages apart from channel floods', async () => {
    const section = await show(lanFilter());
    expect(rule('forged')).toContain('Dropped: 1,017');
    expect(rule('forged')).toContain('Direct messages: on · Dropped: 230');
    expect(within(section).getByTestId('lan-filter-drops')).toHaveTextContent(
      'Made-up hops, direct messages230'
    );
  });

  it('says that direct messages are left alone', async () => {
    await show(lanFilter({ forged: { listed: 52, run: 3, dm: false }, totals: { forged_dm: 0 } }));
    expect(rule('forged')).toContain('Direct messages: off · Dropped: 0');
  });

  it('says unknown for firmware that has the rule but not the option', async () => {
    const section = await show(
      lanFilter({ forged: { listed: 52, run: 3, dm: null }, totals: { forged_dm: null } })
    );
    expect(rule('forged')).toContain('52 hashes listed, run 3');
    expect(rule('forged')).toMatch(/Direct messages: unknown$/);
    expect(within(section).getByTestId('lan-filter-drops')).not.toHaveTextContent(
      'direct messages'
    );
  });

  it('draws direct messages apart once some were dropped', async () => {
    mocks.lanFilterHistory.mockResolvedValue(
      [600, 300].map((ago, i) => rate(NOW - ago, { dropped: i * 9, forged_dm: i }))
    );
    const section = await show(lanFilter());
    await within(section).findByRole('img', {
      name: 'Dropped per hour, made-up hops, direct messages',
    });
    expect(
      within(section).queryByRole('img', { name: 'Dropped per hour, made-up hops' })
    ).not.toBeInTheDocument();
  });

  it('says how many sender and text rules there are', async () => {
    const section = await show(lanFilter());
    const counts = within(section).getByTestId('lan-filter-rule-counts');
    expect(counts).toHaveTextContent(/^Sender rules: 3 of 64 · Text rules: 12 of 64$/);
  });

  it('warns when not every rule could be tried', async () => {
    const rules = { senders: 60, senders_max: 64, texts: 64, texts_max: 64, cut: 1234 };
    const section = await show(lanFilter({ rules }));
    expect(within(section).getByTestId('lan-filter-rule-counts')).toHaveTextContent(
      'Messages for which not every rule could be tried: 1,234'
    );
  });

  it('says nothing of the number of rules for firmware that does not report it', async () => {
    const section = await show(lanFilter(OLDER));
    expect(within(section).queryByTestId('lan-filter-rule-counts')).not.toBeInTheDocument();
  });

  it('says off for an empty list and a gate that is off', async () => {
    await show(
      lanFilter({
        forged: { listed: 0, run: 3, dm: false },
        air_gate: { enabled: false, limit: 10, no_limit: false, over: 2 },
      })
    );
    expect(rule('forged')).toContain('off');
    expect(rule('forged')).not.toContain('run');
    expect(rule('air_gate')).toContain('off, limit 10 % of an hour');
    expect(rule('air_gate')).toContain('Neighbours at the limit: 2');
  });

  it('says no limit only when the observer said so', async () => {
    await show(lanFilter({ air_gate: { enabled: true, limit: null, no_limit: true, over: 0 } }));
    expect(rule('air_gate')).toContain('on, no limit set');
  });

  it('says the limit is unknown when it was not reported', async () => {
    await show(lanFilter({ air_gate: { enabled: true, limit: null, no_limit: null, over: null } }));
    expect(rule('air_gate')).toContain('on, limit unknown');
    expect(rule('air_gate')).toContain('Neighbours at the limit: unknown');
  });

  it('says unknown, never 0, for firmware without these counters', async () => {
    const section = await show(lanFilter(OLDER));
    for (const id of ['forged', 'air_gate']) {
      expect(rule(id)).toContain('unknown');
      expect(rule(id)).not.toMatch(/\d/);
    }
    expect(within(section).getByTestId('lan-filter-drops')).not.toHaveTextContent('Made-up hops');
  });

  it('says nowhere that something was dropped or saved in a dry run', async () => {
    mocks.lanFilterHistory.mockResolvedValue(
      [600, 300].map((ago) => rate(NOW - ago, { dry_run: true, dropped: 12, forged: 12 }))
    );
    const section = await show(lanFilter({ dryrun: true }));
    await within(section).findByRole('img', {
      name: 'Would have been dropped per hour, all rules',
    });
    expect(rule('forged')).toContain('(dry run)');
    expect(rule('forged')).toContain('Would have been dropped: 1,017');
    expect(section).toHaveTextContent('Send time it would have saved');
    expect(section).toHaveTextContent('Would have been dropped, by rule');
    expect(section).toHaveTextContent('Would have been relayed because of an exception: 900');
    expect(section).toHaveTextContent('Shaded: dry run.');
    expect(section).not.toHaveTextContent('Send time saved');
    expect(section).not.toHaveTextContent(/Dropped/);
    expect(section).not.toHaveTextContent('a repeater relays less than it hears');
  });

  it.each([
    [
      'off',
      { listed: 0, run: 3, dm: false },
      { enabled: false, limit: 10, no_limit: false, over: 0 },
    ],
    ['unknown', OLDER.forged!, OLDER.air_gate!],
  ])('has no line about relaying less with both rules %s', async (_name, forged, air_gate) => {
    const section = await show(lanFilter({ forged, air_gate }));
    expect(section).not.toHaveTextContent('a repeater relays less than it hears');
  });

  it('writes numbers as the language does', async () => {
    localStorage.setItem('rtfm-locale', 'nl');
    localStorage.setItem((await import('../i18n')).STORAGE_KEY, 'nl');
    const overview = lanOverview();
    overview.observers[0].filter = {
      data_source: 'lan_observer',
      received_at: NOW,
      reported_at: null,
      data: lanFilter(),
    };
    mocks.lanObservers.mockResolvedValue(overview);
    render(
      <I18nProvider>
        <ConfirmProvider>
          <LanObserversView observerKey={ATTIC} contacts={[]} onOpen={() => {}} />
        </ConfirmProvider>
      </I18nProvider>
    );
    await screen.findByRole('region', { name: 'Pakketfilter' });
    expect(rule('forged')).toContain('1.017');
    expect(rule('air_gate')).toContain('10,5');
  });

  it('asks for nothing while the switch is off, and says what to turn on', async () => {
    const section = await show(lanFilter(), { read_filter: false });
    expect(section).toHaveTextContent('Turn on Read filter statistics');
    expect(screen.queryByTestId('lan-filter-drops')).not.toBeInTheDocument();
    expect(mocks.lanFilterHistory).not.toHaveBeenCalled();
  });

  it('says what to type when nothing came in yet', async () => {
    const section = await show(null);
    expect(section).toHaveTextContent('set mqtt.filter.interval 60');
    expect(mocks.lanFilterHistory).not.toHaveBeenCalled();
  });

  it('draws what was dropped over time, and a new rule once it dropped something', async () => {
    mocks.lanFilterHistory.mockResolvedValue(
      [600, 300].map((ago, i) => rate(NOW - ago, { dropped: i * 9, forged: i }))
    );
    const section = await show(lanFilter());
    await within(section).findByRole('img', { name: 'Dropped per hour, all rules' });
    expect(
      within(section).getByRole('img', { name: 'Dropped per hour, made-up hops' })
    ).toBeInTheDocument();
    expect(
      within(section).queryByRole('img', { name: 'Dropped per hour, airtime gate' })
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.lanFilterHistory.mock.calls.map(([key, hours]) => [key, hours])).toContainEqual([
        ATTIC,
        24,
      ])
    );
    expect(section).not.toHaveTextContent('dry run');
  });

  it('says that the totals mix a dry run with real drops, also from before the chosen period', async () => {
    mocks.lanFilterHistory.mockImplementation(async (_key: string, hours: number) =>
      hours > 24
        ? [rate(NOW - 2 * 86400, { dry_run: true, dropped: 6 }), rate(NOW - 300)]
        : [rate(NOW - 300)]
    );
    await show(lanFilter({ dryrun: false, uptime_secs: 5 * 86400 }));
    expect(await screen.findByTestId('lan-filter-mixed')).toHaveTextContent(
      'These totals include packets counted in a dry run'
    );
  });

  it('says "may include" when that is all it knows', async () => {
    mocks.lanFilterHistory.mockResolvedValue([rate(NOW - 300, { switched: NOW - 600 })]);
    await show(lanFilter({ dryrun: false }));
    const line = await screen.findByTestId('lan-filter-mixed');
    expect(line).toHaveTextContent('These totals may include packets counted in a dry run');
  });

  it('asks only for what is new when it looks again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mocks.lanFilterHistory.mockResolvedValue([rate(NOW - 600), rate(NOW - 300)]);
      const section = await show(lanFilter());
      await within(section).findByRole('img', { name: 'Dropped per hour, all rules' });
      mocks.lanFilterHistory.mockClear();
      await act(() => vi.advanceTimersByTimeAsync(300_000));
      expect(mocks.lanFilterHistory.mock.calls).toContainEqual([
        ATTIC,
        24,
        expect.anything(),
        NOW - 300,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('rateLine', () => {
  it('goes on while nothing is missing', () => {
    expect(rateLine([rate(300, { dropped: 5 }), rate(600, { dropped: 7 })], 'dropped')).toEqual({
      points: [
        { time: 300, value: 5 },
        { time: 600, value: 7 },
      ],
      shaded: [],
    });
  });

  it('has a gap where reports did not compare', () => {
    const { points } = rateLine([rate(300), rate(1200)], 'dropped');
    expect(points.map(({ value }) => value)).toEqual([0, null, 0]);
  });

  it('has a gap where the counters started over inside a bucket', () => {
    const { points } = rateLine(
      [rate(300), rate(600, { reset: 450 }), rate(900, { reset: 450 })],
      'dropped'
    );
    expect(points.map(({ value }) => value)).toEqual([0, null, 0, 0]);
  });

  it('has a gap where the dry run went on or off, and marks the dry run', () => {
    const dry = [false, true, true, false];
    const { points, shaded } = rateLine(
      dry.map((dry_run, i) => rate(300 * (i + 1), { dry_run, dropped: 6 })),
      'dropped'
    );
    expect(points.map(({ value }) => value)).toEqual([6, null, 6, 6, null, 6]);
    expect(shaded).toEqual([[300, 900]]);
  });

  it('leaves out what was not reported', () => {
    expect(rateLine([rate(300, { forged: null })], 'forged')).toEqual({ points: [], shaded: [] });
  });
});

describe('mixedTotals', () => {
  const report = lanFilter({ dryrun: false, uptime_secs: 5000 });
  const dry = rate(9000, { dry_run: true, dropped: 6 });
  const real = rate(9000, { dropped: 6 });
  const inDry = { ...report, dryrun: true };

  it('is sure when the other kind counted drops after the last start over', () => {
    expect(mixedTotals([dry, rate(9300)], report, 10_000)).toBe('sure');
    expect(mixedTotals([real], inDry, 10_000)).toBe('sure');
  });

  it('is only possible when the drops cannot be told apart', () => {
    // A dry run too short for a point of its own.
    expect(mixedTotals([rate(9300, { switched: 9200 })], report, 10_000)).toBe('maybe');
    // Drops from before or after a start over in the same stretch.
    expect(mixedTotals([{ ...dry, reset: 8900 }], report, 10_000)).toBe('maybe');
  });

  it.each([
    ['nothing changed', [real], report],
    ['the dry run counted nothing', [{ ...dry, dropped: 0 }, real], report],
    ['nothing was dropped before the dry run', [rate(9000)], inDry],
    ['its drops were not reported', [{ ...dry, dropped: null }], report],
    ['it is unknown which it is now', [dry], { ...report, dryrun: null }],
    [
      'its statistics were cleared since',
      [{ ...dry, switched: 9000 }, rate(9600, { reset: 9300, switched: 9000 })],
      report,
    ],
    ['it restarted since', [dry, rate(9300, { switched: 9100 })], { ...report, uptime_secs: 500 }],
  ])('is not so when %s', (_name, rates, now) => {
    expect(mixedTotals(rates, now, 10_000)).toBeNull();
  });
});

describe('addRates', () => {
  it('replaces the last bucket and drops what is too old', () => {
    const known = [rate(300), rate(600), rate(900, { dropped: 1 })];
    const newer = [rate(900, { dropped: 2 }), rate(1200)];
    expect(addRates(known, newer, 900, 500)).toEqual([known[1], ...newer]);
  });
});

describe('filterDrops', () => {
  it('leaves out exceptions and what was not reported', () => {
    const { totals } = lanFilter();
    const none = Object.fromEntries(Object.keys(totals).map((key) => [key, null]));
    expect(
      filterDrops({
        ...(none as typeof totals),
        ...{ hops: 2, forged: 3, allow: 9, data_source: 'lan_observer' },
      })
    ).toBe(5);
    expect(filterDrops(none as typeof totals)).toBeNull();
  });
});
