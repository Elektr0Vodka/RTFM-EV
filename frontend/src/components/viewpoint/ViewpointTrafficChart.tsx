import { INSTALL } from '../../eventMarks/subject';
import type { TrafficBucket } from '../../utils/packetTypeTraffic';
import { ZoomableBinChart } from '../charts/ZoomableBinChart';
import { CHART_PAD, TrafficChart, type ChartStyle, type Series } from '../MeshPacketTypesPanel';

/**
 * The Packet types chart in a viewpoint. Zooms like the one of our own radio, without its
 * "+": the large panel can share a chart, and LAN data may not leave the app.
 */
export function ViewpointTrafficChart({
  buckets,
  series,
  style = 'lines',
  label,
  graph,
}: {
  buckets: TrafficBucket[];
  series: Series[];
  style?: ChartStyle;
  label: string;
  /** The graph of our own radio this stands for: event marks follow its switch. */
  graph: string;
}) {
  return (
    <ZoomableBinChart
      items={buckets}
      plotLeftPx={CHART_PAD.left}
      timeOf={(bucket) => bucket.ts}
      marks={{ graph, subject: INSTALL, align: 'point', pads: CHART_PAD, drawOnly: true }}
      panel={false}
    >
      {(visible) => <TrafficChart buckets={visible} series={series} style={style} label={label} />}
    </ZoomableBinChart>
  );
}
