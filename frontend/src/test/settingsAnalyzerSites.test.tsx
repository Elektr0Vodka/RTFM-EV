import { DEFAULT_SOUND_EVENTS } from '../lib/soundEvents';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsDatabaseSection } from '../components/settings/SettingsDatabaseSection';
import type { AppSettings } from '../types';

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock('../api', () => ({
  api: {
    runMaintenance: vi.fn(),
    downloadBackupUrl: () => './api/backup/download',
    downloadUpstreamExportUrl: () => './api/backup/download/upstream',
    saveBackup: vi.fn(),
  },
}));
vi.mock('../components/ui/sonner', () => ({
  toast: { error: toastError, success: vi.fn() },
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

function renderSection(appSettings: AppSettings, onSave = vi.fn().mockResolvedValue(undefined)) {
  render(
    <SettingsDatabaseSection
      appSettings={appSettings}
      health={null}
      onSaveAppSettings={onSave}
      onHealthRefresh={vi.fn().mockResolvedValue(undefined)}
    />
  );
  return { onSave };
}

describe('SettingsDatabaseSection analyzer sites editor', () => {
  beforeEach(() => {
    toastError.mockReset();
  });

  it('saves the analyzer for route checks and packet lookups', async () => {
    const { onSave } = renderSection(
      makeSettings({ analyzer_url: 'https://meshcore-analyzer.eu' })
    );

    const input = screen.getByLabelText('Analyzer for route checks and packet lookups');
    expect(input).toHaveValue('https://meshcore-analyzer.eu');
    fireEvent.change(input, { target: { value: ' https://analyzer.example.org ' } });
    fireEvent.blur(input);

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({ analyzer_url: 'https://analyzer.example.org' })
    );
  });

  it('adds a valid analyzer site and persists it', async () => {
    const { onSave } = renderSection(makeSettings());

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'mc-radar' } });
    fireEvent.change(screen.getByLabelText('Node URL template'), {
      target: { value: 'https://mc-radar.woodwar.com/node/{pubkey}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add analyzer site' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [
          {
            name: 'mc-radar',
            node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}',
            packet_url_template: null,
          },
        ],
      })
    );
    expect(screen.getByText('mc-radar')).toBeInTheDocument();
  });

  it('adds an analyzer site with a channel template and persists it', async () => {
    const { onSave } = renderSection(makeSettings());

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'mc-analyzer' } });
    fireEvent.change(screen.getByLabelText('Node URL template'), {
      target: { value: 'https://meshcore-analyzer.eu/#node?id={pubkey}' },
    });
    fireEvent.change(screen.getByLabelText('Channel URL template (optional)'), {
      target: { value: 'https://meshcore-analyzer.eu/#channels?channel={name}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add analyzer site' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [
          {
            name: 'mc-analyzer',
            node_url_template: 'https://meshcore-analyzer.eu/#node?id={pubkey}',
            packet_url_template: null,
            channel_url_template: 'https://meshcore-analyzer.eu/#channels?channel={name}',
          },
        ],
      })
    );
  });

  it('preserves the channel template when editing the node URL', async () => {
    const { onSave } = renderSection(
      makeSettings({
        analyzer_sites: [
          {
            name: 'cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
            packet_url_template: null,
            channel_url_template: 'https://cornmeister.nl/#channels?channel={name}',
          },
        ],
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit analyzer site cornmeister' }));
    fireEvent.change(screen.getByLabelText('Edit node URL for cornmeister'), {
      target: { value: 'https://cornmeister.nl/#node?id={pubkey}&tab=details' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save analyzer site cornmeister' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [
          {
            name: 'cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}&tab=details',
            packet_url_template: null,
            channel_url_template: 'https://cornmeister.nl/#channels?channel={name}',
          },
        ],
      })
    );
  });

  it('rejects a channel template with neither {name} nor {channel}', () => {
    const { onSave } = renderSection(makeSettings());

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'bad' } });
    fireEvent.change(screen.getByLabelText('Node URL template'), {
      target: { value: 'https://example.com/node/{pubkey}' },
    });
    fireEvent.change(screen.getByLabelText('Channel URL template (optional)'), {
      target: { value: 'https://example.com/channels' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add analyzer site' }));

    expect(toastError).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('rejects a node template missing the {pubkey} placeholder', () => {
    const { onSave } = renderSection(makeSettings());

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'bad' } });
    fireEvent.change(screen.getByLabelText('Node URL template'), {
      target: { value: 'https://example.com/node' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add analyzer site' }));

    expect(toastError).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('rejects a non-http node template', () => {
    const { onSave } = renderSection(makeSettings());

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'bad' } });
    fireEvent.change(screen.getByLabelText('Node URL template'), {
      target: { value: 'javascript:alert({pubkey})' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add analyzer site' }));

    expect(toastError).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('edits a configured analyzer site inline and persists the change', async () => {
    const { onSave } = renderSection(
      makeSettings({
        analyzer_sites: [
          {
            name: 'cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
            packet_url_template: null,
          },
        ],
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit analyzer site cornmeister' }));
    fireEvent.change(screen.getByLabelText('Edit name for cornmeister'), {
      target: { value: 'cornmeister-nl' },
    });
    fireEvent.change(screen.getByLabelText('Edit node URL for cornmeister'), {
      target: { value: 'https://cornmeister.nl/#node?id={pubkey}&tab=details' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save analyzer site cornmeister' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        analyzer_sites: [
          {
            name: 'cornmeister-nl',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}&tab=details',
            packet_url_template: null,
          },
        ],
      })
    );
    expect(screen.getByText('cornmeister-nl')).toBeInTheDocument();
  });

  it('rejects an inline edit whose node template drops the {pubkey} placeholder', () => {
    const { onSave } = renderSection(
      makeSettings({
        analyzer_sites: [
          {
            name: 'cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
            packet_url_template: null,
          },
        ],
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit analyzer site cornmeister' }));
    fireEvent.change(screen.getByLabelText('Edit node URL for cornmeister'), {
      target: { value: 'https://cornmeister.nl/#node' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save analyzer site cornmeister' }));

    expect(toastError).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('cancels an inline edit without persisting', () => {
    const { onSave } = renderSection(
      makeSettings({
        analyzer_sites: [
          {
            name: 'cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
            packet_url_template: null,
          },
        ],
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit analyzer site cornmeister' }));
    fireEvent.change(screen.getByLabelText('Edit name for cornmeister'), {
      target: { value: 'changed' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel editing analyzer site cornmeister' })
    );

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('cornmeister')).toBeInTheDocument();
    expect(screen.queryByText('changed')).not.toBeInTheDocument();
  });

  it('removes a configured analyzer site', async () => {
    const { onSave } = renderSection(
      makeSettings({
        analyzer_sites: [
          {
            name: 'cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
            packet_url_template: null,
          },
        ],
      })
    );

    expect(screen.getByText('cornmeister')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove analyzer site cornmeister' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ analyzer_sites: [] }));
  });
});
