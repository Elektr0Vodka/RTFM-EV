/** One observer in the list: its state, a day of what it heard, and the way to its page. */
import { ChevronRight, Lightbulb } from 'lucide-react';

import { useT } from '../../i18n';
import type { LanObserver } from '../../types';
import { LanHourBars } from './LanHourBars';
import { LanObserverSwitch, LanObserverTitle, ago } from './LanObserverTitle';
import { observerState, setupHints } from './lanObserverShared';

export function LanObserverRow({
  observer,
  nowSec,
  counted,
  onOpen,
  onChanged,
}: {
  observer: LanObserver;
  nowSec: number;
  /** Packets per hour are being counted. */
  counted: boolean;
  onOpen: () => void;
  onChanged: (observer: LanObserver) => void;
}) {
  const t = useT();
  const status = observer.status?.data;
  const hints = setupHints(observer).length;
  const read = observer.enabled && !observer.own_radio;
  const facts = [
    observer.last_seen === null
      ? t('lan_obs_never_seen')
      : t('lan_obs_last_message', { ago: ago(t, observer.last_seen, nowSec) }),
    status?.battery_mv ? `${(status.battery_mv / 1000).toFixed(2)} V` : null,
    status?.noise_floor != null ? `${t('lan_obs_noise_floor')} ${status.noise_floor} dBm` : null,
  ].filter(Boolean);

  return (
    <li
      className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 transition-colors hover:bg-accent/40"
      data-testid={`lan-obs-${observer.public_key}`}
    >
      <div className="min-w-0 flex-1 basis-56">
        <LanObserverTitle
          observer={observer}
          state={observerState(observer, nowSec)}
          onOpen={onOpen}
        />
        <p className="break-words text-xs text-muted-foreground">{facts.join(' · ')}</p>
        {hints > 0 && (
          <p className="flex items-center gap-1 text-xs text-warning-text">
            <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('lan_obs_to_check', { count: hints })}
          </p>
        )}
      </div>
      {counted && read && (
        <div className="order-last w-full sm:order-none sm:w-56">
          <LanHourBars publicKey={observer.public_key} />
        </div>
      )}
      <div className="flex shrink-0 items-center gap-2">
        <LanObserverSwitch observer={observer} onChanged={onChanged} />
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </div>
    </li>
  );
}
