import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { ChannelPutBackSettings } from '../components/settings/ChannelPutBackSettings';
import { LoadoutDisconnectDialog } from '../components/settings/LoadoutDisconnectDialog';
import { toastChannelsPutBack } from '../components/settings/channelsPutBackToast';
import { toast } from '../components/ui/sonner';
import type { AppSettings, ChannelSet } from '../types';

vi.mock('../api', () => ({ api: { applyChannelSet: vi.fn() } }));
vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const set = (id: string, name: string): ChannelSet => ({
  id,
  name,
  channels: [],
  contacts: [],
  created_at: 1,
  updated_at: 1,
});
const sets = [set('set1', 'Field kit'), set('set2', 'Hike')];

const renderSettings = (settings: Partial<AppSettings>, loadouts = sets) => {
  const onSave = vi.fn();
  render(
    <ChannelPutBackSettings
      appSettings={settings as AppSettings}
      onSaveAppSettings={onSave}
      sets={loadouts}
    />
  );
  return onSave;
};

beforeEach(() => vi.clearAllMocks());

describe('ChannelPutBackSettings', () => {
  it('is off by default, explains its limits and offers no choices yet', () => {
    const onSave = renderSettings({});
    const box = screen.getByRole('checkbox', { name: 'Put channels back when disconnecting' });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/Wi-Fi drops, the radio restarts or RTFM-EV crashes/)).toBeVisible();
    expect(screen.queryByLabelText('What goes on the radio')).toBeNull();
    fireEvent.click(box);
    expect(onSave).toHaveBeenCalledWith({ channels_put_back: true });
  });

  it('lets the user pick a default loadout, taking the first one along', () => {
    const onSave = renderSettings({ channels_put_back: true, channels_put_back_what: 'original' });
    expect(screen.queryByLabelText('Default loadout')).toBeNull();
    fireEvent.change(screen.getByLabelText('What goes on the radio'), {
      target: { value: 'both' },
    });
    expect(onSave).toHaveBeenCalledWith({
      channels_put_back_what: 'both',
      channels_put_back_set: 'set1',
    });
  });

  it('changes the default loadout', () => {
    const onSave = renderSettings({
      channels_put_back: true,
      channels_put_back_what: 'loadout',
      channels_put_back_set: 'set1',
    });
    fireEvent.change(screen.getByLabelText('Default loadout'), { target: { value: 'set2' } });
    expect(onSave).toHaveBeenCalledWith({ channels_put_back_set: 'set2' });
  });

  it('says so when the default loadout no longer exists', () => {
    renderSettings({
      channels_put_back: true,
      channels_put_back_what: 'loadout',
      channels_put_back_set: 'gone',
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/no longer exists/);
  });

  it('offers only the original channels while there is no loadout', () => {
    renderSettings({ channels_put_back: true }, []);
    expect(screen.getByRole('option', { name: /The default loadout/ })).toBeDisabled();
  });
});

describe('Keep channels on the radio', () => {
  it('is off by default and explains what it changes', () => {
    const onSave = renderSettings({});
    const box = screen.getByRole('checkbox', { name: 'Keep channels on the radio' });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/needs a free channel slot/)).toBeVisible();
    fireEvent.click(box);
    expect(onSave).toHaveBeenCalledWith({ channels_kept: true });
  });

  it('says what putting back still does and hides its choices', () => {
    renderSettings({
      channels_kept: true,
      channels_put_back: true,
      channels_put_back_what: 'both',
      channels_put_back_set: 'set1',
    });
    expect(screen.getByText(/only removes the channels that RTFM-EV loaded itself/)).toBeVisible();
    expect(screen.queryByLabelText('What goes on the radio')).toBeNull();
    expect(screen.queryByLabelText('Default loadout')).toBeNull();
  });
});

describe('Disconnect dialog', () => {
  it('starts on the default loadout and says channels go back anyway', async () => {
    vi.mocked(api.applyChannelSet).mockResolvedValue({ failed: 0 } as never);
    render(
      <LoadoutDisconnectDialog
        sets={sets}
        defaultSetId="set2"
        putsBack
        onCancel={vi.fn()}
        onDisconnect={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Loadout')).toHaveValue('set2');
    expect(screen.getByText(/puts channels back by itself/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Load and disconnect' }));
    await waitFor(() => expect(api.applyChannelSet).toHaveBeenCalledWith('set2'));
  });

  it('starts on the first loadout when the default one is gone', () => {
    render(
      <LoadoutDisconnectDialog
        sets={sets}
        defaultSetId="gone"
        onCancel={vi.fn()}
        onDisconnect={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Loadout')).toHaveValue('set1');
    expect(screen.queryByText(/puts channels back by itself/)).toBeNull();
  });
});

describe('toastChannelsPutBack', () => {
  const t = (key: string, vars?: Record<string, unknown>) => `${key} ${JSON.stringify(vars ?? {})}`;

  it('says how many are back', () => {
    toastChannelsPutBack({ restored: 3, failed: [], timed_out: false }, t);
    expect(toast.success).toHaveBeenCalledWith('channels_put_back_done {"count":3}');
  });

  it('names what did not get back and why', () => {
    toastChannelsPutBack(
      { restored: 1, failed: [{ name: 'Work', reason: 'no_free_slot' }], timed_out: false },
      t
    );
    expect(toast.warning).toHaveBeenCalledWith(
      'channels_put_back_partly {"count":1,"failed":1}',
      expect.objectContaining({
        description: 'Work: channels_put_back_reason_no_free_slot {}. channels_put_back_kept {}',
      })
    );
  });

  it('stays quiet when there was nothing to do', () => {
    toastChannelsPutBack(null, t);
    toastChannelsPutBack({ restored: 0, failed: [], timed_out: false }, t);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
