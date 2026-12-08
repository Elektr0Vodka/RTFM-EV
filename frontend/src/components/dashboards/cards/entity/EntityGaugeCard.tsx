import { cn } from '@/lib/utils';
import { useT } from '../../../../i18n';
import type { CardRenderProps } from '../../cardTypes';
import { EntityCardBody } from './EntityCardBody';
import { parseEntityConfig, type EntityGaugeConfig } from './entityConfig';
import { formatMetricValue, suggestedRange } from './metrics';
import { formatAge, gaugeFraction, isOutside, type Point } from './series';
import { useNowSec } from './useEntityData';

const R = 40;
const CX = 50;
const CY = 50;

function arcTo(fraction: number): string {
  const angle = Math.PI * (1 - fraction);
  const x = CX + R * Math.cos(angle);
  const y = CY - R * Math.sin(angle);
  return `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
}

/** Scale: the card's own min/max, else the metric's usual range, else the data's. */
function scale(config: EntityGaugeConfig, points: Point[]): { min: number; max: number } {
  const suggested = config.metric ? suggestedRange(config.metric) : null;
  const values = points.map((p) => p.value);
  const min = config.min ?? suggested?.min ?? Math.min(...values);
  let max = config.max ?? suggested?.max ?? Math.max(...values);
  if (max <= min) max = min + 1;
  return { min, max };
}

/** The newest reading on a half-circle scale, coloured when outside the thresholds. */
export function EntityGaugeCard({ card }: CardRenderProps<Record<string, unknown>>) {
  const t = useT();
  const now = useNowSec();
  const config = parseEntityConfig(card.config, 'gauge') as unknown as EntityGaugeConfig;
  return (
    <EntityCardBody config={config} win="latest">
      {({ latest, points }) => {
        const metric = config.metric!;
        const { min, max } = scale(config, points);
        const fraction = gaugeFraction(latest.value, min, max);
        const text = formatMetricValue(metric, latest.value);
        const warn = isOutside(latest.value, config);
        return (
          <div className="flex h-full flex-col items-center justify-center">
            <svg
              viewBox="0 0 100 58"
              className="h-full max-h-40 w-full"
              role="meter"
              aria-label={text}
              aria-valuemin={min}
              aria-valuemax={max}
              aria-valuenow={latest.value}
              aria-valuetext={text}
            >
              <path
                d={arcTo(1)}
                fill="none"
                stroke="currentColor"
                strokeWidth={8}
                strokeLinecap="round"
                className="text-muted"
              />
              {fraction > 0 && (
                <path
                  d={arcTo(fraction)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={8}
                  strokeLinecap="round"
                  className={cn(warn ? 'text-warning' : 'text-primary')}
                />
              )}
              <text
                x={CX}
                y={CY - 4}
                textAnchor="middle"
                className="fill-foreground text-[11px] font-semibold"
              >
                {text}
              </text>
            </svg>
            <div className="text-xs text-muted-foreground">{formatAge(now - latest.ts, t)}</div>
          </div>
        );
      }}
    </EntityCardBody>
  );
}
