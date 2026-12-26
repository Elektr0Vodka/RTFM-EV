import { useT } from '../i18n';
import { clockBins, type ClockState } from '../utils/clockOffset';

const barColor: Record<ClockState, string> = {
  behind: 'bg-info',
  in_sync: 'bg-success',
  ahead: 'bg-warning',
};

/** How many nodes have a clock that is how far off, from far behind to far ahead. */
export function ClockHistogram({ offsets }: { offsets: number[] }) {
  const t = useT();
  const bins = clockBins(offsets);
  const tallest = Math.max(...bins.map((b) => b.count), 1);
  return (
    <section className="rounded border border-border p-3">
      <h3 className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
        {t('clocks_histogram_title')}
      </h3>
      <div className="mt-2 flex items-end gap-0.5 sm:gap-1">
        {bins.map((bin, index) => {
          // Of the three in-sync bars only the middle one is labelled.
          const middle = index === (bins.length - 1) / 2;
          return (
            <div key={index} className="flex min-w-0 flex-1 flex-col items-center">
              <span className="h-4 text-micro tabular-nums text-muted-foreground">
                {bin.count || ''}
              </span>
              <div className="flex h-24 w-full items-end">
                <div
                  className={`w-full rounded-t-sm ${barColor[bin.state]}`}
                  style={{ height: `${(bin.count / tallest) * 100}%`, minHeight: 2 }}
                />
              </div>
              <span className="h-4 whitespace-nowrap text-micro text-muted-foreground">
                {middle ? t('clocks_bin_in_sync') : bin.label}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex flex-wrap gap-3 text-micro text-muted-foreground">
        {(['behind', 'in_sync', 'ahead'] as const).map((state) => (
          <span key={state} className="flex items-center gap-1">
            <span className={`h-2 w-2 rounded-full ${barColor[state]}`} aria-hidden="true" />
            {t(`clocks_legend_${state}`)}
          </span>
        ))}
      </div>
    </section>
  );
}
