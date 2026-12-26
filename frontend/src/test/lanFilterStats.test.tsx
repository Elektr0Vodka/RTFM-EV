import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LanObserversView } from '../components/lanObservers/LanObserversView';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { I18nProvider } from '../i18n';
import type { LanFilter, LanFilterSample } from '../types';
import { dropRates, filterDrops } from '../utils/lanObserverStats';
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
const sample = (at: number, changes: Partial<LanFilterSample> = {}): LanFilterSample => ({
  data_source: 'lan_observer',
  received_at: at,
  uptime_secs: at,
  boot_id: 1,
  dropped: 0,
  forged: 0,
  air_gate: 0,
  ...changes,
});

/** Firmware without the two new rules. */
const OLDER: Partial<LanFilter> & { totals: Partial<LanFilter['totals']> } = {
  totals: { forged: null, air_gate: null },
  forged: { listed: null, run: null },
  air_gate: { enabled: null, limit: null, no_limit: null, over: null },
};

async function show(filter: LanFilter | null, settings = {}) {
  const overview = lanOverview(settings);
  overview.observers[0].filter = filter && {
    received_at: NOW - 60,
    reported_at: null,
    data: filter,
  };
  mocks.lanObservers.mockResolvedValue(overview);
  render(
    <I18nProvider>
      <ConfirmProvider>
        <LanObserversView observerKey={ATTIC} onOpen={() => {}} />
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
      'Rate-limit drops1,200',
      'Made-up hops drops1,017',
      'Path-prefix block drops412',
    ]);
    // Everything but the exceptions, which were relayed.
    expect(section).toHaveTextContent('3,208');
    expect(section).toHaveTextContent('Relayed because of an exception: 900');
    expect(section).toHaveTextContent('Other rules that dropped nothing: 2');
  });

  it('says off for an empty list and a gate that is off', async () => {
    await show(
      lanFilter({
        forged: { listed: 0, run: 3 },
        air_gate: { enabled: false, limit: 10, no_limit: false, over: 2 },
      })
    );
    expect(rule('forged')).toContain('off');
    expect(rule('forged')).not.toContain('run');
    expect(rule('air_gate')).toContain('off, limit 10 % of an hour');
    expect(rule('air_gate')).toContain('Neighbours at the limit: 2');
  });

  it('says no limit only when the observer said so', async () => {
    await show(
      lanFilter({ air_gate: { enabled: true, limit: null, no_limit: true, over: 0 } })
    );
    expect(rule('air_gate')).toContain('on, no limit set');
  });

  it('says the limit is unknown when it was not reported', async () => {
    await show(
      lanFilter({ air_gate: { enabled: true, limit: null, no_limit: null, over: null } })
    );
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

  it('says that nothing is dropped in a dry run', async () => {
    const section = await show(lanFilter({ dryrun: true }));
    expect(section).toHaveTextContent('dry run');
    expect(rule('forged')).toContain('dry run, nothing is dropped');
  });

  it('writes numbers as the language does', async () => {
    localStorage.setItem('rtfm-locale', 'nl');
    localStorage.setItem((await import('../i18n')).STORAGE_KEY, 'nl');
    const overview = lanOverview();
    overview.observers[0].filter = { received_at: NOW, reported_at: null, data: lanFilter() };
    mocks.lanObservers.mockResolvedValue(overview);
    render(
      <I18nProvider>
        <ConfirmProvider>
          <LanObserversView observerKey={ATTIC} onOpen={() => {}} />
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
      [900, 600, 300].map((ago, i) => sample(NOW - ago, { dropped: i * 9, forged: i }))
    );
    const section = await show(lanFilter());
    await within(section).findByRole('img', { name: 'Dropped per hour, all rules' });
    expect(within(section).getByRole('img', { name: 'Dropped per hour, made-up hops' })).toBeInTheDocument();
    expect(
      within(section).queryByRole('img', { name: 'Dropped per hour, airtime gate' })
    ).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.lanFilterHistory.mock.calls[0].slice(0, 2)).toEqual([ATTIC, 24]));
  });
});

describe('dropRates', () => {
  it('is per hour, between two reports', () => {
    expect(
      dropRates([sample(0, { dropped: 10 }), sample(1800, { dropped: 40 })], 'dropped')
    ).toEqual([{ time: 1800, value: 60 }]);
  });

  it.each([
    ['a lower counter (statistics cleared)', { dropped: 3 }],
    ['a lower uptime', { dropped: 90, uptime_secs: 5 }],
    // Down for long enough that uptime and counter are both higher again.
    ['another boot', { dropped: 90, uptime_secs: 9000, boot_id: 2 }],
    ['a clock that was set back', { dropped: 90, received_at: 500 }],
  ])('has no point for %s, and goes on after it', (_name, changes) => {
    const second = sample(1600, changes);
    const third = { ...second, received_at: 5200, dropped: second.dropped! + 7 };
    const found = dropRates([sample(1000, { dropped: 40 }), second, third], 'dropped');
    expect(found.map(({ time }) => time)).toEqual([5200]);
    expect(found[0].value).toBeGreaterThan(0);
    expect(found[0].value).toBeLessThan(8);
  });

  it('has no points for a counter that was never reported', () => {
    const samples = [0, 300, 600].map((at) => sample(at, { forged: null }));
    expect(dropRates(samples, 'forged')).toEqual([]);
  });

  it('does not take the first report after an update as a jump from 0', () => {
    const samples = [sample(0, { forged: null }), sample(300, { forged: 500, boot_id: 2 })];
    expect(dropRates(samples, 'forged')).toEqual([]);
  });
});

describe('filterDrops', () => {
  it('leaves out exceptions and what was not reported', () => {
    const { totals } = lanFilter();
    const none = Object.fromEntries(Object.keys(totals).map((key) => [key, null]));
    expect(filterDrops({ ...(none as typeof totals), hops: 2, forged: 3, allow: 9 })).toBe(5);
    expect(filterDrops(none as typeof totals)).toBeNull();
  });
});
