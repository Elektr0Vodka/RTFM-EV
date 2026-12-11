// Reach forecast panel: keep up to three forecasts and switch the map between
// them, the difference of two, and the best of all.

import { X } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/select';
import { SegmentedControl } from '../components/ui/segmented';
import { useLocale, useT } from '../i18n';
import { formatNumber } from '../utils/localeFormat';
import { MAX_COMPARE } from './compare';
import { COMPARE_LETTERS, type useReachCompare } from './useReachCompare';

export interface ReachCompareSectionProps {
  compare: ReturnType<typeof useReachCompare>;
  /** Null while there is no finished forecast to keep. */
  onAdd: (() => void) | null;
}

export function ReachCompareSection({ compare, onAdd }: ReachCompareSectionProps) {
  const t = useT();
  const { locale } = useLocale();
  const { entries, view, setView, pair, setPair, remove, shown, full } = compare;
  const num = (v: number) =>
    formatNumber(locale, v, { maximumFractionDigits: v < 10 ? 2 : 1, minimumFractionDigits: 0 });

  const options = [
    { value: 'current', label: t('reach_compare_current') },
    ...entries.map((e, i) => ({ value: e.id, label: COMPARE_LETTERS[i], title: e.label })),
    {
      value: 'difference',
      label: t('reach_compare_difference'),
      disabled: entries.length < 2,
    },
    { value: 'best', label: t('reach_compare_best'), disabled: entries.length < 2 },
  ];

  return (
    <section className="space-y-1.5" aria-label={t('reach_compare')} data-testid="reach-compare">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold">{t('reach_compare')}</h3>
        <Button
          size="xs"
          variant="outline"
          disabled={!onAdd || full}
          onClick={() => onAdd?.()}
          title={full ? t('reach_compare_full', { count: MAX_COMPARE }) : undefined}
        >
          {t('reach_compare_add')}
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="text-tiny text-muted-foreground">{t('reach_compare_none')}</p>
      ) : (
        <ul className="space-y-0.5">
          {entries.map((e, i) => (
            <li key={e.id} className="flex items-center justify-between gap-1 text-xs">
              <span className="min-w-0 truncate">
                <span className="font-semibold">{COMPARE_LETTERS[i]}</span> {e.label}
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={t('reach_compare_remove', { letter: COMPARE_LETTERS[i] })}
                title={t('reach_compare_remove', { letter: COMPARE_LETTERS[i] })}
                onClick={() => remove(e.id)}
              >
                <X size={12} aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {entries.length > 0 && (
        <SegmentedControl
          aria-label={t('reach_compare_view')}
          size="xs"
          value={view}
          onValueChange={setView}
          options={options}
          data-testid="reach-compare-view"
        />
      )}
      {view === 'difference' && entries.length > 2 && (
        <div className="grid grid-cols-2 gap-2">
          {[0, 1].map((side) => (
            <label key={side} className="flex flex-col gap-0.5 text-xs text-muted-foreground">
              <span>{side === 0 ? t('reach_compare_from') : t('reach_compare_to')}</span>
              <Select
                fieldSize="xs"
                value={String(pair[side])}
                onChange={(ev) => {
                  const next: [number, number] = [...pair];
                  next[side] = Number(ev.target.value);
                  setPair(next);
                }}
              >
                {entries.map((_, i) => (
                  <option key={i} value={i}>
                    {COMPARE_LETTERS[i]}
                  </option>
                ))}
              </Select>
            </label>
          ))}
        </div>
      )}
      {shown && (
        <p className="text-tiny text-muted-foreground" data-testid="reach-compare-areas">
          {shown.layers
            .map((l) =>
              t('reach_compare_area', { name: l.name, km2: num(shown.areas.get(l.cat) ?? 0) })
            )
            .join(' · ')}
        </p>
      )}
      {view === 'difference' && (
        <p className="text-tiny text-muted-foreground">
          {t('reach_compare_difference_note', {
            first: COMPARE_LETTERS[pair[0]],
            second: COMPARE_LETTERS[pair[1]],
          })}
        </p>
      )}
      {entries.length > 0 && (
        <p className="text-tiny text-muted-foreground">{t('reach_compare_note')}</p>
      )}
    </section>
  );
}
