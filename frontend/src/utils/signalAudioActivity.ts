// Whether the live feed is playing its own per-packet sound right now, so the
// packet tick event sound can stay out of its way.

let active = 0;

/** Mark the feed sound as playing; returns the release. */
export function registerFeedAudio(): () => void {
  active += 1;
  return () => {
    active -= 1;
  };
}

export function isFeedAudioActive(): boolean {
  return active > 0;
}
