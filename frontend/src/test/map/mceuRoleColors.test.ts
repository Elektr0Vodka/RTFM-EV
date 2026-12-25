// Role colours per theme: today's set everywhere, the analyzer's under MCEU.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_NODE_ROLE_COLORS,
  effectiveRoleColors,
  MCEU_ROLE_COLORS,
  ROLE_COLORS_CHANGE_EVENT,
  roleColorFor,
  saveNodeRoleColors,
  themeRoleColors,
} from '../../map/layers/nodeRoleColors';
import { NODE_TYPE_STROKE, strokeColorExpr } from '../../map/layers/nodesLayer';
import { getDataColors } from '../../utils/cvd/palettes';
import { THEMES } from '../../utils/theme';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../../types';

const UNKNOWN = 0;

beforeEach(() => localStorage.clear());

describe('themeRoleColors', () => {
  it('gives the analyzer’s colours under the two MCEU themes', () => {
    expect(themeRoleColors('mceu-light')).toEqual({
      [UNKNOWN]: '#6b7080',
      [CONTACT_TYPE_CLIENT]: '#338e62',
      [CONTACT_TYPE_REPEATER]: '#4d71de',
      [CONTACT_TYPE_ROOM]: '#7a4e8f',
      [CONTACT_TYPE_SENSOR]: '#966c13',
    });
    expect(themeRoleColors('mceu-dark')).toEqual({
      [UNKNOWN]: '#8e93a0',
      [CONTACT_TYPE_CLIENT]: '#68c091',
      [CONTACT_TYPE_REPEATER]: '#6087f6',
      [CONTACT_TYPE_ROOM]: '#ce9fe5',
      [CONTACT_TYPE_SENSOR]: '#b58a3a',
    });
  });

  it.each(THEMES.map((t) => t.id).filter((id) => !id.startsWith('mceu-')))(
    'keeps today’s colours under %s',
    (id) => {
      expect(themeRoleColors(id)).toBe(DEFAULT_NODE_ROLE_COLORS);
      expect(themeRoleColors(id)).toEqual(NODE_TYPE_STROKE);
    }
  );
});

describe('effectiveRoleColors with a theme set', () => {
  const stock = MCEU_ROLE_COLORS.dark;

  it('gives roles on their stock colour the theme’s', () => {
    expect(effectiveRoleColors(DEFAULT_NODE_ROLE_COLORS, 'off', 'dark', stock)).toEqual(stock);
  });

  it('lets a picked colour win over the theme', () => {
    const saved = { ...DEFAULT_NODE_ROLE_COLORS, [CONTACT_TYPE_REPEATER]: '#ff0000' };
    expect(effectiveRoleColors(saved, 'off', 'dark', stock)).toEqual({
      ...stock,
      [CONTACT_TYPE_REPEATER]: '#ff0000',
    });
  });

  it('lets the colourblind palette win over the theme, and a pick over both', () => {
    const saved = { ...DEFAULT_NODE_ROLE_COLORS, [CONTACT_TYPE_ROOM]: '#00ff00' };
    const out = effectiveRoleColors(saved, 'tritan', 'light', MCEU_ROLE_COLORS.light);
    const palette = getDataColors('tritan', 'light').roles;
    expect(out[CONTACT_TYPE_CLIENT]).toBe(palette[CONTACT_TYPE_CLIENT]);
    expect(out[CONTACT_TYPE_SENSOR]).toBe(palette[CONTACT_TYPE_SENSOR]);
    expect(out[CONTACT_TYPE_ROOM]).toBe('#00ff00');
    // The palettes have no colour for an unknown role: the theme's stays.
    expect(out[UNKNOWN]).toBe(MCEU_ROLE_COLORS.light[UNKNOWN]);
  });

  it('is unchanged without a theme set', () => {
    expect(effectiveRoleColors(DEFAULT_NODE_ROLE_COLORS, 'off', 'dark')).toBe(
      DEFAULT_NODE_ROLE_COLORS
    );
  });
});

describe('roleColorFor', () => {
  it('falls back to the set’s unknown colour, else to the companion one', () => {
    expect(roleColorFor(MCEU_ROLE_COLORS.dark, 7)).toBe(MCEU_ROLE_COLORS.dark[UNKNOWN]);
    expect(roleColorFor(DEFAULT_NODE_ROLE_COLORS, 0)).toBe(
      DEFAULT_NODE_ROLE_COLORS[CONTACT_TYPE_CLIENT]
    );
    expect(roleColorFor(DEFAULT_NODE_ROLE_COLORS, CONTACT_TYPE_ROOM)).toBe('#a855f7');
  });
});

describe('strokeColorExpr for unknown roles', () => {
  it('uses the set’s unknown colour as the default', () => {
    const expr = strokeColorExpr(MCEU_ROLE_COLORS.light) as unknown as unknown[];
    expect(expr[expr.length - 1]).toBe('#6b7080');
  });

  it('keeps today’s default without one', () => {
    const expr = strokeColorExpr() as unknown as unknown[];
    expect(expr[expr.length - 1]).toBe('#0f172a');
  });
});

describe('saveNodeRoleColors', () => {
  it('tells the page a picked colour changed', () => {
    const seen = vi.fn();
    window.addEventListener(ROLE_COLORS_CHANGE_EVENT, seen);
    saveNodeRoleColors({ ...DEFAULT_NODE_ROLE_COLORS, [CONTACT_TYPE_CLIENT]: '#ff0000' });
    window.removeEventListener(ROLE_COLORS_CHANGE_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
