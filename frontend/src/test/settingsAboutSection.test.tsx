import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsAboutSection } from '../components/settings/SettingsAboutSection';
import type { UpdateStatus } from '../types';
import { appReload } from '../utils/appReload';

const useUpdateStatusMock = vi.fn();
vi.mock('../hooks/useUpdateStatus', () => ({
  useUpdateStatus: () => useUpdateStatusMock(),
}));

const refreshMock = vi.fn();

/** Wrap a status value in the hook's return shape. */
function mockStatus(status: UpdateStatus | null, refreshing = false) {
  useUpdateStatusMock.mockReturnValue({ status, refresh: refreshMock, refreshing });
}

const health = {
  status: 'ok',
  radio_connected: true,
  radio_initializing: false,
  connection_info: 'Serial: /dev/ttyUSB0',
  app_info: { version: '3.2.0-test', commit_hash: 'deadbeef' },
  database_size_mb: 1.2,
  oldest_undecrypted_timestamp: null,
  fanout_statuses: {},
} as const;

describe('SettingsAboutSection', () => {
  beforeEach(() => {
    useUpdateStatusMock.mockReset();
    refreshMock.mockReset();
    refreshMock.mockResolvedValue(null);
  });

  it('reloads the app from its own button, for an installed app without one', () => {
    mockStatus(null);
    const reload = vi.spyOn(appReload, 'now').mockImplementation(() => {});
    render(<SettingsAboutSection health={health} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reload app' }));

    expect(reload).toHaveBeenCalledTimes(1);
    reload.mockRestore();
  });

  it('renders the debug support snapshot link', () => {
    mockStatus(null);
    render(<SettingsAboutSection health={health} />);
    const link = screen.getByRole('link', { name: /Open debug support snapshot/i });
    expect(link).toHaveAttribute('href', './api/debug?anonymize=true');
  });

  it('links the commit hash to its GitHub commit', () => {
    mockStatus(null);
    render(<SettingsAboutSection health={health} />);
    const link = screen.getByRole('link', { name: 'deadbeef' });
    expect(link).toHaveAttribute('href', 'https://github.com/Elektr0Vodka/RTFM-EV/commit/deadbeef');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('renders the fork changelog (Changelog-EV) link', () => {
    mockStatus(null);
    render(<SettingsAboutSection health={health} />);
    const link = screen.getByRole('link', { name: 'Changelog-EV' });
    expect(link).toHaveAttribute(
      'href',
      'https://github.com/Elektr0Vodka/RTFM-EV/blob/main/CHANGELOG-DMC-EV.md'
    );
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('shows the update indicator with a button to the compare url', () => {
    mockStatus({
      check_enabled: true,
      update_available: true,
      current_commit: 'dc11fbe0',
      latest_commit: 'a1b2c3d4',
      commits_behind: 7,
      compare_url: 'https://github.com/Elektr0Vodka/RTFM-EV/compare/dc11fbe0...main',
      checked_at: 1757600000,
    });
    render(<SettingsAboutSection health={health} />);
    expect(screen.getByText(/Update available/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /View changes/i });
    expect(link).toHaveAttribute(
      'href',
      'https://github.com/Elektr0Vodka/RTFM-EV/compare/dc11fbe0...main'
    );
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('renders no update indicator when up to date', () => {
    mockStatus({
      check_enabled: true,
      update_available: false,
      current_commit: 'dc11fbe0',
      latest_commit: null,
      commits_behind: 0,
      compare_url: null,
      checked_at: 1757600000,
    });
    render(<SettingsAboutSection health={health} />);
    expect(screen.queryByText(/Update available/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /View changes/i })).not.toBeInTheDocument();
  });

  it('calls refresh when the manual update-check button is clicked', () => {
    mockStatus(null);
    render(<SettingsAboutSection health={health} />);
    const button = screen.getByRole('button', { name: /Check for updates now/i });
    fireEvent.click(button);
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});
