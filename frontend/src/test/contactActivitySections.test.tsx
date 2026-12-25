import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  ActivityChartsSection,
  ChannelAttributionWarning,
  MessageStatsSection,
  MostActiveChannelsSection,
} from '../components/contactInfo/ContactActivitySections';
import type { TFn } from '../i18n/I18nProvider';
import { translate, type Catalog } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import type { ContactActiveRoom, ContactAnalytics } from '../types';

// The zoomable recharts chart needs real layout; a stand-in shows what it is given.
vi.mock('../components/charts/ZoomableChart', () => ({
  ZoomableChart: ({ title, ariaLabel }: { title: string; ariaLabel: string }) => (
    <div role="img" aria-label={ariaLabel} data-testid="zoomable-chart" data-title={title} />
  ),
}));

const t: TFn = (key, params) =>
  translate({ en: en as unknown as Catalog, nl: {}, de: {} }, 'en', key, params);

const PUBLIC_KEY = '8B3387E9C5CDEA6AC9E5EDBAA115CD72';

describe('ChannelAttributionWarning', () => {
  it('shows the keyed warning by default', () => {
    render(<ChannelAttributionWarning t={t} />);
    expect(screen.getByText(t('contact_attribution_warning_keyed'))).toBeInTheDocument();
  });

  it('shows the name-only warning with the alias note when asked', () => {
    render(<ChannelAttributionWarning t={t} nameOnly includeAliasNote />);
    expect(
      screen.getByText(t('contact_attribution_warning_named') + t('contact_attribution_alias_note'))
    ).toBeInTheDocument();
  });
});

describe('MessageStatsSection', () => {
  it('shows direct and channel counts with a thousands separator', () => {
    render(<MessageStatsSection t={t} dmMessageCount={1234} channelMessageCount={56} />);
    expect(screen.getByText(t('contact_messages'))).toBeInTheDocument();
    expect(screen.getByText(t('contact_direct_messages'))).toBeInTheDocument();
    expect(screen.getByText((1234).toLocaleString())).toBeInTheDocument();
    expect(screen.getByText(t('contact_channel_messages'))).toBeInTheDocument();
    expect(screen.getByText('56')).toBeInTheDocument();
  });

  it('leaves out the direct count when direct messages are hidden', () => {
    render(
      <MessageStatsSection
        t={t}
        dmMessageCount={9}
        channelMessageCount={3}
        showDirectMessages={false}
      />
    );
    expect(screen.queryByText(t('contact_direct_messages'))).not.toBeInTheDocument();
    expect(screen.getByText(t('contact_channel_messages'))).toBeInTheDocument();
  });

  it('renders nothing when there are no messages to show', () => {
    const { container } = render(
      <MessageStatsSection
        t={t}
        dmMessageCount={5}
        channelMessageCount={0}
        showDirectMessages={false}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('MostActiveChannelsSection', () => {
  const channels: ContactActiveRoom[] = [
    { channel_key: PUBLIC_KEY.toLowerCase(), channel_name: 'Public', message_count: 1200 },
    { channel_key: 'AA'.repeat(16), channel_name: 'hiking', message_count: 1 },
    { channel_key: 'BB'.repeat(16), channel_name: '#ops', message_count: 7 },
  ];

  it('lists the channels, adding # to private names but not to Public or names with one', () => {
    render(<MostActiveChannelsSection t={t} channels={channels} />);
    expect(screen.getByText('Public')).toBeInTheDocument();
    expect(screen.getByText('#hiking')).toBeInTheDocument();
    expect(screen.getByText('#ops')).toBeInTheDocument();
    expect(screen.getByText('1 msg')).toBeInTheDocument();
    expect(screen.getByText('7 msgs')).toBeInTheDocument();
  });

  it('opens a channel by click and by keyboard when a handler is given', () => {
    const onNavigateToChannel = vi.fn();
    render(
      <MostActiveChannelsSection
        t={t}
        channels={channels}
        onNavigateToChannel={onNavigateToChannel}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '#hiking' }));
    expect(onNavigateToChannel).toHaveBeenLastCalledWith('AA'.repeat(16));
    fireEvent.keyDown(screen.getByRole('button', { name: '#ops' }), { key: 'Enter' });
    expect(onNavigateToChannel).toHaveBeenLastCalledWith('BB'.repeat(16));
  });

  it('shows plain text, not buttons, without a handler', () => {
    render(<MostActiveChannelsSection t={t} channels={channels} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders nothing for an empty list', () => {
    const { container } = render(<MostActiveChannelsSection t={t} channels={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ActivityChartsSection', () => {
  function analytics(overrides: Partial<ContactAnalytics> = {}): ContactAnalytics {
    return {
      lookup_type: 'contact',
      name: 'Alice',
      contact: null,
      name_first_seen_at: null,
      name_history: [],
      dm_message_count: 0,
      channel_message_count: 0,
      includes_direct_messages: true,
      most_active_rooms: [],
      advert_paths: [],
      advert_frequency: null,
      nearest_repeaters: [],
      hourly_activity: [
        {
          bucket_start: 1_700_000_000,
          last_24h_count: 0,
          last_week_average: 0,
          all_time_average: 0,
        },
        {
          bucket_start: 1_700_003_600,
          last_24h_count: 2,
          last_week_average: 1,
          all_time_average: 1,
        },
      ],
      weekly_activity: [
        { bucket_start: 1_700_000_000, message_count: 0 },
        { bucket_start: 1_700_600_000, message_count: 4 },
      ],
      ...overrides,
    } as ContactAnalytics;
  }

  it('renders nothing without analytics', () => {
    const { container } = render(<ActivityChartsSection analytics={null} ready t={t} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when every bucket is zero', () => {
    const empty = analytics({
      hourly_activity: [
        { bucket_start: 1, last_24h_count: 0, last_week_average: 0, all_time_average: 0 },
      ],
      weekly_activity: [{ bucket_start: 1, message_count: 0 }],
    });
    const { container } = render(<ActivityChartsSection analytics={empty} ready t={t} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows an hourly and a weekly chart with their labels and the help text', () => {
    render(<ActivityChartsSection analytics={analytics()} ready t={t} />);
    expect(screen.getByText(t('contact_messages_per_hour'))).toBeInTheDocument();
    expect(screen.getByText(t('contact_messages_per_week'))).toBeInTheDocument();
    expect(screen.getByRole('img', { name: t('a11y_messages_per_hour') })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: t('a11y_messages_per_week') })).toBeInTheDocument();
    expect(
      screen.getAllByTestId('zoomable-chart').map((c) => c.getAttribute('data-title'))
    ).toEqual([t('a11y_messages_per_hour'), t('a11y_messages_per_week')]);
    expect(
      screen.getByText(new RegExp(t('contact_hourly_lines_help').slice(0, 20)))
    ).toBeInTheDocument();
  });

  it('shows only the weekly chart when the hours have no activity', () => {
    render(
      <ActivityChartsSection
        analytics={analytics({
          hourly_activity: [
            { bucket_start: 1, last_24h_count: 0, last_week_average: 0, all_time_average: 0 },
          ],
        })}
        ready
        t={t}
      />
    );
    expect(screen.queryByText(t('contact_messages_per_hour'))).not.toBeInTheDocument();
    expect(screen.getByText(t('contact_messages_per_week'))).toBeInTheDocument();
  });

  it('adds the name-only note when direct messages are not included', () => {
    render(
      <ActivityChartsSection
        analytics={analytics({ includes_direct_messages: false })}
        ready
        t={t}
      />
    );
    expect(
      screen.getByText(/Name-only analytics include channel messages only/)
    ).toBeInTheDocument();
  });

  it('reserves the chart space without drawing it while the pane is not ready', () => {
    render(<ActivityChartsSection analytics={analytics()} ready={false} t={t} />);
    expect(screen.getByRole('img', { name: t('a11y_messages_per_hour') })).toBeInTheDocument();
    expect(screen.queryByTestId('zoomable-chart')).not.toBeInTheDocument();
  });
});
