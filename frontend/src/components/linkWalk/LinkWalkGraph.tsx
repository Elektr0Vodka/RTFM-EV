/** The drawing of Link walk: the centre node and its links in a ring. */
import type { KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import type { LinkWalkLink, LinkWalkNode } from '../../types';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { useChartWidth } from '../charts/useChartSize';
import {
  LINE_DASH,
  MAX_DRAWN,
  MAX_DRAWN_NARROW,
  NARROW_WIDTH,
  TIER_COLOR,
  lineStyle,
  ringPoints,
  shortLabel,
  snrText,
  snrTier,
} from './linkWalk';

interface Props {
  centre: LinkWalkNode;
  links: LinkWalkLink[];
  nameOf: (node: LinkWalkNode) => string;
  onWalk: (publicKey: string) => void;
}

export function LinkWalkGraph({ centre, links, nameOf, onWalk }: Props) {
  const t = useT();
  const [boxRef, width] = useChartWidth();
  const narrow = width < NARROW_WIDTH;
  const height = narrow ? 340 : 440;
  const drawn = links.slice(0, narrow ? MAX_DRAWN_NARROW : MAX_DRAWN);
  const points = ringPoints(drawn.length, width, height);
  const cx = width / 2;
  const cy = height / 2;
  const maxChars = narrow ? 14 : 22;
  const letter = (node: LinkWalkNode) =>
    node.kind === 'contact' && node.type ? contactTypeLabel(node.type, t).charAt(0) : '';

  return (
    <div ref={boxRef} className="w-full">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label={t('link_walk_graph_label', { name: nameOf(centre) })}
        // Reduced motion gives everything a 0.01 ms transition, which would animate cx and x.
        className="block **:transition-none"
        data-testid="link-walk-graph"
      >
        {drawn.map((link, i) => (
          <line
            key={link.peer.pubkey}
            x1={cx}
            y1={cy}
            x2={points[i].x}
            y2={points[i].y}
            style={{ stroke: TIER_COLOR[snrTier(link.snr)] }}
            strokeWidth={2.5}
            strokeDasharray={LINE_DASH[lineStyle(link)]}
            data-line={lineStyle(link)}
          />
        ))}
        {drawn.map((link, i) => {
          if (link.snr === null) return null;
          // A little past the middle: near the centre the labels would touch.
          const x = cx + (points[i].x - cx) * 0.58;
          const y = cy + (points[i].y - cy) * 0.58;
          return (
            <g key={link.peer.pubkey} className="pointer-events-none">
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
          const name = nameOf(link.peer);
          const walkable = !link.peer.is_prefix;
          const walk = () => onWalk(link.peer.pubkey);
          return (
            <g
              key={link.peer.pubkey}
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
                {letter(link.peer)}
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
          {letter(centre)}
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
