import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { QuickSwitchButton, QuickSwitcherSheet } from '../components/QuickSwitcher';
import type { Channel, Contact, Conversation } from '../types';
import { getStateKey } from '../utils/conversationState';

function channel(key: string, name: string, overrides: Partial<Channel> = {}): Channel {
  return {
    key,
    name,
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
    ...overrides,
  };
}

function contact(public_key: string, name: string): Contact {
  return {
    public_key,
    name,
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: null,
    lat: null,
    lon: null,
    last_seen: null,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
  };
}

const fav = channel('AA'.repeat(16), '#fav', { favorite: true });
const carol = contact('55'.repeat(32), 'Carol');

function Harness({
  onSelect,
  onOpenAllChats,
}: {
  onSelect: (c: Conversation) => void;
  onOpenAllChats: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <QuickSwitchButton onClick={() => setOpen(true)} otherUnread />
      <QuickSwitcherSheet
        open={open}
        onOpenChange={setOpen}
        contacts={[carol]}
        channels={[fav]}
        lastMessageTimes={{ [getStateKey('contact', carol.public_key)]: 5 }}
        unreadCounts={{ [getStateKey('contact', carol.public_key)]: 2 }}
        mentions={{}}
        activeConversation={{ type: 'channel', id: fav.key, name: '#fav' }}
        onSelect={onSelect}
        onOpenAllChats={onOpenAllChats}
      />
    </>
  );
}

describe('QuickSwitcher', () => {
  it('opens from the header button with favourites and recent conversations', () => {
    render(<Harness onSelect={vi.fn()} onOpenAllChats={vi.fn()} />);
    expect(screen.queryByTestId('quick-switcher')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Switch chat' }));
    const sheet = screen.getByRole('dialog', { name: 'Switch chat' });
    const favorites = within(sheet).getByRole('region', { name: 'Favorites' });
    expect(within(favorites).getByRole('button', { name: '#fav' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    const recent = within(sheet).getByRole('region', { name: 'Recent' });
    expect(
      within(recent).getByRole('button', { name: 'Carol, 2 unread messages' })
    ).toBeInTheDocument();
  });

  it('opens the picked conversation and closes', async () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} onOpenAllChats={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Carol, 2 unread messages' }));

    expect(onSelect).toHaveBeenCalledWith({ type: 'contact', id: carol.public_key, name: 'Carol' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('hands over to the full drawer from "All chats"', async () => {
    const onOpenAllChats = vi.fn();
    render(<Harness onSelect={vi.fn()} onOpenAllChats={onOpenAllChats} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'All chats' }));

    expect(onOpenAllChats).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
