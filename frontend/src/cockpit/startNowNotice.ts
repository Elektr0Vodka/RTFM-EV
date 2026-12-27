import { toast } from '../components/ui/sonner';
import type { TFn } from '../i18n';
import { START_REFUSAL_KEYS, type StartResult } from './startNow';

/** Say why the screensaver did not start. A start that worked needs no words. */
export function tellStartRefusal(result: StartResult, t: TFn): StartResult {
  if (result !== 'started') toast.info(t(START_REFUSAL_KEYS[result]));
  return result;
}
