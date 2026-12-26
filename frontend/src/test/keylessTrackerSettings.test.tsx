import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { KeylessTrackerSettings } from '../components/settings/KeylessTrackerSettings';
import type { AppSettings } from '../types';

describe('KeylessTrackerSettings', () => {
  const settings = (on?: boolean) => ({ keyless_tracker_reports: on }) as AppSettings;

  it('is off when the server does not say, and saves each change', () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <KeylessTrackerSettings appSettings={settings()} onSaveAppSettings={onSave} />
    );
    const box = screen.getByRole('checkbox');
    expect(box).not.toBeChecked();

    fireEvent.click(box);
    expect(onSave).toHaveBeenLastCalledWith({ keyless_tracker_reports: true });

    rerender(<KeylessTrackerSettings appSettings={settings(true)} onSaveAppSettings={onSave} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onSave).toHaveBeenLastCalledWith({ keyless_tracker_reports: false });
  });
});
