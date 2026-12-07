/**
 * The #add-contact?pubkey=...&name=... route: it opens the New contact form
 * pre-filled, clears the hash, and never adds the contact by itself.
 */

import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NewMessageModal } from '../components/NewMessageModal';
import { useAddContactHashRoute } from '../hooks/useAddContactHashRoute';

vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const KEY = 'ef'.repeat(32);

type Prefill = {
  tab: 'new-contact';
  publicKey: string;
  name: string;
  fromLink: boolean;
  nonce: number;
};

// Mirrors the App.tsx wiring: the route only sets a prefill and opens the modal.
function Harness({
  onCreateContact,
  onInvalid,
}: {
  onCreateContact: (
    name: string,
    key: string,
    tryHistorical: boolean,
    type?: number
  ) => Promise<void>;
  onInvalid: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  useAddContactHashRoute((request) => {
    setPrefill((previous) => ({
      tab: 'new-contact',
      publicKey: request.publicKey,
      name: request.name,
      fromLink: true,
      nonce: (previous?.nonce ?? 0) + 1,
    }));
    setOpen(true);
  }, onInvalid);
  return (
    <NewMessageModal
      open={open}
      undecryptedCount={0}
      prefillRequest={prefill}
      onClose={() => setOpen(false)}
      onCreateContact={onCreateContact}
      onCreateChannel={vi.fn()}
      onCreateHashtagChannel={vi.fn()}
      onBulkAddHashtagChannels={vi.fn()}
    />
  );
}

describe('add-contact hash route', () => {
  const onCreateContact = vi.fn().mockResolvedValue(undefined);
  const onInvalid = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.history.replaceState(null, '', window.location.pathname);
  });

  it('opens the New contact form pre-filled, clears the hash and adds nothing', async () => {
    window.location.hash = `#add-contact?pubkey=${KEY}&name=${encodeURIComponent('<b>Hill</b>')}`;
    render(<Harness onCreateContact={onCreateContact} onInvalid={onInvalid} />);

    await waitFor(() => expect(screen.getByLabelText('Public Key')).toHaveValue(KEY));
    // The name stays literal text in the input, never markup.
    expect(screen.getByLabelText('Name')).toHaveValue('<b>Hill</b>');
    expect(screen.getByRole('tab', { name: 'Contact' })).toHaveAttribute('data-state', 'active');
    expect(screen.getByText(/Filled in from a link/)).toBeInTheDocument();
    expect(window.location.hash).toBe('');

    // Give any stray effect a chance to run: still nothing is created.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(onCreateContact).not.toHaveBeenCalled();
    expect(onInvalid).not.toHaveBeenCalled();
  });

  it('adds the contact only when the user clicks Create', async () => {
    const user = userEvent.setup();
    window.location.hash = `#add-contact?pubkey=${KEY}&name=Hill`;
    render(<Harness onCreateContact={onCreateContact} onInvalid={onInvalid} />);

    await waitFor(() => expect(screen.getByLabelText('Public Key')).toHaveValue(KEY));
    expect(onCreateContact).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(onCreateContact).toHaveBeenCalledWith('Hill', KEY, false, 1));
  });

  it('reacts to an add-contact hash set while the app is open', async () => {
    render(<Harness onCreateContact={onCreateContact} onInvalid={onInvalid} />);
    expect(screen.queryByLabelText('Public Key')).toBeNull();

    act(() => {
      window.location.hash = `#add-contact?pubkey=${KEY}`;
    });

    await waitFor(() => expect(screen.getByLabelText('Public Key')).toHaveValue(KEY));
    expect(window.location.hash).toBe('');
    expect(onCreateContact).not.toHaveBeenCalled();
  });

  it('rejects a link without a valid key: no form, hash cleared', async () => {
    window.location.hash = '#add-contact?pubkey=not-a-key&name=x';
    render(<Harness onCreateContact={onCreateContact} onInvalid={onInvalid} />);

    await waitFor(() => expect(onInvalid).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText('Public Key')).toBeNull();
    expect(window.location.hash).toBe('');
    expect(onCreateContact).not.toHaveBeenCalled();
  });

  it('ignores other hashes', async () => {
    window.location.hash = '#raw';
    render(<Harness onCreateContact={onCreateContact} onInvalid={onInvalid} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByLabelText('Public Key')).toBeNull();
    expect(window.location.hash).toBe('#raw');
    expect(onInvalid).not.toHaveBeenCalled();
  });
});
