import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { SettingsDatabaseSection } from '../components/settings/SettingsDatabaseSection';
import { RETENTION_DEFAULT_VALUES } from '../components/settings/SettingsRetentionSection';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

function makeSettings(overrides = {}) {
  return {
    auto_decrypt_dm_on_advert: false,
    advert_new_contacts_per_hour: 500,
    contact_cleanup_enabled: false,
    registry_sync_url: '',
    wordlist_sync_url: '',
    analyzer_sites: [],
    ...RETENTION_DEFAULT_VALUES,
    ...overrides,
  } as never;
}

function renderSection(settings = makeSettings()) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <SettingsDatabaseSection
      appSettings={settings}
      health={null}
      onSaveAppSettings={onSave}
      onHealthRefresh={vi.fn().mockResolvedValue(undefined)}
    />
  );
  return onSave;
}

describe('Database settings: new contacts', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getRetentionStats').mockResolvedValue({
      classes: [],
      interval_hours: 24,
      last_run_at: null,
      next_run_at: null,
      last_result: {},
      messages_would_delete: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the stored limit and the cleanup switched off', () => {
    renderSection();
    const limit = screen.getByLabelText('New contacts from adverts per hour') as HTMLInputElement;
    expect(limit.value).toBe('500');
    expect(
      screen.getByRole('checkbox', {
        name: 'Remove unused contacts that were not heard for 30 days',
      })
    ).not.toBeChecked();
  });

  it('saves a new limit when the field is left', async () => {
    const onSave = renderSection();
    const limit = screen.getByLabelText('New contacts from adverts per hour');
    fireEvent.change(limit, { target: { value: '120' } });
    fireEvent.blur(limit);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ advert_new_contacts_per_hour: 120 }));
  });

  it('puts the stored limit back for a value out of range', async () => {
    const onSave = renderSection();
    const limit = screen.getByLabelText('New contacts from adverts per hour') as HTMLInputElement;
    fireEvent.change(limit, { target: { value: '-5' } });
    fireEvent.blur(limit);
    expect(limit.value).toBe('500');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves the cleanup switch', async () => {
    const onSave = renderSection();
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Remove unused contacts that were not heard for 30 days',
      })
    );
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ contact_cleanup_enabled: true }));
  });
});
