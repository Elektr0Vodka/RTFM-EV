import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  isBool,
  isNumberIn,
  isOneOf,
  usePersistedMapSetting,
} from '../../map/usePersistedMapSetting';
import { getMapPref, MAP_PREFS_KEY, setMapPref } from '../../map/mapPrefs';

beforeEach(() => localStorage.clear());

describe('usePersistedMapSetting', () => {
  it('writes changes and restores them on the next mount', () => {
    const first = renderHook(() => usePersistedMapSetting('sound', false, isBool));
    act(() => first.result.current[1](true));
    first.unmount();
    const second = renderHook(() => usePersistedMapSetting('sound', false, isBool));
    expect(second.result.current[0]).toBe(true);
    expect(JSON.parse(localStorage.getItem(MAP_PREFS_KEY)!).prefs.sound).toBe(true);
  });

  it('falls back when the stored value is invalid', () => {
    setMapPref('volume', 99);
    expect(getMapPref('volume', 0.3, isNumberIn(0, 1))).toBe(0.3);
    setMapPref('link-mode', 'bogus');
    expect(getMapPref('link-mode', 'liveness', isOneOf(['liveness', 'advert'] as const))).toBe(
      'liveness'
    );
  });

  it('falls back when the store itself is unreadable', () => {
    localStorage.setItem(MAP_PREFS_KEY, '{not json');
    expect(getMapPref('volume', 0.3, isNumberIn(0, 1))).toBe(0.3);
  });
});
