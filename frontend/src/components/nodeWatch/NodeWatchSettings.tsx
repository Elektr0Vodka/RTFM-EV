/**
 * Node watch. On the Watches page (Monitor): the push switch, the watched nodes
 * with their state and rules (edit or stop per node), a field to watch another
 * node, and recent alerts. In Settings (`onOpenWatches` given): the intro, the
 * push switch and a link to the Watches page. Nodes can also be watched from
 * their contact page. Passive: watching and checking never transmit.
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Eye, Settings2 } from 'lucide-react';
import { toast } from '../ui/sonner';
import { api } from '../../api';
import { useT } from '../../i18n';
import type {
  Contact,
  NodeWatch,
  NodeWatchEvent,
  NodeWatchSettings as Settings,
} from '../../types';
import { formatTime } from '../../utils/messageParser';
import { subscribeNodeWatchEvents } from '../../utils/nodeWatchEvents';
import { getContactDisplayName } from '../../utils/pubkey';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { ContactNodeWatchSection } from './ContactNodeWatchSection';
import { OpenEventBadges, openEventLabel, statusLines } from './nodeWatchShared';

const HISTORY_LIMIT = 10;

const FULL_KEY = /^[0-9a-f]{64}$/i;

/** The contact a typed name or full public key names, when exactly one does. */
function resolveNode(text: string, contacts: Contact[]): string | null {
  const value = text.trim();
  if (!value) return null;
  if (FULL_KEY.test(value)) return value.toLowerCase();
  const matches = contacts.filter((c) => c.name === value);
  return matches.length === 1 ? matches[0].public_key : null;
}

export function NodeWatchSettings({
  onOpenContactInfo,
  onOpenWatches,
  contacts,
}: {
  /** Opens a node's contact page; absent where that page cannot be reached. */
  onOpenContactInfo?: (publicKey: string, name: string) => void;
  /** Settings: show only the intro and push switch, with this link to the Watches page. */
  onOpenWatches?: () => void;
  /** Known nodes for "Watch another node" (Watches page). */
  contacts?: Contact[];
}) {
  const t = useT();
  const compact = onOpenWatches !== undefined;
  const pickerId = useId();
  const [editing, setEditing] = useState<string | null>(null);
  const [pick, setPick] = useState('');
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
    // Settings shows no list: only the push switch.
    if (compact) return;
    reload();
    return subscribeNodeWatchEvents(() => reload());
  }, [reload, compact]);

  const togglePush = async (push: boolean) => {
    const previous = settings;
    setSettings({ push });
    try {
      setSettings(await api.updateNodeWatchSettings({ push }));
    } catch (err) {
      setSettings(previous);
      toast.error(t('node_watch_settings_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const nameOf = (key: string, name: string | null) => getContactDisplayName(name, key, null);

  const watchedKeys = useMemo(() => new Set((watches ?? []).map((w) => w.public_key)), [watches]);
  const candidates = useMemo(
    () => (contacts ?? []).filter((c) => c.name && !watchedKeys.has(c.public_key)),
    [contacts, watchedKeys]
  );
  const pickedKey = resolveNode(pick, contacts ?? []);
  // Once the picked node is watched it shows in the list; clear the field.
  useEffect(() => {
    if (pickedKey && watchedKeys.has(pickedKey)) setPick('');
  }, [pickedKey, watchedKeys]);

  return (
    <div className="space-y-2" data-testid="node-watch-settings">
      <div className="pt-1 text-tiny font-medium uppercase tracking-wider text-muted-foreground">
        {t('settings_node_watch_group_title')}
      </div>
      <p className="text-compact text-muted-foreground">
        {t(compact ? 'settings_node_watch_intro' : 'watches_node_intro')}
      </p>

      <div
        data-slot="watch-card"
        className="flex items-start gap-3 rounded-md border border-border/60 p-3"
      >
        <Checkbox
          id="node-watch-push"
          checked={settings?.push ?? false}
          disabled={!settings}
          onCheckedChange={(checked) => void togglePush(checked === true)}
          className="touch-checkbox mt-0.5"
        />
        <div className="flex-1 space-y-1">
          <Label htmlFor="node-watch-push">{t('settings_node_watch_push_label')}</Label>
          <p className="text-compact text-muted-foreground">{t('settings_node_watch_push_desc')}</p>
        </div>
      </div>

      {compact ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenWatches}
            data-testid="node-watch-open-watches"
          >
            <Eye className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t('settings_node_watch_open_watches')}
          </Button>
          <span className="text-compact text-muted-foreground">
            {t('settings_node_watch_open_watches_hint')}
          </span>
        </div>
      ) : (
        <>
          <div data-slot="watch-card" className="rounded-md border border-border/60 p-3 space-y-2">
            <p className="text-sm font-medium">{t('settings_node_watch_list_title')}</p>
            {watches !== null && watches.length === 0 && (
              <p className="text-compact text-muted-foreground">{t('settings_node_watch_empty')}</p>
            )}
            {watches?.map((watch) => {
              const name = nameOf(watch.public_key, watch.name);
              return (
                <div
                  key={watch.public_key}
                  data-slot="watch-row"
                  className="space-y-1 border-t border-border/40 pt-2 first:border-t-0 first:pt-0"
                  data-testid="node-watch-row"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onOpenContactInfo ? (
                      <Button
                        variant="link"
                        size="inline"
                        type="button"
                        data-slot="list-name"
                        className="text-sm font-medium hover:text-primary text-current"
                        onClick={() => onOpenContactInfo(watch.public_key, name)}
                      >
                        {name}
                      </Button>
                    ) : (
                      <span data-slot="list-name" className="text-sm font-medium">
                        {name}
                      </span>
                    )}
                    <OpenEventBadges watch={watch} t={t} />
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="ml-auto gap-1.5"
                      aria-expanded={editing === watch.public_key}
                      data-testid="node-watch-edit"
                      onClick={() =>
                        setEditing((current) =>
                          current === watch.public_key ? null : watch.public_key
                        )
                      }
                    >
                      <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t(editing === watch.public_key ? 'watches_node_done' : 'watches_node_edit')}
                    </Button>
                  </div>
                  {editing === watch.public_key ? (
                    <div className="-mx-3 rounded-md bg-muted/30">
                      <ContactNodeWatchSection publicKey={watch.public_key} />
                    </div>
                  ) : (
                    <p data-slot="list-meta" className="text-xs text-muted-foreground">
                      {statusLines(watch, t).join(' · ')}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {contacts && (
            <div
              data-slot="watch-card"
              className="rounded-md border border-border/60 p-3 space-y-2"
            >
              <Label htmlFor={`${pickerId}-input`} className="text-sm font-medium">
                {t('watches_node_add_label')}
              </Label>
              <datalist id={`${pickerId}-list`}>
                {candidates.map((c) => (
                  <option key={c.public_key} value={c.name ?? ''}>
                    {c.public_key.slice(0, 8).toUpperCase()}
                  </option>
                ))}
              </datalist>
              <Input
                id={`${pickerId}-input`}
                list={`${pickerId}-list`}
                value={pick}
                placeholder={t('watches_node_add_placeholder')}
                onChange={(e) => setPick(e.target.value)}
                className="h-8"
                data-testid="node-watch-add-input"
              />
              {pick.trim() !== '' && !pickedKey && (
                <p className="text-xs text-muted-foreground">{t('watches_node_add_no_match')}</p>
              )}
              {pickedKey && !watchedKeys.has(pickedKey) && (
                <div className="-mx-3 rounded-md bg-muted/30">
                  <ContactNodeWatchSection key={pickedKey} publicKey={pickedKey} />
                </div>
              )}
            </div>
          )}

          {history.length > 0 && (
            <div
              data-slot="watch-card"
              className="rounded-md border border-border/60 p-3 space-y-1"
            >
              <p className="text-sm font-medium">{t('settings_node_watch_history_title')}</p>
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {history.map((event) => (
                  <li key={event.id} data-slot="watch-event">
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
        </>
      )}
    </div>
  );
}
