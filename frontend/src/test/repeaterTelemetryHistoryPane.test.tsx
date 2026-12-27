import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TelemetryHistoryPane } from '../components/repeater/RepeaterTelemetryHistoryPane';
import type { TelemetryHistoryEntry } from '../types';

vi.mock('../components/charts/ResponsiveContainer', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
// Expose what the chart is given; the SVG itself is recharts' business.
vi.mock('recharts', () => ({
  AreaChart: ({ data, children }: { data: Record<string, number>[]; children: ReactNode }) => (
    <div>
      <div data-testid="timestamps">{data.map((d) => d.timestamp).join(',')}</div>
      {children}
    </div>
  ),
  Area: (props: { dataKey: string; connectNulls: boolean; stroke: string }) => (
    <div
      data-testid="series"
      data-stroke={props.stroke}
    >{`${props.dataKey} connect=${props.connectNulls}`}</div>
  ),
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Brush: () => null,
}));

const status = (timestamp: number, withSensor = false) =>
  ({
    timestamp,
    data: {
      battery_volts: 4.1,
      ...(withSensor && { lpp_sensors: [{ channel: 1, type_name: 'voltage', value: 4.1 }] }),
    },
  }) as unknown as TelemetryHistoryEntry;

const pushed = (timestamp: number) =>
  ({
    timestamp,
    data: {
      lpp_sensors: [
        { channel: 1, type_name: 'voltage', value: 4.2 },
        { channel: 1, type_name: 'gps', value: { latitude: 1, longitude: 2, altitude: 3 } },
      ],
    },
  }) as unknown as TelemetryHistoryEntry;

function renderPane(entries: TelemetryHistoryEntry[], sensorEntries: TelemetryHistoryEntry[]) {
  render(
    <TelemetryHistoryPane
      entries={entries}
      sensorEntries={sensorEntries}
      publicKey={'aa'.repeat(32)}
      contacts={[]}
      trackedTelemetryRepeaters={[]}
      onToggleTrackedTelemetry={vi.fn()}
    />
  );
}

describe('TelemetryHistoryPane with pushed readings', () => {
  it('keeps pushed rows out of the status metrics', () => {
    renderPane([status(100), status(300)], [pushed(200)]);
    expect(screen.getByTestId('timestamps')).toHaveTextContent(/^100,300$/);
    expect(screen.getByTestId('series')).toHaveTextContent('battery_volts connect=false');
    expect(screen.getByText('3 samples')).toBeInTheDocument();
  });

  it('merges pushed rows in time order for a sensor metric', () => {
    renderPane([status(100, true), status(300)], [pushed(200), pushed(400)]);
    fireEvent.click(screen.getByRole('button', { name: 'Voltage Ch1' }));
    expect(screen.getByTestId('timestamps')).toHaveTextContent(/^100,200,300,400$/);
    expect(screen.getByTestId('series')).toHaveTextContent('lpp_voltage_ch1 connect=true');
  });

  it('opens on the first sensor when only pushed rows exist, and skips GPS', () => {
    renderPane([], [pushed(200)]);
    expect(screen.getByTestId('series')).toHaveTextContent('lpp_voltage_ch1');
    expect(screen.queryByRole('button', { name: /Gps/ })).not.toBeInTheDocument();
  });

  it('keeps gaps in sensor lines when nothing was pushed', () => {
    renderPane([status(100, true), status(300)], []);
    fireEvent.click(screen.getByRole('button', { name: 'Voltage Ch1' }));
    expect(screen.getByTestId('series')).toHaveTextContent('connect=false');
  });
});

it('errors keep their own colours under a made theme, packets are series of it', () => {
  renderPane([status(100), status(300)], []);
  const strokes = () => screen.getAllByTestId('series').map((e) => e.dataset.stroke);
  fireEvent.click(screen.getByRole('button', { name: 'RX errors' }));
  expect(strokes()).toEqual(['var(--cat-red)', 'var(--cat-amber)']);
  fireEvent.click(screen.getByRole('button', { name: 'Packets' }));
  expect(strokes()[0]).toBe('var(--chart-1, var(--cat-sky))');
});
