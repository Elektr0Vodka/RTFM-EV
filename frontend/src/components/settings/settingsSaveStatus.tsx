import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';

export type SettingsSaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** How long "Saved" stays up after the last save finished. */
export const SAVED_VISIBLE_MS = 2500;

/**
 * Follows every save that goes through the settings page. `track` passes the
 * promise through unchanged (callers still see the result or the rejection),
 * so it changes the feedback only, never what is saved or when.
 */
export function useSettingsSaveTracker(): {
  state: SettingsSaveState;
  track: <T>(promise: Promise<T>) => Promise<T>;
} {
  const [state, setState] = useState<SettingsSaveState>('idle');
  const pendingRef = useRef(0);
  const failedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const track = useCallback(<T,>(promise: Promise<T>): Promise<T> => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (pendingRef.current === 0) failedRef.current = false;
    pendingRef.current += 1;
    setState('saving');
    const settle = (ok: boolean) => {
      pendingRef.current -= 1;
      if (!ok) failedRef.current = true;
      if (!mountedRef.current || pendingRef.current > 0) return;
      if (failedRef.current) {
        setState('failed');
        return;
      }
      setState('saved');
      timerRef.current = setTimeout(() => {
        if (mountedRef.current) setState('idle');
      }, SAVED_VISIBLE_MS);
    };
    promise.then(
      () => settle(true),
      () => settle(false)
    );
    return promise;
  }, []);

  return { state, track };
}

/** The one place the settings page says saving / saved / save failed. */
export function SettingsSaveIndicator({
  state,
  className,
}: {
  state: SettingsSaveState;
  className?: string;
}) {
  const t = useT();
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn('inline-flex min-h-6 items-center gap-1 text-xs', className)}
      data-save-state={state}
    >
      {state === 'saving' && (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">{t('settings_save_state_saving')}</span>
        </>
      )}
      {state === 'saved' && (
        <>
          <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
          <span className="text-success">{t('settings_save_state_saved')}</span>
        </>
      )}
      {state === 'failed' && (
        <>
          <AlertCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
          <span className="text-destructive">{t('settings_save_state_failed')}</span>
        </>
      )}
    </span>
  );
}
