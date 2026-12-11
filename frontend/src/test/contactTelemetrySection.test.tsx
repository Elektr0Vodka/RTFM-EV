import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ContactTelemetrySection } from '../components/contactInfo/ContactTelemetrySection';
import { formatLppLabel } from '../components/repeater/repeaterPaneShared';
import type { TFn } from '../i18n/I18nProvider';
import { translate, type Catalog } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import type { Contact, TelemetryHistoryEntry } from '../types';

// The map and the zoomable chart need a real canvas / layout; stand-ins show
// what the section hands them.
vi.mock('../map/MiniMap', () => ({
  MiniMap: ({ center }: { center: [number, number] }) => (
    <div data-testid="mini-map" data-center={center.join(',')} />
  ),
}));
vi.mock('maplibre-gl', () => ({
  Marker: class {
    setLngLat() {
      return this;
    }
    setPopup() {
      return this;
    }
    addTo() {
      return this;
    }
  },
  Popup: class {
    setText() {
      return this;
    }
  },
}));
vi.mock('../components/charts/ZoomableChart', () => ({
  ZoomableChart: ({ title, children }: { title: string; children: unknown }) => (
    <div data-testid="zoomable-chart" data-title={title} data-has-children={String(!!children)} />
  ),
}));
vi.mock('../components/charts/ResponsiveContainer', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const t: TFn = (key, params) =>
  translate({ en: en as unknown as Catalog, nl: {}, de: {} }, 'en', key, params);

const KEY = 'ab'.repeat(32);
const contact = { public_key: KEY, name: 'Roof sensor', type: 4 } as Contact;

const entry = (timestamp: number, temp: number, extra = {}): TelemetryHistoryEntry => ({
  timestamp,
  data: {
    lpp_sensors: [
      { channel: 1, type_name: 'temperature', value: temp },
      { channel: 2, type_name: 'humidity', value: 40 },
      ...(Object.keys(extra).length ? [extra as never] : []),
    ],
  } as TelemetryHistoryEntry['data'],
});

function setup(props: Partial<Parameters<typeof ContactTelemetrySection>[0]> = {}) {
  const onFetch = vi.fn();
  const utils = render(
    <ContactTelemetrySection
      t={t}
      contact={contact}
      loading={false}
      onFetch={onFetch}
      telemetryHistory={[]}
      isTracked={false}
      {...props}
    />
  );
  return { onFetch, ...utils };
}

describe('ContactTelemetrySection', () => {
  it('says nothing has been fetched yet and requests telemetry on click', () => {
    const { onFetch } = setup();
    expect(screen.getByText(t('contact_not_yet_fetched'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('contact_request') }));
    expect(onFetch).toHaveBeenCalledTimes(1);
  });

  it('disables the request button and says it is fetching while loading', () => {
    setup({ loading: true });
    expect(screen.getByRole('button', { name: t('contact_fetching') })).toBeDisabled();
  });

  it('says there is no sensor data when a sample has no sensors', () => {
    setup({ telemetryHistory: [{ timestamp: 1_700_000_000, data: {} }] });
    expect(screen.getByText(t('contact_no_sensor_data'))).toBeInTheDocument();
  });

  it('lists the sensors of the latest sample with its fetch time', () => {
    setup({ telemetryHistory: [entry(1_700_000_000, 10), entry(1_700_000_600, 21)] });
    expect(screen.getByText(formatLppLabel('temperature'))).toBeInTheDocument();
    expect(screen.getByText(formatLppLabel('humidity'))).toBeInTheDocument();
    expect(screen.getByText(/21/)).toBeInTheDocument();
    expect(screen.getByText(/^Fetched /)).toBeInTheDocument();
  });

  it('numbers a second sensor of the same type and channel', () => {
    setup({
      telemetryHistory: [
        {
          timestamp: 1_700_000_000,
          data: {
            lpp_sensors: [
              { channel: 1, type_name: 'temperature', value: 5 },
              { channel: 1, type_name: 'temperature', value: 6 },
            ],
          } as TelemetryHistoryEntry['data'],
        },
      ],
    });
    expect(screen.getByText(formatLppLabel('temperature'))).toBeInTheDocument();
    expect(screen.getByText(`${formatLppLabel('temperature')} (2)`)).toBeInTheDocument();
  });

  it('collapses and expands the section from its heading button', () => {
    setup();
    const heading = screen.getByRole('button', { name: t('contact_telemetry') });
    fireEvent.click(heading);
    expect(screen.queryByText(t('contact_not_yet_fetched'))).not.toBeInTheDocument();
    fireEvent.click(heading);
    expect(screen.getByText(t('contact_not_yet_fetched'))).toBeInTheDocument();
  });

  it('shows the GPS position of the latest sample and opens the map on click', () => {
    setup({
      telemetryHistory: [
        {
          timestamp: 1_700_000_000,
          data: {
            lpp_sensors: [
              { channel: 1, type_name: 'gps', value: { latitude: 51.5, longitude: 4.25 } },
              { channel: 2, type_name: 'temperature', value: 3 },
            ] as never,
          },
        },
      ],
    });
    expect(screen.queryByTestId('mini-map')).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: /GPS/i });
    fireEvent.click(toggle);
    expect(screen.getByTestId('mini-map')).toHaveAttribute('data-center', '4.25,51.5');
    // The GPS sensor is shown through the map toggle, not as a plain row.
    expect(screen.queryByText(formatLppLabel('gps'))).not.toBeInTheDocument();
  });

  it('offers a history chart with one button per numeric series once there are two samples', () => {
    setup({ telemetryHistory: [entry(1_700_000_000, 10), entry(1_700_000_600, 12)] });
    expect(screen.queryByTestId('zoomable-chart')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /2/ }));
    expect(screen.getByTestId('zoomable-chart')).toHaveAttribute(
      'data-title',
      formatLppLabel('temperature')
    );
    fireEvent.click(screen.getByRole('button', { name: formatLppLabel('humidity') }));
    expect(screen.getByTestId('zoomable-chart')).toHaveAttribute(
      'data-title',
      formatLppLabel('humidity')
    );
  });

  it('has no history chart toggle with a single sample', () => {
    setup({ telemetryHistory: [entry(1_700_000_000, 10)] });
    expect(screen.queryByRole('button', { name: /samples|2/ })).not.toBeInTheDocument();
  });

  it('leaves out the tracking button without a toggle handler', () => {
    setup();
    expect(
      screen.queryByRole('button', { name: t('contact_track_telemetry_interval') })
    ).toBeNull();
  });

  it('toggles tracking, and shows "updating" and disables the button meanwhile', async () => {
    let finish: () => void = () => {};
    const onToggleTracked = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    setup({ onToggleTracked });
    fireEvent.click(screen.getByRole('button', { name: t('contact_track_telemetry_interval') }));
    expect(onToggleTracked).toHaveBeenCalledWith(KEY);
    const busy = await screen.findByRole('button', { name: t('contact_updating') });
    expect(busy).toBeDisabled();
    await act(async () => finish());
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: t('contact_track_telemetry_interval') })
      ).toBeEnabled()
    );
  });

  it('offers to stop tracking when the contact is tracked', () => {
    setup({ isTracked: true, onToggleTracked: vi.fn().mockResolvedValue(undefined) });
    expect(
      screen.getByRole('button', { name: t('contact_stop_tracking_telemetry') })
    ).toBeInTheDocument();
  });

  it('names every button', () => {
    setup({
      telemetryHistory: [entry(1_700_000_000, 10), entry(1_700_000_600, 12)],
      onToggleTracked: vi.fn().mockResolvedValue(undefined),
    });
    for (const button of screen.getAllByRole('button')) expect(button).toHaveAccessibleName();
  });
});
