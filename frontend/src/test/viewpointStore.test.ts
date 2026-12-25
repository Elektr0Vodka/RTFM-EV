import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  OWN_SOURCE,
  applyViewpointOverview,
  resetViewpointStore,
  setMergedSource,
  setViewpoint,
  useViewpoint,
} from '../stores/viewpointStore';
import { ATTIC, SHED, lanOverview } from './viewpointFixtures';

const read = () => renderHook(() => useViewpoint()).result;
const keys = (list: { public_key: string }[]) => list.map((observer) => observer.public_key);

beforeEach(() => {
  localStorage.clear();
  resetViewpointStore();
});
afterEach(() => act(resetViewpointStore));

describe('viewpointStore', () => {
  it('has our own radio and no choice until the setting is on', () => {
    const viewpoint = read();
    act(() => applyViewpointOverview(lanOverview({ viewpoints: false })));
    expect(viewpoint.current).toMatchObject({ available: false, isOwn: true, observers: [] });
    act(() => setViewpoint({ kind: 'merged' }));
    expect(viewpoint.current.isOwn).toBe(true);
  });

  it.each([{ enabled: false }, { read_packets: false }])('needs %o to be on', (settings) => {
    const viewpoint = read();
    act(() => applyViewpointOverview(lanOverview(settings)));
    expect(viewpoint.current.available).toBe(false);
  });

  it('offers the enabled observers', () => {
    const viewpoint = read();
    act(() => applyViewpointOverview(lanOverview()));
    expect(viewpoint.current).toMatchObject({ available: true, isOwn: true, ownRadio: true });
    expect(keys(viewpoint.current.observers)).toEqual([ATTIC, SHED]);
    expect(viewpoint.current.shown).toEqual([]);
  });

  it('looks through one observer, and falls back when it is gone', () => {
    const viewpoint = read();
    act(() => applyViewpointOverview(lanOverview()));
    act(() => setViewpoint({ kind: 'observer', key: SHED }));
    expect(viewpoint.current).toMatchObject({ isOwn: false, ownRadio: false });
    expect(keys(viewpoint.current.shown)).toEqual([SHED]);
    const less = lanOverview();
    act(() => applyViewpointOverview({ ...less, observers: less.observers.slice(0, 1) }));
    expect(viewpoint.current.isOwn).toBe(true);
  });

  it('falls back when the setting is turned off', () => {
    const viewpoint = read();
    act(() => applyViewpointOverview(lanOverview()));
    act(() => setViewpoint({ kind: 'merged' }));
    act(() => applyViewpointOverview(lanOverview({ viewpoints: false })));
    expect(viewpoint.current).toMatchObject({ available: false, isOwn: true });
  });

  it('remembers the sources of Merged, not the viewpoint', () => {
    const viewpoint = read();
    act(() => applyViewpointOverview(lanOverview()));
    act(() => setViewpoint({ kind: 'merged' }));
    act(() => setMergedSource(ATTIC, false));
    act(() => setMergedSource(OWN_SOURCE, false));
    expect(viewpoint.current.ownRadio).toBe(false);
    expect(keys(viewpoint.current.shown)).toEqual([SHED]);
    act(() => setMergedSource(SHED, false)); // the last one stays
    expect(keys(viewpoint.current.shown)).toEqual([SHED]);

    act(resetViewpointStore); // a reload
    act(() => applyViewpointOverview(lanOverview()));
    expect(viewpoint.current.isOwn).toBe(true);
    act(() => setViewpoint({ kind: 'merged' }));
    expect(viewpoint.current.ownRadio).toBe(false);
    expect(keys(viewpoint.current.shown)).toEqual([SHED]);
  });
});
