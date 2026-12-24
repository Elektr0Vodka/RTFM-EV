import type { TFn } from '../i18n';
import { formatDuration } from '../components/repeater/repeaterPaneShared';

export type ClockState = 'in_sync' | 'ahead' | 'behind';

/** The server's "in sync" margin (`IN_SYNC_SECONDS` in `clock_drift.py`). */
export const IN_SYNC_SECONDS = 120;
/** Within this the middle histogram bar counts; the rest of "in sync" sits beside it. */
const DEAD_ON_SECONDS = 30;
/** Histogram bar bounds away from zero, on both sides. */
const BOUNDS = [IN_SYNC_SECONDS, 300, 900, 3600, 6 * 3600, 86400];
const BOUND_LABELS = ['2m', '5m', '15m', '1h', '6h', '1d'];

export interface ClockBin {
  state: ClockState;
  /** The bound nearest zero, signed; null for the middle bar. */
  label: string | null;
  count: number;
}

/** Offsets (seconds, positive = ahead) counted into bars from far behind to far ahead. */
export function clockBins(offsets: number[]): ClockBin[] {
  const bin = (state: ClockState, label: string | null): ClockBin => ({ state, label, count: 0 });
  const behind = BOUND_LABELS.map((l) => bin('behind', `-${l}`)).reverse();
  const inSync = [bin('in_sync', null), bin('in_sync', null), bin('in_sync', null)];
  const ahead = BOUND_LABELS.map((l) => bin('ahead', `+${l}`));

  for (const offset of offsets) {
    const size = Math.abs(offset);
    if (size <= IN_SYNC_SECONDS) {
      const slot = size <= DEAD_ON_SECONDS ? 1 : offset < 0 ? 0 : 2;
      inSync[slot].count += 1;
      continue;
    }
    // Index of the furthest bound the offset is beyond.
    const beyond = BOUNDS.filter((bound) => size > bound).length - 1;
    if (offset > 0) ahead[beyond].count += 1;
    else behind[BOUNDS.length - 1 - beyond].count += 1;
  }
  return [...behind, ...inSync, ...ahead];
}

/** The same wording as the Clock row on a contact page. */
export function clockOffsetText(offsetSeconds: number, state: ClockState, t: TFn): string {
  if (state === 'in_sync') return t('contact_clock_in_sync');
  return t(state === 'ahead' ? 'contact_clock_ahead' : 'contact_clock_behind', {
    duration: formatDuration(Math.abs(offsetSeconds)),
  });
}
