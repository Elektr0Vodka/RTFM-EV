import { useState } from 'react';
import { useT } from '../../../../i18n';
import {
  DASHBOARD_RANGE_EXTRAS,
  readTimeRangeOverride,
  toLocalInput,
} from '../../../../lib/dashboards/timeRange';
import { CUSTOM_RANGE_ID } from '../../../../utils/timeRanges';
import { TimeRangeSelector } from '../../../TimeRangeSelector';
import type { CardSettingsProps } from '../../cardTypes';
import type { ChartConfig } from './common';

const OWN_DEFAULT = { window: '24h', start: null, end: null };

/** Chart card settings: follow the dashboard time range or use the card's own. */
export function ChartTimeRangeSettings({ config, onChange }: CardSettingsProps<ChartConfig>) {
  const t = useT();
  const override = readTimeRangeOverride(config as unknown as Record<string, unknown>);
  const [pendingCustom, setPendingCustom] = useState(false);
  const [customStart, setCustomStart] = useState(() => toLocalInput(override?.start ?? null));
  const [customEnd, setCustomEnd] = useState(() => toLocalInput(override?.end ?? null));
  const set = (time_range: ChartConfig['time_range']) => onChange({ ...config, time_range });

  return (
    <div className="space-y-3 text-sm">
      <fieldset className="space-y-1.5">
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="chart-range"
            checked={override === null}
            onChange={() => set(null)}
          />
          {t('dashboards_mynode_range_follow')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="chart-range"
            checked={override !== null}
            onChange={() => set(override ?? OWN_DEFAULT)}
          />
          {t('dashboards_mynode_range_own')}
        </label>
      </fieldset>
      {override && (
        <TimeRangeSelector
          value={pendingCustom ? CUSTOM_RANGE_ID : override.window}
          onChange={(id) => {
            if (id === CUSTOM_RANGE_ID) {
              setPendingCustom(true);
              return;
            }
            setPendingCustom(false);
            set({ window: id, start: null, end: null });
          }}
          extrasAfter={DASHBOARD_RANGE_EXTRAS}
          customStart={customStart}
          customEnd={customEnd}
          onCustomStartChange={setCustomStart}
          onCustomEndChange={setCustomEnd}
          onApplyCustom={(start, end) => {
            setPendingCustom(false);
            set({ window: CUSTOM_RANGE_ID, start, end });
          }}
        />
      )}
    </div>
  );
}
