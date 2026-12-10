// Settings forms with their own Save button report unsaved edits, so leaving
// the section asks first (settingsUnsavedGuard).
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  api: {
    getSnmpAgent: vi.fn(),
    saveSnmpAgent: vi.fn(),
    getWardriveConfig: vi.fn(),
    getChannelSets: vi.fn(),
  },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});
vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

import { ChannelSetsSettings } from '../components/settings/ChannelSetsSettings';
import { MalformedClockSettings } from '../components/settings/MalformedClockSettings';
import { NameFilterSettings } from '../components/settings/NameFilterSettings';
import { SettingsUnsavedProvider } from '../components/settings/settingsUnsavedGuard';
import { SnmpAgentSettings } from '../components/settings/SnmpAgentSettings';
import { WardriveCalibrationCard } from '../components/settings/WardriveCalibrationCard';
import { confirmMock } from './confirmMock';
import { SettingsAppShellGuardProbe } from './settingsGuardProbe';

const onLeave = vi.fn();

function renderForm(form: React.ReactNode) {
  return render(
    <SettingsUnsavedProvider>
      {form}
      <SettingsAppShellGuardProbe dirty={false} onLeave={onLeave} />
    </SettingsUnsavedProvider>
  );
}

/** Leaves, answers "stay" when asked, and says whether the guard asked. */
async function leaveAsks(): Promise<boolean> {
  confirmMock.mockClear();
  onLeave.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'leave' }));
  await waitFor(() =>
    expect(confirmMock.mock.calls.length + onLeave.mock.calls.length).toBeGreaterThan(0)
  );
  return confirmMock.mock.calls.length > 0;
}

describe('unsaved edits in settings forms', () => {
  beforeEach(() => {
    confirmMock.mockReset().mockResolvedValue(false);
    const state = {
      settings: { enabled: false, port: 161, community: 'public' },
      running: false,
      error: null,
      requests: 0,
      bad_community: 0,
    };
    mocks.api.getSnmpAgent.mockResolvedValue(state);
    mocks.api.saveSnmpAgent.mockImplementation(async (settings) => ({ ...state, settings }));
    mocks.api.getWardriveConfig.mockResolvedValue({ rssi_calibration_db: 0 });
    mocks.api.getChannelSets.mockResolvedValue([]);
  });

  it('SNMP agent: asks after an edit, not after saving it', async () => {
    renderForm(<SnmpAgentSettings />);
    const port = await screen.findByDisplayValue('161');
    expect(await leaveAsks()).toBe(false);

    fireEvent.change(port, { target: { value: '1161' } });
    expect(await leaveAsks()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.api.saveSnmpAgent).toHaveBeenCalled());
    // The button disables again once the saved values are adopted.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
    expect(await leaveAsks()).toBe(false);
  });

  it('clock-ahead limit: asks only while the value differs', async () => {
    renderForm(
      <MalformedClockSettings
        appSettings={{ malformed_clock_ahead_minutes: 60 }}
        onSaveAppSettings={vi.fn()}
      />
    );
    const input = screen.getByRole('spinbutton');
    expect(await leaveAsks()).toBe(false);
    fireEvent.change(input, { target: { value: '90' } });
    expect(await leaveAsks()).toBe(true);
    fireEvent.change(input, { target: { value: '60' } });
    expect(await leaveAsks()).toBe(false);
  });

  it('name filter: asks after a new pattern is typed', async () => {
    renderForm(
      <NameFilterSettings
        appSettings={{ name_filter_patterns: [], hide_name_filtered: false }}
        onSaveAppSettings={vi.fn()}
      />
    );
    expect(await leaveAsks()).toBe(false);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'B2-\\d+' } });
    expect(await leaveAsks()).toBe(true);
  });

  it('wardrive calibration: asks after an edit', async () => {
    renderForm(<WardriveCalibrationCard />);
    const input = await screen.findByDisplayValue('0');
    expect(await leaveAsks()).toBe(false);
    fireEvent.change(input, { target: { value: '3' } });
    expect(await leaveAsks()).toBe(true);
  });

  it('channel set editor: an untouched editor does not ask, a named set does', async () => {
    renderForm(<ChannelSetsSettings channels={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: /new/i }));
    expect(await leaveAsks()).toBe(false);
    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: 'Field day' } });
    expect(await leaveAsks()).toBe(true);
  });
});
