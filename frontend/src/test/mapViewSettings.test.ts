import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_SINCE_ID,
  MAP_ARC_WIDTH_STORAGE_KEY,
  getSavedArcFadeMs,
  getSavedHeardMode,
  getSavedHideWrongLocation,
  getSavedLabelMode,
  getSavedNeonOn,
  getSavedNodeScale,
  getSavedSinceId,
  getSavedTelemetryOn,
  getSavedWidthScale,
} from '../map/mapViewSettings';
import { MAP_PREFS_KEY } from '../map/mapPrefs';
import { ARC_FADE_PRESETS_MS, DEFAULT_ARC_FADE_MS } from '../map/packets/packetAnimMath';

beforeEach(() => localStorage.clear());

// Write an old browser key and drop the store, so the next read migrates it:
// the values below are what an older version of the app wrote.
function oldKey(key: string, raw: string) {
  localStorage.removeItem(MAP_PREFS_KEY);
  localStorage.setItem(key.startsWith('remoteterm-map-') ? key : `remoteterm-map-${key}`, raw);
}

describe('mapViewSettings stored choices', () => {
  it('since: known presets and custom, else the 7 day default', () => {
    expect(getSavedSinceId()).toBe(DEFAULT_MAP_SINCE_ID);
    expect(DEFAULT_MAP_SINCE_ID).toBe('7d');
    oldKey('remoteterm-map-since', '24h');
    expect(getSavedSinceId()).toBe('24h');
    oldKey('remoteterm-map-since', 'custom');
    expect(getSavedSinceId()).toBe('custom');
    oldKey('remoteterm-map-since', 'bogus');
    expect(getSavedSinceId()).toBe('7d');
  });

  it('heard mode and label mode accept only known values', () => {
    expect(getSavedHeardMode()).toBe('all');
    oldKey('remoteterm-map-heard', 'only');
    expect(getSavedHeardMode()).toBe('only');
    oldKey('remoteterm-map-heard', 'x');
    expect(getSavedHeardMode()).toBe('all');
    expect(getSavedLabelMode()).toBe('off');
    oldKey('remoteterm-map-label-mode', 'tag');
    expect(getSavedLabelMode()).toBe('tag');
  });

  it('scales are clamped to their slider ranges', () => {
    expect(getSavedNodeScale()).toBe(1);
    oldKey('remoteterm-map-node-scale', '2');
    expect(getSavedNodeScale()).toBe(2);
    oldKey('remoteterm-map-node-scale', '9');
    expect(getSavedNodeScale()).toBe(1);
    oldKey(MAP_ARC_WIDTH_STORAGE_KEY, '3.5');
    expect(getSavedWidthScale(MAP_ARC_WIDTH_STORAGE_KEY)).toBe(3.5);
    oldKey(MAP_ARC_WIDTH_STORAGE_KEY, '0.1');
    expect(getSavedWidthScale(MAP_ARC_WIDTH_STORAGE_KEY)).toBe(1);
  });

  it('arc fade only takes an offered preset', () => {
    expect(getSavedArcFadeMs()).toBe(DEFAULT_ARC_FADE_MS);
    oldKey('remoteterm-map-arc-fade', String(ARC_FADE_PRESETS_MS[0]));
    expect(getSavedArcFadeMs()).toBe(ARC_FADE_PRESETS_MS[0]);
    oldKey('remoteterm-map-arc-fade', '12345');
    expect(getSavedArcFadeMs()).toBe(DEFAULT_ARC_FADE_MS);
  });

  it('on/off switches are on only for "1"', () => {
    expect(getSavedNeonOn()).toBe(false);
    expect(getSavedTelemetryOn()).toBe(false);
    expect(getSavedHideWrongLocation()).toBe(false);
    oldKey('remoteterm-map-neon-nodes', '1');
    oldKey('remoteterm-map-telemetry', '1');
    oldKey('remoteterm-map-hide-wrong-location', '1');
    expect(getSavedNeonOn()).toBe(true);
    expect(getSavedTelemetryOn()).toBe(true);
    expect(getSavedHideWrongLocation()).toBe(true);
  });
});
