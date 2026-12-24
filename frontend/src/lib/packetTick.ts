// The built-in tick of the "packet tick" sound: the live feed's Geiger click,
// played by its own engine so the feed's sound settings are left alone.
import { createSignalAudioEngine, type SignalAudioEngine } from './signalAudioEngine';

let engine: SignalAudioEngine | null = null;

function get(): SignalAudioEngine {
  engine ??= createSignalAudioEngine();
  return engine;
}

/** Create and resume the audio context. Call from a user gesture. */
export function unlockPacketTick(): void {
  try {
    get().resume();
  } catch {
    /* no Web Audio here */
  }
}

/** Volume is 0..100 (settings units). Silent until unlocked. */
export function playPacketTick(volume0to100: number): void {
  const e = get();
  e.setVolume(volume0to100 / 100);
  e.onPacket({ snrDb: null, payloadType: '' });
}
