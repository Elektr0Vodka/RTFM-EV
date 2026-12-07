/**
 * Settings > Local > Node watch: the push switch, the watched nodes with their
 * state, and recent alerts. Nodes are watched from their contact page.
 * Passive: watching and checking never transmit.
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from '../ui/sonner';
import { api } from '../../api';
import { useT } from '../../i18n';
import type { NodeWatch, NodeWatchEvent, NodeWatchSettings as Settings } from '../../types';
import { formatTime } from '../../utils/messageParser';
import { subscribeNodeWatchEvents } from '../../utils/nodeWatchEvents';
import { getContactDisplayName } from '../../utils/pubkey';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { OpenEventBadges, openEventLabel, statusLines } from './nodeWatchShared';

const HISTORY_LIMIT = 10;

export function NodeWatchSettings({
  onOpenContactInfo,
}: {
  /** Opens a node's contact page; absent where that page cannot be reached. */
  onOpenContactInfo?: (publicKey: string, name: string) => void;
}) {
  const t = useT();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [watches, setWatches] = useState<NodeWatch[] | null>(null);
  const [history, setHistory] = useState<NodeWatchEvent[]>([]);

  const reload = useCallback(() => {
    api
      .getNodeWatches()
      .then(setWatches)
      .catch((err) => console.error('node watch: failed to load watches', err));
    api
      .getNodeWatchEvents(undefined, HISTORY_LIMIT)
      .then(setHistory)
      .catch((err) => console.error('node watch: failed to load events', err));
  }, []);

  useEffect(() => {
    api
      .getNodeWatchSettings()
      .then(setSettings)
      .catch((err) => console.error('node watch: failed to load settings', err));
    reload();
    return subscribeNodeWatchEvents(() => reload());
  }, [reload]);

  const togglePush = async (push: boolean) => {
    const previous = settings;
    setSettings({ push });
    try {
      setSettings(await api.updateNodeWatchSettings({ push }));
    } catch (err) {
      setSettings(previous);
      toast.error(err instanceof Error ? err.message : t('node_watch_settings_save_failed'));
    }
  };

  const nameOf = (key: string, name: string | null) => getContactDisplayName(name, key, null);

  return (
    <div className="space-y-2" data-testid="node-watch-settings">
      <div className="pt-1 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground">
        {t('settings_node_watch_group_title')}
      </div>
      <p className="text-[0.8125rem] text-muted-foreground">{t('settings_node_watch_intro')}</p>

      <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
        <Checkbox
          id="node-watch-push"
          checked={settings?.push ?? false}
          disabled={!settings}
          onCheckedChange={(checked) => void togglePush(checked === true)}
          className="mt-0.5"
        />
        <div className="flex-1 space-y-1">
          <Label htmlFor="node-watch-push">{t('settings_node_watch_push_label')}</Label>
          <p className="text-[0.8125rem] text-muted-foreground">
            {t('settings_node_watch_push_desc')}
          </p>
        </div>
      </div>

      <div className="rounded-md border border-border/60 p-3 space-y-2">
        <p className="text-sm font-medium">{t('settings_node_watch_list_title')}</p>
        {watches !== null && watches.length === 0 && (
          <p className="text-[0.8125rem] text-muted-foreground">{t('settings_node_watch_empty')}</p>
        )}
        {watches?.map((watch) => {
          const name = nameOf(watch.public_key, watch.name);
          return (
            <div
              key={watch.public_key}
              className="space-y-1 border-t border-border/40 pt-2 first:border-t-0 first:pt-0"
              data-testid="node-watch-row"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {onOpenContactInfo ? (
                  <button
                    type="button"
                    className="text-sm font-medium hover:text-primary hover:underline"
                    onClick={() => onOpenContactInfo(watch.public_key, name)}
                  >
                    {name}
                  </button>
                ) : (
                  <span className="text-sm font-medium">{name}</span>
                )}
                <OpenEventBadges watch={watch} t={t} />
              </div>
              <p className="text-xs text-muted-foreground">{statusLines(watch, t).join(' · ')}</p>
            </div>
          );
        })}
      </div>

      {history.length > 0 && (
        <div className="rounded-md border border-border/60 p-3 space-y-1">
          <p className="text-sm font-medium">{t('settings_node_watch_history_title')}</p>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {history.map((event) => (
              <li key={event.id}>
                {t('settings_node_watch_history_row', {
                  time: formatTime(event.fired_at),
                  name: nameOf(event.public_key, event.name),
                  what: openEventLabel(event, t),
                })}
                {event.cleared_at !== null &&
                  ` ${t('settings_node_watch_history_cleared', {
                    time: formatTime(event.cleared_at),
                  })}`}
                {!event.notified && ` ${t('settings_node_watch_history_quiet')}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
