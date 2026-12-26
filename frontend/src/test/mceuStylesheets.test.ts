import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MCEU_ROLE_COLORS } from '../map/layers/nodeRoleColors';
import { getDataColors } from '../utils/cvd/palettes';

// Vitest serves CSS imports empty, so read the files from disk.
const read = (file: string) =>
  readFileSync(resolve(__dirname, '..', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const MCEU_FILES = ['themes-mceu.css', 'themes-mceu-shell.css', 'themes-mceu-map.css'];
const LAYER_ORDER = [
  'themes.css',
  ...MCEU_FILES,
  'themes-made.css',
  'styles.css',
  'popout/popout.css',
];

type Rgb = [number, number, number];

const hex = (value: string) =>
  [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as Rgb;

/** The eight MCEU avatar fills, by `data-av-slot`. */
function avatarFills(): string[] {
  const css = read('themes-mceu.css');
  return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const m = new RegExp(`\\[data-av-slot='${i}'\\]\\s*\\{\\s*--av-fill:\\s*(#[0-9a-f]{6})`).exec(
      css
    );
    if (!m) throw new Error(`no fill for slot ${i}`);
    return m[1];
  });
}

/** The inset layers of each avatar `box-shadow`, outermost first. */
function avatarShadows(): { selector: string; layers: { spread: number; colour: string }[] }[] {
  return [...read('themes-mceu.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector.includes("[data-slot='contact-avatar']"))
    .flatMap(([, selector, body]) => {
      const shadow = /box-shadow:\s*([^;]+);/.exec(body)?.[1];
      if (!shadow) return [];
      const layers = [
        ...shadow.matchAll(/inset 0 0 0 ([\d.]+)px (hsl\(var\([^)]*\)\)|var\([^)]*\))/g),
      ];
      return [
        {
          selector: selector.trim(),
          layers: layers.map((m) => ({ spread: Number(m[1]), colour: m[2] })),
        },
      ];
    });
}

/** The `H S% L%` tokens of one theme block, as sRGB. */
function tokens(theme: string): (name: string) => Rgb {
  const css = read('themes-mceu.css');
  const at = css.indexOf(`:root[data-theme='${theme}'] {`);
  const body = css.slice(at, css.indexOf('}', at));
  return (name) => {
    const m = new RegExp(`${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%`).exec(body);
    if (!m) throw new Error(`${theme} has no ${name}`);
    const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [f(0), f(8), f(4)];
  };
}

function contrast(a: Rgb, b: Rgb): number {
  const lum = (c: Rgb) => {
    const [r, g, bl] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('MCEU stylesheets', () => {
  it('load in the utilities layer, after themes.css and before styles.css', () => {
    const imports = [...read('app-layers.css').matchAll(/@import '\.\/(.+?)' layer\((\w+)\)/g)];
    expect(imports.map((m) => m[1])).toEqual(LAYER_ORDER);
    expect(new Set(imports.map((m) => m[2]))).toEqual(new Set(['utilities']));
  });

  it('are all read by the colour token check', () => {
    const script = readFileSync(resolve(__dirname, '../../../scripts/colour_tokens.py'), 'utf8');
    for (const file of MCEU_FILES) expect(script).toContain(`"${file}"`);
  });

  it('hold every MCEU rule, and only MCEU rules', () => {
    expect(read('themes.css')).not.toContain('mceu');
    for (const file of MCEU_FILES) {
      const css = read(file).replace(/@media[^{]*\{/g, '');
      for (const [, selectors] of css.matchAll(/([^{}]+)\{/g)) {
        if (selectors.trim()) expect(selectors).toMatch(/\[data-theme\^?='mceu-/);
      }
    }
  });

  it('keep the desktop map card above the playback bar, as its own class does', () => {
    const own = /max-h-\[calc\(100%-([\d.]+rem)\)\]/.exec(read('map/controls/MapLayerCard.tsx'));
    const desktop = read('themes-mceu-map.css');
    const rule = /\[data-map-chips\] \[data-slot='map-card'\] \{\s*max-height: ([^;]+);/.exec(
      desktop
    );
    expect(own?.[1]).toBeTruthy();
    expect(rule?.[1]).toContain(`min(100% - ${own![1]},`);
  });

  it('restyle popups on the Node Map only, not on the small maps', () => {
    const css = read('map/maplibreTheme.css').replace(/@media[^{]*\{/g, '');
    const own = [...css.matchAll(/([^{}]+)\{/g)]
      .flatMap(([, selectors]) => selectors.split(/,(?![^(]*\))/))
      .filter((selector) => selector.includes('mceu'));
    expect(own.length).toBeGreaterThan(0);
    for (const selector of own) {
      expect(selector.trim()).toMatch(/^\[data-theme\^='mceu-'\]\s+\[data-map-chips\]/);
    }
  });

  it.each([
    ['msg-ack', '--success'],
    ['msg-ack-none', '--warning'],
    ['msg-ack-pending', '--warning'],
    ['msg-ack-failed', '--destructive'],
  ])('colour the delivery mark .%s with %s, scoped to MCEU', (mark, token) => {
    const selector = `[data-theme^='mceu-'] .${mark}`;
    const colours = [...read('themes-mceu.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors.split(',').some((s) => s.trim() === selector))
      .map(([, , body]) => /(?:^|;)\s*color:\s*([^;]+);/.exec(body)?.[1])
      .filter(Boolean);
    expect(colours).toEqual([`hsl(var(${token}))`]);
  });

  it.each(['mceu-light', 'mceu-dark'])('%s: delivery marks reach 4.5:1 as text', (theme) => {
    const t = tokens(theme);
    for (const ground of ['--background', '--msg-incoming', '--msg-outgoing']) {
      for (const colour of ['--success', '--warning', '--destructive']) {
        expect(contrast(t(colour), t(ground))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(['mceu-light', 'mceu-dark'])('%s: accent and captions reach 4.5:1 as text', (theme) => {
    const t = tokens(theme);
    for (const ground of ['--background', '--card', '--msg-outgoing']) {
      expect(contrast(t('--primary'), t(ground))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t('--muted-foreground'), t(ground))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(t('--primary-foreground'), t('--primary'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t('--primary-foreground'), t('--mceu-accent-hover'))).toBeGreaterThanOrEqual(
      4.5
    );
  });

  it.each(['mceu-light', 'mceu-dark'])('%s: status text reaches 4.5:1 on its own tint', (theme) => {
    const t = tokens(theme);
    const tint = (colour: Rgb, ground: Rgb, alpha: number) =>
      colour.map((v, i) => v * alpha + ground[i] * (1 - alpha)) as Rgb;
    for (const ground of ['--background', '--card', '--secondary']) {
      // The "Direct" chip (/15) and error lines (/10).
      const ok = tint(t('--status-connected'), t(ground), 0.15);
      const bad = tint(t('--destructive'), t(ground), 0.1);
      expect(contrast(t('--mceu-ok-ink'), ok)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t('--mceu-bad-ink'), bad)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(['mceu-light', 'mceu-dark'])('%s: shared controls reach their contrast', (theme) => {
    const t = tokens(theme);
    // Accent text on ground-2: light takes the ink there, dark keeps the accent.
    const accent = theme === 'mceu-light' ? '--mceu-accent-ink' : '--primary';
    expect(contrast(t(accent), t('--secondary'))).toBeGreaterThanOrEqual(4.5);
    // A disabled button, and a segment on its track.
    expect(contrast(t('--muted-foreground'), t('--mceu-surface-2'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t('--secondary-foreground'), t('--muted'))).toBeGreaterThanOrEqual(4.5);
    // The off track of a switch and the white knob on it: 3:1 for a control.
    for (const ground of ['--background', '--card', '--secondary']) {
      const track = t('--muted-foreground').map((v, i) => v * 0.85 + t(ground)[i] * 0.15) as Rgb;
      expect(contrast(track, t(ground))).toBeGreaterThanOrEqual(3);
      expect(contrast([1, 1, 1], track)).toBeGreaterThanOrEqual(3);
    }
  });

  it('name only data-slot hooks that a component renders', () => {
    const src = resolve(__dirname, '..');
    const rendered = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !/^test[\\/]/.test(f))
      .map((f) => readFileSync(resolve(src, f), 'utf8'))
      .join('\n');
    const slots = new Set(
      MCEU_FILES.flatMap((f) => [...read(f).matchAll(/\[data-slot='([\w-]+)'\]/g)].map((m) => m[1]))
    );
    expect(slots.size).toBeGreaterThan(10);
    for (const slot of slots) expect(rendered, slot).toContain(`data-slot="${slot}"`);
  });

  it('give contact avatars eight fills that white text is readable on', () => {
    const fills = avatarFills();
    expect(new Set(fills).size).toBe(8);
    for (const fill of fills) expect(contrast(hex(fill), [1, 1, 1])).toBeGreaterThanOrEqual(4.5);
  });

  // No ring reaches 3:1 against the fills (in light, none even 2:1), so at every
  // size something the ring does stand out from has to lie between the two.
  it.each(['light', 'dark'] as const)(
    '%s: the avatar ring is told apart from whatever fill lies inside it, at every size',
    (tone) => {
      const card = tokens(`mceu-${tone}`)('--card');
      const rings = [
        ...Object.values(MCEU_ROLE_COLORS[tone]),
        ...(['protan', 'deutan', 'tritan'] as const).flatMap((mode) =>
          Object.values(getDataColors(mode, tone).roles)
        ),
      ];
      const shadows = avatarShadows();
      // The avatar and its small size.
      expect(shadows).toHaveLength(2);
      for (const { selector, layers } of shadows) {
        const [ring, gap] = layers;
        expect(ring.colour, selector).toBe('var(--avatar-ring)');
        const separated = gap?.colour === 'hsl(var(--card))' && gap.spread - ring.spread >= 1;
        for (const colour of rings) {
          for (const fill of avatarFills()) {
            expect(
              contrast(hex(colour), separated ? card : hex(fill)),
              `${selector}: ring ${colour} on fill ${fill}`
            ).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  );

  it('take the avatar ring from the role tokens, with no role colour of their own', () => {
    const css = read('themes-mceu.css');
    for (const role of ['client', 'repeater', 'room', 'sensor', 'unknown']) {
      expect(css).toContain(`var(--role-${role})`);
    }
  });
});
