// The two ways of losing settings edits that bypass the in-app navigation:
// the OpenHop tab rows and browser back/forward or a typed address.
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

import { api } from '../api';
import { SettingsOpenHopSection } from '../components/settings/openhop/SettingsOpenHopSection';
import {
  SettingsUnsavedProvider,
  useSettingsHistoryGuard,
  useSettingsUnsaved,
} from '../components/settings/settingsUnsavedGuard';
import type { AppSettings, HealthStatus } from '../types';
import { confirmMock } from './confirmMock';

const openHop = {
  radio_connected: true,
  radio_device_info: { is_openhop: true },
} as unknown as HealthStatus;

function Form({ id, dirty }: { id: string; dirty: boolean }) {
  useSettingsUnsaved(id, dirty);
  return null;
}

beforeEach(() => {
  confirmMock.mockReset();
  vi.spyOn(api, 'getOpenHopPolicy').mockResolvedValue({
    success: true,
    data: {
      policy_file: '/p',
      exists: false,
      policy_engine: {
        enabled: false,
        default_action: 'allow',
        rules: [],
        objects: { channel_hash_groups: {}, pubkey_groups: {} },
      },
      groups: { channel_hashes: [], pubkeys: [] },
    },
  });
  vi.spyOn(api, 'listOpenHopPlugins').mockResolvedValue({ success: true, plugins: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('OpenHop tabs', () => {
  const renderSection = (extra?: React.ReactNode) =>
    render(
      <SettingsUnsavedProvider>
        {extra}
        <SettingsOpenHopSection
          health={openHop}
          appSettings={{} as AppSettings}
          onSaveAppSettings={vi.fn()}
        />
      </SettingsUnsavedProvider>
    );
  const selected = (name: string) =>
    screen.getByRole('tab', { name }).getAttribute('aria-selected');

  async function editPolicy() {
    await screen.findByRole('heading', { name: /policy engine/i });
    await userEvent.click(screen.getAllByRole('checkbox')[0]);
  }

  it('stays on the tab when the user keeps editing, switches on discard', async () => {
    renderSection();
    await editPolicy();

    confirmMock.mockResolvedValue(false);
    await userEvent.click(screen.getByRole('tab', { name: 'Plugins' }));
    expect(confirmMock).toHaveBeenCalled();
    expect(selected('Policy')).toBe('true');

    // The closing question hands focus back to that tab; that must not ask again.
    confirmMock.mockClear();
    act(() => screen.getByRole('tab', { name: 'Plugins' }).blur());
    act(() => screen.getByRole('tab', { name: 'Plugins' }).focus());
    expect(confirmMock).not.toHaveBeenCalled();

    confirmMock.mockResolvedValue(true);
    await userEvent.click(screen.getByRole('tab', { name: 'Plugins' }));
    await waitFor(() => expect(selected('Plugins')).toBe('true'));
  });

  it('does not ask for edits outside the tabs, which the switch keeps', async () => {
    renderSection(<Form id="openhop-connection" dirty />);
    await screen.findByRole('heading', { name: /policy engine/i });
    await userEvent.click(screen.getByRole('tab', { name: 'Plugins' }));
    expect(confirmMock).not.toHaveBeenCalled();
    expect(selected('Plugins')).toBe('true');
  });
});

describe('browser history while settings hold unsaved edits', () => {
  function Guard() {
    useSettingsHistoryGuard('protection');
    return null;
  }
  // `router` listeners are added after the module was imported, like the app's own.
  const renderGuard = (dirty: boolean) =>
    render(
      <SettingsUnsavedProvider>
        <Form id="f" dirty={dirty} />
        <Guard />
      </SettingsUnsavedProvider>
    );
  /** What the browser does on back or a typed hash: new address, then popstate. */
  const navigate = (hash: string) =>
    act(async () => {
      window.history.replaceState(null, '', hash);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

  it('lets the navigation through when nothing is unsaved', async () => {
    const router = vi.fn();
    window.addEventListener('popstate', router);
    renderGuard(false);
    await navigate('#map');
    expect(router).toHaveBeenCalledTimes(1);
    expect(confirmMock).not.toHaveBeenCalled();
    window.removeEventListener('popstate', router);
  });

  it('puts the settings address back and hides the step from the app', async () => {
    const router = vi.fn();
    window.addEventListener('popstate', router);
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    confirmMock.mockResolvedValue(false);
    renderGuard(true);
    await navigate('#map');
    expect(window.location.hash).toBe('#settings/protection');
    expect(router).not.toHaveBeenCalled();
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
    window.removeEventListener('popstate', router);
  });

  it('goes back to where the browser went when the edits are discarded', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    confirmMock.mockResolvedValue(true);
    renderGuard(true);
    await navigate('#map');
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
    // The step that follows is no longer held up.
    const router = vi.fn();
    window.addEventListener('popstate', router);
    await navigate('#map');
    expect(router).toHaveBeenCalledTimes(1);
    expect(confirmMock).toHaveBeenCalledTimes(1);
    window.removeEventListener('popstate', router);
  });
});
