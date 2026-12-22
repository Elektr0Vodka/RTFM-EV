/**
 * Sending SMAZ-compressed: the encoder and rules against the vectors the server
 * uses too, the per-chat preference, the composer's byte counter and the header
 * button.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatHeader } from '../components/ChatHeader';
import { MessageInput } from '../components/MessageInput';
import type { Contact, Conversation } from '../types';
import { canSendSmaz, SMAZ_CODEBOOK, smazEncodeIfSmaller, smazOutgoing } from '../utils/smaz';
import { getSavedSmazSend, setSavedSmazSend, SMAZ_SEND_KEY } from '../utils/smazSendPreference';

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('../components/ui/sonner', () => ({ toast: mocks.toast }));

const vectors: {
  codebook: string[];
  encode: { text: string; wire: string }[];
  never_compressed: string[];
  channel_names: { ok: string[]; plain: string[] };
} = JSON.parse(
  readFileSync(resolve(__dirname, '../../../tests/fixtures/smaz_send_vectors.json'), 'utf-8')
);

const PLAIN = '@[TestUser] meet at the station with the others at the hill'; // 59 bytes
const WIRE = 's:/wJAW1Q2A/5VXwz+XXvrI4cBPsiNKVYNogHdGa8TZpg='; // 46 bytes
const LONG = vectors.encode[14].text; // 175 bytes, 114 compressed
const CHANNEL: Conversation = { type: 'channel', id: 'AB'.repeat(16), name: '#general' };
const CONTACT: Conversation = { type: 'contact', id: 'c1'.repeat(32), name: 'Alice' };

const contact = (type: number, public_key = CONTACT.id) => ({ public_key, type }) as Contact;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('smaz encoder', () => {
  it('has the codebook of the server', () => {
    expect(SMAZ_CODEBOOK).toEqual(vectors.codebook);
  });

  it.each(vectors.encode)('encodes like the server: $text', ({ text, wire }) => {
    expect(smazEncodeIfSmaller(text)).toBe(wire);
  });

  it.each(vectors.never_compressed)('leaves a body with its own format alone: %s', (body) => {
    expect(smazOutgoing(body)).toEqual({ wire: body, plainReason: 'own_format' });
  });

  it('needs a radio name that receivers can split off, on a channel', () => {
    for (const name of vectors.channel_names.ok) {
      expect(smazOutgoing(PLAIN, name)).toEqual({ wire: WIRE, plainReason: null });
    }
    for (const name of vectors.channel_names.plain) {
      expect(smazOutgoing(PLAIN, name)).toEqual({ wire: PLAIN, plainReason: 'radio_name' });
    }
  });

  it('is offered for channels, chat contacts and rooms only', () => {
    expect(canSendSmaz(CHANNEL, null)).toBe(true);
    expect([0, 1, 2, 3, 4].map((type) => canSendSmaz(CONTACT, contact(type)))).toEqual([
      true,
      true,
      false,
      true,
      false,
    ]);
    expect(canSendSmaz(CONTACT, contact(1, '4d455348434d' + '0'.repeat(52)))).toBe(false);
    expect(canSendSmaz(CONTACT, null)).toBe(false);
  });
});

describe('smaz send preference', () => {
  it('is off by default and kept per chat', () => {
    expect(getSavedSmazSend('channel-A')).toBe(false);
    setSavedSmazSend('channel-A', true);
    expect(getSavedSmazSend('channel-A')).toBe(true);
    expect(getSavedSmazSend('channel-B')).toBe(false);
    setSavedSmazSend('channel-A', false);
    expect(localStorage.getItem(SMAZ_SEND_KEY)).toBeNull();
  });

  it('survives a damaged stored value', () => {
    localStorage.setItem(SMAZ_SEND_KEY, '{oops');
    expect(getSavedSmazSend('channel-A')).toBe(false);
  });
});

describe('composer with smaz on', () => {
  const onSend = vi.fn().mockResolvedValue(undefined);

  function setup(smaz: boolean, text: string) {
    render(
      <MessageInput
        onSend={onSend}
        disabled={false}
        conversationType="channel"
        senderName="MyNode"
        smaz={smaz}
      />
    );
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  }

  it('counts the bytes on air and names the plain size', () => {
    setup(true, PLAIN);
    // One line for wide screens, one for phones.
    expect(screen.getAllByText('46/148')).toHaveLength(2);
    expect(screen.getAllByText('SMAZ, 59 bytes without')).toHaveLength(2);
  });

  it('sends a text that only fits compressed', async () => {
    setup(true, LONG);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith(LONG, true));
  });

  it('blocks that same text when off', () => {
    setup(false, LONG);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.queryByText(/SMAZ/)).toBeNull();
  });

  it('says when a message goes out plain', () => {
    setup(true, 'Hello world!');
    expect(screen.getAllByText('Goes out without SMAZ: it would not be smaller')).toHaveLength(2);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'g:abcDEF123' } });
    expect(screen.getAllByText('Goes out without SMAZ: this has its own format')).toHaveLength(2);
  });
});

describe('chat header button', () => {
  function setup(conversation: Conversation, contacts: Contact[] = []) {
    render(
      <ChatHeader
        conversation={conversation}
        contacts={contacts}
        channels={[]}
        config={null}
        notificationsSupported={false}
        notificationsEnabled={false}
        notificationsPermission="unsupported"
        onTrace={vi.fn()}
        onPathDiscovery={vi.fn()}
        onToggleNotifications={vi.fn()}
        onToggleFavorite={vi.fn()}
        onDeleteChannel={vi.fn()}
        onDeleteContact={vi.fn()}
      />
    );
  }

  it('switches the chat and warns about apps without SMAZ', () => {
    setup(CHANNEL);
    const button = screen.getByRole('button', { name: 'Send compressed (SMAZ)' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button.title).toContain('unreadable text');
    act(() => button.click());
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(getSavedSmazSend(`channel-${CHANNEL.id}`)).toBe(true);
    expect(mocks.toast.info).toHaveBeenCalledWith(
      'SMAZ compression on for this chat',
      expect.objectContaining({ description: expect.stringContaining('unreadable text') })
    );
    act(() => button.click());
    expect(getSavedSmazSend(`channel-${CHANNEL.id}`)).toBe(false);
  });

  it('is not there for a repeater', () => {
    setup(CONTACT, [
      {
        public_key: CONTACT.id,
        type: 2,
        name: 'Alice',
        last_advert: null,
        lat: null,
        lon: null,
      } as Contact,
    ]);
    expect(screen.queryByRole('button', { name: 'Send compressed (SMAZ)' })).toBeNull();
  });
});
