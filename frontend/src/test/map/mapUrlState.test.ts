import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  clearMapUrlState,
  encodeMapUrlState,
  mapLinkFor,
  parseMapUrlState,
  writeMapUrlState,
} from '../../map/mapUrlState';
import { usePersistedMapSetting, isBool } from '../../map/usePersistedMapSetting';
import { getMapPref, setMapPref } from '../../map/mapPrefs';
import {
  AUTO_BASEMAP_ID,
  getSavedBasemapId,
  isBasemapChoice,
  resolveBasemapId,
} from '../../map/engine/basemaps';
import { RETIRED_MAP_KEYS, dropRetiredMapKeys } from '../../map/mapViewSettings';
import { CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM } from '../../types';

afterEach(() => {
  window.history.replaceState(null, '', '/');
  localStorage.clear();
});

describe('map URL state', () => {
  it('reads view, base map, time window, roles and layers', () => {
    const s = parseMapUrlState(
      '?at=52.1,5.2,9.5,30,45&base=ofm-positron&since=24h&hide=repeater,room&layers=ln,tm'
    );
    expect(s.view).toEqual({ center: [5.2, 52.1], zoom: 9.5, bearing: 30, pitch: 45 });
    expect(s.base).toBe('ofm-positron');
    expect(s.since).toBe('24h');
    expect([...s.hiddenRoles!].sort()).toEqual([CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM].sort());
    expect([...s.layers!].sort()).toEqual(['links', 'telemetry']);
  });

  it('ignores values it cannot use', () => {
    const s = parseMapUrlState('?at=999,5,9&since=forever&hide=pilot&layers=xx');
    expect(s.view).toBeUndefined();
    expect(s.since).toBeUndefined();
    expect(s.hiddenRoles?.size).toBe(0);
    expect(s.layers?.size).toBe(0);
  });

  it('keeps a custom window only with a valid start', () => {
    expect(
      parseMapUrlState('?since=custom&sfrom=2026-12-01T08:00&sto=2026-12-02T08:00')
    ).toMatchObject({
      since: 'custom',
      customFrom: '2026-12-01T08:00',
      customUntil: '2026-12-02T08:00',
    });
    expect(parseMapUrlState('?since=custom&sfrom=yesterday').since).toBeUndefined();
  });

  it('writes a short, rounded view and an empty role list', () => {
    const p = encodeMapUrlState({
      view: { center: [5.123456789, 52.987654321], zoom: 9.876, bearing: 0, pitch: 0 },
      base: 'auto',
      since: '7d',
      hiddenRoles: new Set(),
    });
    expect(p.get('at')).toBe('52.98765,5.12346,9.88');
    expect(p.get('hide')).toBe('');
    expect(p.has('layers')).toBe(false);
  });

  it('replaces only its own keys, keeps the hash and other keys, and clears them', () => {
    window.history.replaceState(null, '', '/?popout=1&since=1h#map');
    writeMapUrlState({ since: '24h' });
    expect(window.location.hash).toBe('#map');
    const q = new URLSearchParams(window.location.search);
    expect(q.get('popout')).toBe('1');
    expect(q.get('since')).toBe('24h');
    clearMapUrlState();
    expect(window.location.search).toBe('?popout=1');
    expect(window.location.hash).toBe('#map');
  });

  it('builds a full link with the layers', () => {
    window.history.replaceState(null, '', '/#map/focus/abcd');
    const link = mapLinkFor({ since: '24h', layers: new Set(['packets', 'links']) });
    expect(link).toBe(`${window.location.origin}/?since=24h&layers=pk,ln#map/focus/abcd`);
  });
});

describe('persisted map setting with a link override', () => {
  const saved = () =>
    getMapPref('sound', null as boolean | null, (v): v is boolean | null => typeof v === 'boolean');
  it('uses the override without saving it until the value changes', () => {
    setMapPref('sound', false);
    const { result } = renderHook(() => usePersistedMapSetting('sound', false, isBool, true));
    expect(result.current[0]).toBe(true);
    expect(saved()).toBe(false);
    act(() => result.current[1](false));
    expect(saved()).toBe(false);
    act(() => result.current[1](true));
    expect(saved()).toBe(true);
  });

  it('saves as before without an override', () => {
    const { result } = renderHook(() => usePersistedMapSetting('sound', false, isBool));
    act(() => result.current[1](true));
    expect(saved()).toBe(true);
  });
});

describe('Auto base map (follows the theme)', () => {
  it('is the default when nothing is saved, and a saved choice stays', () => {
    expect(getSavedBasemapId()).toBe(AUTO_BASEMAP_ID);
    setMapPref('layer', 'nova');
    expect(getSavedBasemapId()).toBe('nova');
  });

  it('draws Nova Dark on a dark theme and Positron on a light one', () => {
    expect(resolveBasemapId(AUTO_BASEMAP_ID, 'dark')).toBe('nova');
    expect(resolveBasemapId(AUTO_BASEMAP_ID, 'light')).toBe('ofm-positron');
    expect(resolveBasemapId('ofm-fiord', 'light')).toBe('ofm-fiord');
  });

  it('accepts Auto and basemap ids from a link, nothing else', () => {
    expect(isBasemapChoice('auto')).toBe(true);
    expect(isBasemapChoice('nova')).toBe(true);
    expect(isBasemapChoice('https://evil.example/style.json')).toBe(false);
  });
});

describe('retired map keys', () => {
  it('removes the legend position the map no longer reads', () => {
    for (const key of RETIRED_MAP_KEYS) localStorage.setItem(key, '{"x":1,"y":2}');
    localStorage.setItem('remoteterm-map-legend-pinned', 'true');
    dropRetiredMapKeys();
    expect(localStorage.getItem('remoteterm-map-legend-pos')).toBeNull();
    expect(localStorage.getItem('remoteterm-map-legend-pinned')).toBe('true');
  });
});
