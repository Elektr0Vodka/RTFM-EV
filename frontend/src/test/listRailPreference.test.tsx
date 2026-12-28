import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ListRailSettings } from '../components/settings/ListRailSettings';
import { searchSettings } from '../components/settings/settingsRegistry';
import { useT } from '../i18n';
import { LIST_RAIL_KEY, setSavedListRail, useListRailEnabled } from '../utils/listRailPreference';

beforeEach(() => localStorage.clear());

describe('jump rail setting', () => {
  it('is on until it is switched off, and stores only "off"', () => {
    const { result } = renderHook(() => useListRailEnabled());
    expect(result.current).toBe(true);
    act(() => setSavedListRail(false));
    expect(result.current).toBe(false);
    expect(localStorage.getItem(LIST_RAIL_KEY)).toBe('false');
    act(() => setSavedListRail(true));
    expect(result.current).toBe(true);
    expect(localStorage.getItem(LIST_RAIL_KEY)).toBeNull();
  });

  it('takes an unknown value as on', () => {
    localStorage.setItem(LIST_RAIL_KEY, 'maybe');
    expect(renderHook(() => useListRailEnabled()).result.current).toBe(true);
  });

  it('follows another tab', () => {
    const { result } = renderHook(() => useListRailEnabled());
    act(() => {
      localStorage.setItem(LIST_RAIL_KEY, 'false');
      window.dispatchEvent(new StorageEvent('storage', { key: LIST_RAIL_KEY }));
    });
    expect(result.current).toBe(false);
  });

  it('has a switch in the settings', () => {
    render(<ListRailSettings />);
    const toggle = screen.getByRole('switch', { name: 'Show the jump rail beside long lists' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(localStorage.getItem(LIST_RAIL_KEY)).toBe('false');
    expect(screen.getByText(/1024 px or wider/)).toBeInTheDocument();
  });

  it('is found by the settings search', () => {
    const { result } = renderHook(() => useT());
    expect(searchSettings('jump rail', result.current).map((hit) => hit.block.id)).toContain(
      'list-rail'
    );
  });
});
