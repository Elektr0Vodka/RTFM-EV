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
import { ARC_FADE_PRESETS_MS, DEFAULT_ARC_FADE_MS } from '../map/packets/packetAnimMath';

beforeEach(() => localStorage.clear());

describe('mapViewSettings stored choices', () => {
  it('since: known presets and custom, else the 7 day default', () => {
    expect(getSavedSinceId()).toBe(DEFAULT_MAP_SINCE_ID);
    expect(DEFAULT_MAP_SINCE_ID).toBe('7d');
    localStorage.setItem('remoteterm-map-since', '24h');
    expect(getSavedSinceId()).toBe('24h');
    localStorage.setItem('remoteterm-map-since', 'custom');
    expect(getSavedSinceId()).toBe('custom');
    localStorage.setItem('remoteterm-map-since', 'bogus');
    expect(getSavedSinceId()).toBe('7d');
  });

  it('heard mode and label mode accept only known values', () => {
    expect(getSavedHeardMode()).toBe('all');
    localStorage.setItem('remoteterm-map-heard', 'only');
    expect(getSavedHeardMode()).toBe('only');
    localStorage.setItem('remoteterm-map-heard', 'x');
    expect(getSavedHeardMode()).toBe('all');
    expect(getSavedLabelMode()).toBe('off');
    localStorage.setItem('remoteterm-map-label-mode', 'tag');
    expect(getSavedLabelMode()).toBe('tag');
  });

  it('scales are clamped to their slider ranges', () => {
    expect(getSavedNodeScale()).toBe(1);
    localStorage.setItem('remoteterm-map-node-scale', '2');
    expect(getSavedNodeScale()).toBe(2);
    localStorage.setItem('remoteterm-map-node-scale', '9');
    expect(getSavedNodeScale()).toBe(1);
    localStorage.setItem(MAP_ARC_WIDTH_STORAGE_KEY, '3.5');
    expect(getSavedWidthScale(MAP_ARC_WIDTH_STORAGE_KEY)).toBe(3.5);
    localStorage.setItem(MAP_ARC_WIDTH_STORAGE_KEY, '0.1');
    expect(getSavedWidthScale(MAP_ARC_WIDTH_STORAGE_KEY)).toBe(1);
  });

  it('arc fade only takes an offered preset', () => {
    expect(getSavedArcFadeMs()).toBe(DEFAULT_ARC_FADE_MS);
    localStorage.setItem('remoteterm-map-arc-fade', String(ARC_FADE_PRESETS_MS[0]));
    expect(getSavedArcFadeMs()).toBe(ARC_FADE_PRESETS_MS[0]);
    localStorage.setItem('remoteterm-map-arc-fade', '12345');
    expect(getSavedArcFadeMs()).toBe(DEFAULT_ARC_FADE_MS);
  });

  it('on/off switches are on only for "1"', () => {
    expect(getSavedNeonOn()).toBe(false);
    expect(getSavedTelemetryOn()).toBe(false);
    expect(getSavedHideWrongLocation()).toBe(false);
    localStorage.setItem('remoteterm-map-neon-nodes', '1');
    localStorage.setItem('remoteterm-map-telemetry', '1');
    localStorage.setItem('remoteterm-map-hide-wrong-location', '1');
    expect(getSavedNeonOn()).toBe(true);
    expect(getSavedTelemetryOn()).toBe(true);
    expect(getSavedHideWrongLocation()).toBe(true);
  });
});
