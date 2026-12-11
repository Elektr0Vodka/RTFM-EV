import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

const apiMock = vi.hoisted(() => ({
  getNoiseFloorHistory: vi.fn(),
  getReachMeasuredLinks: vi.fn(),
  wardriveAdmin: vi.fn(),
}));
vi.mock('../api', () => ({ api: apiMock }));

import {
  cellIndexAt,
  compareLinks,
  compareWardrive,
  heardDirectlyFrom,
  measuredByNode,
  medianDbm,
  MIN_CALIBRATION_SAMPLES,
  senderIdsFor,
  sensitivityWithFloor,
  siteNode,
  summarize,
  thermalFloorDbm,
  type CalibrationSample,
  type ForecastGrid,
  type WardriveReception,
} from '../reach/calibration/calibration';
import {
  MeasuredLinkLine,
  ReachCalibrationSection,
} from '../reach/calibration/ReachCalibrationSection';
import {
  useNoiseFloorOption,
  useReachCalibration,
  type NoiseFloorOption,
  type ReachCalibrationData,
} from '../reach/calibration/useReachCalibration';
import { receivedDbm, sensitivityDbm } from '../reach/linkBudget';
import { planGrid } from '../reach/terrainGrid';
import type { RadioConfig, ReachMeasuredLink } from '../types';

const SITE = { lat: 45.76, lon: 4.83 };
const RADIUS_M = 5000;
const POWER = { txPowerDbm: 22, txGainDbi: 0, txCableLossDb: 0, rxGainDbi: 0, rxCableLossDb: 0 };
const SENS = sensitivityDbm(8, 62.5); // -130.0 dBm

/** A forecast with the same path loss everywhere (NaN outside the disc). */
function flatGrid(lossDb: number): ForecastGrid {
  const plan = planGrid(SITE, RADIUS_M, 12);
  const pathLoss = new Float32Array(plan.width * plan.height).fill(lossDb);
  return { plan, pathLoss, site: SITE, radiusM: RADIUS_M };
}

/** A position `km` north of the site. */
function north(km: number) {
  return { lat: SITE.lat + km / 111.2, lon: SITE.lon };
}

function link(peer: string, rssi: number | null, extra: Partial<ReachMeasuredLink> = {}) {
  return {
    peer,
    peer_is_prefix: false,
    source: rssi === null ? null : 'edges',
    rssi_samples: rssi === null ? 0 : 10,
    rssi_mean: rssi,
    snr_samples: rssi === null ? 0 : 10,
    snr_mean: rssi === null ? null : 4.5,
    neighbour_snr_samples: 0,
    neighbour_snr_mean: null,
    last_seen: 1,
    ...extra,
  } as ReachMeasuredLink;
}

const KEY = 'ab12cd34'.padEnd(64, '0');

beforeEach(() => {
  apiMock.getNoiseFloorHistory.mockReset();
  apiMock.getReachMeasuredLinks.mockReset();
  apiMock.wardriveAdmin.mockReset();
});

describe('noise floor and sensitivity', () => {
  it('without a measured floor equals the link budget sensitivity', () => {
    for (const [sf, bw] of [
      [8, 62.5],
      [12, 125],
      [7, 250],
    ]) {
      expect(sensitivityWithFloor(sf, bw, null).sensitivityDbm).toBeCloseTo(sensitivityDbm(sf, bw));
    }
    expect(thermalFloorDbm(62.5)).toBeCloseTo(-120.04, 2);
  });

  it('uses the measured floor only where it is above the thermal floor', () => {
    const above = sensitivityWithFloor(8, 62.5, -110);
    expect(above).toEqual({ sensitivityDbm: -120, measuredApplied: true });
    const below = sensitivityWithFloor(8, 62.5, -125);
    expect(below.measuredApplied).toBe(false);
    expect(below.sensitivityDbm).toBeCloseTo(SENS);
    expect(sensitivityWithFloor(99, 62.5, -110).sensitivityDbm).toBeNaN();
  });

  it('takes the median of the samples', () => {
    expect(medianDbm([])).toBeNull();
    expect(medianDbm([-118, -110, -120])).toBe(-118);
    expect(medianDbm([-118, -110, -120, -112])).toBe(-115);
  });
});

describe('summary of the comparison', () => {
  const sample = (err: number, margin = 10): CalibrationSample => ({
    key: String(err),
    measuredDbm: -100,
    forecastDbm: -100 + err,
    marginDb: margin,
    packets: 3,
  });

  it('mean error, sample spread, out of reach and enough', () => {
    const s = summarize([2, 4, 6, 8, 10].map((e) => sample(e)).concat());
    expect(s.count).toBe(5);
    expect(s.packets).toBe(15);
    expect(s.meanErrorDb).toBeCloseTo(6);
    expect(s.spreadDb).toBeCloseTo(Math.sqrt(10));
    expect(s.outOfReach).toBe(0);
    expect(s.enough).toBe(MIN_CALIBRATION_SAMPLES <= 5);
  });

  it('counts heard links the forecast calls out of reach; too few and empty', () => {
    const s = summarize([sample(-3, -2), sample(5, 4)]);
    expect(s.outOfReach).toBe(1);
    expect(s.enough).toBe(false);
    expect(s.meanErrorDb).toBeCloseTo(1);
    const empty = summarize([]);
    expect(empty.count).toBe(0);
    expect(empty.meanErrorDb).toBeNaN();
    expect(summarize([sample(1)]).spreadDb).toBeNaN();
  });
});

describe('site node and links', () => {
  const nodes = [
    { id: 'aa'.repeat(32), name: 'A', lat: SITE.lat, lon: SITE.lon + 0.00003 }, // about 2 m
    { id: 'bb'.repeat(32), name: 'B', lat: SITE.lat + 0.01, lon: SITE.lon },
  ];

  it('the node within a few metres stands on the site', () => {
    expect(siteNode(SITE, nodes)?.name).toBe('A');
    expect(siteNode({ lat: SITE.lat + 0.001, lon: SITE.lon }, nodes)).toBeNull();
    expect(siteNode(null, nodes)).toBeNull();
  });

  it('resolves a prefix link only when exactly one known id matches', () => {
    const ids = ['aa'.repeat(32), 'ab'.repeat(32), 'cc'.repeat(32)];
    const map = measuredByNode(
      [
        link('cc', null, { peer_is_prefix: true, neighbour_snr_samples: 2, neighbour_snr_mean: 3 }),
        link('a', null, { peer_is_prefix: true, neighbour_snr_samples: 1, neighbour_snr_mean: 1 }),
        link('AA'.repeat(32), -100),
      ],
      ids
    );
    expect([...map.keys()].sort()).toEqual(['aa'.repeat(32), 'cc'.repeat(32)]);
    expect(map.get('cc'.repeat(32))?.neighbour_snr_mean).toBe(3);
  });

  it('compares measured RSSI with the forecast at the other end, inside the disc only', () => {
    const grid = flatGrid(120); // forecast -98 dBm everywhere
    const positions = [
      { id: 'n1', name: 'one', ...north(1) },
      { id: 'n2', name: 'two', ...north(3) },
      { id: 'n3', name: 'far', ...north(8) }, // outside 5 km
      { id: 'n4', name: 'snr only', ...north(2) },
    ];
    const byNode = new Map([
      ['n1', link('n1', -104)],
      ['n2', link('n2', -96)],
      ['n3', link('n3', -110)],
      ['n4', link('n4', null, { neighbour_snr_samples: 4, neighbour_snr_mean: 2 })],
    ]);
    const samples = compareLinks(grid, POWER, SENS, byNode, positions);
    expect(samples.map((s) => s.key)).toEqual(['n1', 'n2']);
    expect(samples[0].forecastDbm).toBeCloseTo(receivedDbm(POWER, 120));
    expect(samples[0].forecastDbm - samples[0].measuredDbm).toBeCloseTo(6);
    expect(samples[0].marginDb).toBeCloseTo(-98 - SENS);
    const s = summarize(samples);
    expect(s.meanErrorDb).toBeCloseTo(2); // (6 + -2) / 2
  });
});

describe('Wardrive receptions', () => {
  const rx = (p: { lat: number; lon: number }, extra: Partial<WardriveReception> = {}) =>
    ({
      ...p,
      rssi: -100,
      accuracy: 5,
      hops: 1,
      sender: { kind: 'relay', id: 'ab12' },
      ...extra,
    }) as WardriveReception;

  it('heard straight from the node: last relay, or its own advert with no hops', () => {
    expect(heardDirectlyFrom(rx(SITE), KEY)).toBe(true);
    expect(heardDirectlyFrom(rx(SITE, { sender: { kind: 'relay', id: 'ab' } }), KEY)).toBe(false);
    expect(heardDirectlyFrom(rx(SITE, { sender: { kind: 'relay', id: 'cd12' } }), KEY)).toBe(false);
    const advert = { kind: 'advert_pubkey', id: KEY };
    expect(heardDirectlyFrom(rx(SITE, { hops: 0, sender: advert }), KEY)).toBe(true);
    expect(heardDirectlyFrom(rx(SITE, { hops: 2, sender: advert }), KEY)).toBe(false);
    expect(
      heardDirectlyFrom(rx(SITE, { sender: { kind: 'channel_name', id: 'ab12cd' } }), KEY)
    ).toBe(false);
    expect(senderIdsFor(KEY.toUpperCase())).toEqual(['ab12', 'ab12cd', KEY.slice(0, 16), KEY]);
  });

  it('averages per forecast cell and leaves out other senders, poor fixes and the outside', () => {
    const grid = flatGrid(120);
    const p = north(2);
    const samples = compareWardrive(
      grid,
      POWER,
      SENS,
      [
        rx(p, { rssi: -100 }),
        rx(p, { rssi: -110 }),
        rx(north(1), { rssi: -90, accuracy: 500 }), // poor fix
        rx(north(1), { sender: { kind: 'relay', id: 'ffff' } }), // other node
        rx(north(9)), // outside the disc
        rx(north(3), { rssi: null }),
      ],
      KEY
    );
    expect(samples).toHaveLength(1);
    expect(samples[0].packets).toBe(2);
    expect(samples[0].measuredDbm).toBe(-105);
    expect(samples[0].key).toBe(String(cellIndexAt(grid.plan, p)));
  });

  it('a heard place in a cell the forecast calls out of reach is counted', () => {
    const grid = flatGrid(120);
    const p = north(2);
    grid.pathLoss[cellIndexAt(grid.plan, p)] = 170; // -148 dBm, below -130
    const s = summarize(compareWardrive(grid, POWER, SENS, [rx(p), rx(north(1))], KEY));
    expect(s.count).toBe(2);
    expect(s.outOfReach).toBe(1);
  });
});

function noiseOption(over: Partial<NoiseFloorOption> = {}): NoiseFloorOption {
  return {
    on: false,
    setOn: vi.fn(),
    floorDbm: -112,
    thermalDbm: -120.04,
    sensitivityDbm: SENS,
    measuredApplied: false,
    ...over,
  };
}

function calibrationWith(
  links: Array<[string, number, number]>,
  over: Partial<ReachCalibrationData> = {}
): ReachCalibrationData {
  const positions = links.map(([id, km]) => ({ id, name: id, ...north(km) }));
  return {
    node: { id: KEY, name: 'Ridge', ...SITE },
    positions,
    links: { status: 'ready', data: [] },
    byNode: new Map(links.map(([id, , rssi]) => [id, link(id, rssi)])),
    wardrive: { status: 'unavailable' },
    ...over,
  };
}

describe('calibration section', () => {
  it('reports mean error, spread and the verdict with enough links', () => {
    // Forecast -98 dBm; measured 8 to 12 dB lower: too optimistic.
    const cal = calibrationWith([
      ['a', 1, -106],
      ['b', 1.5, -108],
      ['c', 2, -110],
      ['d', 2.5, -107],
      ['e', 3, -109],
    ]);
    render(
      <ReachCalibrationSection
        calibration={cal}
        noise={noiseOption()}
        grid={flatGrid(120)}
        power={POWER}
      />
    );
    const box = screen.getByTestId('reach-cal-links');
    expect(box.textContent).toContain('5 links (50 packets)');
    expect(screen.getByText('Measurements of Ridge from the last 30 days')).toBeTruthy();
    expect(box.textContent).toContain('Forecast minus measured: +10 dB on average');
    expect(box.textContent).toContain('too optimistic');
    expect(box.textContent).toContain('out of reach in the forecast: 0 of 5');
    expect(screen.getByText(/No Wardrive data/)).toBeTruthy();
  });

  it('says plainly when there are too few samples', () => {
    const cal = calibrationWith([
      ['a', 1, -106],
      ['b', 2, -100],
    ]);
    render(
      <ReachCalibrationSection
        calibration={cal}
        noise={noiseOption()}
        grid={flatGrid(120)}
        power={POWER}
      />
    );
    expect(screen.getByTestId('reach-cal-links-too-few').textContent).toBe(
      'Only 2 samples: too few to judge this forecast (at least 5 needed).'
    );
    expect(screen.queryByText(/on average/)).toBeNull();
  });

  it('explains that a site off any node has no measurements', () => {
    const cal = calibrationWith([], { node: null });
    render(
      <ReachCalibrationSection
        calibration={cal}
        noise={noiseOption({ floorDbm: null })}
        grid={flatGrid(120)}
        power={POWER}
      />
    );
    expect(screen.getByTestId('reach-calibration-no-node')).toBeTruthy();
    expect(screen.getByTestId('reach-noise-floor-text').textContent).toContain(
      'No noise floor measured'
    );
    expect((screen.getByLabelText(/measured noise floor/) as HTMLInputElement).disabled).toBe(true);
  });

  it('names the noise floor option and what it applied', () => {
    const setOn = vi.fn();
    const { rerender } = render(
      <ReachCalibrationSection
        calibration={calibrationWith([])}
        noise={noiseOption({ setOn })}
        grid={flatGrid(120)}
        power={POWER}
      />
    );
    expect(screen.getByTestId('reach-noise-floor-text').textContent).toBe(
      'Measured: -112 dBm (median of 24 h). Thermal floor: -120 dBm.'
    );
    fireEvent.click(screen.getByLabelText(/measured noise floor/));
    expect(setOn).toHaveBeenCalledWith(true);
    rerender(
      <ReachCalibrationSection
        calibration={calibrationWith([])}
        noise={noiseOption({ on: true, sensitivityDbm: -122, measuredApplied: true })}
        grid={flatGrid(120)}
        power={POWER}
      />
    );
    expect(screen.getByTestId('reach-noise-floor-text').textContent).toContain(
      'Applied: sensitivity -122 dBm.'
    );
  });

  it('shows the measured values under a known node', () => {
    render(<MeasuredLinkLine link={link('a', -101.4)} forecastDbm={-95.2} />);
    expect(screen.getByTestId('reach-node-measured').textContent).toBe(
      'Measured RSSI -101 dBm · SNR 4.5 dB (10 packets) · forecast -95 dBm'
    );
  });

  it('shows a neighbour-list SNR when there is no RSSI', () => {
    render(
      <MeasuredLinkLine
        link={link('a', null, { neighbour_snr_samples: 1, neighbour_snr_mean: -2.25 })}
        forecastDbm={-95}
      />
    );
    expect(screen.getByTestId('reach-node-measured').textContent).toBe(
      'Measured SNR -2.3 dB (neighbour list) (1 packet)'
    );
  });
});

describe('calibration reads', () => {
  it('noise floor option: median of 24 h, off by default, lowers the sensitivity when on', async () => {
    apiMock.getNoiseFloorHistory.mockResolvedValue([
      { timestamp: 1, noise_floor_dbm: -110 },
      { timestamp: 2, noise_floor_dbm: -112 },
      { timestamp: 3, noise_floor_dbm: -108 },
    ]);
    const { result } = renderHook(() => useNoiseFloorOption(8, 62.5));
    await waitFor(() => expect(result.current.floorDbm).toBe(-110));
    expect(result.current.sensitivityDbm).toBeCloseTo(SENS);
    act(() => result.current.setOn(true));
    expect(result.current.sensitivityDbm).toBe(-120);
    expect(result.current.measuredApplied).toBe(true);
  });

  it('reads the links of the node on the site (this radio) and reports Wardrive off', async () => {
    apiMock.getReachMeasuredLinks.mockResolvedValue({
      node: KEY,
      links: [link('bb'.repeat(32), -100)],
    });
    apiMock.wardriveAdmin.mockRejectedValue(new Error('Not Found'));
    const config = { public_key: KEY.toUpperCase(), name: 'Base', ...SITE } as RadioConfig;
    const nodes = [{ id: 'BB'.repeat(32), name: 'B', ...north(1) }];
    const { result } = renderHook(() =>
      useReachCalibration({ site: SITE, nodes, config, radiusKm: 5 })
    );
    expect(result.current.node?.name).toBe('Base');
    await waitFor(() => expect(result.current.links.status).toBe('ready'));
    expect(apiMock.getReachMeasuredLinks).toHaveBeenCalledWith(KEY, 30);
    expect(result.current.byNode.get('bb'.repeat(32))?.rssi_mean).toBe(-100);
    await waitFor(() => expect(result.current.wardrive.status).toBe('unavailable'));
    const path = apiMock.wardriveAdmin.mock.calls[0][0] as string;
    expect(path).toContain('/map/points?');
    expect(path).toContain('sender=ab12&sender=ab12cd');
    const since = Number(new URLSearchParams(path.split('?')[1]).get('since'));
    expect(Math.floor(Date.now() / 1000) - since).toBeGreaterThanOrEqual(30 * 86400);
    expect(Math.floor(Date.now() / 1000) - since).toBeLessThan(30 * 86400 + 60);
  });

  it('asks nothing when the site is not on a node', () => {
    const { result } = renderHook(() =>
      useReachCalibration({ site: SITE, nodes: [], config: null, radiusKm: 5 })
    );
    expect(result.current.node).toBeNull();
    expect(result.current.links.status).toBe('idle');
    expect(apiMock.getReachMeasuredLinks).not.toHaveBeenCalled();
    expect(apiMock.wardriveAdmin).not.toHaveBeenCalled();
  });
});
