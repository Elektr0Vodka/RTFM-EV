import { useState } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { formatDuration, hasNoEnd } from './spamGuardText';
import { Select } from '../ui/select';

const LOCKDOWN_MINUTES = [30, 60, 120];
/** The choice for a lockdown that stays until it is ended. */
const NO_END = 0;

/** Lockdown: only known people get through for a while. On the Overview tab. */
export function SpamLockdownSection({
  state,
  guard,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const [minutes, setMinutes] = useState(60);
  const lockdown = state.block_list.find((b) => b.kind === 'lockdown');
  const now = Date.now() / 1000;
  const disabled = guard.busy || !state.enabled;

  return (
    <section className="space-y-2 rounded-md border border-border/60 p-3">
      <h3 className="text-sm font-semibold text-foreground">{t('spam_lockdown_title')}</h3>
      <p className="text-compact text-muted-foreground">{t('spam_lockdown_desc')}</p>
      {lockdown ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-warning">
            {hasNoEnd(lockdown, now)
              ? t('spam_lockdown_active_no_end')
              : t('spam_lockdown_active', { time: formatDuration(lockdown.expires - now, t) })}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => void guard.action('lockdown', { minutes: 0 })}
          >
            {t('spam_lockdown_end')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="spam-lockdown-minutes" className="text-sm text-foreground">
            {t('spam_lockdown_duration')}
          </label>
          <Select
            fieldSize="sm"
            id="spam-lockdown-minutes"
            className="w-auto"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          >
            {LOCKDOWN_MINUTES.map((value) => (
              <option key={value} value={value}>
                {formatDuration(value * 60, t)}
              </option>
            ))}
            <option value={NO_END}>{t('spam_lockdown_no_end')}</option>
          </Select>
          <Button
            size="sm"
            variant="destructive"
            disabled={disabled}
            onClick={() =>
              void guard.action('lockdown', minutes === NO_END ? { keep: true } : { minutes })
            }
          >
            {t('spam_lockdown_start')}
          </Button>
          <span className="text-compact text-muted-foreground">
            {t('spam_lockdown_known', { count: state.known_names.length })}
          </span>
          {minutes === NO_END && (
            <p className="basis-full text-compact text-warning">{t('spam_lockdown_no_end_note')}</p>
          )}
        </div>
      )}
      {state.mode !== 'protect' && (
        <p className="text-compact text-warning">{t('spam_monitor_no_effect')}</p>
      )}
    </section>
  );
}
