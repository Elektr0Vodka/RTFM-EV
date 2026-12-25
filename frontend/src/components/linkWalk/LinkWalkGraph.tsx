/** The drawing of Link walk: the centre node and its links in a ring. */
import type { KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { useChartWidth } from '../charts/useChartSize';
import {
  LINE_DASH,
  MAX_DRAWN,
  MAX_DRAWN_NARROW,
  NARROW_WIDTH,
  TIER_COLOR,
  ringPoints,
  shortLabel,
  snrText,
  snrTier,
  type LineStyle,
} from './linkWalk';

/** One link as it is drawn: words and numbers, whatever they came from. */
export interface GraphLink {
  /** The other end: a public key, or the first bytes of one. */
  key: string;
  name: string;
  /** First letter of its role; empty when that is not known. */
  letter: string;
  snr: number | null;
  style: LineStyle;
  walkable: boolean;
}

interface Props {
  centre: { name: string; letter: string };
  links: GraphLink[];
  onWalk: (publicKey: string) => void;
}

export function LinkWalkGraph({ centre, links, onWalk }: Props) {
  const t = useT();
  const [boxRef, width] = useChartWidth();
  const narrow = width < NARROW_WIDTH;
  const height = narrow ? 340 : 440;
  const drawn = links.slice(0, narrow ? MAX_DRAWN_NARROW : MAX_DRAWN);
  const points = ringPoints(drawn.length, width, height);
  const cx = width / 2;
  const cy = height / 2;
  const maxChars = narrow ? 14 : 22;

  return (
    <div ref={boxRef} className="w-full">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label={t('link_walk_graph_label', { name: centre.name })}
        // Reduced motion gives everything a 0.01 ms transition, which would animate cx and x.
        className="block **:transition-none"
        data-testid="link-walk-graph"
      >
        {drawn.map((link, i) => (
          <line
            key={link.key}
            x1={cx}
            y1={cy}
            x2={points[i].x}
            y2={points[i].y}
            style={{ stroke: TIER_COLOR[snrTier(link.snr)] }}
            strokeWidth={2.5}
            strokeDasharray={LINE_DASH[link.style]}
            data-line={link.style}
          />
        ))}
        {drawn.map((link, i) => {
          if (link.snr === null) return null;
          // A little past the middle: near the centre the labels would touch.
          const x = cx + (points[i].x - cx) * 0.58;
          const y = cy + (points[i].y - cy) * 0.58;
          return (
            <g key={link.key} className="pointer-events-none">
              <rect
                x={x - 27}
                y={y - 9}
                width={54}
                height={18}
                rx={4}
                className="fill-card stroke-border"
              />
              <text x={x} y={y + 4} textAnchor="middle" className="text-tiny fill-foreground">
                {t('link_walk_db', { value: snrText(link.snr) })}
              </text>
            </g>
          );
        })}
        {drawn.map((link, i) => {
          const { x, y } = points[i];
          const { name, walkable } = link;
          const walk = () => onWalk(link.key);
          return (
            <g
              key={link.key}
              {...(walkable && {
                role: 'button',
                tabIndex: 0,
                'aria-label': t('link_walk_walk_to', { name }),
                onClick: walk,
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  walk();
                },
              })}
              className={
                walkable ? 'group cursor-pointer focus-visible:outline-hidden' : 'opacity-60'
              }
            >
              <title>{name}</title>
              {/* A finger-sized target around the small dot. */}
              <circle cx={x} cy={y} r={22} fill="transparent" />
              <circle
                cx={x}
                cy={y}
                r={13}
                strokeWidth={2}
                className="fill-muted stroke-muted-foreground group-hover:stroke-primary group-focus-visible:stroke-ring"
              />
              <text x={x} y={y + 4} textAnchor="middle" className="text-tiny fill-foreground">
                {link.letter}
              </text>
              <text
                x={x}
                y={y < cy - 1 ? y - 20 : y + 29}
                textAnchor="middle"
                className="text-tiny fill-foreground group-hover:underline"
              >
                {shortLabel(name, maxChars)}
              </text>
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r={22} className="fill-primary" />
        <text
          x={cx}
          y={cy + 5}
          textAnchor="middle"
          className="text-sm font-semibold fill-primary-foreground"
        >
          {centre.letter}
        </text>
      </svg>
      {drawn.length < links.length && (
        <p className="text-xs text-muted-foreground">
          {t('link_walk_drawn', { drawn: drawn.length, count: links.length })}
        </p>
      )}
    </div>
  );
}
