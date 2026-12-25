/** Name, state and on/off switch of an observer, for the list and for its page. */
import { useState } from 'react';

import { api } from '../../api';
import { useT, type TFn } from '../../i18n';
import type { LanObserver } from '../../types';
import { formatDuration } from '../repeater/repeaterPaneShared';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { lanObserverErrorText, type ObserverState } from './lanObserverShared';

const STATE_TONE: Record<ObserverState, string> = {
  ok: 'bg-success/15 text-success-text',
  waiting: 'bg-muted text-muted-foreground',
  off: 'bg-muted text-muted-foreground',
  silent: 'bg-warning/15 text-warning-text',
  offline: 'bg-destructive/15 text-destructive',
  own: 'bg-destructive/15 text-destructive',
};

export function ago(t: TFn, seenSec: number, nowSec: number): string {
  return t('repeater_time_ago', { duration: formatDuration(Math.max(0, nowSec - seenSec)) });
}

export function LanStateBadge({ state }: { state: ObserverState }) {
  const t = useT();
  return <Badge className={STATE_TONE[state]}>{t(`lan_obs_state_${state}`)}</Badge>;
}

export function LanColorDot({ color }: { color: string | null }) {
  if (!color) return null;
  return (
    <span
      aria-hidden="true"
      className="h-3 w-3 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
    />
  );
}

export function LanObserverTitle({
  observer,
  state,
  onOpen,
}: {
  observer: LanObserver;
  state: ObserverState;
  onOpen: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <LanColorDot color={observer.color} />
      <h3 className="min-w-0 text-sm font-semibold text-foreground">
        <Button
          type="button"
          variant="link"
          size="inline"
          className="max-w-full whitespace-normal break-words text-left font-semibold text-foreground"
          onClick={onOpen}
        >
          {observer.name}
        </Button>
      </h3>
      <LanStateBadge state={state} />
    </div>
  );
}

/** Whether RTFM-EV reads this observer. */
export function LanObserverSwitch({
  observer,
  onChanged,
}: {
  observer: LanObserver;
  onChanged: (observer: LanObserver) => void;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const toggle = async (enabled: boolean) => {
    setError(null);
    try {
      onChanged(await api.updateLanObserver(observer.public_key, { enabled }));
    } catch (err) {
      setError(lanObserverErrorText(err, t));
    }
  };
  return (
    <>
      {error && (
        <span className="text-xs text-destructive" role="alert">
          {t('lan_obs_save_failed', { error })}
        </span>
      )}
      <Switch
        checked={observer.enabled}
        onCheckedChange={(value) => void toggle(value)}
        aria-label={t('lan_obs_read_this', { name: observer.name })}
      />
    </>
  );
}
