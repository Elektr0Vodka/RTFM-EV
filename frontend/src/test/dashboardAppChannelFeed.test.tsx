import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, DashboardCard, Message } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    getChannels: vi.fn(),
    getContacts: vi.fn(),
    getMessages: vi.fn(),
    getRadioConfig: vi.fn(),
  },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

import { exportCardConfig, getCardDefinition } from '../components/dashboards/cardRegistry';
import { parseChannelFeedConfig } from '../components/dashboards/cards/app/ChannelFeedCard';
import { resolveChannel } from '../components/dashboards/cards/app/channelRef';
import { emitLiveMessageEvent } from '../utils/messageEvents';

const HASH_KEY = 'AB'.repeat(16);
const PRIV_KEY = 'CD'.repeat(16);
const timeRange = { window: '1h', start: null, end: null };

function channel(key: string, name: string, is_hashtag: boolean): Channel {
  return {
    key,
    name,
    is_hashtag,
    on_radio: true,
    last_read_at: null,
    favorite: false,
    muted: false,
  };
}

const CHANNELS = [channel(HASH_KEY, '#dmc', true), channel(PRIV_KEY, 'Team', false)];

function msg(id: number, overrides: Partial<Message> = {}): Message {
  return {
    id,
    type: 'CHAN',
    conversation_key: HASH_KEY,
    text: `Bob: message ${id}`,
    sender_timestamp: 1700000000 + id,
    received_at: 1700000000 + id,
    paths: [],
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Bob',
    ...overrides,
  };
}

function card(config: Record<string, unknown>): DashboardCard {
  return { id: 'c1', type: 'app.channel_feed', x: 0, y: 0, w: 4, h: 8, config };
}

function renderCard(config: Record<string, unknown>) {
  const Render = getCardDefinition('app.channel_feed')!.Render;
  return render(<Render card={card(config)} timeRange={timeRange} editing={false} />);
}

beforeEach(() => {
  mocks.api.getChannels.mockReset().mockResolvedValue(CHANNELS);
  mocks.api.getContacts.mockReset().mockResolvedValue([]);
  mocks.api.getMessages.mockReset();
  mocks.api.getRadioConfig.mockReset().mockResolvedValue({ name: 'Me' });
});

describe('channel feed export', () => {
  it('drops the channel key and keeps the name', () => {
    const exported = exportCardConfig(
      card({ channel: { key: PRIV_KEY, name: 'Team', hashtag: false }, hide: [] })
    );
    expect(exported.channel).toEqual({ key: null, name: 'Team', hashtag: false });
    expect(JSON.stringify(exported)).not.toContain(PRIV_KEY);
  });
});

describe('resolveChannel', () => {
  it('finds a channel by key, case-insensitively', () => {
    const r = resolveChannel(
      { key: HASH_KEY.toLowerCase(), name: '#dmc', hashtag: true },
      CHANNELS
    );
    expect(r).toEqual({ status: 'ok', channel: CHANNELS[0] });
  });

  it('re-finds a hashtag channel by name, with or without the #', () => {
    expect(resolveChannel({ key: null, name: '#dmc', hashtag: true }, CHANNELS).status).toBe('ok');
    expect(resolveChannel({ key: null, name: 'dmc', hashtag: true }, CHANNELS).status).toBe('ok');
    const bare = [channel(HASH_KEY, 'dmc', true)];
    expect(resolveChannel({ key: null, name: '#dmc', hashtag: true }, bare).status).toBe('ok');
    expect(resolveChannel({ key: null, name: '#DMC', hashtag: true }, CHANNELS).status).toBe(
      'missing'
    );
  });

  it('asks to re-pick a private channel without a key', () => {
    expect(resolveChannel({ key: null, name: 'Team', hashtag: false }, CHANNELS).status).toBe(
      'repick'
    );
  });

  it('reports an unknown key as missing', () => {
    expect(
      resolveChannel({ key: 'EF'.repeat(16), name: 'X', hashtag: false }, CHANNELS).status
    ).toBe('missing');
  });
});

describe('app.channel_feed', () => {
  it('asks to re-pick an imported private channel and loads no messages', async () => {
    renderCard({ channel: { key: null, name: 'Team', hashtag: false } });
    expect(await screen.findByText(/pick it again/i)).toBeInTheDocument();
    expect(mocks.api.getMessages).not.toHaveBeenCalled();
  });

  it('shows the channel history read-only and hides spam', async () => {
    mocks.api.getMessages.mockResolvedValue([msg(2, { spam: true }), msg(1)]);
    renderCard({ channel: { key: null, name: '#dmc', hashtag: true } });
    await waitFor(() => expect(screen.getAllByTestId('meshdeck-card')).toHaveLength(1));
    expect(screen.getByText('message 1')).toBeInTheDocument();
    expect(screen.queryByText('message 2')).toBeNull();
    expect(screen.getByTestId('meshdeck-card')).not.toHaveAttribute('role');
    expect(mocks.api.getMessages).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'CHAN', conversation_key: HASH_KEY }),
      expect.anything()
    );
  });

  it('adds a live message for its channel and ignores other channels', async () => {
    mocks.api.getMessages.mockResolvedValue([msg(1)]);
    renderCard({ channel: { key: HASH_KEY, name: '#dmc', hashtag: true } });
    await screen.findByText('message 1');
    act(() => {
      emitLiveMessageEvent({ kind: 'message', message: msg(3) });
      emitLiveMessageEvent({
        kind: 'message',
        message: msg(4, { conversation_key: PRIV_KEY }),
      });
    });
    expect(await screen.findByText('message 3')).toBeInTheDocument();
    expect(screen.queryByText('message 4')).toBeNull();
  });

  it('fetches the history again after a reconnect, keeping what it showed', async () => {
    mocks.api.getMessages.mockResolvedValueOnce([msg(1)]);
    renderCard({ channel: { key: HASH_KEY, name: '#dmc', hashtag: true } });
    await screen.findByText('message 1');
    expect(mocks.api.getMessages).toHaveBeenCalledTimes(1);
    // Message 2 arrived while the socket was down.
    mocks.api.getMessages.mockResolvedValueOnce([msg(2), msg(1)]);
    act(() => {
      emitLiveMessageEvent({ kind: 'reconnected' });
    });
    expect(await screen.findByText('message 2')).toBeInTheDocument();
    expect(screen.getByText('message 1')).toBeInTheDocument();
    expect(mocks.api.getMessages).toHaveBeenCalledTimes(2);
  });

  it('says the channel is not on this install', async () => {
    renderCard({ channel: { key: null, name: '#elsewhere', hashtag: true } });
    expect(await screen.findByText(/not on this install/i)).toBeInTheDocument();
  });

  it('falls back to defaults for a bad config', () => {
    expect(parseChannelFeedConfig({ channel: 'x', hide: ['spam', 'nope'] })).toEqual({
      channel: null,
      hide: ['spam'],
    });
    expect(parseChannelFeedConfig({}).hide).toEqual([
      'spam',
      'duplicates',
      'malformed',
      'name_filtered',
      'bots',
    ]);
  });
});
