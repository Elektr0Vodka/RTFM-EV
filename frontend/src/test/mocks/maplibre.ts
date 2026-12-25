import { vi } from 'vitest';

// Reusable maplibre-gl stub for component tests. jsdom has no WebGL, so tests
// that render a map surface mock the module with `vi.mock('maplibre-gl', () =>
// mockMaplibreModule())` and drive behaviour through `__stub`.

export function makeMapStub() {
  const handlers: Record<string, ((e?: unknown) => void)[]> = {};
  const sources = new Map<
    string,
    { setData: ReturnType<typeof vi.fn>; setTiles: ReturnType<typeof vi.fn> }
  >();
  return {
    on: vi.fn((ev: string, ...rest: unknown[]) => {
      const cb = rest[rest.length - 1] as (e?: unknown) => void;
      (handlers[ev] ||= []).push(cb);
    }),
    once: vi.fn((ev: string, cb: () => void) => {
      (handlers[ev] ||= []).push(cb);
    }),
    off: vi.fn(),
    fire: (ev: string, e?: unknown) => (handlers[ev] || []).forEach((cb) => cb(e)),
    addControl: vi.fn(),
    removeControl: vi.fn(),
    addSource: vi.fn((id: string) => sources.set(id, { setData: vi.fn(), setTiles: vi.fn() })),
    getSource: vi.fn((id: string) => sources.get(id)),
    addLayer: vi.fn(),
    removeLayer: vi.fn(),
    getLayer: vi.fn(() => undefined),
    hasImage: vi.fn(() => false),
    addImage: vi.fn(),
    setPaintProperty: vi.fn(),
    setLayoutProperty: vi.fn(),
    setStyle: vi.fn(),
    getStyle: vi.fn(() => ({ layers: [] })),
    setMaxPitch: vi.fn(),
    getPitch: vi.fn(() => 0),
    easeTo: vi.fn(),
    flyTo: vi.fn(),
    fitBounds: vi.fn(),
    setCenter: vi.fn(),
    setZoom: vi.fn(),
    getZoom: vi.fn(() => 8),
    getCenter: vi.fn(() => ({ lng: 5, lat: 52 })),
    getBearing: vi.fn(() => 0),
    getBounds: vi.fn(() => ({
      getWest: () => 4,
      getSouth: () => 52,
      getEast: () => 5,
      getNorth: () => 53,
    })),
    getContainer: vi.fn(() => document.createElement('div')),
    getCanvas: vi.fn(() => document.createElement('canvas')),
    queryRenderedFeatures: vi.fn(() => []),
    jumpTo: vi.fn(),
    stop: vi.fn(),
    project: vi.fn(() => ({ x: 0, y: 0 })),
    resize: vi.fn(),
    remove: vi.fn(),
    dragRotate: { disable: vi.fn(), enable: vi.fn() },
    touchZoomRotate: { disableRotation: vi.fn(), enableRotation: vi.fn() },
    touchPitch: { disable: vi.fn(), enable: vi.fn() },
    keyboard: { disableRotation: vi.fn(), enableRotation: vi.fn() },
  };
}

export function mockMaplibreModule() {
  const stub = makeMapStub();
  // These are invoked with `new`, so the implementations must be constructable
  // (plain functions, not arrow functions).
  const MapCtor = vi.fn(function MapCtor() {
    return stub;
  });
  const Popup = vi.fn(function Popup() {
    return {
      setLngLat: vi.fn().mockReturnThis(),
      setDOMContent: vi.fn().mockReturnThis(),
      setHTML: vi.fn().mockReturnThis(),
      addTo: vi.fn().mockReturnThis(),
      remove: vi.fn(),
      // MapView subscribes to 'close' to unmount popup charts.
      on: vi.fn().mockReturnThis(),
    };
  });
  const NavigationControl = vi.fn(function NavigationControl() {
    return {};
  });
  const Marker = vi.fn(function Marker() {
    return {
      setLngLat: vi.fn().mockReturnThis(),
      addTo: vi.fn().mockReturnThis(),
      remove: vi.fn(),
      getLngLat: vi.fn(() => ({ lng: 0, lat: 0 })),
      on: vi.fn().mockReturnThis(),
      setDraggable: vi.fn().mockReturnThis(),
    };
  });
  // MapSurface points MapLibre 6 at the Vite-bundled worker at module load.
  const setWorkerUrl = vi.fn();
  return {
    default: { Map: MapCtor, Popup, NavigationControl, Marker, setWorkerUrl },
    Map: MapCtor,
    Popup,
    NavigationControl,
    Marker,
    setWorkerUrl,
    __stub: stub,
  };
}
