import { useRef } from 'react';
import { useT } from '../../i18n';
import { createMentionSoundPlayer } from '../../lib/mentionSound';
import { MENTION_SOUND_PRESET_IDS, mentionSoundUrl } from '../../lib/mentionSoundPresets';
import { playPacketTick, unlockPacketTick } from '../../lib/packetTick';
import { TICK_CHOICE } from '../../lib/soundEvents';
import type { MentionSoundMeta, SoundEvents } from '../../types';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { Select } from '../ui/select';

const ROWS: { id: keyof SoundEvents; label: string; desc: string }[] = [
  { id: 'dm', label: 'event_sound_dm_label', desc: 'event_sound_dm_desc' },
  { id: 'mention', label: 'event_sound_mention_label', desc: 'event_sound_mention_desc' },
  { id: 'channel', label: 'event_sound_channel_label', desc: 'event_sound_channel_desc' },
  { id: 'room', label: 'event_sound_room_label', desc: 'event_sound_room_desc' },
  { id: 'battery', label: 'event_sound_battery_label', desc: 'event_sound_battery_desc' },
  { id: 'tick', label: 'event_sound_tick_label', desc: 'event_sound_tick_desc' },
];

interface Props {
  events: SoundEvents;
  volume: number;
  custom: MentionSoundMeta | null;
  onChange: (events: SoundEvents) => void;
}

/** One row per event: its switch, its sound and a Test button. */
export function EventSoundSettings({ events, volume, custom, onChange }: Props) {
  const t = useT();
  const testPlayerRef = useRef<ReturnType<typeof createMentionSoundPlayer> | null>(null);

  const set = (id: keyof SoundEvents, patch: Partial<SoundEvents['mention']>) =>
    onChange({ ...events, [id]: { ...events[id], ...patch } });

  const test = (choice: string) => {
    if (choice === TICK_CHOICE) {
      unlockPacketTick();
      // The audio context needs a moment to start on the first click.
      window.setTimeout(() => playPacketTick(volume), 100);
      return;
    }
    testPlayerRef.current ??= createMentionSoundPlayer();
    const player = testPlayerRef.current;
    player.setVolume(volume);
    player.setSource(mentionSoundUrl(choice, custom?.updated_at ?? null));
    player.unlock();
    player.play();
  };

  return (
    <div className="space-y-2">
      {ROWS.map((row) => {
        const event = events[row.id];
        const name = t(row.label);
        const inputId = `event-sound-${row.id}`;
        return (
          <div
            key={row.id}
            className="flex flex-wrap items-center gap-3 rounded-md border border-border/60 p-3"
          >
            <Checkbox
              id={inputId}
              checked={event.enabled}
              onCheckedChange={(checked) => set(row.id, { enabled: checked === true })}
            />
            <div className="min-w-48 flex-1 space-y-1">
              <Label htmlFor={inputId}>{name}</Label>
              <p className="text-compact text-muted-foreground">{t(row.desc)}</p>
            </div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {row.id === 'mention' && (
                <Select
                  fieldSize="xs"
                  className="w-auto"
                  aria-label={t('event_sound_mention_mode_label')}
                  value={events.mention.mode}
                  onChange={(e) =>
                    set('mention', { mode: e.target.value as SoundEvents['mention']['mode'] })
                  }
                >
                  <option value="always">{t('event_sound_mention_mode_always')}</option>
                  <option value="on">{t('event_sound_mention_mode_on')}</option>
                  <option value="as_channel">{t('event_sound_mention_mode_as_channel')}</option>
                </Select>
              )}
              {/* In the "same as a channel message" mode the channel row's sound plays. */}
              {!(row.id === 'mention' && events.mention.mode === 'as_channel') && (
                <>
                  <Select
                    fieldSize="xs"
                    className="w-auto"
                    aria-label={t('event_sound_choice_label', { event: name })}
                    value={event.choice}
                    onChange={(e) => set(row.id, { choice: e.target.value })}
                  >
                    {row.id === 'tick' && (
                      <option value={TICK_CHOICE}>{t('event_sound_tick_choice')}</option>
                    )}
                    {MENTION_SOUND_PRESET_IDS.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                    {custom ? <option value="custom">{custom.filename}</option> : null}
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={t('event_sound_test_label', { event: name })}
                    onClick={() => test(event.choice)}
                  >
                    {t('settings_mention_sound_test')}
                  </Button>
                </>
              )}
            </div>
          </div>
        );
      })}
      <p className="text-compact text-muted-foreground">{t('event_sound_note')}</p>
    </div>
  );
}
