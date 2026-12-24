import { useCallback } from 'react';
import type { Message, SoundEvents } from '../types';
import type { MentionSoundPlayer } from '../lib/mentionSound';
import { isConversationSoundMuted } from '../lib/mentionSoundMute';
import { audibleStateKeys, messageSoundChoice } from '../lib/soundEvents';
import { useSoundPlayer } from './useSoundPlayer';

interface UseMentionSoundArgs {
  events: SoundEvents;
  volume: number;
  customVersion: number | null;
  /** The switches are this browser's own ("This device only"), so they also silence other radios. */
  ownSwitches?: boolean;
  /** Whether a contact key belongs to a room server: its posts arrive as DMs. */
  isRoomContact: (publicKey: string) => boolean;
  /** Test seams. */
  makePlayer?: () => MentionSoundPlayer;
  isDocumentFocused?: () => boolean;
}

interface MentionSoundContext {
  isForActiveConversation: boolean;
  hasMention: boolean;
  isMutedChannel?: boolean;
}

function defaultFocused(): boolean {
  if (typeof document === 'undefined') return false;
  return document.visibilityState === 'visible' && document.hasFocus();
}

/** The sounds for incoming messages: direct message, mention, channel message, room post. */
export function useMentionSound({
  events,
  volume,
  customVersion,
  ownSwitches = false,
  isRoomContact,
  makePlayer,
  isDocumentFocused = defaultFocused,
}: UseMentionSoundArgs) {
  const play = useSoundPlayer({
    volume,
    customVersion,
    initialChoice: events.dm.choice,
    makePlayer,
  });

  const notifyMentionSound = useCallback(
    (msg: Message, ctx: MentionSoundContext) => {
      if (msg.outgoing) return;

      const choice = messageSoundChoice(
        msg,
        {
          hasMention: ctx.hasMention,
          isRoom: msg.type === 'PRIV' && isRoomContact(msg.conversation_key),
          isMutedChannel: ctx.isMutedChannel ?? false,
        },
        events
      );
      if (choice === null) return;

      // Focus rule: suppress only when both focused AND already viewing it.
      if (ctx.isForActiveConversation && isDocumentFocused()) return;

      // Per-conversation sound mute.
      const convType = msg.type === 'PRIV' ? 'contact' : 'channel';
      if (isConversationSoundMuted(convType, msg.conversation_key)) return;

      play(choice);
    },
    [events, play, isRoomContact, isDocumentFocused]
  );

  // Multi-radio mode: a new DM or mention on another radio. Whether it may
  // sound is that radio's decision (see gateway/useOtherRadioAlerts), so this
  // workspace's switches do not apply, only its choice of sound. Switches of
  // this browser alone do: a device set to silence stays silent.
  const dmChoice = events.dm.choice;
  const mentionChoice = events.mention.choice;
  const playAlertSound = useCallback(
    (keys: string[]) => {
      const audible = ownSwitches ? audibleStateKeys(keys, events) : keys;
      if (audible.length === 0) return;
      play(audible.some((key) => key.startsWith('contact-')) ? dmChoice : mentionChoice);
    },
    [play, dmChoice, mentionChoice, ownSwitches, events]
  );

  return { notifyMentionSound, playAlertSound };
}
