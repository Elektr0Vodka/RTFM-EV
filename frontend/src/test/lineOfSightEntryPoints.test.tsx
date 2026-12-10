import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeAll } from 'vitest';

import { PathModal } from '../components/PathModal';
import { nextLosPoints } from '../los/LineOfSightMapPanel';
import type { Contact } from '../types';

// The component loads LineOfSightPanel lazily (it brings maplibre/recharts).
// Load it once here, under the hook's own timeout: the first test to render it
// would otherwise spend its own time on the module, which under the full
// parallel suite ran past the test timeout.
beforeAll(async () => {
  await import('../los/LineOfSightPanel');
}, 60_000);

vi.mock('../api', () => ({ api: { listPartialResolutions: vi.fn().mockResolvedValue([]) } }));
// No network in tests: every elevation tile fails, so the dialog shows its error line.
vi.mock('../los/elevation', async (orig) => ({
  ...(await orig<typeof import('../los/elevation')>()),
  fetchElevationProfile: vi.fn().mockRejectedValue(new Error('offline')),
}));

function repeater(publicKey: string, name: string, lat: number | null, lon: number | null) {
  return {
    public_key: publicKey,
    name,
    type: 2,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: null,
    lat,
    lon,
    last_seen: null,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
  } as Contact;
}

describe('nextLosPoints', () => {
  const p = (lat: number) => ({ lat, lon: 5 });
  it('fills A, then B, and a third pick starts over at A', () => {
    const one = nextLosPoints({ a: null, b: null }, p(1));
    expect(one).toEqual({ a: p(1), b: null });
    const two = nextLosPoints(one, p(2));
    expect(two).toEqual({ a: p(1), b: p(2) });
    expect(nextLosPoints(two, p(3))).toEqual({ a: p(3), b: null });
  });
});

describe('PathModal line of sight per hop', () => {
  function renderModal(contacts: Contact[]) {
    render(
      <PathModal
        open
        onClose={vi.fn()}
        paths={[{ path: '0102', received_at: 1_700_000_000, path_len: 2 }]}
        senderInfo={{ name: 'Sender', publicKeyOrPrefix: 'aabbccddeeff', lat: 52.0, lon: 5.0 }}
        contacts={contacts}
        config={null}
      />
    );
  }

  it('offers a button on each hop whose node and previous node are located', () => {
    renderModal([
      repeater('01'.repeat(32), 'Alpha', 52.05, 5.05),
      repeater('02'.repeat(32), 'Bravo', 52.1, 5.1),
    ]);
    const buttons = screen.getAllByRole('button', { name: 'Line of sight' });
    // Sender -> Alpha and Alpha -> Bravo; the receiver has no location (no config).
    expect(buttons.map((b) => b.getAttribute('title'))).toEqual([
      'Line of sight from Sender to Alpha',
      'Line of sight from Alpha to Bravo',
    ]);
  });

  it('skips a hop when the node before it has no location', () => {
    renderModal([
      repeater('01'.repeat(32), 'Alpha', null, null),
      repeater('02'.repeat(32), 'Bravo', 52.1, 5.1),
    ]);
    expect(screen.queryAllByRole('button', { name: 'Line of sight' })).toHaveLength(0);
  });

  it('opens the line of sight dialog for the hop', async () => {
    const user = userEvent.setup();
    renderModal([
      repeater('01'.repeat(32), 'Alpha', 52.05, 5.05),
      repeater('02'.repeat(32), 'Bravo', 52.1, 5.1),
    ]);
    await user.click(screen.getAllByRole('button', { name: 'Line of sight' })[1]);
    expect(await screen.findByText('From Alpha to Bravo')).toBeInTheDocument();
    expect(await screen.findByLabelText('Antenna A (m)')).toHaveValue('2');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the elevation data');
  });
});
