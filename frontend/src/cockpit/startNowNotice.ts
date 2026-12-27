import { toast } from '../components/ui/sonner';
import type { TFn } from '../i18n';
import { START_REFUSAL_KEYS, type StartResult } from './startNow';

/** Say why the screensaver did not start. A start that worked needs no words. */
export function tellStartRefusal(result: StartResult, t: TFn): StartResult {
  if (result !== 'started') toast.info(t(START_REFUSAL_KEYS[result]));
  return result;
}

/**
 * For a start button's `onKeyDown`: a key that repeats is still the press
 * that started the last run (Enter held, with a slow repeat or after the run
 * ended early), and a browser presses the button again for every repeat. Its
 * default is taken away, so one press starts one run.
 */
export function noStartOnKeyRepeat(event: { repeat: boolean; preventDefault: () => void }): void {
  if (event.repeat) event.preventDefault();
}
