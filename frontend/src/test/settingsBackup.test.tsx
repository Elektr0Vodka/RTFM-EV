import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SettingsDatabaseSection } from '../components/settings/SettingsDatabaseSection';
import { api } from '../api';
import { toast } from '../components/ui/sonner';
import type { AppSettings } from '../types';

function baseSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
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
    registry_sync_url: '',
    wordlist_sync_url: '',
    analyzer_sites: [],
    backup_to_path_enabled: false,
    backup_destination_path: '',
    backup_schedule_enabled: false,
    backup_schedule_interval_hours: 24,
    backup_schedule_keep: 7,
    ...overrides,
  } as AppSettings;
}

afterEach(() => vi.restoreAllMocks());

describe('SettingsDatabaseSection backup', () => {
  it('renders a download link pointing at the backup endpoint', () => {
    render(
      <SettingsDatabaseSection
        appSettings={baseSettings()}
        health={null}
        onSaveAppSettings={vi.fn().mockResolvedValue(undefined)}
        onHealthRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );
    const link = screen.getByRole('link', { name: /download backup/i });
    expect(link.getAttribute('href')).toBe(api.downloadBackupUrl());
  });

  it('renders a download link for the original Remote Terminal export', () => {
    render(
      <SettingsDatabaseSection
        appSettings={baseSettings()}
        health={null}
        onSaveAppSettings={vi.fn().mockResolvedValue(undefined)}
        onHealthRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );
    const link = screen.getByRole('link', { name: /download for original remote terminal/i });
    expect(link.getAttribute('href')).toBe(api.downloadUpstreamExportUrl());
  });

  it('shows the server reason and starts no download when there is no room', async () => {
    const reason = 'Not enough free space for the backup: it needs about 900 MB.';
    const check = vi.spyOn(api, 'checkBackupDownload').mockRejectedValue(new Error(reason));
    const error = vi.spyOn(toast, 'error');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    render(
      <SettingsDatabaseSection
        appSettings={baseSettings()}
        health={null}
        onSaveAppSettings={vi.fn().mockResolvedValue(undefined)}
        onHealthRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );
    fireEvent.click(screen.getByRole('link', { name: /download backup/i }));
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith('Download failed', { description: reason })
    );
    expect(check).toHaveBeenCalledWith(false);
    expect(click).not.toHaveBeenCalled();
  });

  it('starts the download when there is room', async () => {
    const check = vi.spyOn(api, 'checkBackupDownload').mockResolvedValue({ ok: true });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked.push(this.getAttribute('href') ?? '');
    });
    render(
      <SettingsDatabaseSection
        appSettings={baseSettings()}
        health={null}
        onSaveAppSettings={vi.fn().mockResolvedValue(undefined)}
        onHealthRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );
    fireEvent.click(screen.getByRole('link', { name: /download for original remote terminal/i }));
    await waitFor(() => expect(clicked).toEqual([api.downloadUpstreamExportUrl()]));
    expect(check).toHaveBeenCalledWith(true);
  });

  it('calls saveBackup when the server button is clicked (toggle on + path set)', () => {
    const saveSpy = vi.spyOn(api, 'saveBackup').mockResolvedValue({
      path: '/mnt/b/x.db',
      size_bytes: 10,
      timestamp: 't',
    });
    render(
      <SettingsDatabaseSection
        appSettings={baseSettings({
          backup_to_path_enabled: true,
          backup_destination_path: '/mnt/b',
        })}
        health={null}
        onSaveAppSettings={vi.fn().mockResolvedValue(undefined)}
        onHealthRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /back up to server now/i }));
    expect(saveSpy).toHaveBeenCalled();
  });
});
