import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CHART } from '../components/charts/chartTheme';
import { useSeriesColor } from '../hooks/useCvdColors';
import { usePaintedColors } from '../hooks/usePaintedColors';
import { useThemeRoleColors } from '../hooks/useThemeRoleColors';
import { alikePairs } from '../lib/themes/alikeColors';
import { setMadeTheme } from '../lib/themes/madeThemes';
import { contrastPairs, readBuiltInTheme, shownColors, toHex } from '../lib/themes/pageColors';
import { DATA_TOKENS, themeDataColor } from '../lib/themes/paintTheme';
import { THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import {
  builtInRoleColors,
  effectiveRoleColors,
  normalizeRoleColors,
  ownRadioColor,
  themeRoleColors,
} from '../map/layers/nodeRoleColors';
import { CONTACT_TYPE_CLIENT, CONTACT_TYPE_REPEATER } from '../types';
import { applyCvdMode, setSavedCvdMode } from '../utils/accessibility';
import {
  chartColor,
  hashSizeColor,
  ownPacketColor,
  packetColor,
  packetToken,
  paintedPacketColor,
  routeColor,
} from '../utils/dataPalette';
import { resetSharedSettingsForTests } from '../utils/sharedSettings';
import { applyTheme, THEMES, tryTheme } from '../utils/theme';

const ID = 'made:data';
const root = document.documentElement;
const made = (colors: Record<string, string>, base = 'original'): MadeTheme => ({
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'Test',
  variants: { dark: { base, colors } },
});
const paint = (colors: Record<string, string>) => {
  setMadeTheme(ID, made(colors));
  applyTheme(ID);
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('rtfm-own-settings', '{"own":["theme","crt"],"ask":false}');
  resetSharedSettingsForTests();
  applyTheme('original');
});
afterEach(() => {
  setSavedCvdMode('off');
  applyCvdMode('off');
  tryTheme(null);
  setMadeTheme(ID, null);
  applyTheme('original');
});

describe('the colour of a packet type', () => {
  // As they were before there was a palette.
  it.each([
    ['REQUEST', 'hsl(4, 70%, 54%)'],
    ['RESPONSE', 'hsl(28, 82%, 54%)'],
    ['TEXT_MESSAGE', 'hsl(48, 85%, 46%)'],
    ['TextMessage', 'hsl(48, 85%, 46%)'],
    ['ACK', 'hsl(135, 60%, 44%)'],
    ['Advert', 'hsl(192, 78%, 46%)'],
    ['GROUP_TEXT', 'hsl(255, 65%, 60%)'],
    ['GroupText', 'hsl(255, 65%, 60%)'],
    ['GROUP_DATA', 'hsl(310, 62%, 56%)'],
    ['ANON_REQUEST', 'hsl(336, 70%, 56%)'],
    // Contains REQUEST; it has always had that colour in this spelling.
    ['AnonRequest', 'hsl(4, 70%, 54%)'],
    ['PATH', 'hsl(158, 62%, 42%)'],
    ['TRACE', 'hsl(22, 80%, 52%)'],
    ['MULTIPART', 'hsl(222, 68%, 58%)'],
    ['CONTROL', 'hsl(282, 58%, 54%)'],
    ['RAW_CUSTOM', 'hsl(82, 58%, 44%)'],
    ['FUOTA', 'hsl(100, 55%, 40%)'],
    // No type of the table: one of eight, by its name.
    ['VOICE', 'hsl(90, 55%, 44%)'],
  ])('%s keeps its own', (type, color) => {
    expect(ownPacketColor(type)).toBe(color);
    const token = packetToken(type);
    expect(packetColor(type)).toBe(token ? `var(--${token}, ${color})` : color);
    expect(paintedPacketColor(type)).toBe(color);
  });

  it('has one name for every spelling, and none for a type it does not know', () => {
    expect(packetToken('GROUP_TEXT')).toBe('packet-group-text');
    expect(packetToken('GroupText')).toBe('packet-group-text');
    expect(packetToken('AnonRequest')).toBe('packet-anon-request');
    expect(packetToken('Unknown')).toBe('packet-unknown');
    expect(packetToken('VOICE')).toBeUndefined();
  });

  it('routes and hash sizes are series of a chart, and grey when unknown', () => {
    expect(routeColor('Flood')).toBe('var(--chart-1, hsl(192, 78%, 46%))');
    expect(hashSizeColor('3')).toBe('var(--chart-3, hsl(282, 58%, 54%))');
    expect(routeColor('?')).toBe('var(--packet-unknown, hsl(220, 9%, 55%))');
    expect(hashSizeColor('?')).toBe(routeColor('?'));
  });
});

describe('what a theme puts on the page', () => {
  it('is nothing for a built-in theme', () => {
    for (const { id } of THEMES) {
      applyTheme(id);
      for (const token of DATA_TOKENS) {
        expect(getComputedStyle(root).getPropertyValue(`--${token}`)).toBe('');
        expect(themeDataColor(token)).toBeUndefined();
      }
      expect(themeRoleColors(id)).toBe(builtInRoleColors(id));
    }
    expect(CHART.sky).toBe('var(--chart-1, var(--cat-sky))');
    expect(chartColor(8, '#123456')).toBe('#123456');
  });

  it('is what it names, and only that', () => {
    paint({ 'packet-ack': '#010203', 'node-repeater': '#0a0b0c', 'node-self': '#ffffff' });
    expect(paintedPacketColor('ACK')).toBe('#010203');
    expect(paintedPacketColor('PATH')).toBe(ownPacketColor('PATH'));
    expect(themeRoleColors('original')).toEqual({
      ...builtInRoleColors('original'),
      [CONTACT_TYPE_REPEATER]: '#0a0b0c',
    });
    expect(ownRadioColor()).toBe('#ffffff');
    applyTheme('light');
    expect(paintedPacketColor('ACK')).toBe(ownPacketColor('ACK'));
    expect(ownRadioColor()).toBe('#3b82f6');
  });

  it('goes away for the colourblind mode, and comes back', () => {
    paint({ 'packet-ack': '#010203', 'chart-1': '#040506' });
    expect(getComputedStyle(root).getPropertyValue('--chart-1')).not.toBe('');
    for (const mode of ['deutan', 'protan', 'tritan'] as const) {
      setSavedCvdMode(mode);
      expect(themeDataColor('packet-ack')).toBeUndefined();
      expect(getComputedStyle(root).getPropertyValue('--chart-1')).toBe('');
    }
    setSavedCvdMode('off');
    expect(themeDataColor('packet-ack')).toBe('#010203');
  });

  it('a colour picked for a node on the map goes before the theme', () => {
    paint({ 'node-repeater': '#0a0b0c', 'node-companion': '#0d0e0f' });
    const saved = normalizeRoleColors({ [CONTACT_TYPE_REPEATER]: '#ff0000' });
    const drawn = effectiveRoleColors(saved, 'off', 'dark', themeRoleColors('original'));
    expect(drawn[CONTACT_TYPE_REPEATER]).toBe('#ff0000');
    expect(drawn[CONTACT_TYPE_CLIENT]).toBe('#0d0e0f');
  });
});

describe('what reads it on a canvas or a map', () => {
  it('follows a theme that is chosen, tried or taken off, and the colourblind mode', () => {
    const { result } = renderHook(() => usePaintedColors(() => paintedPacketColor('ACK')));
    const own = ownPacketColor('ACK');
    expect(result.current).toBe(own);
    act(() => paint({ 'packet-ack': '#010203' }));
    expect(result.current).toBe('#010203');
    act(() => setSavedCvdMode('deutan'));
    expect(result.current).toBe(own);
    act(() => setSavedCvdMode('off'));
    expect(result.current).toBe('#010203');
    act(() => tryTheme(made({ 'packet-ack': '#040506' }, 'light')));
    expect(result.current).toBe('#040506');
    act(() => tryTheme(null));
    expect(result.current).toBe('#010203');
  });

  it('does not repaint for the same colours', () => {
    const { result } = renderHook(() => useThemeRoleColors());
    const before = result.current;
    act(() => applyTheme('light'));
    expect(result.current).toBe(before);
    act(() => applyTheme('mceu-dark'));
    expect(result.current).not.toBe(before);
  });

  it('a chart line has the palette of the colourblind mode, whatever the theme says', () => {
    paint({ 'chart-1': '#010203' });
    const { result } = renderHook(() => useSeriesColor());
    expect(result.current(0, '#123456')).toBe('var(--chart-1, #123456)');
    act(() => setSavedCvdMode('protan'));
    expect(result.current(0, '#123456')).toMatch(/^#/);
    expect(result.current(0, '#123456')).not.toBe('#123456');
  });
});

const look = (base: string) => readBuiltInTheme(base, undefined, vi.fn()).colors;

describe('the colours the editor starts from', () => {
  it('are those of the charts, the packets and the nodes of the built-in theme', () => {
    const colors = look('mceu-light');
    expect(colors['packet-ack']).toBe(toHex(ownPacketColor('ACK')));
    expect(colors['node-repeater']).toBe('#4d71de');
    expect(look('original')['node-repeater']).toBe(
      builtInRoleColors('original')[CONTACT_TYPE_REPEATER]
    );
    const all = shownColors({ base: 'original', colors: {} }, { ...colors, 'cat-sky': '#0ea5e9' });
    expect(all['chart-1']).toBe('#0ea5e9');
  });

  it('are measured with the card only when the theme names them', () => {
    const before = { card: '#101010', 'packet-ack': '#40c040', 'packet-path': '#30a080' };
    expect(contrastPairs(before, before, {})).toEqual([]);
    const own = { 'packet-ack': '#181818' };
    expect(contrastPairs({ ...before, ...own }, before, own)).toMatchObject([
      { text: 'packet-ack', ground: 'card', min: 3, worse: true },
    ]);
  });

  it('a theme that names none has the warnings it had before there were any', () => {
    const builtIn = { ...look('original'), card: '#1a1b20', 'cat-sky': '#0ea5e9' };
    const own = { card: '#ffffff', 'cat-sky': '#f8f8f8', 'cat-emerald': '#f8f8f8' };
    const before = shownColors({ base: 'original', colors: {} }, builtIn);
    const shown = shownColors({ base: 'original', colors: own }, builtIn);
    expect(shown['chart-1']).toBe('#f8f8f8');
    expect(contrastPairs(shown, before, own).filter(({ text }) => DATA_TOKENS.has(text))).toEqual(
      []
    );
    expect(alikePairs(shown, before, own)).toEqual([]);
  });
});

describe('colours that look alike', () => {
  const builtIn = { 'node-self': '#3b82f6', 'node-room': '#ffaa00', 'node-sensor': '#ffab00' };
  const pairs = (own: Record<string, string>, before: Record<string, string> = builtIn) =>
    alikePairs({ ...before, ...own }, before, own);

  it('counts what the theme did, not what the built-in theme has', () => {
    expect(pairs({})).toEqual([]);
    expect(pairs({ 'node-self': '#3b82f7' })).toEqual([]);
    // Moved, but not closer to each other than they were.
    expect(pairs({ 'node-sensor': '#ffb000' })).toEqual([]);
  });

  it.each([
    [{ 'node-self': '#ac5af9' }, 'node-self', 'node-room'],
    [{ 'packet-path': '#35bc56' }, 'packet-ack', 'packet-path'],
  ])('%o is alike for everybody, also where some readers never saw a difference', (own, a, b) => {
    const found = pairs(own as unknown as Record<string, string>, look('original'));
    expect(found).toContainEqual(expect.objectContaining({ a, b, onlyCvd: false }));
  });

  it('says when only colourblind readers cannot tell them apart', () => {
    const plain = pairs({ 'node-self': '#ffa800' });
    expect(plain.map(({ a, b, onlyCvd }) => [a, b, onlyCvd])).toContainEqual([
      'node-self',
      'node-room',
      false,
    ]);
    // Red and green of the same lightness.
    const colors = { 'packet-ack': '#8a7a00', 'packet-path': '#c05a10' };
    expect(pairs(colors, { 'packet-ack': '#0000ff', 'packet-path': '#ffff00' })).toMatchObject([
      { a: 'packet-ack', b: 'packet-path', onlyCvd: true },
    ]);
  });

  it('does not compare colours that are never in one picture', () => {
    const before = { 'chart-1': '#000000', 'packet-ack': '#ffffff' };
    expect(pairs({ 'chart-1': '#ff0000', 'packet-ack': '#ff0000' }, before)).toEqual([]);
  });
});
