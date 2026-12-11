import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearMapPref,
  getMapPref,
  legacyMapKey,
  MAP_PREF_NAMES,
  MAP_PREFS_KEY,
  setMapPref,
} from '../../map/mapPrefs';
import {
  getSavedArcFadeMs,
  getSavedHiddenPower,
  getSavedHiddenRoles,
  getSavedHideWrongLocation,
  getSavedLabelMode,
  getSavedNeonOn,
  getSavedNodeScale,
  getSavedSinceId,
  getSavedTelemetryOn,
} from '../../map/mapViewSettings';
import { getSavedBasemapId } from '../../map/engine/basemaps';
import { readLastView } from '../../map/homeView';
import { CONTACT_TYPE_REPEATER } from '../../types';

const anyValue = (v: unknown): v is unknown => v !== undefined;

beforeEach(() => localStorage.clear());

describe('map preference store', () => {
  it('has a name for each of the old map keys the app still reads', () => {
    expect(MAP_PREF_NAMES).toHaveLength(55);
    expect(new Set(MAP_PREF_NAMES).size).toBe(55);
    expect(legacyMapKey('since')).toBe('remoteterm-map-since');
  });

  it('migrates every encoding of the old keys once, and keeps the old keys', () => {
    localStorage.setItem('remoteterm-map-since', '24h'); // text
    localStorage.setItem('remoteterm-map-telemetry', '1'); // '1'/'0'
    localStorage.setItem('remoteterm-map-neon-nodes', '1');
    localStorage.setItem('remoteterm-map-hide-wrong-location', '0');
    localStorage.setItem('remoteterm-map-node-scale', '1.5'); // number as text
    localStorage.setItem('remoteterm-map-arc-fade', '30000');
    localStorage.setItem('remoteterm-map-label-mode', 'tag');
    localStorage.setItem('remoteterm-map-hidden-roles', JSON.stringify([CONTACT_TYPE_REPEATER]));
    localStorage.setItem('remoteterm-map-hidden-power', JSON.stringify(['Solar']));
    localStorage.setItem('remoteterm-map-links', 'true'); // JSON
    localStorage.setItem('remoteterm-map-volume', '0.7');
    localStorage.setItem('remoteterm-map-collapsed-sections', JSON.stringify(['links']));
    localStorage.setItem('remoteterm-map-layer', 'dark'); // former CARTO id
    localStorage.setItem(
      'remoteterm-map-last-view',
      JSON.stringify({ center: [4.8, 45.7], zoom: 9 })
    );

    expect(getSavedSinceId()).toBe('24h');
    expect(getSavedTelemetryOn()).toBe(true);
    expect(getSavedNeonOn()).toBe(true);
    expect(getSavedHideWrongLocation()).toBe(false);
    expect(getSavedNodeScale()).toBe(1.5);
    expect(getSavedArcFadeMs()).toBe(30000);
    expect(getSavedLabelMode()).toBe('tag');
    expect([...getSavedHiddenRoles()]).toEqual([CONTACT_TYPE_REPEATER]);
    expect([...getSavedHiddenPower()]).toEqual(['Solar']);
    expect(getMapPref('links', false, (v): v is boolean => typeof v === 'boolean')).toBe(true);
    expect(getMapPref('volume', 0, (v): v is number => typeof v === 'number')).toBe(0.7);
    expect(getMapPref('collapsed-sections', [], Array.isArray)).toEqual(['links']);
    expect(getSavedBasemapId()).toBe('darkgray');
    expect(readLastView()).toEqual({ center: [4.8, 45.7], zoom: 9 });

    const stored = JSON.parse(localStorage.getItem(MAP_PREFS_KEY)!);
    expect(stored.v).toBe(1);
    expect(stored.prefs.telemetry).toBe(true);
    expect(stored.prefs['node-scale']).toBe(1.5);
    // The old keys stay for an older version of the app.
    expect(localStorage.getItem('remoteterm-map-since')).toBe('24h');
  });

  it('reads only the store after the migration', () => {
    localStorage.setItem('remoteterm-map-since', '24h');
    expect(getSavedSinceId()).toBe('24h');
    setMapPref('since', '30d');
    localStorage.setItem('remoteterm-map-since', '1h');
    expect(getSavedSinceId()).toBe('30d');
  });

  it('skips old values it cannot read and keeps the defaults', () => {
    localStorage.setItem('remoteterm-map-links', '{broken');
    localStorage.setItem('remoteterm-map-node-scale', 'big');
    expect(getMapPref('links', false, anyValue)).toBe(false);
    expect(getSavedNodeScale()).toBe(1);
  });

  it('clears one preference back to its default', () => {
    setMapPref('sound', true);
    clearMapPref('sound');
    expect(getMapPref('sound', false, anyValue)).toBe(false);
  });
});
