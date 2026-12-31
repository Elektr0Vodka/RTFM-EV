import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactSpamRepeaterAction } from '../components/spamGuard/ContactSpamRepeaterAction';
import {
  defaultHopBytes,
  hopBlocksFor,
  parseHop,
  repeatersWithHop,
} from '../components/spamGuard/repeaterHop';
import { CONTACT_TYPE_REPEATER } from '../types';
import type { Contact, SpamBlock, SpamGuardMessage, SpamGuardState } from '../types';

const mocks = vi.hoisted(() => ({ getSpamGuard: vi.fn(), spamGuardAction: vi.fn() }));

vi.mock('../api', () => ({
  api: mocks,
  ApiError: class ApiError extends Error {
    status = 0;
  },
}));

const PUBLIC = '8B3387E9C5CDEA6AC9E5EDBAA115CD72';
const KEY = '27ab11' + '00'.repeat(29);

function repeater(public_key: string, name: string, type = CONTACT_TYPE_REPEATER): Contact {
  return { public_key, name, type } as Contact;
}

const HILLTOP = repeater(KEY, 'Hilltop');
const CONTACTS = [
  HILLTOP,
  repeater('27ab22' + '00'.repeat(29), 'Twin'),
  repeater('27cd33' + '00'.repeat(29), 'Valley'),
  repeater('27ab99' + '00'.repeat(29), 'Phone', 1),
];

function message(path: string[]): SpamGuardMessage {
  return { path } as SpamGuardMessage;
}

function block(value: string, extra: Partial<SpamBlock> = {}): SpamBlock {
  return {
    key: `hop:${value}`,
    kind: 'hop',
    value,
    channel: null,
    expires: Date.now() / 1000 + 3600,
    observe: false,
    mode: 'contains_known',
    ...extra,
  } as SpamBlock;
}

function makeState(
  overrides: Partial<SpamGuardState> = {},
  tunables: Partial<SpamGuardState['tunables']> = {}
): SpamGuardState {
  return {
    enabled: true,
    mode: 'protect',
    paused: false,
    backend: 'host',
    backend_state: 'armed',
    settings: { channels: [{ key: PUBLIC, name: 'Public' }], allow_hops: [] },
    tunables: {
      hop_match_mode: 'contains_known',
      mark_hop_catches: false,
      block_ttl_seconds: 21600,
      ...tunables,
    },
    block_list: [],
    messages: [],
    ...overrides,
  } as unknown as SpamGuardState;
}

async function renderAction(state = makeState(), onLeave?: () => void) {
  mocks.getSpamGuard.mockResolvedValue(state);
  mocks.spamGuardAction.mockResolvedValue({ result: {}, state });
  render(<ContactSpamRepeaterAction contact={HILLTOP} contacts={CONTACTS} onLeave={onLeave} />);
  await screen.findByTestId('contact-spam-repeater');
}

function openPanel() {
  fireEvent.click(screen.getByRole('button', { name: 'Block this repeater in Spam Guard' }));
}

beforeEach(() => {
  mocks.getSpamGuard.mockReset();
  mocks.spamGuardAction.mockReset();
});

describe('repeater hash helpers', () => {
  it('reads a hash the way the server does', () => {
    expect(parseHop(' 0x27ab ')).toBe('27AB');
    expect(parseHop('27ABCD')).toBe('27ABCD');
    expect(parseHop('2')).toBeNull();
    expect(parseHop('27abcdef')).toBeNull();
    expect(parseHop('zz')).toBeNull();
  });

  it('lists only repeaters that share a hash', () => {
    expect(repeatersWithHop(CONTACTS, '27AB').map((c) => c.name)).toEqual(['Hilltop', 'Twin']);
    expect(repeatersWithHop(CONTACTS, '27').map((c) => c.name)).toEqual([
      'Hilltop',
      'Twin',
      'Valley',
    ]);
  });

  it('offers 2 bytes unless only another length was seen, and skips blocked lengths', () => {
    expect(defaultHopBytes(KEY, [])).toBe(2);
    expect(defaultHopBytes(KEY, [message(['27']), message(['27AB'])])).toBe(2);
    expect(defaultHopBytes(KEY, [message(['27']), message(['B1', '27'])])).toBe(1);
    expect(defaultHopBytes(KEY, [message(['27AB11'])])).toBe(3);
    expect(defaultHopBytes(KEY, [], (hop) => hop === '27AB')).toBe(3);
  });

  it('matches existing blocks by the start of the key, at any length', () => {
    const blocks = [block('27'), block('27AB'), block('27CD'), block('AB')];
    expect(hopBlocksFor(blocks, KEY).map((b) => b.value)).toEqual(['27', '27AB']);
  });
});

describe('ContactSpamRepeaterAction', () => {
  it('shows the hash and who shares it before blocking, with the length as a choice', async () => {
    await renderAction();
    openPanel();

    const dialog = screen.getByRole('dialog', { name: 'Block this repeater in Spam Guard' });
    expect(dialog).toHaveTextContent('Hilltop');
    const preview = within(dialog).getByTestId('repeater-hop-preview');
    expect(preview).toHaveTextContent('Will block hash 27AB (2 bytes).');
    expect(preview).toHaveTextContent('blocked along with it: Twin');
    expect(preview).not.toHaveTextContent('Valley');
    expect(preview).toHaveTextContent('Only routes written with 2 byte hashes match.');
    expect(preview).toHaveTextContent('People Spam Guard knows still get through.');
    expect(preview).toHaveTextContent('It hides nothing in your own chat.');
    expect(preview).toHaveTextContent('It lasts 6 h');
    expect(mocks.spamGuardAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('radio', { name: /1 byte: 27/ }));
    expect(screen.getByRole('radio', { name: /1 byte: 27/ })).toBeChecked();
    expect(preview).toHaveTextContent('blocked along with it: Twin, Valley');

    fireEvent.click(screen.getByRole('button', { name: 'Block 27' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('block_hop', { hop: '27' }, undefined)
    );
  });

  it('keeps the block until it is removed when asked', async () => {
    await renderAction();
    openPanel();
    fireEvent.change(screen.getByLabelText('How long the block lasts'), {
      target: { value: 'keep' },
    });
    expect(screen.getByTestId('repeater-hop-preview')).toHaveTextContent(
      'It stays until you remove it'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Block 27AB' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'block_hop',
        { hop: '27AB', keep: true },
        undefined
      )
    );
  });

  it('blocks on one channel when asked', async () => {
    await renderAction();
    openPanel();
    fireEvent.change(screen.getByLabelText('Channel for the repeater block'), {
      target: { value: PUBLIC },
    });
    expect(screen.getByTestId('repeater-hop-preview')).toHaveTextContent('on Public');
    fireEvent.click(screen.getByRole('button', { name: 'Block 27AB' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'block_hop',
        { hop: '27AB', channel: PUBLIC },
        undefined
      )
    );
  });

  it('says what the other modes, monitor and an unarmed repeater change', async () => {
    await renderAction(
      makeState(
        { mode: 'monitor' },
        { hop_match_mode: 'contains', mark_hop_catches: true, block_ttl_seconds: 30 * 86400 }
      )
    );
    openPanel();
    const preview = screen.getByTestId('repeater-hop-preview');
    expect(preview).toHaveTextContent('on every channel');
    expect(preview).toHaveTextContent('from everyone, people you know included');
    expect(preview).toHaveTextContent('also marked as spam in your chat');
    // A block that also stops known people lasts a week at most.
    expect(preview).toHaveTextContent('It lasts 7 d');
    expect(preview).toHaveTextContent('Spam Guard is in Monitor mode');
  });

  it('warns about an unarmed host repeater in Protect mode', async () => {
    await renderAction(makeState({ backend_state: 'shadow' }));
    openPanel();
    expect(screen.getByTestId('repeater-hop-preview')).toHaveTextContent('is not armed');
  });

  it('shows an existing block and removes it', async () => {
    await renderAction(makeState({ block_list: [block('27AB', { channel: PUBLIC })] }));

    expect(screen.getByText(/Public, ends in/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Spam Guard block 27AB' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('unblock', { key: 'hop:27AB' }, undefined)
    );

    // Another length can still be blocked; the blocked one cannot be chosen.
    fireEvent.click(screen.getByRole('button', { name: 'Block another hash length' }));
    const blocked = screen.getByRole('radio', { name: /2 bytes: 27AB\s*already blocked/ });
    expect(blocked).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Block 27AB11' })).toBeInTheDocument();
  });

  it('offers nothing to add when all three lengths are blocked', async () => {
    await renderAction(makeState({ block_list: [block('27'), block('27AB'), block('27AB11')] }));
    expect(screen.getAllByRole('button', { name: /Remove Spam Guard block/ })).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /Block another/ })).toBeNull();
  });

  it('is disabled with the reason and a way to the page while Spam Guard is off', async () => {
    const onLeave = vi.fn();
    await renderAction(makeState({ enabled: false }), onLeave);

    const card = screen.getByTestId('contact-spam-repeater');
    expect(
      within(card).getByRole('button', { name: 'Block this repeater in Spam Guard' })
    ).toBeDisabled();
    expect(card).toHaveTextContent('Spam Guard is switched off');
    fireEvent.click(within(card).getByRole('button', { name: 'Open Spam Guard' }));
    expect(onLeave).toHaveBeenCalled();
    expect(window.location.hash).toBe('#spam-guard');
    expect(mocks.spamGuardAction).not.toHaveBeenCalled();
    window.location.hash = '';
  });

  it('reports a state that will not load', async () => {
    mocks.getSpamGuard.mockRejectedValue(new Error('boom'));
    render(<ContactSpamRepeaterAction contact={HILLTOP} contacts={CONTACTS} />);
    expect(await screen.findByText(/boom/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Block this repeater in Spam Guard' })
    ).toBeDisabled();
  });
});
