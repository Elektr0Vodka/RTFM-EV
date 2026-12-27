import { act, render, renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NodeMark } from '../components/visualizer/NodeMark';
import { NODE_ROLES, roleOfNode } from '../components/visualizer/nodeRoles';
import {
  readSceneColors,
  useSceneColors,
  type SceneColors,
} from '../components/visualizer/sceneColors';
import { setMadeTheme } from '../lib/themes/madeThemes';
import { toHex } from '../lib/themes/pageColors';
import { THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import {
  DEFAULT_NODE_ROLE_COLORS,
  MCEU_ROLE_COLORS,
  OWN_RADIO_COLOR,
  saveNodeRoleColors,
} from '../map/layers/nodeRoleColors';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../types';
import { setSavedCvdMode } from '../utils/accessibility';
import { contrastRatio, deltaE2000, simulateCvd } from '../utils/cvd/colorMath';
import { getDataColors, MIN_SIMULATED_DE2000 } from '../utils/cvd/palettes';
import { ownPacketColor, PACKET_TYPE_COLORS } from '../utils/dataPalette';
import { PACKET_LABELS, seenOn } from '../utils/packetMarkColors';
import { applyTheme } from '../utils/theme';

const ID = 'made:visualizer';
const made = (colors: Record<string, string>): MadeTheme => ({
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'Test',
  variants: { dark: { base: 'original', colors } },
});
const page = (background: string, text: string) => {
  const { style } = document.documentElement;
  style.setProperty('--background', background);
  style.setProperty('--foreground', text);
  style.setProperty('--muted-foreground', '220 10% 50%');
  style.setProperty('--primary', '150 60% 38%');
};
const DARK: [string, string] = ['222 14% 8%', '0 0% 95%'];
const LIGHT: [string, string] = ['40 20% 97%', '220 30% 12%'];
const every = ({ nodes, packets, active }: SceneColors) => [
  ...Object.values(nodes),
  ...Object.values(packets),
  active,
];

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  applyTheme('original');
  page(...DARK);
});
afterEach(() => {
  setSavedCvdMode('off');
  setMadeTheme(ID, null);
  localStorage.clear();
  applyTheme('original');
  document.documentElement.removeAttribute('style');
  vi.unstubAllGlobals();
});

describe('the colours of the graph', () => {
  it('are those of the page, the Node Map and the charts', () => {
    const colors = readSceneColors();
    expect(colors.background).toBe(toHex(DARK[0]));
    expect(colors.text).toBe(toHex(DARK[1]));
    expect(colors.nodes).toMatchObject({
      self: OWN_RADIO_COLOR,
      repeater: DEFAULT_NODE_ROLE_COLORS[CONTACT_TYPE_REPEATER],
      companion: DEFAULT_NODE_ROLE_COLORS[CONTACT_TYPE_CLIENT],
      room: DEFAULT_NODE_ROLE_COLORS[CONTACT_TYPE_ROOM],
      sensor: DEFAULT_NODE_ROLE_COLORS[CONTACT_TYPE_SENSOR],
    });
    expect(colors.packets.ACK).toBe(toHex(ownPacketColor('ACK')));
    expect(colors.packets.AD).toBe(toHex(ownPacketColor('ADVERT')));
    expect(colors.packets['?']).toBe(toHex(PACKET_TYPE_COLORS.unknown));
    expect(colors.packets.ACK).not.toBe(colors.nodes.self);
  });

  it('take a picked colour first, then the colourblind palette, then the theme', () => {
    applyTheme('mceu-dark');
    page(...DARK);
    const repeater = () => readSceneColors().nodes.repeater;
    expect(repeater()).toBe(MCEU_ROLE_COLORS.dark[CONTACT_TYPE_REPEATER]);
    setSavedCvdMode('deutan');
    expect(repeater()).toBe(getDataColors('deutan', 'dark').roles[CONTACT_TYPE_REPEATER]);
    saveNodeRoleColors({ ...DEFAULT_NODE_ROLE_COLORS, [CONTACT_TYPE_REPEATER]: '#ff00ff' });
    expect(repeater()).toBe('#ff00ff');
  });

  it('take what a made theme names, unless that cannot be seen', () => {
    const colors = { 'node-self': '#ffcc00', 'packet-advert': '#ff88aa', 'packet-ack': '#17181c' };
    setMadeTheme(ID, made(colors));
    applyTheme(ID);
    page(...DARK);
    expect(readSceneColors().nodes.self).toBe('#ffcc00');
    expect(readSceneColors().packets.AD).toBe('#ff88aa');
    expect(readSceneColors().packets.ACK).toBe(toHex(ownPacketColor('ACK')));
  });

  it.each<[string, [string, string]]>([
    ['dark', DARK],
    ['light', LIGHT],
  ])('can all be seen on a %s page, in every colourblind mode', (_name, tokens) => {
    for (const mode of ['off', 'protan', 'deutan', 'tritan'] as const) {
      setSavedCvdMode(mode);
      page(...tokens);
      const colors = readSceneColors();
      for (const color of every(colors)) {
        expect(contrastRatio(color, colors.background)).toBeGreaterThanOrEqual(3);
      }
      if (mode === 'off') continue;
      const packets = Object.values(colors.packets).map((color) => simulateCvd(color, mode));
      packets.forEach((a, i) => {
        for (const b of packets.slice(i + 1)) {
          expect(deltaE2000(a, b)).toBeGreaterThanOrEqual(MIN_SIMULATED_DE2000);
        }
      });
    }
  });

  it('keep a white repeater and a grey companion apart on a light page', () => {
    page(...LIGHT);
    const { repeater, companion } = readSceneColors().nodes;
    expect(deltaE2000(repeater, companion)).toBeGreaterThan(20);
  });

  it.each([
    '#c46',
    '#cc4466',
    '#cc446680',
    'hsl(12, 80%, 50%)',
    '12 80% 50%',
    'hsl(12 80% 50% / 1.4)',
    'hsla(12, 80%, 50%, -0.2)',
    'rgba(200, 60, 90, 7)',
    'rgb(200 60 90 / -1)',
    'nonsense',
    '',
  ])('are plain hex, whatever the page has: %s', (written) => {
    for (const name of ['--background', '--foreground', '--muted-foreground', '--primary']) {
      document.documentElement.style.setProperty(name, written);
    }
    const warn = vi.spyOn(console, 'warn');
    const colors = readSceneColors();
    for (const color of [colors.background, colors.text, colors.muted, ...every(colors)]) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
      expect(new THREE.Color(color).getHexString()).toBe(color.slice(1));
    }
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('picks another shade only when none can be seen', () => {
    expect(seenOn('#000000', ['#111111', '#ff0000'])).toBe('#ff0000');
    expect(seenOn('#ffffff', ['#f8fafc', '#f8fafc'])).toMatch(/^#0/);
    expect(contrastRatio(seenOn('#ffffff', ['#eedd11']), '#ffffff')).toBeGreaterThanOrEqual(3);
  });

  it('follow a picked colour, a theme and a mode without a reload, and are else the same object', () => {
    const { result } = renderHook(() => useSceneColors());
    const first = result.current;
    act(() => void window.dispatchEvent(new Event('remoteterm-role-colors-change')));
    expect(result.current).toBe(first);
    act(() => saveNodeRoleColors({ ...DEFAULT_NODE_ROLE_COLORS, [CONTACT_TYPE_ROOM]: '#00ffff' }));
    expect(result.current.nodes.room).toBe('#00ffff');
    act(() => setSavedCvdMode('tritan'));
    expect(result.current.packets.AD).toBe(getDataColors('tritan', 'dark').hops[0]);
    page(...LIGHT);
    act(() => applyTheme('light'));
    expect(result.current.background).toBe(toHex(LIGHT[0]));
  });
});

describe('the shape of a node', () => {
  const node = { type: 'client', isAmbiguous: false } as const;
  it('says what it is, and a guess is not known', () => {
    expect(roleOfNode({ ...node, type: 'self' }, undefined)).toBe('self');
    expect(roleOfNode(node, CONTACT_TYPE_CLIENT)).toBe('companion');
    expect(roleOfNode(node, CONTACT_TYPE_ROOM)).toBe('room');
    expect(roleOfNode(node, CONTACT_TYPE_SENSOR)).toBe('sensor');
    expect(roleOfNode({ ...node, type: 'repeater' }, CONTACT_TYPE_REPEATER)).toBe('repeater');
    expect(roleOfNode({ ...node, type: 'repeater' }, undefined)).toBe('repeater');
    expect(roleOfNode({ type: 'repeater', isAmbiguous: true }, undefined)).toBe('unknown');
    expect(roleOfNode(node, undefined)).toBe('unknown');
    expect(roleOfNode(node, 0)).toBe('unknown');
    expect(roleOfNode(node, 99)).toBe('unknown');
  });

  it('is another one for every role in the legend', () => {
    const drawn = NODE_ROLES.map((role) => {
      const { container } = render(<NodeMark role={role} color="#123456" />);
      return container.querySelector('svg')!.innerHTML;
    });
    expect(new Set(drawn).size).toBe(NODE_ROLES.length);
    expect(PACKET_LABELS).not.toContain('TR');
  });
});
