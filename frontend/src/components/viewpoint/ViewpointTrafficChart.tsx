import { useEffect, useMemo, useState } from 'react';

import { clampWindow, type ChartWindow } from '../../lib/chartZoom';
import type { TrafficBucket } from '../../utils/packetTypeTraffic';
import { SvgZoomFrame } from '../charts/SvgZoomFrame';
import { useChartWidth } from '../charts/useChartSize';
import { CHART_PAD, TrafficChart, type ChartStyle, type Series } from '../MeshPacketTypesPanel';

const MIN_SPAN = 2;

/**
 * The Packet types chart in a viewpoint. Zooms like the one of our own radio, without its
 * "+": the large panel can share a chart, and LAN data may not leave the app.
 */
export function ViewpointTrafficChart({
  buckets,
  series,
  style = 'lines',
  label,
}: {
  buckets: TrafficBucket[];
  series: Series[];
  style?: ChartStyle;
  label: string;
}) {
  const [view, setView] = useState<ChartWindow | null>(null);
  const [boxRef, width] = useChartWidth();
  const count = buckets.length;
  useEffect(() => setView(null), [count]);

  const full: ChartWindow = [0, count];
  const [from, to] = view ? clampWindow(view, full, MIN_SPAN) : full;
  const first = Math.max(0, Math.floor(from));
  const last = Math.max(first + 1, Math.min(count, Math.ceil(to)));
  const visible = useMemo(() => buckets.slice(first, last), [buckets, first, last]);
  return (
    <div ref={boxRef}>
      <SvgZoomFrame
        full={full}
        view={[from, to]}
        onChange={setView}
        minSpan={MIN_SPAN}
        plotLeftFrac={Math.min(0.9, CHART_PAD.left / Math.max(1, width))}
      >
        <TrafficChart buckets={visible} series={series} style={style} label={label} />
      </SvgZoomFrame>
    </div>
  );
}
