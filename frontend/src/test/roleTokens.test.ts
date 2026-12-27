// The role colours as CSS custom properties on <html>, for the avatar rings.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { paintMadeTheme } from '../lib/themes/paintTheme';
import type { MadeTheme } from '../lib/themes/parseTheme';
import {
  DEFAULT_NODE_ROLE_COLORS,
  MCEU_ROLE_COLORS,
  saveNodeRoleColors,
} from '../map/layers/nodeRoleColors';
import { setSavedCvdMode } from '../utils/accessibility';
import { getDataColors } from '../utils/cvd/palettes';
import { followRoleTokens, refreshRoleTokens } from '../utils/roleTokens';
import { CONTACT_TYPE_CLIENT, CONTACT_TYPE_REPEATER } from '../types';

const root = () => document.documentElement;
const token = (role: string) => root().style.getPropertyValue(`--role-${role}`);
const ALL = ['client', 'repeater', 'room', 'sensor', 'unknown'];

let stop: (() => void) | undefined;

beforeEach(() => localStorage.clear());
afterEach(() => {
  stop?.();
  stop = undefined;
  delete root().dataset.theme;
  setSavedCvdMode('off');
  root().removeAttribute('style');
});

describe('role tokens', () => {
  it('are set from the theme’s set under MCEU', () => {
    root().dataset.theme = 'mceu-light';
    refreshRoleTokens();
    expect(token('client')).toBe('#338e62');
    expect(token('repeater')).toBe('#4d71de');
    expect(token('room')).toBe('#7a4e8f');
    expect(token('sensor')).toBe('#966c13');
    expect(token('unknown')).toBe('#6b7080');
  });

  it.each([undefined, 'light', 'windows-95', 'mirc'])('are absent under %s', (theme) => {
    root().dataset.theme = 'mceu-dark';
    refreshRoleTokens();
    if (theme) root().dataset.theme = theme;
    else delete root().dataset.theme;
    refreshRoleTokens();
    for (const role of ALL) expect(token(role)).toBe('');
  });

  it('leave out a colour that the set does not have', () => {
    const version = { base: 'original', colors: { 'node-room': '#010203' } };
    const theme = { format: 'rtfm-ev-theme', version: 1, name: 'T', variants: { dark: version } };
    paintMadeTheme({ theme: theme as MadeTheme, version });
    refreshRoleTokens();
    expect(token('room')).toBe('#010203');
    expect(token('client')).toBe(DEFAULT_NODE_ROLE_COLORS[CONTACT_TYPE_CLIENT]);
    expect(token('unknown')).toBe('');
    paintMadeTheme(null);
  });

  it('follow a picked colour, the colourblind mode and the theme as they change', () => {
    root().dataset.theme = 'mceu-dark';
    stop = followRoleTokens();
    expect(token('client')).toBe(MCEU_ROLE_COLORS.dark[CONTACT_TYPE_CLIENT]);

    saveNodeRoleColors({ ...DEFAULT_NODE_ROLE_COLORS, [CONTACT_TYPE_REPEATER]: '#ff0000' });
    expect(token('repeater')).toBe('#ff0000');

    setSavedCvdMode('deutan');
    // jsdom has no --card, so the tone reads dark, as the theme is.
    expect(token('client')).toBe(getDataColors('deutan', 'dark').roles[CONTACT_TYPE_CLIENT]);
    expect(token('repeater')).toBe('#ff0000');

    root().dataset.theme = 'light';
    setSavedCvdMode('off');
    expect(token('client')).toBe('');
  });
});
