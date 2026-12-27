/**
 * The My Node Live Activity charts, one card each. Every chart follows the
 * dashboard time range unless its settings give it its own.
 */
import { useT } from '../../../../i18n';
import { rangeLabel } from '../../../../lib/dashboards/timeRange';
import { mvToPercent } from '../../../../utils/batteryDisplay';
import { ZoomableBinChart } from '../../../charts/ZoomableBinChart';
import {
  AirtimeLineChart,
  BarChart,
  BatteryLineChart,
  LineChart,
  NoiseFloorLineChart,
  StackedBarChart,
  BIN_CHART_PADS,
  binPlotLeftFrac,
  binTime,
  estimatedNoiseFloorPerBin,
  hasRxErrorData,
  mean,
  noiseFloorPerBin,
  rxErrorBins,
  sampleTime,
} from '../../../mynode/charts';
import { packetColor } from '../../../../utils/dataPalette';
import { ChartCard } from '../../../mynode/parts';
import type { CardRenderProps } from '../../cardTypes';
import { chartRange, type ChartConfig } from './common';
import { useAirtime, useBattery, useBins, useNoiseFloor, useResolvedRange } from './data/queries';
import type { ZoomableBinChartMarks } from '../../../charts/ZoomableBinChart';
import { INSTALL } from '../../../../eventMarks/subject';
import type { BinAlign } from '../../../charts/markScale';

/**
 * Event marks of a My Node chart: its data is of the whole install. The line
 * charts place samples by time, the others give every bin its own strip.
 */
const nodeMarks = (graph: string, align?: BinAlign): ZoomableBinChartMarks => ({
  graph,
  subject: INSTALL,
  align,
  pads: BIN_CHART_PADS,
});

type Props = CardRenderProps<ChartConfig>;

function useBadge(props: Props) {
  const t = useT();
  const { range, override } = chartRange(props.card, props.timeRange);
  return { range, badge: override ? rangeLabel(override, t) : undefined };
}

function NoChartData() {
  const t = useT();
  return (
    <p className="px-2 py-4 text-center text-xs italic text-muted-foreground">
      {t('dashboards_card_no_data')}
    </p>
  );
}

export function BytesChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const { bins, range: r } = useBins(range);
  const bytes = bins.reduce((s, b) => s + b.bytes, 0);
  return (
    <ChartCard
      title={t('node_chart_bytes_received')}
      stat={t('node_value_bytes_compact', { value: bytes.toLocaleString() })}
      badge={badge}
    >
      <ZoomableBinChart
        items={bins}
        plotLeftFrac={binPlotLeftFrac}
        title={t('node_chart_bytes_received')}
        timeOf={binTime}
        marks={nodeMarks('node-bytes')}
      >
        {(b) => (
          <BarChart
            bins={b}
            valueKey="bytes"
            color="hsl(var(--primary))"
            formatY={(v) =>
              v >= 1000 ? t('node_value_k_compact', { value: (v / 1000).toFixed(0) }) : String(v)
            }
            id={`grad-bytes-${props.card.id}`}
            tooltipLabel={t('node_tooltip_bytes')}
            windowSeconds={r.windowSeconds}
          />
        )}
      </ZoomableBinChart>
    </ChartCard>
  );
}

export function PacketsChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const { bins, range: r } = useBins(range);
  const packets = bins.reduce((s, b) => s + b.packets, 0);
  return (
    <ChartCard
      title={t('settings_radio_stat_packets_received')}
      stat={String(packets)}
      badge={badge}
    >
      <ZoomableBinChart
        items={bins}
        plotLeftFrac={binPlotLeftFrac}
        title={t('settings_radio_stat_packets_received')}
        timeOf={binTime}
        marks={nodeMarks('node-packets')}
      >
        {(b) => (
          <BarChart
            bins={b}
            valueKey="packets"
            color="hsl(var(--info))"
            id={`grad-pkts-${props.card.id}`}
            tooltipLabel={t('node_tooltip_packets')}
            windowSeconds={r.windowSeconds}
          />
        )}
      </ZoomableBinChart>
    </ChartCard>
  );
}

export function PacketTypesChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const { bins, range: r } = useBins(range);
  const types = [...new Set(bins.flatMap((b) => Object.keys(b.types)))];
  return (
    <ChartCard title={t('node_chart_packets_by_type')} badge={badge}>
      <ZoomableBinChart
        items={bins}
        plotLeftFrac={binPlotLeftFrac}
        title={t('node_chart_packets_by_type')}
        timeOf={binTime}
        marks={nodeMarks('node-types')}
        legend={types.map((pt) => ({ label: pt, color: packetColor(pt) }))}
      >
        {(b) => <StackedBarChart bins={b} windowSeconds={r.windowSeconds} t={t} />}
      </ZoomableBinChart>
      {types.length > 0 ? (
        <div className="mt-1 flex flex-wrap gap-2 px-1">
          {types.map((pt) => (
            <span key={pt} className="flex items-center gap-1 text-micro text-muted-foreground">
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ background: packetColor(pt) }}
              />
              {pt}
            </span>
          ))}
        </div>
      ) : !r.isLive ? (
        <p className="px-1 text-micro text-muted-foreground italic">
          {t('node_type_breakdown_live_only')}
        </p>
      ) : null}
    </ChartCard>
  );
}

export function SnrChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const { bins, range: r } = useBins(range);
  const avg = mean(bins.flatMap((b) => b.snrs));
  return (
    <ChartCard
      title={t('node_chart_snr_title')}
      stat={avg != null ? t('node_stat_db_avg', { value: avg.toFixed(1) }) : undefined}
      badge={badge}
    >
      <ZoomableBinChart
        items={bins}
        plotLeftFrac={binPlotLeftFrac}
        title={t('node_chart_snr_title')}
        timeOf={binTime}
        marks={nodeMarks('node-snr')}
      >
        {(b) => (
          <LineChart
            bins={b}
            valueKey="snr"
            color="hsl(var(--warning))"
            formatY={(v) => t('node_value_db_compact', { value: v })}
            id={`line-snr-${props.card.id}`}
            tooltipLabel={t('trace_snr_label')}
            windowSeconds={r.windowSeconds}
            t={t}
          />
        )}
      </ZoomableBinChart>
    </ChartCard>
  );
}

export function RssiChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const { bins, range: r } = useBins(range);
  const noise = useNoiseFloor(range);
  const avg = mean(bins.flatMap((b) => b.rssis));
  return (
    <ChartCard
      title={t('node_chart_rssi_title')}
      stat={avg != null ? t('node_stat_dbm_avg', { value: avg.toFixed(0) }) : undefined}
      badge={badge}
    >
      <ZoomableBinChart
        items={bins}
        plotLeftFrac={binPlotLeftFrac}
        title={t('node_chart_rssi_title')}
        timeOf={binTime}
        marks={nodeMarks('node-rssi')}
      >
        {(b) => (
          <LineChart
            bins={b}
            valueKey="rssi"
            color="hsl(var(--destructive))"
            formatY={(v) => t('node_value_dbm_compact', { value: v })}
            id={`line-rssi-${props.card.id}`}
            tooltipLabel={t('node_tooltip_rssi')}
            windowSeconds={r.windowSeconds}
            t={t}
            overlay={
              noise.length > 0
                ? { values: noiseFloorPerBin(b, noise), label: t('node_tooltip_noise_floor') }
                : undefined
            }
            band={{ values: estimatedNoiseFloorPerBin(b), label: t('node_tooltip_noise_est') }}
          />
        )}
      </ZoomableBinChart>
      <p className="px-1 text-micro text-muted-foreground italic">
        {t('node_chart_rssi_noise_legend')}
      </p>
    </ChartCard>
  );
}

export function NoiseFloorChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const samples = useNoiseFloor(range);
  const r = useResolvedRange(range);
  return (
    <ChartCard
      title={t('settings_radio_stat_noise_floor')}
      stat={
        samples.length > 0
          ? t('node_value_dbm', { value: samples[samples.length - 1].noise_floor_dbm })
          : undefined
      }
      badge={badge}
    >
      <ZoomableBinChart
        items={samples}
        plotLeftFrac={binPlotLeftFrac}
        title={t('settings_radio_stat_noise_floor')}
        timeOf={sampleTime}
        marks={nodeMarks('node-noise-floor', 'time')}
      >
        {(s) => <NoiseFloorLineChart samples={s} windowSeconds={r.windowSeconds} t={t} />}
      </ZoomableBinChart>
    </ChartCard>
  );
}

export function AirtimeChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const samples = useAirtime(range);
  const r = useResolvedRange(range);
  const last = samples[samples.length - 1];
  return (
    <ChartCard
      title={t('node_chart_airtime_title')}
      stat={
        last
          ? t('node_chart_airtime_stat', { rx: last.rx_pct.toFixed(1), tx: last.tx_pct.toFixed(1) })
          : undefined
      }
      badge={badge}
    >
      {samples.length === 0 ? (
        <NoChartData />
      ) : (
        <>
          <ZoomableBinChart
            items={samples}
            plotLeftFrac={binPlotLeftFrac}
            title={t('node_chart_airtime_title')}
            timeOf={sampleTime}
            marks={nodeMarks('node-airtime', 'time')}
            legend={[
              { label: t('node_chart_airtime_rx'), color: 'hsl(var(--info))' },
              { label: t('node_chart_airtime_tx'), color: 'hsl(var(--destructive))' },
            ]}
          >
            {(s) => <AirtimeLineChart samples={s} windowSeconds={r.windowSeconds} t={t} />}
          </ZoomableBinChart>
          <div className="mt-1 flex flex-wrap gap-2 px-1">
            <span className="flex items-center gap-1 text-micro text-muted-foreground">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: 'hsl(var(--info))' }}
              />
              {t('node_chart_airtime_rx')}
            </span>
            <span className="flex items-center gap-1 text-micro text-muted-foreground">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: 'hsl(var(--destructive))' }}
              />
              {t('node_chart_airtime_tx')}
            </span>
          </div>
          <p className="px-1 text-micro italic text-muted-foreground">
            {t('node_chart_airtime_note')}
          </p>
        </>
      )}
    </ChartCard>
  );
}

export function RxErrorsChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const samples = useAirtime(range);
  const r = useResolvedRange(range);
  const hasData = hasRxErrorData(samples);
  return (
    <ChartCard
      title={t('node_chart_rx_errors_title')}
      stat={
        hasData
          ? t('node_chart_rx_errors_stat', {
              count: samples.reduce((sum, s) => sum + (s.rx_errors ?? 0), 0),
            })
          : undefined
      }
      badge={badge}
    >
      {!hasData ? (
        <NoChartData />
      ) : (
        <>
          <ZoomableBinChart
            items={rxErrorBins(samples)}
            plotLeftFrac={binPlotLeftFrac}
            title={t('node_chart_rx_errors_title')}
            timeOf={binTime}
            marks={nodeMarks('node-rx-errors')}
          >
            {(b) => (
              <BarChart
                bins={b}
                valueKey="packets"
                id={`rx-errors-${props.card.id}`}
                color="hsl(var(--destructive))"
                tooltipLabel={t('node_chart_rx_errors_tooltip')}
                windowSeconds={r.windowSeconds}
              />
            )}
          </ZoomableBinChart>
          <p className="px-1 text-micro italic text-muted-foreground">
            {t('node_chart_rx_errors_note')}
          </p>
        </>
      )}
    </ChartCard>
  );
}

export function BatteryChartCard(props: Props) {
  const t = useT();
  const { range, badge } = useBadge(props);
  const samples = useBattery(range);
  const r = useResolvedRange(range);
  const last = samples[samples.length - 1];
  return (
    <ChartCard
      title={t('settings_radio_stat_battery')}
      stat={
        last
          ? t('node_battery_voltage_percent', {
              voltage: (last.battery_mv / 1000).toFixed(2),
              percent: mvToPercent(last.battery_mv),
            })
          : undefined
      }
      badge={badge}
    >
      {samples.length === 0 ? (
        <NoChartData />
      ) : (
        <ZoomableBinChart
          items={samples}
          plotLeftFrac={binPlotLeftFrac}
          title={t('settings_radio_stat_battery')}
          timeOf={sampleTime}
          marks={nodeMarks('node-battery', 'time')}
        >
          {(s) => <BatteryLineChart samples={s} windowSeconds={r.windowSeconds} t={t} />}
        </ZoomableBinChart>
      )}
    </ChartCard>
  );
}

// ── Hide-when-empty hooks (same queries as the cards: no extra requests) ───

export function useAirtimeHidden({ card, timeRange }: Props): boolean {
  return useAirtime(chartRange(card, timeRange).range).length === 0;
}

export function useRxErrorsHidden({ card, timeRange }: Props): boolean {
  return !hasRxErrorData(useAirtime(chartRange(card, timeRange).range));
}

export function useBatteryHidden({ card, timeRange }: Props): boolean {
  return useBattery(chartRange(card, timeRange).range).length === 0;
}
