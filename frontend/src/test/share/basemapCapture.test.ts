import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', async () => {
  const { mockMaplibreModule } = await import('../mocks/maplibre');
  return mockMaplibreModule();
});

import * as maplibre from 'maplibre-gl';
import { BasemapLoadError, captureBasemap } from '../../share/basemapCapture';
import { mercatorProjector } from '../../share/geo';

/* eslint-disable @typescript-eslint/no-explicit-any */
const mapMock = maplibre.Map as unknown as ReturnType<typeof vi.fn>;
const stub = (maplibre as any).__stub as {
  fire: (ev: string, e?: unknown) => void;
  fitBounds: ReturnType<typeof vi.fn>;
  jumpTo: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  getZoom: ReturnType<typeof vi.fn>;
  getCenter?: ReturnType<typeof vi.fn>;
  triggerRepaint?: ReturnType<typeof vi.fn>;
};

const drawImage = vi.fn();
/** Pixels the copy reads back: opaque (a drawn map) unless a test says otherwise. */
let copied: 'opaque' | 'transparent' = 'opaque';
const pixels = () => {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 30 + (i % 50);
    data[i + 3] = copied === 'opaque' ? 255 : 0;
  }
  return { data, width: 64, height: 64 } as ImageData;
};

beforeEach(() => {
  vi.clearAllMocks();
  copied = 'opaque';
  localStorage.setItem('remoteterm-map-layer', 'light');
  stub.getCenter = vi.fn(() => ({ lat: 52.25, lng: 5.25 }));
  stub.getZoom.mockReturnValue(9);
  stub.triggerRepaint = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ drawImage, getImageData: () => pixels() }) as unknown as CanvasRenderingContext2D
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const flush = () => new Promise((r) => setTimeout(r, 0));
/** The map loads, settles and draws a frame. */
const rendered = () => {
  stub.fire('load');
  stub.fire('idle');
  stub.fire('render');
};

describe('captureBasemap', () => {
  it('creates the off-screen map with the saved basemap and no interaction', async () => {
    const p = captureBasemap(
      [
        { lat: 52, lon: 5 },
        { lat: 52.5, lon: 5.5 },
      ],
      { w: 690, h: 630 },
      40
    );
    const opts = mapMock.mock.calls[0][0] as Record<string, any>;
    expect(opts.interactive).toBe(false);
    expect(opts.attributionControl).toBe(false);
    expect(opts.canvasContextAttributes).toEqual(
      expect.objectContaining({ preserveDrawingBuffer: true })
    );
    rendered();
    const cap = await p;
    expect(stub.fitBounds).toHaveBeenCalled();
    expect(cap.credit).toContain('OpenStreetMap');
    expect(cap.credit).not.toContain('<');
    expect(cap.image.width).toBe(690);
    expect(cap.image.height).toBe(630);
    expect(drawImage).toHaveBeenCalled();
  });

  describe('under the whole card (MCEU look)', () => {
    const size = { w: 1200, h: 630 };
    const placement = {
      area: { x: 600, y: 112, w: 568, h: 474 },
      anchor: { x: 720, y: 330 },
      tone: 'light' as const,
    };

    it('fits the points in the free area', async () => {
      const points = [
        { lat: 52, lon: 5 },
        { lat: 52.5, lon: 5.5 },
      ];
      const p = captureBasemap(points, size, 24, undefined, null, placement);
      rendered();
      await p;
      // The stub replays earlier maps' listeners too; the last call is this map's.
      expect(stub.fitBounds.mock.lastCall![1]).toEqual({
        padding: { left: 624, right: 56, top: 136, bottom: 68 },
        duration: 0,
      });
    });

    it('puts a single point at the anchor and a framed view in the middle of the area', async () => {
      const point = { lat: 52, lon: 5 };
      const centreOf = async (view: { center: typeof point; zoom: number } | null) => {
        stub.jumpTo.mockClear();
        const p = captureBasemap([point], size, 24, undefined, view, placement);
        rendered();
        await p;
        return stub.jumpTo.mock.lastCall![0] as { center: [number, number]; zoom: number };
      };
      const pixelOf = ({ center: [lon, lat], zoom }: { center: [number, number]; zoom: number }) =>
        mercatorProjector({ lat, lon }, zoom, size)(point);
      const single = pixelOf(await centreOf(null));
      expect(single.x).toBeCloseTo(720, 3);
      expect(single.y).toBeCloseTo(330, 3);
      const framed = pixelOf(await centreOf({ center: point, zoom: 9 }));
      expect(framed.x).toBeCloseTo(884, 3);
      expect(framed.y).toBeCloseTo(349, 3);
    });

    it('hides the place names and nothing else', async () => {
      const { getStyle, setLayoutProperty } = stub as any;
      getStyle.mockReturnValue({
        layers: [
          { id: 'roads', type: 'line' },
          { id: 'towns', type: 'symbol' },
        ],
      });
      const p = captureBasemap([{ lat: 52, lon: 5 }], size, 24, undefined, null, placement);
      rendered();
      await p;
      expect(setLayoutProperty).toHaveBeenCalled();
      for (const call of setLayoutProperty.mock.calls)
        expect(call).toEqual(['towns', 'visibility', 'none']);
      getStyle.mockReturnValue({ layers: [] });
    });

    it("uses the saved basemap only when its tone is the theme's", async () => {
      const styleFor = async (tone: 'light' | 'dark') => {
        mapMock.mockClear();
        const p = captureBasemap([{ lat: 52, lon: 5 }], size, 24, undefined, null, {
          ...placement,
          tone,
        });
        stub.fire('load');
        stub.fire('style.load');
        stub.fire('idle');
        stub.fire('render');
        await p;
        return JSON.stringify((mapMock.mock.calls[0][0] as Record<string, any>).style);
      };
      const light = await styleFor('light');
      expect(light).toContain('openstreetmap');
      expect(await styleFor('dark')).not.toBe(light);
    });
  });

  it('copies the map in the frame drawn after it settled, not at idle', async () => {
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    stub.fire('load');
    stub.fire('idle');
    expect(stub.triggerRepaint).toHaveBeenCalled();
    expect(drawImage).not.toHaveBeenCalled();
    stub.fire('render');
    await p;
    expect(drawImage).toHaveBeenCalledTimes(1);
  });

  it('tries a fresh map once when the copy comes out empty', async () => {
    copied = 'transparent';
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    rendered();
    await flush();
    expect(mapMock).toHaveBeenCalledTimes(2);
    copied = 'opaque';
    rendered();
    await expect(p).resolves.toMatchObject({ credit: expect.any(String) });
  });

  it('rejects with BasemapLoadError when the retry is empty too, and says why', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    copied = 'transparent';
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    const assertion = expect(p).rejects.toBeInstanceOf(BasemapLoadError);
    rendered();
    await flush();
    rendered();
    await assertion;
    expect(mapMock).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('empty'), expect.anything());
  });

  it('centres a single point instead of fitting bounds', async () => {
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    rendered();
    await p;
    expect(stub.jumpTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [5, 52], zoom: 11 })
    );
  });

  it('takes the view the driver framed instead of fitting the points', async () => {
    const p = captureBasemap(
      [
        { lat: 52, lon: 5 },
        { lat: 52.5, lon: 5.5 },
      ],
      { w: 690, h: 630 },
      40,
      undefined,
      { center: { lat: 52.3, lon: 5.2 }, zoom: 12.5 }
    );
    rendered();
    await p;
    // (fitBounds is shared with maps of earlier tests here, so only the jump is checked.)
    expect(stub.jumpTo).toHaveBeenLastCalledWith({ center: [5.2, 52.3], zoom: 12.5 });
  });

  it('returns a projector that still works after the map is removed', async () => {
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 200, h: 100 }, 10);
    rendered();
    const cap = await p;
    expect(stub.remove).toHaveBeenCalled();
    const c = cap.project({ lat: 52.25, lon: 5.25 });
    expect(c.x).toBeCloseTo(100);
    expect(c.y).toBeCloseTo(50);
  });

  it('rejects with BasemapLoadError when the map never becomes idle', async () => {
    vi.useFakeTimers();
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10, 500);
    const assertion = expect(p).rejects.toBeInstanceOf(BasemapLoadError);
    vi.advanceTimersByTime(501);
    await assertion;
    expect(stub.remove).toHaveBeenCalled();
  });

  it('rejects with BasemapLoadError on a map error before idle', async () => {
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    stub.fire('error');
    await expect(p).rejects.toBeInstanceOf(BasemapLoadError);
  });

  it('rejects with BasemapLoadError and cleans up when the map cannot be created', async () => {
    const before = document.body.children.length;
    mapMock.mockImplementationOnce(function () {
      throw new Error('Failed to initialize WebGL');
    });
    await expect(
      captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10)
    ).rejects.toBeInstanceOf(BasemapLoadError);
    expect(document.body.children.length).toBe(before);
  });

  it('ignores a single failed tile and still captures', async () => {
    const p = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    stub.fire('error', { sourceId: 'openmaptiles', tile: {}, error: new Error('404') });
    rendered();
    await expect(p).resolves.toMatchObject({ credit: expect.any(String) });
  });

  it('removes its container whether it succeeds or fails', async () => {
    const before = document.body.children.length;
    const ok = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    expect(document.body.children.length).toBe(before + 1);
    rendered();
    await ok;
    await flush();
    expect(document.body.children.length).toBe(before);
    const bad = captureBasemap([{ lat: 52, lon: 5 }], { w: 100, h: 100 }, 10);
    stub.fire('error');
    await expect(bad).rejects.toBeInstanceOf(BasemapLoadError);
    expect(document.body.children.length).toBe(before);
  });
});
