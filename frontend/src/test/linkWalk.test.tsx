import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', async () => {
  const { mockMaplibreModule } = await import('./mocks/maplibre');
  return mockMaplibreModule();
});
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => true }));

import { api } from '../api';
import { LinkWalkView } from '../components/linkWalk/LinkWalkView';
import {
  MAX_DRAWN_NARROW,
  lineStyle,
  nextTrail,
  ringPoints,
  shortLabel,
  snrTier,
} from '../components/linkWalk/linkWalk';
import { MapView } from '../components/MapView';
import { MeshHealthView } from '../components/MeshHealthView';
import type { Contact, LinkWalk, LinkWalkLink, RadioConfig } from '../types';

const ME = 'aa'.repeat(32);
const RPT = 'bb'.repeat(32);
const FAR = 'cc'.repeat(32);
const config = { public_key: ME, name: 'My radio' } as RadioConfig;

function link(pubkey: string, name: string | null, over: Partial<LinkWalkLink> = {}): LinkWalkLink {
  return {
    peer: {
      pubkey,
      name,
      is_prefix: false,
      kind: 'contact',
      type: 2,
      lat: null,
      lon: null,
    },
    snr: null,
    distance_km: null,
    last_seen: 1_797_000_000,
    evidence: [{ kind: 'relay', count: 12, snr: null, last_seen: 1_797_000_000 }],
    ...over,
  };
}

function walk(pubkey: string, name: string | null, links: LinkWalkLink[]): LinkWalk {
  return { node: link(pubkey, name).peer, days: 30, since: 0, links };
}

const WALKS: Record<string, LinkWalk> = {
  [ME]: walk(ME, null, [
    link(RPT, 'Hilltop', {
      snr: 8.5,
      distance_km: 2.1,
      evidence: [
        { kind: 'signal', count: 40, snr: 8.5, last_seen: 1 },
        { kind: 'trace', count: 2, snr: 7.5, last_seen: 1 },
        { kind: 'neighbours', count: 1, snr: 7, last_seen: 1 },
      ],
    }),
  ]),
  [RPT]: walk(RPT, 'Hilltop', [
    link(ME, null, { snr: 8.5 }),
    link(FAR, 'Far tower'),
    link('dddddddd', null, {
      peer: { ...link('dddddddd', null).peer, is_prefix: true, kind: 'unknown', type: null },
    }),
  ]),
  [FAR]: walk(FAR, 'Far tower', []),
};

function contact(public_key: string, name: string): Contact {
  return {
    public_key,
    name,
    type: 2,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: 1,
    lat: 52,
    lon: 5,
    last_seen: Math.floor(Date.now() / 1000),
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
  };
}
const contacts = [contact(RPT, 'Hilltop'), contact(FAR, 'Far tower')];

let getNodeLinks: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  getNodeLinks = vi
    .spyOn(api, 'getNodeLinks')
    .mockImplementation((node: string) => Promise.resolve(WALKS[node]));
});

describe('link walk helpers', () => {
  it('extends the trail, and cuts it back to a node already on it', () => {
    expect(nextTrail([], 'a')).toEqual(['a']);
    expect(nextTrail(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(nextTrail(['a', 'b', 'c'], 'a')).toEqual(['a']);
    expect(nextTrail(['a', 'b'], 'b')).toEqual(['a', 'b']);
  });

  it('puts an SNR in its tier', () => {
    expect([5, 4.9, 0, -0.1, -7, -7.1, null].map(snrTier)).toEqual([
      'strong',
      'good',
      'good',
      'fair',
      'fair',
      'weak',
      'none',
    ]);
  });

  it('styles a line by its most direct evidence', () => {
    const of = (...kinds: LinkWalkLink['evidence'][number]['kind'][]) =>
      lineStyle(
        link(RPT, null, {
          evidence: kinds.map((kind) => ({ kind, count: 1, snr: null, last_seen: null })),
        })
      );
    expect(of('route', 'relay', 'neighbours')).toBe('measured');
    expect(of('trace', 'neighbours')).toBe('measured');
    expect(of('route', 'relay', 'trace')).toBe('trace');
    expect(of('route', 'relay')).toBe('relay');
    expect(of('route')).toBe('route');
  });

  it('keeps the ring inside a phone-wide box, first node on top', () => {
    const points = ringPoints(MAX_DRAWN_NARROW, 340, 340);
    expect(points[0].x).toBeCloseTo(170);
    expect(points[0].y).toBeLessThan(60);
    for (const { x, y } of points) {
      expect(x).toBeGreaterThan(45);
      expect(x).toBeLessThan(295);
      expect(y).toBeGreaterThan(35);
      expect(y).toBeLessThan(305);
    }
  });

  it('shortens a long name', () => {
    expect(shortLabel('abcdef', 6)).toBe('abcdef');
    expect(shortLabel('abcdefg', 6)).toBe('abcde…');
  });
});

function Walker({ start = null }: { start?: string | null }) {
  const [node, setNode] = useState<string | null>(start);
  return <LinkWalkView node={node} onNode={setNode} config={config} contacts={contacts} />;
}

const trailText = () => screen.getByRole('navigation', { name: 'Nodes walked' }).textContent;

describe('LinkWalkView', () => {
  it('starts at the own radio and walks, with breadcrumb and Back', async () => {
    render(<Walker />);
    const list = await screen.findByTestId('link-walk-list');
    expect(getNodeLinks).toHaveBeenLastCalledWith(ME, expect.anything());
    expect(within(list).getByText('+8.5 dB')).toBeInTheDocument();
    expect(within(list).getByText('2.1km')).toBeInTheDocument();
    expect(within(list).getByText('measured here')).toBeInTheDocument();
    expect(within(list).getByText('traced')).toBeInTheDocument();
    expect(within(list).getByText('neighbour table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();

    // From the drawing, by keyboard.
    fireEvent.keyDown(
      within(screen.getByTestId('link-walk-graph')).getByRole('button', {
        name: 'Walk to Hilltop',
      }),
      { key: 'Enter' }
    );
    // From the list.
    fireEvent.click(
      await within(await screen.findByTestId('link-walk-list')).findByText('Far tower')
    );
    expect(await screen.findByText('No links observed in the last 30 days.')).toBeInTheDocument();
    expect(trailText()).toBe('My radioHilltopFar tower');

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(trailText()).toBe('My radioHilltop'));
    fireEvent.click(
      within(screen.getByRole('navigation')).getByRole('button', { name: 'My radio' })
    );
    await waitFor(() => expect(trailText()).toBe('My radio'));
  });

  it('shows a link without SNR and does not walk to an unresolved prefix', async () => {
    render(<Walker start={RPT} />);
    const list = await screen.findByTestId('link-walk-list');
    expect(within(list).getAllByText('no SNR')).toHaveLength(2);
    expect(within(list).getByText('dddddddd').closest('button')).toBeNull();
    const lines = screen.getByTestId('link-walk-graph').querySelectorAll('line');
    expect([...lines].map((l) => l.getAttribute('data-line'))).toEqual(['relay', 'relay', 'relay']);
    expect(
      within(screen.getByTestId('link-walk-graph')).queryByRole('button', { name: /dddd/ })
    ).toBeNull();
  });

  it('finds a node and starts a new trail there', async () => {
    render(<Walker />);
    await screen.findByTestId('link-walk-list');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a node...' }), {
      target: { value: 'far' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Far tower/ }));
    await waitFor(() => expect(trailText()).toBe('Far tower'));
    expect(getNodeLinks).toHaveBeenLastCalledWith(FAR, expect.anything());
  });

  it('says that nothing is sent, and only reads the links endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<Walker />);
    expect(await screen.findByText(/Nothing is sent\./)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getNodeLinks).toHaveBeenCalledTimes(1);
  });

  it('asks for a start node without a radio, and reports a failed load', async () => {
    const { unmount } = render(
      <LinkWalkView node={null} onNode={() => {}} config={null} contacts={contacts} />
    );
    expect(screen.getByText(/No radio is connected/)).toBeInTheDocument();
    expect(getNodeLinks).not.toHaveBeenCalled();
    unmount();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getNodeLinks.mockRejectedValueOnce(new Error('x'));
    render(<Walker />);
    expect(await screen.findByText('Could not load the links.')).toBeInTheDocument();
  });
});

describe('Link walk entry points', () => {
  it('is a Mesh Health tab that puts the node in the address', async () => {
    const onTab = vi.fn();
    render(
      <MeshHealthView config={config} contacts={contacts} tab={`link-walk/${RPT}`} onTab={onTab} />
    );
    expect(screen.getByRole('tab', { name: 'Link walk' })).toHaveAttribute('data-state', 'active');
    const list = await screen.findByTestId('link-walk-list');
    expect(getNodeLinks).toHaveBeenCalledWith(RPT, expect.anything());
    fireEvent.click(within(list).getByText('Far tower'));
    expect(onTab).toHaveBeenCalledWith(`link-walk/${FAR}`);
  });

  it('opens over the map for the node in the address, walks and closes', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(new Response('[]', { status: 200 }))
    );
    const onWalk = vi.fn();
    render(<MapView contacts={contacts} config={config} walkKey={RPT} onWalk={onWalk} />);
    const dialog = await screen.findByRole('dialog', { name: 'Link walk' });
    fireEvent.click(
      within(await within(dialog).findByTestId('link-walk-list')).getByText('Far tower')
    );
    expect(onWalk).toHaveBeenLastCalledWith(FAR);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onWalk).toHaveBeenLastCalledWith(null);
  });
});
