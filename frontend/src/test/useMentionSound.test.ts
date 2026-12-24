import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMentionSound } from '../hooks/useMentionSound';
import { DEFAULT_SOUND_EVENTS } from '../lib/soundEvents';
import { toggleConversationSoundMuted } from '../lib/mentionSoundMute';
import type { Message, SoundEvents } from '../types';

const chan = (over: Partial<Message> = {}): Message =>
  ({
    id: 1,
    type: 'CHAN',
    text: 'hi @[Me]',
    outgoing: false,
    conversation_key: 'chan1',
    sender_name: 'Bob',
    sender_key: 'bob',
    ...over,
  }) as Message;

const dm = (over: Partial<Message> = {}): Message =>
  ({
    id: 2,
    type: 'PRIV',
    text: 'yo',
    outgoing: false,
    conversation_key: 'k1',
    sender_name: 'Bob',
    ...over,
  }) as Message;

/** The switches an install that had the single sound on gets after the upgrade. */
function upgraded(over: Partial<SoundEvents> = {}): SoundEvents {
  const on = { enabled: true, choice: 'tuduludu' };
  return {
    ...DEFAULT_SOUND_EVENTS,
    dm: on,
    room: { ...on, choice: 'bong' },
    mention: { ...on, choice: 'uh-oh', mode: 'on' },
    ...over,
  };
}

function setup(
  events: SoundEvents = upgraded(),
  extra?: { focused?: boolean; ownSwitches?: boolean }
) {
  const play = vi.fn();
  let source = '';
  const player = {
    setSource: vi.fn((url: string) => {
      source = url;
    }),
    setVolume: vi.fn(),
    play: () => play(source),
    unlock: vi.fn(),
    dispose: vi.fn(),
  };
  const { result } = renderHook(() =>
    useMentionSound({
      events,
      volume: 80,
      customVersion: null,
      ownSwitches: extra?.ownSwitches,
      isRoomContact: (key) => key === 'room1',
      makePlayer: () => player,
      isDocumentFocused: () => extra?.focused ?? false,
    })
  );
  const notify = (msg: Message, ctx: { hasMention?: boolean; isMutedChannel?: boolean } = {}) =>
    result.current.notifyMentionSound(msg, {
      isForActiveConversation: extra?.focused ?? false,
      hasMention: false,
      ...ctx,
    });
  return { result, play, notify };
}

const plays = (id: string) => [[`./sounds/${id}.mp3`]];

describe('useMentionSound', () => {
  beforeEach(() => localStorage.clear());

  it('plays the direct message sound for a DM', () => {
    const { notify, play } = setup();
    notify(dm());
    expect(play.mock.calls).toEqual(plays('tuduludu'));
  });

  it('plays the room post sound for a room post', () => {
    const { notify, play } = setup();
    notify(dm({ conversation_key: 'room1' }));
    expect(play.mock.calls).toEqual(plays('bong'));
  });

  it('plays the mention sound for a mention on a channel and in a room', () => {
    const { notify, play } = setup();
    notify(chan(), { hasMention: true });
    notify(dm({ conversation_key: 'room1' }), { hasMention: true });
    expect(play.mock.calls).toEqual([...plays('uh-oh'), ...plays('uh-oh')]);
  });

  it('keeps the DM sound for a DM that names you', () => {
    const { notify, play } = setup();
    notify(dm(), { hasMention: true });
    expect(play.mock.calls).toEqual(plays('tuduludu'));
  });

  it('stays silent for other channel messages by default', () => {
    const { notify, play } = setup();
    notify(chan());
    expect(play).not.toHaveBeenCalled();
  });

  it('plays the channel sound when that switch is on', () => {
    const { notify, play } = setup(upgraded({ channel: { enabled: true, choice: 'bingbong' } }));
    notify(chan());
    expect(play.mock.calls).toEqual(plays('bingbong'));
    play.mockClear();
    notify(chan(), { isMutedChannel: true });
    expect(play).not.toHaveBeenCalled();
  });

  it.each([
    ['always', false, 'uh-oh'],
    ['always', true, 'uh-oh'],
    ['on', false, 'uh-oh'],
    ['on', true, null],
    ['as_channel', false, 'bingbong'],
    ['as_channel', true, null],
  ] as const)('mention mode %s, muted channel %s', (mode, muted, expected) => {
    const { notify, play } = setup(
      upgraded({
        mention: { enabled: true, choice: 'uh-oh', mode },
        channel: { enabled: true, choice: 'bingbong' },
      })
    );
    notify(chan(), { hasMention: true, isMutedChannel: muted });
    expect(play.mock.calls).toEqual(expected ? plays(expected) : []);
  });

  it('is silent for a mention when the mention switch is off', () => {
    const { notify, play } = setup(
      upgraded({
        mention: { enabled: false, choice: 'uh-oh', mode: 'always' },
        channel: { enabled: true, choice: 'bingbong' },
      })
    );
    notify(chan(), { hasMention: true });
    expect(play).not.toHaveBeenCalled();
  });

  it('keeps a conversation with its sound muted silent, also in the always mode', () => {
    toggleConversationSoundMuted('channel', 'chan1');
    const { notify, play } = setup(
      upgraded({ mention: { enabled: true, choice: 'uh-oh', mode: 'always' } })
    );
    notify(chan(), { hasMention: true, isMutedChannel: true });
    expect(play).not.toHaveBeenCalled();
  });

  it('is silent with every switch off', () => {
    const { notify, play } = setup(DEFAULT_SOUND_EVENTS);
    notify(dm());
    notify(chan(), { hasMention: true });
    expect(play).not.toHaveBeenCalled();
  });

  it('is silent for the user own outgoing message', () => {
    const { notify, play } = setup();
    notify(dm({ outgoing: true }));
    expect(play).not.toHaveBeenCalled();
  });

  it('suppresses when focused AND viewing that conversation', () => {
    const { notify, play } = setup(upgraded(), { focused: true });
    notify(dm());
    expect(play).not.toHaveBeenCalled();
  });

  it('plays the DM or mention sound for alerts of another radio', () => {
    const { result, play } = setup();
    result.current.playAlertSound(['channel-x', 'contact-y']);
    result.current.playAlertSound(['channel-x']);
    expect(play.mock.calls).toEqual([...plays('tuduludu'), ...plays('uh-oh')]);
  });

  it('keeps a device with its own silent switches silent for other radios too', () => {
    const silent = upgraded({ mention: { enabled: false, choice: 'uh-oh', mode: 'on' } });
    const { result, play } = setup(silent, { ownSwitches: true });
    result.current.playAlertSound(['channel-x']);
    expect(play).not.toHaveBeenCalled();
    result.current.playAlertSound(['channel-x', 'contact-y']);
    expect(play.mock.calls).toEqual(plays('tuduludu'));
  });
});
