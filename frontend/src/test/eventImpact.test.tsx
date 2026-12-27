import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { ImpactDialog } from '../components/eventLog/ImpactDialog';
import {
  impactDifference,
  impactLabel,
  impactLength,
  impactUnit,
  impactValue,
} from '../eventMarks/impactLabels';
import { resetEventStoreForTests } from '../eventMarks/store';
import { translate } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventImpact, EventMark, ImpactMetric, ImpactResult, ImpactSide } from '../types';

const T0 = 1_760_000_400;
const DAY = 86400;

const event = {
  id: 7,
  category_id: 1,
  title: 'New antenna',
  note: null,
  starts_at: T0,
  ends_at: null,
  subject_type: 'install',
  subject_key: null,
  subject_name: null,
  hidden: false,
} as unknown as EventMark;

const NOISE: ImpactMetric = {
  id: 'own:noise_floor:',
  source: 'own',
  key: 'noise_floor',
  channel: null,
  kind: 'hour',
};

const side = (start: number, median: number, count = 72): ImpactSide => ({
  start,
  end: start + 3 * DAY,
  count,
  median,
  q1: median - 1,
  q3: median + 1,
  points: [
    [start + 1800, median],
    [start + 5400, median],
  ],
});

const answer = (metrics: string[], days: number, result: Partial<ImpactResult>): EventImpact => ({
  event,
  days,
  now: T0 + 10 * DAY,
  metrics: [NOISE],
  results: metrics.map((metric) => ({
    metric,
    min_points: 12,
    before: side(T0 - 3 * DAY, -110),
    during: null,
    after: side(T0, -100),
    difference: 10,
    reason: null,
    cut: [],
    ...result,
  })),
  other_events: [{ ...event, id: 8, title: 'Storm', starts_at: T0 + DAY }],
  other_total: 1,
  radios_differ: false,
});

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetEventStoreForTests();
  vi.spyOn(api, 'getEventMarks').mockResolvedValue({ items: [], total: 0 });
  vi.spyOn(api, 'getEventCategories').mockResolvedValue([]);
});

function open(result: Partial<ImpactResult> = {}) {
  const read = vi
    .spyOn(api, 'getEventImpact')
    .mockImplementation(async (_id, days, metrics) => answer(metrics, days, result));
  render(
    <I18nProvider>
      <ImpactDialog event={event} onClose={() => {}} />
    </I18nProvider>
  );
  return read;
}

describe('Before and after', () => {
  it('ticks nothing and shows no result until the user picks a value', async () => {
    const read = open();
    expect(await screen.findByText('Tick a value to compare.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Noise floor' })).not.toBeChecked();
    expect(screen.queryByTestId('impact-result')).toBeNull();
    expect(read.mock.calls[0].slice(0, 3)).toEqual([7, 3, []]);
    expect(screen.getByText(/a difference, not a cause/)).toBeInTheDocument();
    expect(within(screen.getByTestId('impact-others')).getByText('Storm')).toBeInTheDocument();
  });

  it('shows median, middle half, points and the difference', async () => {
    const read = open();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Noise floor' }));
    const result = await screen.findByTestId('impact-result');
    expect(read).toHaveBeenLastCalledWith(7, 3, [NOISE.id], expect.anything());
    const before = within(result).getByTestId('impact-before');
    expect(before).toHaveTextContent('-110.0 dBm');
    expect(before).toHaveTextContent('-111.0 dBm to -109.0 dBm');
    expect(before).toHaveTextContent('Hours72');
    expect(within(result).getByTestId('impact-difference')).toHaveTextContent(/\+10\.0 dB(?!m)/);
    expect(within(result).queryByTestId('impact-during')).toBeNull();
  });

  it('says that no comparison is made, and shows no difference', async () => {
    open({ reason: 'too_few', difference: null, cut: ['future'] });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Noise floor' }));
    const result = await screen.findByTestId('impact-result');
    expect(within(result).getByTestId('impact-no-difference')).toHaveTextContent(
      'No comparison: too few points. Each side needs at least 12.'
    );
    expect(within(result).queryByTestId('impact-difference')).toBeNull();
    expect(result).toHaveTextContent('Shortened: the after window would reach into the future.');
  });

  it('shows the period apart and an event that still runs without an after', async () => {
    open({ reason: 'running', difference: null, after: null, during: side(T0, -60) });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Noise floor' }));
    const result = await screen.findByTestId('impact-result');
    expect(within(result).getByTestId('impact-during')).toHaveTextContent('-60.0 dBm');
    expect(within(result).getByTestId('impact-after')).toHaveTextContent('No data');
    expect(result).toHaveTextContent('the event is still going on');
  });

  it('asks again for another window', async () => {
    const read = open();
    fireEvent.change(await screen.findByLabelText('Window on each side'), {
      target: { value: '7' },
    });
    await waitFor(() => expect(read).toHaveBeenLastCalledWith(7, 7, [], expect.anything()));
  });
});

describe('Names and numbers', () => {
  const t = (key: string, vars?: Record<string, string | number>) =>
    translate({ en } as never, 'en', key, vars);

  const value = (source: ImpactMetric['source'], key: string, extra?: Partial<ImpactMetric>) => ({
    id: `${source}:${key}:`,
    source,
    key,
    channel: null,
    kind: 'reading' as const,
    ...extra,
  });

  it('signs a difference, also a small one', () => {
    expect(impactDifference(NOISE, -0.01, t)).toBe('0.0 dB');
    expect(impactDifference(NOISE, -2, t)).toBe('-2.0 dB');
    expect(impactDifference(NOISE, 2, t)).toBe('+2.0 dB');
  });

  it('gives the difference of two dBm levels in dB, and the levels in dBm', () => {
    for (const metric of [
      NOISE,
      value('repeater_telemetry', 'noise_floor_dbm'),
      value('repeater_telemetry', 'last_rssi_dbm'),
      value('snmp', 'noise_floor'),
      value('snmp', 'last_rssi'),
      value('snmp', 'wifi_rssi'),
    ]) {
      expect(impactValue(metric, -110)).toBe('-110.0 dBm');
      expect(impactDifference(metric, -3, t)).toBe('-3.0 dB');
    }
  });

  it('gives the difference of two percentages in percentage points', () => {
    for (const metric of [
      value('own', 'tx_airtime', { kind: 'hour' }),
      value('own', 'rx_airtime', { kind: 'hour' }),
      value('repeater_telemetry', 'airtime_seconds', { kind: 'rate' }),
      value('contact_telemetry', 'humidity', { channel: 1 }),
    ]) {
      expect(impactValue(metric, 40)).toBe('40.00 %');
      expect(impactDifference(metric, 1.65, t)).toBe('+1.65 percentage points');
      expect(impactDifference(metric, -0.001, t)).toBe('0.00 percentage points');
    }
  });

  it('keeps a difference of temperatures in degrees', () => {
    const temperature = value('contact_telemetry', 'temperature', { channel: 1 });
    expect(impactDifference(temperature, -1.5, t)).toBe('-1.5 °C');
  });

  it('keeps the minus of a fall smaller than one', () => {
    const battery: ImpactMetric = { ...NOISE, id: 'own:battery:', key: 'battery' };
    expect(impactDifference(battery, -0.13, t)).toBe('-0.13 V');
    expect(impactDifference(battery, -0.001, t)).toBe('0.00 V');
    expect(impactDifference(battery, 0.13, t)).toBe('+0.13 V');
    expect(impactDifference(NOISE, -0.5, t)).toBe('-0.5 dB');
  });

  it('writes a length in days and hours', () => {
    expect(impactLength(3 * DAY, t)).toBe('3 d');
    expect(impactLength(DAY + 3600, t)).toBe('1 d 1 h');
    expect(impactLength(5 * 3600, t)).toBe('5 h');
  });

  it('names node values with where they come from', () => {
    const node = (key: string, kind: ImpactMetric['kind']): ImpactMetric => ({
      id: key,
      source: 'repeater_telemetry',
      key,
      channel: null,
      kind,
    });
    expect(impactLabel(node('recv_errors', 'rate'), t)).toBe('Receive errors per hour (telemetry)');
    expect(impactLabel(node('airtime_seconds', 'rate'), t)).toBe(
      'TX airtime (share of the time) (telemetry)'
    );
    expect(impactUnit(node('airtime_seconds', 'rate'))).toBe('%');
    expect(impactUnit(node('battery_volts', 'reading'))).toBe('V');
  });
});
