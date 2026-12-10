import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAppSettings } from '../hooks/useAppSettings';
import { markSettingsSaveErrorHandled } from '../utils/settingsSaveError';
import type { AppSettings } from '../types';

const mocks = vi.hoisted(() => ({
  api: { getSettings: vi.fn(), updateSettings: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ApiError: actual.ApiError, api: mocks.api };
});
vi.mock('../components/ui/sonner', () => ({ toast: mocks.toast }));

const serverSettings = { hide_spam: false } as unknown as AppSettings;
const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('useAppSettings failed save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.api.getSettings.mockResolvedValue(serverSettings);
    mocks.api.updateSettings.mockRejectedValue(new Error('database is locked'));
  });

  it('shows a toast and re-reads the settings when the caller only fires and forgets', async () => {
    const { result } = renderHook(() => useAppSettings());

    await act(async () => {
      // The caller ignores the promise; the catch only keeps the test run clean.
      result.current.handleSaveAppSettings({ hide_spam: true }).catch(() => {});
    });

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith('Could not save settings', {
        description: 'database is locked',
      })
    );
    expect(mocks.api.getSettings).toHaveBeenCalled();
    expect(result.current.appSettings).toEqual(serverSettings);
  });

  it('still rejects, so a caller can revert its own state', async () => {
    const { result } = renderHook(() => useAppSettings());

    await act(async () => {
      await expect(result.current.handleSaveAppSettings({ hide_spam: true })).rejects.toThrow(
        'database is locked'
      );
      // Let this test's own toast fire before the next test starts.
      await nextTick();
    });
  });

  it('stays quiet when the caller reports the error itself', async () => {
    // A re-read that takes real time, as over the network.
    mocks.api.getSettings.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(serverSettings), 5))
    );
    const { result } = renderHook(() => useAppSettings());

    await act(async () => {
      await result.current
        .handleSaveAppSettings({ hide_spam: true })
        .catch(markSettingsSaveErrorHandled);
      await nextTick();
    });

    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it('shows no toast when the save works', async () => {
    mocks.api.updateSettings.mockResolvedValue(serverSettings);
    const { result } = renderHook(() => useAppSettings());

    await act(async () => {
      await result.current.handleSaveAppSettings({ hide_spam: false });
      await nextTick();
    });

    expect(mocks.toast.error).not.toHaveBeenCalled();
  });
});
