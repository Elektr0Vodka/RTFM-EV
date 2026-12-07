import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LosElevationSettings } from '../components/settings/LosElevationSettings';
import type { ElevationProfile } from '../los/elevation';
import type { AppSettings } from '../types';

const fetchElevationProfile = vi.fn();
vi.mock('../los/elevation', async (orig) => ({
  ...(await orig<typeof import('../los/elevation')>()),
  fetchElevationProfile: (...args: unknown[]) => fetchElevationProfile(...args),
}));
const getSettings = vi.fn();
vi.mock('../api', () => ({ api: { getSettings: () => getSettings() } }));

import { LineOfSightPanel } from '../los/LineOfSightPanel';

const settings = (over: Partial<AppSettings> = {}) =>
  ({ los_elevation_source: 'global', ...over }) as AppSettings;

describe('LosElevationSettings', () => {
  it('saves the source as soon as it is picked', () => {
    const onSave = vi.fn();
    render(<LosElevationSettings appSettings={settings()} onSaveAppSettings={onSave} />);
    fireEvent.change(screen.getByLabelText('Elevation source'), {
      target: { value: 'ahn_dtm_3dbag' },
    });
    expect(onSave).toHaveBeenCalledWith({ los_elevation_source: 'ahn_dtm_3dbag' });
  });

  it('explains AHN coverage for the AHN sources', () => {
    render(
      <LosElevationSettings
        appSettings={settings({ los_elevation_source: 'ahn_dsm' })}
        onSaveAppSettings={vi.fn()}
      />
    );
    expect(screen.getByText(/Abroad and on water AHN has no data/)).toBeInTheDocument();
  });

  it('checks the custom tile URL before saving it', () => {
    const onSave = vi.fn();
    render(
      <LosElevationSettings
        appSettings={settings({ los_elevation_source: 'custom' })}
        onSaveAppSettings={onSave}
      />
    );
    const save = screen.getByRole('button', { name: 'Save tile source' });
    expect(save).toBeDisabled();
    expect(screen.getByText(/No tile URL saved yet/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tile URL'), {
      target: { value: 'https://tiles.example.org/{z}/{x}.png' },
    });
    expect(
      screen.getByText('Enter an http or https URL with {z}, {x} and {y}.')
    ).toBeInTheDocument();
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Tile URL'), {
      target: { value: ' https://tiles.example.org/{z}/{x}/{y}.png ' },
    });
    fireEvent.change(screen.getByLabelText('Height encoding'), { target: { value: 'mapbox' } });
    fireEvent.change(screen.getByLabelText('Highest zoom'), { target: { value: '16' } });
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith({
      los_custom_tiles_url: 'https://tiles.example.org/{z}/{x}/{y}.png',
      los_custom_tiles_encoding: 'mapbox',
      los_custom_tiles_max_zoom: 16,
    });
  });
});

describe('Line of sight panel with an AHN source', () => {
  const profile = (source: ElevationProfile['source']): ElevationProfile => ({
    points: Array.from({ length: 11 }, (_, i) => ({ lat: 52 + i * 0.0009, lon: 5 })),
    elevationsM: Array.from({ length: 11 }, () => 0),
    distanceM: 1000,
    zoom: 0,
    metresPerPixel: 0.5,
    source,
  });

  it('passes the configured source on and names it in the notes and the legend', async () => {
    getSettings.mockResolvedValue(
      settings({ los_elevation_source: 'ahn_dtm_3dbag', los_custom_tiles_url: '' })
    );
    fetchElevationProfile.mockResolvedValue(
      profile({
        kind: 'ahn_dtm_3dbag',
        name: 'AHN (PDOK), 3D BAG',
        surface: 'buildings',
        fallbackPoints: 3,
        buildings: 4,
        buildingsCapped: false,
      })
    );
    render(<LineOfSightPanel a={{ lat: 52, lon: 5 }} b={{ lat: 52.009, lon: 5 }} />);
    expect(
      await screen.findByText(/Elevation from AHN \(PDOK\), 3D BAG: bare ground plus buildings/)
    ).toBeInTheDocument();
    expect(fetchElevationProfile.mock.calls[0][3]).toMatchObject({ source: 'ahn_dtm_3dbag' });
    expect(screen.getByText('Ground, buildings + earth bulge')).toBeInTheDocument();
    expect(screen.getByText(/3 of 11 points have no AHN data/)).toBeInTheDocument();
    expect(screen.getByText('Buildings from 3D BAG along the path: 4.')).toBeInTheDocument();
  });

  it('falls back to the global tiles when the settings cannot be read', async () => {
    getSettings.mockRejectedValue(new Error('offline'));
    fetchElevationProfile.mockResolvedValue(
      profile({
        kind: 'global',
        name: 'DEM: Mapzen / AWS Open Data',
        surface: 'bare',
        fallbackPoints: 0,
        buildings: 0,
        buildingsCapped: false,
      })
    );
    render(<LineOfSightPanel a={{ lat: 52, lon: 5 }} b={{ lat: 52.009, lon: 5 }} />);
    expect(await screen.findByText(/bare ground only, no buildings or trees/)).toBeInTheDocument();
    const calls = fetchElevationProfile.mock.calls;
    expect(calls[calls.length - 1][3]).toEqual({});
  });
});
