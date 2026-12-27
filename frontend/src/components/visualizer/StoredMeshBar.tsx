import { useT, type TFn } from '../../i18n';
import { cn } from '@/lib/utils';
import { Slider } from '../ui/slider';
import { AGE_SHADES, LINK_WIDTHS, shadeCss } from './shared';
import { MIN_SEEN_STEPS } from './storedMesh';

function Line({ width = 2, color, dashed }: { width?: number; color: string; dashed?: boolean }) {
  return (
    <svg width="26" height="8" aria-hidden className="shrink-0">
      <line
        x1="0"
        x2="26"
        y1="4"
        y2="4"
        style={{ stroke: color }}
        strokeWidth={width}
        strokeDasharray={dashed ? '7 5' : undefined}
      />
    </svg>
  );
}

function duration(t: TFn, seconds: number): string {
  if (seconds < 3600) return t('visualizer_age_minutes', { n: seconds / 60 });
  if (seconds < 86400) return t('visualizer_age_hours', { n: seconds / 3600 });
  return t('visualizer_age_days', { n: seconds / 86400 });
}

/** What the lines of a stored period mean, and how often a link must have been seen to be drawn. */
export function StoredMeshBar({
  ages,
  steps,
  minSeen,
  onMinSeen,
  oneRow = false,
}: {
  /** Seconds up to which a line is fresh, and up to which it is not yet old. */
  ages: readonly [number, number];
  /** Lower bounds of the wider lines (`widthSteps`). */
  steps: number[];
  minSeen: number;
  onMinSeen: (value: number) => void;
  /** On a phone one row that scrolls sideways, to leave the height to the graph. */
  oneRow?: boolean;
}) {
  const t = useT();
  // A number that is not a step (from other settings) shows as the step below it.
  const step = MIN_SEEN_STEPS.filter((value) => value <= minSeen).length - 1;
  const plain = shadeCss(AGE_SHADES[1]);
  const bounds = [1, ...steps];
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-5 gap-y-1 border-b lg:flex-nowrap border-border px-3 py-1.5 text-xs',
        oneRow && 'max-md:flex-nowrap max-md:overflow-x-auto'
      )}
    >
      <Slider
        className="w-44 shrink-0"
        label={t('visualizer_min_seen_label')}
        valueText={t('visualizer_min_seen_value', { count: MIN_SEEN_STEPS[step] })}
        title={t('visualizer_min_seen_title')}
        min={0}
        max={MIN_SEEN_STEPS.length - 1}
        value={step}
        onValueChange={(at) => onMinSeen(MIN_SEEN_STEPS[at])}
      />
      <ul
        aria-label={t('visualizer_lines_legend')}
        className={cn(
          'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5',
          oneRow && 'max-md:shrink-0 max-md:flex-nowrap max-md:whitespace-nowrap'
        )}
      >
        {bounds.map((bound, i) => (
          <li key={bound} className="flex items-center gap-1.5">
            <Line width={LINK_WIDTHS[i]} color={plain} />
            {i + 1 < bounds.length
              ? bounds[i + 1] - 1 === bound
                ? bound
                : `${bound}-${bounds[i + 1] - 1}`
              : `${bound}+`}
            {i === bounds.length - 1 && ` ${t('visualizer_legend_packets')}`}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <Line color={shadeCss(AGE_SHADES[0])} />
          {t('visualizer_legend_fresh', { time: duration(t, ages[0]) })}
        </li>
        <li className="flex items-center gap-1.5">
          <Line color={shadeCss(AGE_SHADES[1])} />
          {t('visualizer_legend_fresh', { time: duration(t, ages[1]) })}
        </li>
        <li className="flex items-center gap-1.5">
          <Line color={shadeCss(AGE_SHADES[2])} />
          {t('visualizer_legend_old')}
        </li>
        <li className="flex items-center gap-1.5" title={t('visualizer_legend_guess_title')}>
          <Line color={plain} dashed />
          {t('visualizer_legend_guess')}
        </li>
      </ul>
    </div>
  );
}
