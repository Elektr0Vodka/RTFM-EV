import { useT } from '../i18n';
import { BASE_TIME_RANGES, CUSTOM_RANGE_ID, type TimeRange } from '../utils/timeRanges';
import { DateTimeField } from './DateTimeField';
import { Button } from './ui/button';

interface TimeRangeSelectorProps {
  value: string;
  onChange: (id: string) => void;
  extrasBefore?: TimeRange[];
  extrasAfter?: TimeRange[];
  extrasSpecial?: TimeRange[];
  showCustom?: boolean;
  customStart: string;
  customEnd: string;
  onCustomStartChange: (v: string) => void;
  onCustomEndChange: (v: string) => void;
  onApplyCustom: (startSec: number, endSec: number) => void;
  className?: string;
}

export function TimeRangeSelector({
  value,
  onChange,
  extrasBefore = [],
  extrasAfter = [],
  extrasSpecial = [],
  showCustom = true,
  customStart,
  customEnd,
  onCustomStartChange,
  onCustomEndChange,
  onApplyCustom,
  className,
}: TimeRangeSelectorProps) {
  const t = useT();
  // Always render the main buttons shortest-to-longest, regardless of which
  // slot an extra came from, so windows never read out of order (e.g. a 30m
  // extra placed "before" the 20m base window). null seconds sort last.
  const mainRanges = [...extrasBefore, ...BASE_TIME_RANGES, ...extrasAfter].sort(
    (a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity)
  );

  function btnClass(active: boolean): string {
    // The ::after widens the touch area without changing the layout.
    return `relative rounded px-2 py-0.5 text-xs transition pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2 ${
      active
        ? 'bg-primary text-primary-foreground font-medium'
        : 'border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
    }`;
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-1">
        {mainRanges.map((r) => (
          <button key={r.id} onClick={() => onChange(r.id)} className={btnClass(value === r.id)}>
            {t(r.labelKey)}
          </button>
        ))}
        {(extrasSpecial.length > 0 || showCustom) && (
          <span className="mx-1 h-4 w-px bg-border" aria-hidden />
        )}
        {extrasSpecial.map((r) => (
          <button key={r.id} onClick={() => onChange(r.id)} className={btnClass(value === r.id)}>
            {t(r.labelKey)}
          </button>
        ))}
        {showCustom && (
          <button
            onClick={() => onChange(CUSTOM_RANGE_ID)}
            className={btnClass(value === CUSTOM_RANGE_ID)}
          >
            {t('time_range_custom')}
          </button>
        )}
      </div>
      {showCustom && value === CUSTOM_RANGE_ID && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-muted-foreground">{t('time_range_from')}</span>
          <DateTimeField
            mode="datetime"
            value={customStart}
            onChange={onCustomStartChange}
            className="rounded border border-input bg-background px-2 py-0.5 pr-6 text-xs text-foreground"
          />
          <span className="text-xs text-muted-foreground">{t('time_range_to')}</span>
          <DateTimeField
            mode="datetime"
            value={customEnd}
            onChange={onCustomEndChange}
            className="rounded border border-input bg-background px-2 py-0.5 pr-6 text-xs text-foreground"
          />
          {customStart && customEnd && (
            <Button
              variant="outline"
              size="2xs"
              onClick={() => {
                const s = Math.floor(new Date(customStart).getTime() / 1000);
                const e = Math.floor(new Date(customEnd).getTime() / 1000);
                if (e > s) onApplyCustom(s, e);
              }}
              className="border-border bg-background text-foreground"
            >
              {t('time_range_apply')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
