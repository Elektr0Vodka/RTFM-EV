import { CHART_AXIS_TICK, CHART_TOOLTIP_STYLE, CHART_SERIES_TELEMETRY } from '../charts/chartTheme';
import { chartColor } from '../../utils/dataPalette';
import { useCallback, useMemo, useState } from 'react';
import { Activity, ChevronDown, ChevronRight } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip } from 'recharts';
import { ResponsiveContainer } from '../charts/ResponsiveContainer';
import { Marker as MlMarker, Popup as MlPopup, type Map as MlMap } from 'maplibre-gl';
import { MiniMap } from '../../map/MiniMap';
import { formatTime } from '../../utils/messageParser';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { type TFn } from '../../i18n';
import { ZoomableChart } from '../charts/ZoomableChart';
import type { ChartWindow } from '../../lib/chartZoom';
import { LppSensorRow, formatLppLabel } from '../repeater/repeaterPaneShared';
import { useDistanceUnit } from '../../contexts/DistanceUnitContext';
import { formatCoordinates, useCoordinateFormat } from '../../utils/coordinateFormat';
import type { Contact, LppSensor, TelemetryHistoryEntry, TelemetryLppSensor } from '../../types';
import { TIME_MIN_SPAN } from './ContactActivitySections';
import { Button } from '../ui/button';
import { contactSubject } from '../../eventMarks/subject';

/** GPS mini-map for a contact: a single blue marker over a MapSurface with the
 *  Layers FAB. A DOM Marker survives basemap switches, so no re-attach needed. */
function ContactGpsMap({ lat, lon, label }: { lat: number; lon: number; label: string }) {
  const onReady = useCallback(
    (map: MlMap) => {
      const el = document.createElement('div');
      el.style.cssText =
        'width:14px;height:14px;border-radius:9999px;background:#3b82f6;border:2px solid #1d4ed8;box-shadow:0 0 0 1px rgba(0,0,0,0.3)';
      new MlMarker({ element: el })
        .setLngLat([lon, lat])
        .setPopup(new MlPopup({ offset: 12 }).setText(label))
        .addTo(map);
    },
    [lat, lon, label]
  );
  return <MiniMap center={[lon, lat]} zoom={13} onReady={onReady} />;
}

// Stable color rotation for dynamic LPP sensors in the history chart
const LPP_CHART_COLORS = CHART_SERIES_TELEMETRY;

export function ContactTelemetrySection({
  t,
  contact,
  loading,
  onFetch,
  telemetryHistory,
  isTracked,
  onToggleTracked,
}: {
  t: TFn;
  contact: Contact;
  loading: boolean;
  onFetch: () => void;
  telemetryHistory: TelemetryHistoryEntry[];
  isTracked: boolean;
  onToggleTracked?: (publicKey: string) => Promise<void>;
}) {
  const { distanceUnit } = useDistanceUnit();
  const coordinateFormat = useCoordinateFormat();
  const [expanded, setExpanded] = useState(true);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [chartExpanded, setChartExpanded] = useState(false);
  const [toggling, setToggling] = useState(false);

  // Latest telemetry snapshot from history
  const latestEntry =
    telemetryHistory.length > 0 ? telemetryHistory[telemetryHistory.length - 1] : null;
  const sensors: LppSensor[] = useMemo(() => {
    if (!latestEntry?.data?.lpp_sensors) return [];
    return latestEntry.data.lpp_sensors.map((s: TelemetryLppSensor) => ({
      channel: s.channel,
      type_name: s.type_name,
      value: s.value,
    }));
  }, [latestEntry]);
  const fetchedAt = latestEntry?.timestamp ?? null;

  // Extract GPS from sensors
  const gpsSensor = sensors.find(
    (s) => s.type_name === 'gps' && typeof s.value === 'object' && s.value !== null
  );
  const gpsValue = gpsSensor?.value as Record<string, number> | undefined;
  const hasGps =
    gpsValue != null &&
    typeof gpsValue.latitude === 'number' &&
    typeof gpsValue.longitude === 'number';

  // Non-GPS sensors for display
  const displaySensors = sensors.filter((s) => s.type_name !== 'gps');

  // Build disambiguated labels
  const labels = useMemo(() => {
    const counts = new Map<string, number>();
    return displaySensors.map((s) => {
      const base = `${s.type_name}_${s.channel}`;
      const n = (counts.get(base) ?? 0) + 1;
      counts.set(base, n);
      return formatLppLabel(s.type_name) + (n > 1 ? ` (${n})` : '');
    });
  }, [displaySensors]);

  // Discover unique LPP sensor series from history for charting
  const sensorSeries = useMemo(() => {
    const seen = new Map<string, { type_name: string; channel: number }>();
    for (const entry of telemetryHistory) {
      for (const s of entry.data?.lpp_sensors ?? []) {
        if (typeof s.value !== 'number') continue;
        const key = `${s.type_name}_ch${s.channel}`;
        if (!seen.has(key)) seen.set(key, { type_name: s.type_name, channel: s.channel });
      }
    }
    return Array.from(seen.entries()).map(([key, info], i) => ({
      key,
      label: formatLppLabel(info.type_name),
      color: chartColor(i, LPP_CHART_COLORS[i % LPP_CHART_COLORS.length]),
      ...info,
    }));
  }, [telemetryHistory]);

  const [selectedMetric, setSelectedMetric] = useState<string | null>(null);
  const activeMetric = selectedMetric ?? (sensorSeries.length > 0 ? sensorSeries[0].key : null);

  // Build chart data for selected metric
  const chartData = useMemo(() => {
    if (!activeMetric) return [];
    const series = sensorSeries.find((s) => s.key === activeMetric);
    if (!series) return [];
    return telemetryHistory
      .filter((e) => e.data?.lpp_sensors)
      .map((e) => {
        const sensor = (e.data.lpp_sensors ?? []).find(
          (s: TelemetryLppSensor) =>
            s.type_name === series.type_name && s.channel === series.channel
        );
        return {
          time: e.timestamp,
          value: sensor && typeof sensor.value === 'number' ? sensor.value : null,
        };
      })
      .filter((d) => d.value !== null);
  }, [telemetryHistory, activeMetric, sensorSeries]);

  const activeSeries = sensorSeries.find((s) => s.key === activeMetric);

  const telemetryFull = useMemo<ChartWindow>(() => {
    if (chartData.length === 0) return [0, 0];
    let lo = chartData[0].time;
    let hi = chartData[0].time;
    for (const d of chartData) {
      if (d.time < lo) lo = d.time;
      if (d.time > hi) hi = d.time;
    }
    return [lo, hi];
  }, [chartData]);

  return (
    <div className="px-5 py-3 border-b border-border">
      <div className="flex items-center justify-between">
        <button
          type="button"
          className="flex items-center gap-1.5 text-micro uppercase tracking-wider text-muted-foreground font-medium"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          {t('contact_telemetry')}
        </button>
        <Button
          variant="outline"
          size="2xs"
          type="button"
          onClick={onFetch}
          disabled={loading}
          className="border-border flex gap-1 bg-transparent"
        >
          <Activity className="h-3 w-3" />
          {loading ? t('contact_fetching') : t('contact_request')}
        </Button>
      </div>

      {expanded && (
        <div className="mt-2">
          {sensors.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">
              {fetchedAt ? t('contact_no_sensor_data') : t('contact_not_yet_fetched')}
            </p>
          ) : (
            <>
              <div className="space-y-0.5">
                {displaySensors.map((sensor, i) => (
                  <LppSensorRow
                    key={`${sensor.type_name}-${sensor.channel}-${i}`}
                    sensor={sensor}
                    unitPref={distanceUnit}
                    label={labels[i]}
                  />
                ))}
              </div>

              {hasGps && (
                <div className="mt-2">
                  <button
                    type="button"
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                    onClick={() => setMapExpanded(!mapExpanded)}
                  >
                    {mapExpanded ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                    {t('contact_gps_position', {
                      position: formatCoordinates(
                        gpsValue!.latitude,
                        gpsValue!.longitude,
                        coordinateFormat
                      ),
                    })}
                  </button>
                  {mapExpanded && (
                    <div className="mt-1 h-48 overflow-hidden rounded border border-border">
                      <ContactGpsMap
                        lat={gpsValue!.latitude}
                        lon={gpsValue!.longitude}
                        label={contact.name ?? contact.public_key.slice(0, 12)}
                      />
                    </div>
                  )}
                </div>
              )}

              {fetchedAt && (
                <p className="text-tiny text-muted-foreground mt-1.5">
                  {t('contact_fetched_at', { time: formatTime(fetchedAt) })}
                </p>
              )}
            </>
          )}

          {/* History chart */}
          {telemetryHistory.length > 1 && sensorSeries.length > 0 && (
            <div className="mt-2">
              <button
                type="button"
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                onClick={() => setChartExpanded(!chartExpanded)}
              >
                {chartExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                {t('contact_telemetry_history_samples', { count: telemetryHistory.length })}
              </button>
              {chartExpanded && (
                <div className="mt-1">
                  <div className="flex flex-wrap gap-1 mb-2">
                    {sensorSeries.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setSelectedMetric(s.key)}
                        className={`text-micro uppercase tracking-wider px-1.5 py-0.5 rounded transition-colors ${
                          activeMetric === s.key
                            ? 'bg-primary/10 text-primary'
                            : 'bg-muted text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  {chartData.length > 1 && activeSeries && (
                    <ZoomableChart
                      full={telemetryFull}
                      minSpan={TIME_MIN_SPAN}
                      inset={{ left: 40, right: 4 }}
                      title={activeSeries.label}
                      marks={{
                        graph: 'contact-telemetry',
                        subject: contactSubject(contact.public_key),
                      }}
                    >
                      {({ domain, isPanning }) => (
                        <ResponsiveContainer width="100%" height={120}>
                          <AreaChart data={chartData}>
                            <CartesianGrid
                              strokeDasharray="3 3"
                              stroke="hsl(var(--border))"
                              vertical={false}
                            />
                            <XAxis
                              dataKey="time"
                              type="number"
                              allowDataOverflow
                              domain={domain}
                              tickFormatter={(timestamp: number) => {
                                return formatDateTime(timestamp * 1000, {
                                  month: 'numeric',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                });
                              }}
                              tick={CHART_AXIS_TICK}
                              tickLine={false}
                              axisLine={false}
                            />
                            <YAxis
                              tick={CHART_AXIS_TICK}
                              tickLine={false}
                              axisLine={false}
                              width={40}
                            />
                            {!isPanning && (
                              <RechartsTooltip
                                {...CHART_TOOLTIP_STYLE}
                                labelFormatter={(timestamp) =>
                                  formatDateTime(new Date(Number(timestamp) * 1000), {
                                    year: 'numeric',
                                    month: 'numeric',
                                    day: 'numeric',
                                    hour: 'numeric',
                                    minute: '2-digit',
                                    second: '2-digit',
                                  })
                                }
                              />
                            )}
                            <Area
                              type="monotone"
                              dataKey="value"
                              name={activeSeries.label}
                              stroke={activeSeries.color}
                              fill={activeSeries.color}
                              fillOpacity={0.15}
                              dot={false}
                              isAnimationActive={false}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      )}
                    </ZoomableChart>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tracking toggle */}
          {onToggleTracked && (
            <div className="mt-2 pt-2 border-t border-border/50">
              <button
                type="button"
                disabled={toggling}
                onClick={async () => {
                  setToggling(true);
                  try {
                    await onToggleTracked(contact.public_key);
                  } finally {
                    setToggling(false);
                  }
                }}
                className={`text-xs px-2 py-1 rounded border transition-colors w-full ${
                  isTracked
                    ? 'border-destructive/50 text-destructive hover:bg-destructive/10'
                    : 'border-success/50 text-success-text hover:bg-success/10'
                } disabled:opacity-50`}
              >
                {toggling
                  ? t('contact_updating')
                  : isTracked
                    ? t('contact_stop_tracking_telemetry')
                    : t('contact_track_telemetry_interval')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
