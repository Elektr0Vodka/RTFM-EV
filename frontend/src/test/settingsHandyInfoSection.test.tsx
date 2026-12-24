import { DEFAULT_SOUND_EVENTS } from '../lib/soundEvents';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsHandyInfoSection } from '../components/settings/SettingsHandyInfoSection';
import type { AppSettings } from '../types';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const { toastSuccess, toastError, toastInfo } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock('../components/ui/sonner', () => ({
  toast: { success: toastSuccess, error: toastError, info: toastInfo },
}));

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    max_radio_contacts: 200,
    auto_decrypt_dm_on_advert: false,
    advert_retention_days: 30,
    raw_packet_retention_days: 0,
    retention_prune_interval_hours: 24,
    telemetry_retention_days: 30,
    telemetry_max_rows_per_node: 1000,
    link_signal_retention_days: 30,
    link_edge_retention_days: 365,
    packet_reception_retention_days: 2,
    device_history_retention_days: 0,
    relay_history_retention_days: 365,
    advert_paths_per_contact: 10,
    noise_floor_retention_days: 0,
    battery_retention_days: 0,
    airtime_retention_days: 0,
    message_retention_days: 0,
    last_message_times: {},
    advert_interval: 0,
    last_advert_time: 0,
    flood_scope: '',
    known_regions: [],
    blocked_keys: [],
    blocked_names: [],
    hidden_hop_widths: [],
    hide_malformed: false,
    ollama_enabled: false,
    ollama_base_url: 'http://localhost:11434',
    ollama_model: '',
    sidebar_section_order: [],
    sidebar_tool_order: [],
    sidebar_favorites_order: [],
    sidebar_hidden: { sections: [], tools: [], favorites: [] },
    sidebar_favorite_sort_orders: {
      channels: 'recent',
      companions: 'recent',
      repeaters: 'recent',
      rooms: 'recent',
      sensors: 'recent',
    },
    contact_groups: [],
    packet_feed_sort: 'oldest',
    packet_history_sort: 'oldest',
    mesh_health_page_size: 50,
    date_time_format: 'auto',
    battery_chemistry: 'lipo',
    packet_group_by_content: false,
    map_home_mode: 'auto',
    map_home_lat: null,
    map_home_lon: null,
    map_home_zoom: null,
    discovery_blocked_types: [],
    tracked_telemetry_repeaters: [],
    tracked_telemetry_contacts: [],
    auto_resend_channel: false,
    telemetry_interval_hours: 8,
    telemetry_routed_hourly: false,
    telemetry_schedule_minute: -1,
    send_gap_seconds: 5,
    show_mention_ticker: true,
    sound_events: DEFAULT_SOUND_EVENTS,
    mention_sound_volume: 80,
    mention_sound_custom: null,
    auto_add_mentioned_channels: false,
    chat_parse_pubkeys: false,
    chat_parse_coordinates: false,
    chat_url_previews: false,
    chat_linkify_urls: true,
    registry_sync_url: '',
    region_sync_url: '',
    wordlist_sync_url: '',
    analyzer_sites: [],
    handy_info: { overrides: {}, custom: [] },
    team_beacon: { enabled: false, channel_key: '', interval_seconds: 240 },
    external_map_enabled: false,
    external_map_sync_url: '',
    analyzer_url: 'https://meshcore-analyzer.eu',
    external_map_sync_interval_hours: 0,
    external_map_source: 'meshcore_map',
    backup_to_path_enabled: false,
    backup_destination_path: '',
    backup_schedule_enabled: false,
    backup_schedule_interval_hours: 24,
    backup_schedule_keep: 7,
    brand_name: '',
    brand_hidden: false,
    brand_icon: '',
    openhop_api_url: null,
    openhop_api_token: null,
    ...overrides,
  };
}

const writeText = vi.fn();

function renderSection(
  appSettings: AppSettings | null,
  onSave = vi.fn().mockResolvedValue(undefined)
) {
  render(<SettingsHandyInfoSection appSettings={appSettings} onSaveAppSettings={onSave} />);
  return { onSave };
}

describe('SettingsHandyInfoSection', () => {
  beforeEach(() => {
    toastSuccess.mockReset();
    toastError.mockReset();
    toastInfo.mockReset();
    writeText.mockReset();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders analyzer and sync entries on the Configure tab', () => {
    renderSection(makeSettings());
    expect(screen.getByText('Cornmeister')).toBeInTheDocument();
    expect(screen.getByText('MC-Radar')).toBeInTheDocument();
    expect(screen.getByText('Region scopes')).toBeInTheDocument();
    expect(screen.getByText('Channel registry')).toBeInTheDocument();
  });

  it('shows reference and new links on the Links tab', async () => {
    renderSection(makeSettings());
    await userEvent.click(screen.getByRole('tab', { name: 'Links' }));
    expect(screen.getByText('Dutch mesh settings')).toBeInTheDocument();
    expect(screen.getByText('DMC channel browser')).toBeInTheDocument();
    expect(screen.getByText('Region list (meshwiki)')).toBeInTheDocument();
    expect(screen.getByText('MeshCore.io')).toBeInTheDocument();
    expect(screen.getByText('meshcore-info.eu')).toBeInTheDocument();
    expect(document.querySelector('a[href="https://meshcore-info.eu/"]')).not.toBeNull();
    expect(screen.getByText('Awesome MeshCore')).toBeInTheDocument();
    expect(
      document.querySelector('a[href="https://github.com/samuk/awesome-meshcore"]')
    ).not.toBeNull();
    expect(screen.getByText('Triangulator')).toBeInTheDocument();
    expect(screen.getByText('Zweerbericht')).toBeInTheDocument();
  });

  it('flags a built-in link for the Knowledge Base', async () => {
    const { onSave } = renderSection(makeSettings());
    await userEvent.click(screen.getByRole('tab', { name: 'Links' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Add Triangulator to the Knowledge Base' })
    );
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        handy_info: { overrides: { 'link-triangulator': { kb: true } }, custom: [] },
      })
    );
  });

  it('keeps the Knowledge Base flag when a custom link is edited', async () => {
    const { onSave } = renderSection(
      makeSettings({
        handy_info: {
          overrides: {},
          custom: [
            {
              id: 'c1',
              group: 'links',
              category: 'tools',
              label: 'My KB',
              url: 'https://kb.example',
              kb: true,
            },
          ],
        },
      })
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Links' }));
    expect(
      screen.getByRole('button', { name: 'Remove My KB from the Knowledge Base' })
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Edit My KB' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0].handy_info;
    expect(saved.custom[0]).toMatchObject({ id: 'c1', label: 'My KB', kb: true });
  });

  it('copies an analyzer node template to the clipboard', async () => {
    renderSection(makeSettings());
    fireEvent.click(screen.getByRole('button', { name: 'Copy Cornmeister URL' }));
    expect(writeText).toHaveBeenCalledWith('https://cornmeister.nl/#node?id={pubkey}');
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
  });

  it('applies an analyzer preset by appending to analyzer_sites', async () => {
    const { onSave } = renderSection(makeSettings());
    fireEvent.click(screen.getByRole('button', { name: 'Apply MC-Radar' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [
          {
            name: 'MC-Radar',
            node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}',
            packet_url_template: 'https://mc-radar.woodwar.com/packet/{hash}',
            channel_url_template: 'https://mc-radar.woodwar.com/group-messages?channel={name}',
            node_api_url_template: null,
            resolution_enabled: false,
          },
        ],
      })
    );
  });

  it('applies the on8ar preset with both node and packet templates', async () => {
    const { onSave } = renderSection(makeSettings());
    fireEvent.click(screen.getByRole('button', { name: 'Apply on8ar' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [
          {
            name: 'on8ar',
            node_url_template: 'https://analyzer.on8ar.eu/#/nodes/{pubkey}',
            packet_url_template: 'https://analyzer.on8ar.eu/#/packets/{hash}',
            channel_url_template: 'https://analyzer.on8ar.eu/#/channels/{name}',
            node_api_url_template: null,
            resolution_enabled: false,
          },
        ],
      })
    );
  });

  it('marks an already-configured analyzer as added and disabled', () => {
    const { onSave } = renderSection(
      makeSettings({
        analyzer_sites: [
          {
            name: 'Cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
            packet_url_template: null,
            node_api_url_template: 'https://cornmeister.nl/api/nodes/{pubkey}/detail',
            resolution_enabled: false,
          },
        ],
      })
    );
    const applyButton = screen.getByRole('button', { name: 'Apply Cornmeister' });
    expect(applyButton).toBeDisabled();
    expect(applyButton).toHaveTextContent('Added');
    fireEvent.click(applyButton);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('applies a sync URL into an empty field', async () => {
    const { onSave } = renderSection(makeSettings({ region_sync_url: '' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply Region scopes' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        region_sync_url: 'https://meshcore-analyzer.eu/api/regions/scopes',
      })
    );
  });

  it('confirms before overwriting a different existing sync URL', async () => {
    const confirmSpy = confirmMock.mockReset().mockResolvedValue(true);
    const { onSave } = renderSection(
      makeSettings({ registry_sync_url: 'https://example.com/other.json' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply Channel registry' }));
    expect(confirmSpy).toHaveBeenCalled();
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        registry_sync_url: 'https://meshcore-analyzer.eu/api/channels',
      })
    );
  });

  it('does not overwrite when the confirm is cancelled', async () => {
    const confirmSpy = confirmMock.mockReset().mockResolvedValue(false);
    const { onSave } = renderSection(
      makeSettings({ registry_sync_url: 'https://example.com/other.json' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply Channel registry' }));
    expect(confirmSpy).toHaveBeenCalled();
    await act(async () => {});
    expect(onSave).not.toHaveBeenCalled();
  });

  it('hides a built-in entry through the overlay', async () => {
    confirmMock.mockReset().mockResolvedValue(true);
    const { onSave } = renderSection(makeSettings());
    fireEvent.click(screen.getByRole('button', { name: 'Hide MC-Radar' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        handy_info: { overrides: { 'analyzer-mc-radar': { hidden: true } }, custom: [] },
      })
    );
  });

  it('does not render a hidden built-in entry', () => {
    renderSection(
      makeSettings({
        handy_info: { overrides: { 'analyzer-mc-radar': { hidden: true } }, custom: [] },
      })
    );
    expect(screen.queryByText('MC-Radar')).not.toBeInTheDocument();
    expect(screen.getByText('Cornmeister')).toBeInTheDocument();
  });

  it('adds a custom link through the dialog', async () => {
    const { onSave } = renderSection(makeSettings());
    await userEvent.click(screen.getByRole('tab', { name: 'Links' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'My Site' } });
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'https://my.example' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const arg = onSave.mock.calls[onSave.mock.calls.length - 1][0];
    expect(arg.handy_info.custom).toHaveLength(1);
    expect(arg.handy_info.custom[0]).toMatchObject({
      group: 'links',
      category: 'community',
      label: 'My Site',
      url: 'https://my.example',
      apply_kind: null,
    });
  });

  it('edits a built-in analyzer channel template through the dialog', async () => {
    const { onSave } = renderSection(makeSettings());
    await userEvent.click(screen.getByRole('button', { name: 'Edit MC-Radar' }));
    fireEvent.change(screen.getByLabelText(/Channel URL template/), {
      target: { value: 'https://mc-radar.woodwar.com/group-messages?channel={name}&obs=1' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const arg = onSave.mock.calls[onSave.mock.calls.length - 1][0];
    expect(arg.handy_info.overrides['analyzer-mc-radar']).toEqual({
      channel_url_template: 'https://mc-radar.woodwar.com/group-messages?channel={name}&obs=1',
    });
  });

  it('rejects an analyzer channel template with no placeholder through the dialog', async () => {
    const { onSave } = renderSection(makeSettings());
    await userEvent.click(screen.getByRole('button', { name: 'Edit MC-Radar' }));
    fireEvent.change(screen.getByLabelText(/Channel URL template/), {
      target: { value: 'https://mc-radar.woodwar.com/group-messages' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalled();
  });

  it('rejects a custom link with a non-http URL', async () => {
    const { onSave } = renderSection(makeSettings());
    await userEvent.click(screen.getByRole('tab', { name: 'Links' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Bad' } });
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'javascript:alert(1)' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalled();
  });

  it('resets the overlay to defaults', async () => {
    confirmMock.mockReset().mockResolvedValue(true);
    const { onSave } = renderSection(
      makeSettings({
        handy_info: { overrides: { 'analyzer-mc-radar': { hidden: true } }, custom: [] },
      })
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Links' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({ handy_info: { overrides: {}, custom: [] } })
    );
  });
});

describe('SettingsHandyInfoSection name resolution opt-in (plan 16)', () => {
  const cornSite = {
    name: 'Cornmeister',
    node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
    packet_url_template: null,
    channel_url_template: 'https://cornmeister.nl/#channels?channel={name}',
    node_api_url_template: 'https://cornmeister.nl/api/nodes/{pubkey}/detail',
    resolution_enabled: false,
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enables name resolution after confirmation and persists it on the site', async () => {
    confirmMock.mockReset().mockResolvedValue(true);
    const { onSave } = renderSection(makeSettings({ analyzer_sites: [cornSite] }));
    const box = screen.getByRole('checkbox', { name: 'Name resolution via Cornmeister' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(confirmMock).toHaveBeenCalled();
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [{ ...cornSite, resolution_enabled: true }],
      })
    );
  });

  it('offers resolution on a site applied before the preset had an API template', async () => {
    // Applied before plan 16: the stored site has no API template, the
    // Cornmeister preset now does. Enabling copies the template onto the site.
    confirmMock.mockReset().mockResolvedValue(true);
    const legacy = { ...cornSite, node_api_url_template: null };
    const { onSave } = renderSection(makeSettings({ analyzer_sites: [legacy] }));
    expect(screen.queryByText(/No node API template/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Name resolution via Cornmeister' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [{ ...cornSite, resolution_enabled: true }],
      })
    );
  });

  it('does not enable name resolution when the confirmation is cancelled', async () => {
    confirmMock.mockReset().mockResolvedValue(false);
    const { onSave } = renderSection(makeSettings({ analyzer_sites: [cornSite] }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Name resolution via Cornmeister' }));
    await act(async () => {});
    expect(onSave).not.toHaveBeenCalled();
  });

  it('explains when an applied analyzer has no node API template', () => {
    const radar = {
      name: 'MC-Radar',
      node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}',
      packet_url_template: null,
      channel_url_template: 'https://mc-radar.woodwar.com/group-messages?channel={name}',
    };
    renderSection(makeSettings({ analyzer_sites: [radar] }));
    expect(screen.getByText(/No node API template/)).toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: 'Name resolution via MC-Radar' })
    ).not.toBeInTheDocument();
  });
});
