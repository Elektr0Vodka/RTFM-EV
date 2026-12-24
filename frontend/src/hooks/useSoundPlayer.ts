import { useCallback, useEffect, useMemo, useRef } from 'react';
import { createMentionSoundPlayer, type MentionSoundPlayer } from '../lib/mentionSound';
import { mentionSoundUrl } from '../lib/mentionSoundPresets';

interface UseSoundPlayerArgs {
  volume: number;
  customVersion: number | null;
  /** The sound loaded ahead of the first play, so the unlock has something to play. */
  initialChoice: string;
  makePlayer?: () => MentionSoundPlayer;
}

/** One audio element for event sounds; returns play(choice). */
export function useSoundPlayer({
  volume,
  customVersion,
  initialChoice,
  makePlayer,
}: UseSoundPlayerArgs): (choice: string) => void {
  const player = useMemo(
    () => (makePlayer ? makePlayer() : createMentionSoundPlayer()),
    [makePlayer]
  );
  const version = useRef(customVersion);
  version.current = customVersion;

  useEffect(() => {
    player.setSource(mentionSoundUrl(initialChoice, customVersion));
  }, [player, initialChoice, customVersion]);

  useEffect(() => {
    player.setVolume(volume);
  }, [player, volume]);

  // Unlock on the first user gesture so later programmatic plays are allowed.
  useEffect(() => {
    const unlock = () => player.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [player]);

  useEffect(() => () => player.dispose(), [player]);

  return useCallback(
    (choice: string) => {
      player.setSource(mentionSoundUrl(choice, version.current));
      player.play();
    },
    [player]
  );
}
