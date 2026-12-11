import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Contact } from '../types';

const { getChannels, getContacts } = vi.hoisted(() => ({
  getChannels: vi.fn(),
  getContacts: vi.fn(),
}));
vi.mock('../api', () => ({ api: { getChannels, getContacts } }));

import { ScopeSelector } from '../components/settings/fanout/ScopeSelector';

const channels = [
  { key: 'c1'.repeat(16), name: 'Public' },
  { key: 'c2'.repeat(16), name: 'Ops' },
] as Channel[];

function contact(key: string, name: string, type: number): Contact {
  return { public_key: key, name, type } as Contact;
}
const alice = contact('aa'.repeat(32), 'Alice', 1);
const repeater = contact('bb'.repeat(32), 'Hilltop Repeater', 2);

beforeEach(() => {
  getChannels.mockReset().mockResolvedValue(channels);
  getContacts.mockReset().mockResolvedValue([alice, repeater]);
});

describe('ScopeSelector', () => {
  it('offers three message modes, with "all" chosen by default', () => {
    render(<ScopeSelector scope={{}} onChange={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Message scope' })).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'All messages' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'No messages' })).not.toBeInTheDocument();
  });

  it('adds the "no messages" mode and the raw packets switch when raw packets are offered', () => {
    const onChange = vi.fn();
    render(<ScopeSelector scope={{}} onChange={onChange} showRawPackets />);
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    fireEvent.click(screen.getByRole('checkbox', { name: /raw packets/i }));
    expect(onChange).toHaveBeenLastCalledWith({ raw_packets: 'all' });
  });

  it('writes the chosen mode back through onChange, keeping other scope keys', () => {
    const onChange = vi.fn();
    render(<ScopeSelector scope={{ messages: 'all', keep: 1 }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Only listed channels/contacts' }));
    expect(onChange).toHaveBeenLastCalledWith({
      keep: 1,
      messages: { channels: [], contacts: [] },
    });
    fireEvent.click(screen.getByRole('radio', { name: 'All except listed channels/contacts' }));
    expect(onChange).toHaveBeenLastCalledWith({
      keep: 1,
      messages: { channels: { except: [] }, contacts: { except: [] } },
    });
  });

  it('warns when "only" mode has nothing selected', () => {
    render(
      <ScopeSelector scope={{ messages: { channels: [], contacts: [] } }} onChange={vi.fn()} />
    );
    expect(screen.getByText(/will not forward any data/)).toBeInTheDocument();
  });

  it('lists channels and chat contacts only (no repeaters) and toggles a channel', async () => {
    const onChange = vi.fn();
    render(
      <ScopeSelector scope={{ messages: { channels: [], contacts: [] } }} onChange={onChange} />
    );
    expect(await screen.findByText('Public')).toBeInTheDocument();
    expect(await screen.findByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Hilltop Repeater')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Ops' }));
    expect(onChange).toHaveBeenLastCalledWith({
      messages: { channels: [channels[1].key], contacts: [] },
    });
  });

  it('shows selected items as removable pills and removes one', async () => {
    const onChange = vi.fn();
    render(
      <ScopeSelector
        scope={{ messages: { channels: [channels[0].key], contacts: [] } }}
        onChange={onChange}
      />
    );
    const remove = await screen.findByRole('button', { name: 'Remove Public' });
    fireEvent.click(remove);
    expect(onChange).toHaveBeenLastCalledWith({ messages: { channels: [], contacts: [] } });
  });

  it('keeps the {except} shape in exclude mode and All selects every channel', async () => {
    const onChange = vi.fn();
    render(
      <ScopeSelector
        scope={{ messages: { channels: { except: [] }, contacts: { except: [] } } }}
        onChange={onChange}
      />
    );
    const group = (await screen.findByText('Channels')).closest('div.space-y-1') as HTMLElement;
    expect(within(group).getByText('(exclude)')).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('button', { name: 'All' }));
    expect(onChange).toHaveBeenLastCalledWith({
      messages: {
        channels: { except: channels.map((c) => c.key) },
        contacts: { except: [] },
      },
    });
  });

  it('filters the list with the search box and says when nothing matches', async () => {
    render(
      <ScopeSelector scope={{ messages: { channels: [], contacts: [] } }} onChange={vi.fn()} />
    );
    await screen.findByText('Public');
    const search = screen.getByRole('textbox', { name: /search 2 channels/i });
    fireEvent.change(search, { target: { value: 'ops' } });
    expect(screen.queryByText('Public')).not.toBeInTheDocument();
    expect(screen.getByText('Ops')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText(/zzz/)).toBeInTheDocument();
  });

  it('survives a failing channel request', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    getChannels.mockRejectedValue(new Error('down'));
    render(
      <ScopeSelector scope={{ messages: { channels: [], contacts: [] } }} onChange={vi.fn()} />
    );
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.getByRole('heading', { name: 'Message scope' })).toBeInTheDocument();
    spy.mockRestore();
  });
});
