import type { ReactNode } from 'react';

import { useT } from '../../i18n';
import { THEME_SCHEMA, type ThemeColors } from '../../lib/themes/parseTheme';
import { useTokenName } from './tokenNames';

const { charts, packets, nodes } = THEME_SCHEMA.colors;
const WIDTH = 288;
const HEIGHT = 72;
const FLOOR = HEIGHT - 6;

/** A few waves that cross each other, as lines in a chart do. */
const line = (n: number) =>
  Array.from({ length: 23 }, (_, i) => {
    const y = 32 + n * 5 + Math.sin(i / 2.6 + n * 1.7) * (15 - n * 2);
    return `${8 + i * 6},${y.toFixed(1)}`;
  }).join(' ');
/** How much of a column a packet type takes: most is a few types, as in a real mesh. */
const share = (type: number, column: number) =>
  (2 + Math.sin(column * 1.3 + type * 2)) * (type < 4 ? 3 : 1);

type Draw = (colors: ThemeColors, nameOf: (token: string) => string) => ReactNode;

/** What the colours of a group look like where they are used. */
const SAMPLES: Record<string, Draw> = {
  charts: (colors, nameOf) => (
    <>
      {charts.slice(0, 4).map((token, n) => (
        <polyline
          key={token}
          points={line(n)}
          fill="none"
          stroke={colors[token]}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ))}
      {charts.map((token, n) => {
        const height = 52 - ((n * 19) % 34);
        return (
          <rect
            key={token}
            x={154 + n * 16}
            y={FLOOR - height}
            width={12}
            height={height}
            fill={colors[token]}
          >
            <title>{nameOf(token)}</title>
          </rect>
        );
      })}
    </>
  ),
  packets: (colors, nameOf) =>
    Array.from({ length: 17 }, (_, column) => {
      const parts = packets.map((_token, type) => share(type, column));
      const scale = (44 + Math.sin(column / 2) * 14) / parts.reduce((a, b) => a + b, 0);
      let top = FLOOR;
      return packets.map((token, type) => {
        const height = parts[type] * scale;
        top -= height;
        return (
          <rect
            key={`${column} ${token}`}
            x={8 + column * 16}
            y={top}
            width={13}
            height={height}
            fill={colors[token]}
          >
            <title>{nameOf(token)}</title>
          </rect>
        );
      });
    }),
  nodes: (colors, nameOf) =>
    nodes.map((token, n) => (
      <circle
        key={token}
        cx={32 + n * 56}
        cy={HEIGHT / 2}
        r={n === 0 ? 14 : 11}
        fill={n === 0 ? colors[token] : colors.muted}
        stroke={colors[token]}
        strokeWidth={4}
      >
        <title>{nameOf(token)}</title>
      </circle>
    )),
};

/** The groups that have an example. */
export const hasSample = (group: string): boolean => group in SAMPLES;

/**
 * An example in the colours of one version of a theme: a chart, packets over time or
 * nodes, on a card. It is drawn from `colors`, not from the page, so it also shows a
 * theme that is not on it, and stays as it is while the colourblind mode is on.
 */
export function DataSample({ group, colors }: { group: string; colors: ThemeColors }) {
  const t = useT();
  const nameOf = useTokenName();
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={t('theme_editor_example', { group: t(`theme_group_${group}`) })}
      data-theme-sample={group}
      className="mb-1 block w-full rounded"
    >
      <rect width={WIDTH} height={HEIGHT} fill={colors.card} />
      {group !== 'nodes' &&
        [18, 34, 50, FLOOR].map((y) => (
          <line key={y} x1={6} x2={WIDTH - 6} y1={y} y2={y} stroke={colors.border} />
        ))}
      {SAMPLES[group](colors, nameOf)}
    </svg>
  );
}
