/**
 * Shared pieces of the My Node cards: the chart config with its optional own
 * time range, and the empty state a hidden card shows in edit mode.
 */
import type { ReactNode } from 'react';
import { useT } from '../../../../i18n';
import { readTimeRangeOverride } from '../../../../lib/dashboards/timeRange';
import type { DashboardCard, DashboardTimeRange } from '../../../../types';

/** Config of every My Node chart card. */
export interface ChartConfig {
  /** The card's own time range; null follows the dashboard. */
  time_range: DashboardTimeRange | null;
}

export const defaultChartConfig = (): ChartConfig => ({ time_range: null });

/** The range a chart card shows, and its own range when it has a valid one. */
export function chartRange(
  card: DashboardCard,
  timeRange: DashboardTimeRange
): { range: DashboardTimeRange; override: DashboardTimeRange | null } {
  const override = readTimeRangeOverride(card.config);
  return { range: override ?? timeRange, override };
}

/** A section with a heading, as the My Node page drew them. */
export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="border-b border-border px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground">{title}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}

/** What a card with nothing to show draws in edit mode, so it can still be placed. */
export function EmptySection({ title }: { title: string }) {
  const t = useT();
  return (
    <Section title={title}>
      <p className="p-4 text-center text-xs italic text-muted-foreground">
        {t('dashboards_card_no_data')}
      </p>
    </Section>
  );
}
