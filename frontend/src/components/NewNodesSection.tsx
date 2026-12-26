import { useEffect, useState } from 'react';

import { api } from '../api';
import { INSTALL } from '../eventMarks/subject';
import { useT, type TFn } from '../i18n';
import type { NewNode, NewNodeBucket, NewNodesResponse, NewNodesWindow } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';
import { ExpandableChart, useChartPanelReport } from './charts/ChartExpand';
import { useChartHeight, useChartWidth } from './charts/useChartSize';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented';
import { Select } from './ui/select';

const WINDOWS: { id: NewNodesWindow; labelKey: string }[] = [
  { id: '24h', labelKey: 'settings_statistics_col_24h' },
  { id: '7d', labelKey: 'settings_statistics_col_7d' },
  { id: '30d', labelKey: 'new_nodes_window_30d' },
  { id: 'all', labelKey: 'new_nodes_window_all' },
];

const NODE_TYPES = [
  { value: 1, labelKey: 'map_type_client' },
  { value: 2, labelKey: 'map_type_repeater' },
  { value: 3, labelKey: 'map_type_room' },
  { value: 4, labelKey: 'map_type_sensor' },
];

function bucketLabel(start: number, unit: NewNodesResponse['bucket']): string {
  const date = new Date(start * 1000);
  if (unit === 'hour') return formatDateTime(date, { hour: '2-digit', minute: '2-digit' });
  if (unit === 'month') return formatDateTime(date, { month: 'short', year: 'numeric' });
  return formatDateTime(date, { day: 'numeric', month: 'short' });
}

function peakText(t: TFn, data: NewNodesResponse): string {
  const peak = data.peak;
  if (!peak) return '';
  const more = peak.count - peak.names.length;
  const names = peak.names.join(', ');
  return t(`new_nodes_peak_${data.bucket}`, {
    when: bucketLabel(peak.start, data.bucket),
    count: peak.count,
    names: more > 0 ? t('new_nodes_peak_more', { names, count: more }) : names,
  });
}

const BASELINE_PAD = 16; // room for the axis labels
const COUNT_PAD = 14; // room for the count above the tallest bar

function Bars({
  data,
  selected,
  onSelect,
}: {
  data: NewNodesResponse;
  selected: number | null;
  onSelect: (bucket: NewNodeBucket) => void;
}) {
  const t = useT();
  const [boxRef, width] = useChartWidth();
  const height = useChartHeight(130);
  const { buckets, bucket: unit } = data;
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const slot = width / Math.max(1, buckets.length);
  const barWidth = Math.max(1, slot - Math.min(4, slot * 0.2));
  const baseline = height - BASELINE_PAD;
  // A shared image draws event marks over this area: the bars, not the labels.
  useChartPanelReport({ plot: { left: 0, top: 0, width: 1, height: baseline / height } });
  const ticks = [...new Set([0, Math.floor((buckets.length - 1) / 2), buckets.length - 1])];

  return (
    // The right padding keeps the last bar clear of the "+" button.
    <div className="pr-7">
      {/* Measured without the padding, so the SVG is drawn 1:1. */}
      <div ref={boxRef}>
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="block">
          {buckets.map((b, i) => {
            const h = b.count > 0 ? Math.max(3, (b.count / max) * (baseline - COUNT_PAD)) : 1;
            const label = t('new_nodes_bar_label', {
              when: bucketLabel(b.start, unit),
              count: b.count,
            });
            const open = () => onSelect(b);
            return (
              <g
                key={b.start}
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={selected === b.start}
                className="cursor-pointer"
                onClick={open}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  open();
                }}
              >
                <title>{label}</title>
                {/* The whole column is clickable, not just the bar. */}
                <rect x={i * slot} y={0} width={slot} height={baseline} fill="transparent" />
                <rect
                  x={i * slot + (slot - barWidth) / 2}
                  y={baseline - h}
                  width={barWidth}
                  height={h}
                  rx={Math.min(3, barWidth / 2)}
                  fill="hsl(var(--primary))"
                  fillOpacity={selected === b.start || data.peak?.start === b.start ? 1 : 0.5}
                />
                {b.count > 0 && slot >= 14 && (
                  <text
                    x={i * slot + slot / 2}
                    y={baseline - h - 4}
                    textAnchor="middle"
                    className="text-micro"
                    fill="hsl(var(--muted-foreground))"
                  >
                    {b.count}
                  </text>
                )}
              </g>
            );
          })}
          {ticks.map((i) =>
            buckets[i] ? (
              <text
                key={i}
                x={i === 0 ? 0 : i === buckets.length - 1 ? width : i * slot + slot / 2}
                y={height - 3}
                textAnchor={i === 0 ? 'start' : i === buckets.length - 1 ? 'end' : 'middle'}
                className="text-micro"
                fill="hsl(var(--muted-foreground))"
              >
                {bucketLabel(buckets[i].start, unit)}
              </text>
            ) : null
          )}
        </svg>
      </div>
    </div>
  );
}

/**
 * Mesh Health > Trends > Historical: nodes heard for the first time, per hour,
 * day, week or month in the browser's time zone. Loads on its own, apart from
 * the statistics request above it.
 */
export function NewNodesSection({
  onOpenNode,
}: {
  onOpenNode?: (publicKey: string, name: string | null) => void;
}) {
  const t = useT();
  const [range, setRange] = useState<NewNodesWindow>('30d');
  const [nodeType, setNodeType] = useState<number | null>(null);
  const [data, setData] = useState<NewNodesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<NewNodeBucket | null>(null);
  const [nodes, setNodes] = useState<NewNode[] | null>(null);
  const [listFailed, setListFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setFailed(false);
    setSelected(null);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api.getNewNodes(range, tz, nodeType).then(
      (res) => !cancelled && setData(res),
      () => !cancelled && setFailed(true)
    );
    return () => {
      cancelled = true;
    };
  }, [range, nodeType]);

  useEffect(() => {
    let cancelled = false;
    setNodes(null);
    setListFailed(false);
    if (!selected) return;
    api.getNewNodeList(selected.start, selected.end, nodeType).then(
      (res) => !cancelled && setNodes(res),
      () => !cancelled && setListFailed(true)
    );
    return () => {
      cancelled = true;
    };
    // The type filter clears the selection, so it is not a reason to refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const heading = t('new_nodes_heading');

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-base font-semibold tracking-tight">{heading}</h3>
        <Select
          fieldSize="xs"
          aria-label={t('new_nodes_type_label')}
          value={nodeType ?? ''}
          onChange={(e) => setNodeType(e.target.value ? Number(e.target.value) : null)}
          className="w-auto"
        >
          <option value="">{t('new_nodes_type_all')}</option>
          {NODE_TYPES.map((type) => (
            <option key={type.value} value={type.value}>
              {t(type.labelKey)}
            </option>
          ))}
        </Select>
        <SegmentedControl<NewNodesWindow>
          size="xs"
          aria-label={heading}
          value={range}
          onValueChange={setRange}
          options={WINDOWS.map((w) => ({ value: w.id, label: t(w.labelKey) }))}
        />
      </div>

      {failed ? (
        <p className="text-sm text-muted-foreground">{t('new_nodes_failed')}</p>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">{t('common_loading')}</p>
      ) : data.total === 0 ? (
        <p className="text-sm text-muted-foreground">{t('new_nodes_empty')}</p>
      ) : (
        <>
          <ExpandableChart
            title={heading}
            marks={{
              // Not the chart's `timeRange`: the shared image shows no clock.
              timeRange: [data.buckets[0].start, data.buckets[data.buckets.length - 1].end],
              graph: 'new-nodes',
              subject: INSTALL,
              align: 'band',
              bins: () => ({
                starts: data.buckets.map((b) => b.start),
                // The longest one: months and weeks with a clock change differ.
                seconds: Math.max(...data.buckets.map((b) => b.end - b.start)),
              }),
              pads: { bottom: BASELINE_PAD },
            }}
          >
            <Bars data={data} selected={selected?.start ?? null} onSelect={setSelected} />
          </ExpandableChart>
          <p className="mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            <span className="font-medium text-foreground">
              {t('new_nodes_total', { count: data.total })}
            </span>{' '}
            {t(`new_nodes_period_${data.window}`)} {peakText(t, data)}
          </p>
          {selected && (
            <div className="mt-2" data-testid="new-nodes-list">
              <h4 className="text-sm font-medium">
                {t('new_nodes_list_heading', {
                  when: bucketLabel(selected.start, data.bucket),
                  count: selected.count,
                })}
              </h4>
              {listFailed ? (
                <p className="text-sm text-muted-foreground">{t('new_nodes_failed')}</p>
              ) : !nodes ? (
                <p className="text-sm text-muted-foreground">{t('common_loading')}</p>
              ) : (
                <ul className="mt-1 max-h-64 overflow-y-auto text-sm">
                  {nodes.map((n) => {
                    const name = n.name || n.public_key.slice(0, 12);
                    return (
                      <li key={n.public_key} className="flex justify-between gap-3 py-0.5">
                        {onOpenNode ? (
                          <Button
                            type="button"
                            variant="link"
                            size="inline"
                            className="min-w-0 truncate text-left"
                            onClick={() => onOpenNode(n.public_key, n.name)}
                          >
                            {name}
                          </Button>
                        ) : (
                          <span className="min-w-0 truncate">{name}</span>
                        )}
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatDateTime(new Date(n.first_seen * 1000), {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
