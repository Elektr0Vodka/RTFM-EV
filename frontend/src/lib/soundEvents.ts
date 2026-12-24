// Which event sounds for a message, and with which sound. The switches live in
// app_settings.sound_events; see docs/features/event-sounds.md.
import type { Message, SoundEvents } from '../types';

/** The built-in packet tick: synthesised, not one of the sound files. */
export const TICK_CHOICE = 'tick';

export const DEFAULT_SOUND_EVENTS: SoundEvents = {
  dm: { enabled: false, choice: 'beep' },
  mention: { enabled: false, choice: 'beep', mode: 'on' },
  channel: { enabled: false, choice: 'beep' },
  room: { enabled: false, choice: 'beep' },
  battery: { enabled: false, choice: 'beep' },
  tick: { enabled: false, choice: TICK_CHOICE },
};

export interface MessageSoundContext {
  hasMention: boolean;
  isRoom: boolean;
  isMutedChannel: boolean;
}

/**
 * The sound choice for an incoming message, or null for silence. A message makes
 * at most one sound. A mention (on a channel or in a room) follows the mention
 * row, unless its mode is 'as_channel': then it counts as an ordinary message.
 */
export function messageSoundChoice(
  msg: Message,
  ctx: MessageSoundContext,
  events: SoundEvents
): string | null {
  const isMention = ctx.hasMention && (msg.type === 'CHAN' || ctx.isRoom);
  if (isMention && events.mention.mode !== 'as_channel') {
    const { enabled, choice, mode } = events.mention;
    if (!enabled || (ctx.isMutedChannel && mode !== 'always')) return null;
    return choice;
  }
  if (ctx.isMutedChannel) return null;
  const event = msg.type === 'CHAN' ? events.channel : ctx.isRoom ? events.room : events.dm;
  return event.enabled ? event.choice : null;
}

/**
 * The unread state keys of another radio that `events` asks a sound for: a
 * contact key is a direct message or a room post, a channel key a mention.
 * Same rule as `audible_keys` in app/gateway/unreads.py.
 */
export function audibleStateKeys(keys: string[], events: SoundEvents): string[] {
  const contacts = events.dm.enabled || events.room.enabled;
  return keys.filter((key) => (key.startsWith('contact-') ? contacts : events.mention.enabled));
}
