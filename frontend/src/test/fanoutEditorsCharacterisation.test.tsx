// Characterisation tests for the per-type fanout editors, written before
// SettingsFanoutSection was split into settings/fanout/. They pin the editor
// behaviour that fanoutSection.test.tsx covers only lightly: webhook headers,
// the Apprise format preview and markdown toggle, the Home Assistant topic
// prefix, the scope pill list and deleting an integration.
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SettingsFanoutSection } from '../components/settings/SettingsFanoutSection';
import type { Channel, FanoutConfig, HealthStatus } from '../types';

vi.mock('../api', () => ({
  api: {
    getFanoutConfigs: vi.fn(),
    createFanoutConfig: vi.fn(),
    updateFanoutConfig: vi.fn(),
    deleteFanoutConfig: vi.fn(),
    getChannels: vi.fn(),
    getContacts: vi.fn(),
    getSettings: vi.fn(),
    getRadioConfig: vi.fn(),
    getObserverPollObservers: vi.fn(),
  },
}));

import { api } from '../api';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const mockedApi = vi.mocked(api);

const health: HealthStatus = {
  status: 'connected',
  radio_connected: true,
  radio_initializing: false,
  connection_info: 'Serial: /dev/ttyUSB0',
  database_size_mb: 1.2,
  oldest_undecrypted_timestamp: null,
  fanout_statuses: {},
};

function cfg(partial: Partial<FanoutConfig> & Pick<FanoutConfig, 'id' | 'type'>): FanoutConfig {
  return {
    name: partial.id,
    enabled: true,
    config: {},
    scope: { messages: 'all', raw_packets: 'none' },
    sort_order: 0,
    created_at: 1000,
    ...partial,
  };
}

function renderSection() {
  return render(<SettingsFanoutSection health={health} onHealthRefresh={vi.fn(async () => {})} />);
}

async function openEditor(name: string) {
  const group = await screen.findByRole('group', { name: `Integration ${name}` });
  fireEvent.click(within(group).getByRole('button', { name: 'Edit' }));
  await screen.findByText('← Back to list');
}

function lastUpdate() {
  const calls = mockedApi.updateFanoutConfig.mock.calls;
  return calls[calls.length - 1][1] as Partial<FanoutConfig>;
}

beforeEach(() => {
  vi.clearAllMocks();
  confirmMock.mockReset().mockResolvedValue(true);
  mockedApi.getFanoutConfigs.mockResolvedValue([]);
  mockedApi.getChannels.mockResolvedValue([]);
  mockedApi.getContacts.mockResolvedValue([]);
  mockedApi.getSettings.mockResolvedValue({
    tracked_telemetry_repeaters: [],
  } as unknown as Awaited<ReturnType<typeof api.getSettings>>);
  mockedApi.getRadioConfig.mockResolvedValue({
    public_key: 'aa'.repeat(32),
    name: 'TestNode',
  } as unknown as Awaited<ReturnType<typeof api.getRadioConfig>>);
  mockedApi.updateFanoutConfig.mockImplementation(async (id, update) =>
    cfg({ id, type: 'webhook', ...(update as Partial<FanoutConfig>) })
  );
});

describe('fanout editors (characterisation)', () => {
  it('webhook editor saves url, method and valid JSON headers', async () => {
    mockedApi.getFanoutConfigs.mockResolvedValue([
      cfg({
        id: 'wh-1',
        type: 'webhook',
        name: 'Hook',
        config: { url: 'https://a.example/x', method: 'POST', headers: {} },
      }),
    ]);
    renderSection();
    await openEditor('Hook');

    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'https://b.example/y' } });
    fireEvent.change(screen.getByLabelText('HTTP method'), { target: { value: 'PUT' } });
    fireEvent.change(screen.getByLabelText('Extra headers (JSON)'), {
      target: { value: '{"X-Test": "1"}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save as enabled' }));

    await waitFor(() => expect(mockedApi.updateFanoutConfig).toHaveBeenCalled());
    const update = lastUpdate();
    expect(update.config).toMatchObject({
      url: 'https://b.example/y',
      method: 'PUT',
      headers: { 'X-Test': '1' },
    });
  });

  it('webhook editor reports invalid and non-object header JSON', async () => {
    mockedApi.getFanoutConfigs.mockResolvedValue([
      cfg({ id: 'wh-1', type: 'webhook', name: 'Hook', config: { url: '', headers: {} } }),
    ]);
    renderSection();
    await openEditor('Hook');

    const headers = screen.getByLabelText('Extra headers (JSON)');
    fireEvent.change(headers, { target: { value: '{not json' } });
    expect(screen.getByText('Invalid JSON')).toBeInTheDocument();
    fireEvent.change(headers, { target: { value: '[1, 2]' } });
    expect(screen.getByText('Must be a JSON object')).toBeInTheDocument();
    fireEvent.change(headers, { target: { value: '{}' } });
    expect(screen.queryByText('Must be a JSON object')).not.toBeInTheDocument();
    expect(screen.queryByText('Invalid JSON')).not.toBeInTheDocument();
  });

  it('apprise preview renders the markdown default and switches to plain text', async () => {
    mockedApi.getFanoutConfigs.mockResolvedValue([
      cfg({ id: 'ap-1', type: 'apprise', name: 'Notify', config: { urls: 'json://x' } }),
    ]);
    renderSection();
    await openEditor('Notify');

    // Markdown is on by default: rendered and raw previews for DM and channel.
    expect(screen.getAllByText('Rendered (Discord, Slack, Telegram)')).toHaveLength(2);
    expect(screen.getAllByText('Raw (email, SMS)')).toHaveLength(2);
    expect(
      screen.getByText('**DM:** Alice: hello world **via:** [`2a`, `3b`]')
    ).toBeInTheDocument();
    const boldDm = screen.getAllByText('DM:').find((el) => el.tagName === 'STRONG');
    expect(boldDm).toBeDefined();
    expect(screen.getAllByText('2a').some((el) => el.tagName === 'CODE')).toBe(true);

    fireEvent.click(screen.getByLabelText(/Markdown formatting/));

    expect(screen.queryByText('Rendered (Discord, Slack, Telegram)')).not.toBeInTheDocument();
    expect(screen.getAllByText('Preview')).toHaveLength(2);
    expect(screen.getByText('DM: Alice: hello world via: [2a, 3b]')).toBeInTheDocument();
    expect(screen.getByText('#general: Alice: hello world via: [2a, 3b]')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save as enabled' }));
    await waitFor(() => expect(mockedApi.updateFanoutConfig).toHaveBeenCalled());
    expect(lastUpdate().config).toMatchObject({
      markdown_format: false,
      body_format_dm: 'DM: {sender_name}: {text} via: [{hops}]',
      body_format_channel: '{channel_name}: {sender_name}: {text} via: [{hops}]',
    });
  });

  it('apprise custom DM format updates the preview and resets to default', async () => {
    mockedApi.getFanoutConfigs.mockResolvedValue([
      cfg({ id: 'ap-1', type: 'apprise', name: 'Notify', config: { urls: 'json://x' } }),
    ]);
    renderSection();
    await openEditor('Notify');

    fireEvent.change(screen.getByLabelText('DM format'), {
      target: { value: '_{sender_name}_ says {text}' },
    });
    expect(screen.getByText('_Alice_ says hello world')).toBeInTheDocument();
    expect(screen.getAllByText('Alice').some((el) => el.tagName === 'EM')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Reset DM format to default' }));
    expect(
      screen.getByText('**DM:** Alice: hello world **via:** [`2a`, `3b`]')
    ).toBeInTheDocument();
  });

  it('home assistant topic prefix changes every summarised topic', async () => {
    mockedApi.getFanoutConfigs.mockResolvedValue([
      cfg({ id: 'ha-1', type: 'mqtt_ha', name: 'HA', config: { broker_host: 'h' } }),
    ]);
    renderSection();
    await openEditor('HA');

    expect(await screen.findByText('meshcore/aaaaaaaaaaaa/health')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Topic prefix'), { target: { value: 'home' } });
    expect(screen.getByText('home/aaaaaaaaaaaa/health')).toBeInTheDocument();
    expect(screen.getByText('home/aaaaaaaaaaaa/events/message')).toBeInTheDocument();
    // A blank prefix falls back to meshcore.
    fireEvent.change(screen.getByLabelText('Topic prefix'), { target: { value: '  ' } });
    expect(screen.getByText('meshcore/aaaaaaaaaaaa/health')).toBeInTheDocument();
  });

  it('scope "only" lists channels, filters by search and saves the picked keys', async () => {
    const channels: Channel[] = [
      { key: 'K1', name: '#alpha' } as Channel,
      { key: 'K2', name: '#beta' } as Channel,
    ];
    mockedApi.getChannels.mockResolvedValue(channels);
    mockedApi.getFanoutConfigs.mockResolvedValue([
      cfg({ id: 'wh-1', type: 'webhook', name: 'Hook', config: { url: 'https://x' } }),
    ]);
    renderSection();
    await openEditor('Hook');

    fireEvent.click(screen.getByLabelText(/Only listed/));
    expect(await screen.findByText('#alpha')).toBeInTheDocument();
    expect(screen.getByText('#beta')).toBeInTheDocument();

    const search = screen.getAllByPlaceholderText(/Search/i)[0];
    fireEvent.change(search, { target: { value: 'bet' } });
    expect(screen.queryByText('#alpha')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('#beta'));

    fireEvent.click(screen.getByRole('button', { name: 'Save as enabled' }));
    await waitFor(() => expect(mockedApi.updateFanoutConfig).toHaveBeenCalled());
    expect(JSON.stringify(lastUpdate().scope)).toContain('K2');
    expect(JSON.stringify(lastUpdate().scope)).not.toContain('K1');
  });

  it('delete asks for confirmation, deletes and returns to the list', async () => {
    mockedApi.getFanoutConfigs.mockResolvedValueOnce([
      cfg({ id: 'wh-1', type: 'webhook', name: 'Hook', config: { url: 'https://x' } }),
    ]);
    mockedApi.deleteFanoutConfig.mockResolvedValue(undefined as never);
    renderSection();
    await openEditor('Hook');

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mockedApi.deleteFanoutConfig).toHaveBeenCalledWith('wh-1'));
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Delete "Hook"? This cannot be undone.' })
    );
    await waitFor(() => expect(screen.queryByText('← Back to list')).not.toBeInTheDocument());
  });

  it('delete does nothing when the confirmation is cancelled', async () => {
    confirmMock.mockResolvedValue(false);
    mockedApi.getFanoutConfigs.mockResolvedValue([
      cfg({ id: 'wh-1', type: 'webhook', name: 'Hook', config: { url: 'https://x' } }),
    ]);
    renderSection();
    await openEditor('Hook');

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(mockedApi.deleteFanoutConfig).not.toHaveBeenCalled();
    expect(screen.getByText('← Back to list')).toBeInTheDocument();
  });
});
