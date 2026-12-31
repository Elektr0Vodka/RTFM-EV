/**
 * Tools > LAN Observers (`#lan-observers`, one observer: `#lan-observers/<public key>`):
 * observers on the user's own network,
 * read from the user's own MQTT broker by the server (`/api/lan-observers`).
 *
 * Read only in both directions: the server subscribes and never publishes, and
 * what an observer reports is only shown on this page. Live updates come with the
 * `lan_observer` WebSocket event; a slow poll refreshes the counters.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Antenna, Plus, Settings2 } from 'lucide-react';
import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import type { Contact, LanObserver, LanObserverOverview } from '../../types';
import { useMarkLanOnScreen } from '../../stores/lanOnScreen';
import { applyViewpointOverview } from '../../stores/viewpointStore';
import { subscribeLanObserverEvents } from '../../utils/lanObserverEvents';
import { errorText } from '../../utils/localizedError';
import { setVisibleInterval } from '../../utils/visibleInterval';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { EmptyState } from '../ui/empty-state';
import { Loading } from '../ui/loading';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { LanBrokerForm } from './LanBrokerForm';
import { LanObserverEditor } from './LanObserverEditor';
import { LanObserverPage } from './LanObserverPage';
import { LanObserverRow } from './LanObserverRow';
import { ago } from './LanObserverTitle';
import { applyLanObserverEvent, reasonCounts } from './lanObserverShared';

const POLL_MS = 30_000;

const LINK_TONE = {
  off: 'bg-muted text-muted-foreground',
  connecting: 'bg-warning/15 text-warning-text',
  connected: 'bg-success/15 text-success-text',
  error: 'bg-destructive/15 text-destructive',
} as const;

// Typed on the observer, over USB or its admin login. Slot 4 is free on boards with PSRAM.
const SETUP_COMMANDS = [
  'set mqtt4.preset custom',
  'set mqtt4.server mqtt://192.168.1.50:1883',
  'set mqtt4.username observer',
  'set mqtt4.password ...',
];

export function LanObserversView({
  observerKey,
  contacts,
  onOpen,
}: {
  /** The observer to show; null for the list. */
  observerKey: string | null;
  contacts: Contact[];
  onOpen: (observerKey: string | null) => void;
}) {
  const t = useT();
  useMarkLanOnScreen();
  const confirm = useConfirm();
  const [overview, setOverview] = useState<LanObserverOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showBroker, setShowBroker] = useState(false);
  // The key to add: '' for an empty form, null for no form.
  const [adding, setAdding] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  // A change made here while a poll is under way wins over the poll's older answer.
  const changes = useRef(0);
  // What is on the page now, for an answer that comes when the user has moved on.
  const shownKey = useRef<string | null>(null);
  useEffect(() => {
    shownKey.current = observerKey;
    return () => {
      shownKey.current = null;
    };
  }, [observerKey]);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const started = changes.current;
      try {
        const next = await api.lanObservers(signal);
        setNowSec(Math.floor(Date.now() / 1000));
        if (started === changes.current) setOverview(next);
        setError(null);
      } catch (err) {
        if (!isAbortError(err)) setError(errorText(err, t));
      }
    },
    [t]
  );

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const stopPolling = setVisibleInterval(() => void refresh(controller.signal), POLL_MS);
    return () => {
      controller.abort();
      stopPolling();
    };
  }, [refresh]);

  useEffect(
    () =>
      subscribeLanObserverEvents((event) => {
        changes.current += 1;
        setNowSec(Math.floor(Date.now() / 1000));
        setOverview((current) => current && applyLanObserverEvent(current, event));
      }),
    []
  );

  // What is saved here decides whether there is a viewpoint switch, and what is on it.
  useEffect(() => {
    if (overview) applyViewpointOverview(overview);
  }, [overview]);

  const change = (update: (current: LanObserverOverview) => LanObserverOverview) => {
    changes.current += 1;
    setOverview((current) => current && update(current));
  };

  const added = (observer: LanObserver) => {
    setAdding(null);
    change((current) => ({
      ...current,
      observers: [...current.observers, observer],
      unlisted: current.unlisted.filter((node) => node.public_key !== observer.public_key),
    }));
  };

  const remove = async (observer: LanObserver) => {
    const ok = await confirm({
      title: t('lan_obs_delete', { name: observer.name }),
      description: t('lan_obs_delete_confirm'),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteLanObserver(observer.public_key);
      change((current) => ({
        ...current,
        observers: current.observers.filter((o) => o.public_key !== observer.public_key),
      }));
      if (shownKey.current === observer.public_key) onOpen(null);
    } catch (err) {
      setError(errorText(err, t));
    }
  };

  const link = overview?.link;
  const settings = overview?.settings;
  const notSetUp = settings !== undefined && settings.broker_host === '';
  const ignored = overview ? reasonCounts(overview.ignored, t) : '';
  // Mosquitto accepts a subscription the login may not read, so this is not an error.
  const nothingYet = link?.state === 'connected' && (link.last_message_at ?? 0) < (link.since ?? 0);
  const refused = overview ? Object.values(overview.refusals).reduce((a, b) => a + b, 0) : 0;
  const saved = (observer: LanObserver) =>
    change((current) => applyLanObserverEvent(current, { observer }));
  const notice = (
    <>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {t('lan_obs_load_failed', { error })}
        </p>
      )}
      {link?.state === 'error' && (
        <p
          className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          role="alert"
        >
          {link.error_code === 'event_loop'
            ? t('lan_obs_link_event_loop')
            : t('lan_obs_link_failed', { error: link.error ?? '' })}
        </p>
      )}
    </>
  );

  if (observerKey !== null && overview) {
    const observer = overview.observers.find((o) => o.public_key === observerKey);
    if (observer) {
      return (
        <LanObserverPage
          key={observerKey}
          observer={observer}
          settings={overview.settings}
          contacts={contacts}
          nowSec={nowSec}
          notice={notice}
          onBack={() => onOpen(null)}
          onChanged={saved}
          onDelete={(target) => void remove(target)}
        />
      );
    }
    return (
      <PageShell>
        <PageHeader
          icon={Antenna}
          title={t('nav_lan_observers')}
          onBack={() => onOpen(null)}
          backLabel={t('lan_obs_back')}
        />
        <PageBody>
          <EmptyState icon={Antenna} title={t('lan_obs_not_listed')} />
        </PageBody>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageHeader
        icon={Antenna}
        title={t('nav_lan_observers')}
        subtitle={t('lan_obs_intro')}
        titleAddon={
          link && (
            <Badge className={LINK_TONE[link.state]} data-testid="lan-obs-link">
              {t(`lan_obs_link_${link.state}`)}
            </Badge>
          )
        }
        actions={
          overview && (
            <>
              {!notSetUp && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-expanded={showBroker}
                  onClick={() => setShowBroker((open) => !open)}
                >
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  {t('lan_obs_broker_button')}
                </Button>
              )}
              <Button type="button" size="sm" onClick={() => setAdding('')}>
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {t('lan_obs_add')}
              </Button>
            </>
          )
        }
      />
      <PageBody className="space-y-4">
        {!overview && notice}
        {!overview && !error && <Loading />}
        {overview && settings && link && (
          <>
            {notice}
            {nothingYet && (
              <p className="text-xs text-muted-foreground" data-testid="lan-obs-nothing-yet">
                {t('lan_obs_nothing_yet')}
              </p>
            )}
            {(showBroker || notSetUp) && (
              <LanBrokerForm
                settings={settings}
                onSaved={(next) => {
                  change(() => next);
                  // The connection may have failed or come up while the answer was under
                  // way; then the event came first and `next` is older.
                  void refresh();
                  setShowBroker(false);
                }}
                onCancel={notSetUp ? undefined : () => setShowBroker(false)}
              />
            )}
            {adding !== null && (
              <LanObserverEditor
                key={adding}
                initialKey={adding}
                onSaved={added}
                onCancel={() => setAdding(null)}
              />
            )}

            {overview.observers.length === 0 && adding === null && (
              <EmptyState
                icon={Antenna}
                title={t('lan_obs_empty')}
                description={t('lan_obs_empty_help')}
                className="rounded-lg border border-dashed border-border p-6"
                textClassName="max-w-md"
              />
            )}
            {overview.observers.length > 0 && (
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {overview.observers.map((observer) => (
                  <LanObserverRow
                    key={observer.public_key}
                    observer={observer}
                    nowSec={nowSec}
                    counted={settings.enabled && settings.read_packets && settings.viewpoints}
                    onOpen={() => onOpen(observer.public_key)}
                    onChanged={saved}
                  />
                ))}
              </ul>
            )}

            {overview.unlisted.length > 0 && (
              <section className="space-y-2 rounded-lg border border-border bg-card p-4">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('lan_obs_unlisted_title')}
                </h3>
                <p className="text-xs text-muted-foreground">{t('lan_obs_unlisted_help')}</p>
                <ul className="space-y-1.5">
                  {overview.unlisted.map((node) => (
                    <li key={node.public_key} className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="min-w-0 flex-1 break-all font-mono">{node.public_key}</span>
                      <span className="text-muted-foreground">
                        {ago(t, node.last_seen, nowSec)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => setAdding(node.public_key)}
                        aria-label={t('lan_obs_add_node', { key: node.public_key.slice(0, 8) })}
                      >
                        {t('lan_obs_add')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <details
              className="rounded-lg border border-border bg-card p-4 text-xs"
              open={overview.observers.length === 0}
            >
              <summary className="cursor-pointer text-sm font-semibold text-foreground">
                {t('lan_obs_setup_title')}
              </summary>
              <div className="mt-2 space-y-2 text-muted-foreground">
                <p>{t('lan_obs_setup_slot')}</p>
                <pre className="overflow-x-auto rounded bg-muted p-2 font-mono text-foreground">
                  {SETUP_COMMANDS.join('\n')}
                </pre>
                <p>{t('lan_obs_setup_iata')}</p>
                <p>{t('lan_obs_setup_psram')}</p>
                <p>{t('lan_obs_setup_login')}</p>
              </div>
            </details>

            {ignored && (
              <p className="text-xs text-muted-foreground" data-testid="lan-obs-ignored">
                {t('lan_obs_ignored', { counts: ignored })}
              </p>
            )}
            {refused > 0 && (
              <p className="text-sm text-destructive" role="alert">
                {t('lan_obs_refusals', { count: refused })}
              </p>
            )}
          </>
        )}
      </PageBody>
    </PageShell>
  );
}
