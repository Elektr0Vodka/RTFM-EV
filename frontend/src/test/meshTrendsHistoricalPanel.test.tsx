import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { StatisticsResponse } from '../types';

const { getStatistics } = vi.hoisted(() => ({ getStatistics: vi.fn() }));
vi.mock('../api', () => ({
  api: { getStatistics, getNewNodes: () => new Promise(() => {}) },
}));

import { MeshTrendsHistoricalPanel } from '../components/MeshTrendsHistoricalPanel';

function stats(over: Partial<StatisticsResponse> = {}): StatisticsResponse {
  return {
    busiest_channels_24h: [
      { channel_key: 'AA'.repeat(16), channel_name: 'general', message_count: 1234 },
    ],
    contact_count: 11,
    repeater_count: 3,
    channel_count: 5,
    total_packets: 2000,
    decrypted_packets: 1500,
    undecrypted_packets: 500,
    total_dms: 25,
    total_channel_messages: 80,
    total_outgoing: 12,
    contacts_heard: { last_hour: 1, last_24_hours: 4, last_week: 9 },
    repeaters_heard: { last_hour: 0, last_24_hours: 2, last_week: 3 },
    known_channels_active: { last_hour: 1, last_24_hours: 3, last_week: 5 },
    path_hash_width_24h: {
      total_packets: 0,
      single_byte: 0,
      double_byte: 0,
      triple_byte: 0,
      single_byte_pct: 0,
      double_byte_pct: 0,
      triple_byte_pct: 0,
    },
    region_scope_24h: {
      total_messages: 400,
      scoped_messages: 40,
      scoped_pct: 10,
      false_positive_floor: 0,
      total_senders: 20,
      scoped_senders: 5,
      scoped_senders_pct: 25,
    },
    packets_per_hour_72h: [],
    noise_floor_24h: {
      sample_interval_seconds: 300,
      coverage_seconds: 0,
      latest_noise_floor_dbm: null,
      latest_timestamp: null,
      samples: [],
    },
    mqtt_brokers: [],
    ...over,
  };
}

beforeEach(() => {
  getStatistics.mockReset();
});

describe('MeshTrendsHistoricalPanel', () => {
  it('shows a loading note first, then the counts from the server', async () => {
    getStatistics.mockResolvedValue(stats());
    render(<MeshTrendsHistoricalPanel />);
    expect(screen.getByText(/Loading statistics/)).toBeInTheDocument();

    expect(await screen.findByText('Network')).toBeInTheDocument();
    expect(screen.getByText('11')).toBeInTheDocument();
    expect(screen.getByText('2000')).toBeInTheDocument();
    expect(screen.getByText('1500')).toBeInTheDocument();
    expect(screen.queryByText(/Loading statistics/)).not.toBeInTheDocument();
  });

  it('shows an error message when the statistics cannot be loaded', async () => {
    getStatistics.mockRejectedValue(new Error('down'));
    render(<MeshTrendsHistoricalPanel />);
    expect(await screen.findByText('Failed to load statistics.')).toBeInTheDocument();
  });

  it('shows the activity table with a column per time window', async () => {
    getStatistics.mockResolvedValue(stats());
    render(<MeshTrendsHistoricalPanel />);
    await screen.findByText('Network');
    const heardRow = screen.getByText('Contacts heard').closest('tr') as HTMLElement;
    expect(
      within(heardRow)
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['Contacts heard', '1', '4', '9']);
    expect(screen.getByRole('columnheader', { name: '24h' })).toBeInTheDocument();
  });

  it('shows region scope as fractions with a percentage when it is meaningful', async () => {
    getStatistics.mockResolvedValue(stats());
    render(<MeshTrendsHistoricalPanel />);
    expect(await screen.findByText(/40 of 400/)).toHaveTextContent('40 of 400 (10.0%)');
    expect(screen.getByText(/5 of 20/)).toHaveTextContent('5 of 20 (25.0%)');
  });

  it('withholds the percentage when scoped traffic is within the noise floor', async () => {
    getStatistics.mockResolvedValue(
      stats({
        region_scope_24h: {
          total_messages: 400,
          scoped_messages: 2,
          scoped_pct: 0.5,
          false_positive_floor: 3,
          total_senders: 20,
          scoped_senders: 0,
          scoped_senders_pct: 0,
        },
      })
    );
    render(<MeshTrendsHistoricalPanel />);
    const line = await screen.findByText(/2 of 400/);
    expect(line).not.toHaveTextContent('%');
    expect(screen.getByText(/at or below the estimated false-positive floor/)).toBeInTheDocument();
  });

  it('says so when no channel messages were heard', async () => {
    getStatistics.mockResolvedValue(
      stats({
        region_scope_24h: {
          total_messages: 0,
          scoped_messages: 0,
          scoped_pct: 0,
          false_positive_floor: 0,
          total_senders: 0,
          scoped_senders: 0,
          scoped_senders_pct: 0,
        },
      })
    );
    render(<MeshTrendsHistoricalPanel />);
    expect(
      await screen.findByText('No channel messages heard in the last 24 hours.')
    ).toBeInTheDocument();
  });

  it('explains an empty path hash width and renders the chart once packets were parsed', async () => {
    getStatistics.mockResolvedValue(stats());
    const { unmount } = render(<MeshTrendsHistoricalPanel />);
    await screen.findByText('Network');
    expect(screen.getByText(/Parsed stored raw packets from the last 24 hours: 0/)).toBeVisible();
    expect(screen.getByText('No path data in the last 24 hours.')).toBeInTheDocument();
    unmount();

    getStatistics.mockResolvedValue(
      stats({
        path_hash_width_24h: {
          total_packets: 60,
          single_byte: 30,
          double_byte: 20,
          triple_byte: 10,
          single_byte_pct: 50,
          double_byte_pct: 33.3,
          triple_byte_pct: 16.7,
        },
      })
    );
    render(<MeshTrendsHistoricalPanel />);
    expect(
      await screen.findByText(/Parsed stored raw packets from the last 24 hours: 60/)
    ).toBeInTheDocument();
    expect(screen.queryByText('No path data in the last 24 hours.')).not.toBeInTheDocument();
  });

  it('covers the three noise floor cases: none, one and several samples', async () => {
    const nf = (samples: { timestamp: number; noise_floor_dbm: number }[]) =>
      stats({
        noise_floor_24h: {
          sample_interval_seconds: 300,
          coverage_seconds: 0,
          latest_noise_floor_dbm: samples.length
            ? samples[samples.length - 1].noise_floor_dbm
            : null,
          latest_timestamp: samples.length ? samples[samples.length - 1].timestamp : null,
          samples,
        },
      });
    getStatistics.mockResolvedValue(nf([]));
    const first = render(<MeshTrendsHistoricalPanel />);
    expect(await screen.findByText(/No noise floor samples collected yet/)).toBeInTheDocument();
    first.unmount();

    getStatistics.mockResolvedValue(nf([{ timestamp: 1_700_000_000, noise_floor_dbm: -111 }]));
    const second = render(<MeshTrendsHistoricalPanel />);
    expect(await screen.findByText(/Only one sample so far \(-111 dBm\)/)).toBeInTheDocument();
    expect(screen.getByText(/Latest reading: -111 dBm/)).toBeInTheDocument();
    second.unmount();

    getStatistics.mockResolvedValue(
      nf([
        { timestamp: 1_700_000_000, noise_floor_dbm: -111 },
        { timestamp: 1_700_000_300, noise_floor_dbm: -109 },
      ])
    );
    render(<MeshTrendsHistoricalPanel />);
    expect(await screen.findByText(/Latest reading: -109 dBm/)).toBeInTheDocument();
    expect(screen.queryByText(/Only one sample/)).not.toBeInTheDocument();
  });

  it('shows MQTT brokers with their status, last error and queue', async () => {
    getStatistics.mockResolvedValue(
      stats({
        mqtt_brokers: [
          {
            config_id: 'a',
            name: 'eu.broker',
            type: 'mqtt_community',
            status: 'connected',
            last_error: null,
            messages_published: 5,
            publish_failures: 0,
            reconnects: 1,
          },
          {
            config_id: 'b',
            name: 'bad.broker',
            type: 'mqtt_private',
            status: 'error',
            last_error: 'auth failed',
            messages_published: 0,
            publish_failures: 3,
            reconnects: 0,
            queued: 4,
            queue_dropped: 2,
          },
        ],
      })
    );
    render(<MeshTrendsHistoricalPanel />);
    const bad = (await screen.findByText('bad.broker')).closest('tr') as HTMLElement;
    expect(within(bad).getByText('Error')).toBeInTheDocument();
    expect(within(bad).getByText(/auth failed/)).toBeInTheDocument();
    expect(within(bad).getByText('4 waiting, 2 dropped')).toBeInTheDocument();
    const ok = screen.getByText('eu.broker').closest('tr') as HTMLElement;
    expect(within(ok).getByText('Connected')).toBeInTheDocument();
  });

  it('lists the busiest channels section only when there are channels', async () => {
    getStatistics.mockResolvedValue(stats({ busiest_channels_24h: [] }));
    const first = render(<MeshTrendsHistoricalPanel />);
    await screen.findByText('Network');
    expect(screen.queryByRole('heading', { name: /Busiest channels/i })).not.toBeInTheDocument();
    first.unmount();

    getStatistics.mockResolvedValue(stats());
    render(<MeshTrendsHistoricalPanel />);
    expect(await screen.findByRole('heading', { name: 'Busiest channels (24h)' })).toBeVisible();
  });
});
