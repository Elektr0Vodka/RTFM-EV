import { useCallback, useEffect, useId, useState } from 'react';

import { api } from '../../api';
import { useLocale, useT } from '../../i18n';
import type { EventSource, EventSourceLevel, EventSourcePreview } from '../../types';
import { eventMarksChanged, subscribeEventMarksChanged } from '../../utils/eventMarkEvents';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Loading } from '../ui/loading';
import { toast } from '../ui/sonner';
import { RemoveSourceEvents } from './RemoveSourceEvents';
import { SourceCategory } from './SourceCategory';
import { SpamSiteSource } from './SpamSiteSource';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** What switching the source on would add, asked again when a choice changes. */
function usePreview(source: EventSource, ask: boolean, level: EventSourceLevel | null) {
  const [preview, setPreview] = useState<EventSourcePreview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const multiple = level?.multiple;
  const minimum = level?.minimum;
  useEffect(() => {
    setPreview(null);
    setFailed(null);
    if (!ask) return;
    let stale = false;
    const timer = setTimeout(() => {
      api
        .previewEventSource(source.id, { look_back: true, multiple, minimum })
        .then((found) => !stale && setPreview(found))
        .catch((err) => {
          console.error('event sources: preview failed', err);
          if (!stale) setFailed(errorText(err));
        });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [source.id, ask, multiple, minimum]);
  return { preview, failed };
}

/** The level of a spam wave source; an empty or too small field keeps the old value. */
function LevelFields({
  level,
  onChange,
}: {
  level: EventSourceLevel;
  onChange: (level: EventSourceLevel) => void;
}) {
  const t = useT();
  const id = useId();
  // What is being typed, which may be empty for a moment.
  const [draft, setDraft] = useState<Partial<Record<keyof EventSourceLevel, string>>>({});
  const field = (name: keyof EventSourceLevel, label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`${id}-${name}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`${id}-${name}`}
        type="number"
        min={1}
        className="h-8 w-28 text-xs"
        value={draft[name] ?? level[name]}
        onChange={(e) => {
          setDraft({ ...draft, [name]: e.target.value });
          const value = Number(e.target.value);
          if (value >= 1) onChange({ ...level, [name]: value });
        }}
        onBlur={() => setDraft({ ...draft, [name]: undefined })}
      />
    </div>
  );
  return (
    <div className="flex flex-wrap items-end gap-2">
      {field('multiple', t('event_source_multiple'))}
      {field('minimum', t('event_source_minimum'))}
    </div>
  );
}

function SourceRow({ source, reload }: { source: EventSource; reload: () => Promise<void> }) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  // The panel that asks how far back, for a source with stored data.
  const [asking, setAsking] = useState(false);
  const [lookBack, setLookBack] = useState(false);
  const [level, setLevel] = useState(source.level);
  const [busy, setBusy] = useState(false);
  const { preview, failed } = usePreview(source, asking && lookBack, level);
  const changed =
    level !== null &&
    (level.multiple !== source.level?.multiple || level.minimum !== source.level?.minimum);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      setAsking(false);
      await reload();
      eventMarksChanged();
    } catch (err) {
      toast.error(t('event_change_failed'), { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  const save = (patch: Parameters<typeof api.updateEventSource>[1]) =>
    run(() => api.updateEventSource(source.id, patch));
  const toggle = (on: boolean) => {
    if (!on) {
      setAsking(false);
      if (source.enabled) void save({ enabled: false });
    } else if (source.history) {
      setAsking(true);
    } else {
      void save({ enabled: true, lang: locale });
    }
  };

  return (
    <li className="space-y-2 py-3" data-testid={`event-source-${source.id}`}>
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          className="mt-0.5"
          checked={source.enabled || asking}
          disabled={busy}
          onCheckedChange={(on) => toggle(on === true)}
        />
        <div className="min-w-0 flex-1">
          <Label htmlFor={id} className="text-sm">
            {t(`event_source_${source.id}`)}
          </Label>
          <p className="text-xs text-muted-foreground">{t(`event_source_${source.id}_hint`)}</p>
        </div>
        {source.events > 0 && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t('event_count', { count: source.events })}
          </span>
        )}
      </div>
      {source.last_error && (
        <p role="alert" className="break-words pl-6 text-xs text-destructive">
          {t('event_source_failed', { error: source.last_error })}
        </p>
      )}
      {source.capped && (
        <p role="status" className="pl-6 text-xs text-warning">
          {t('event_source_capped')}
        </p>
      )}
      {source.events > 0 && (
        <div className="pl-4">
          <RemoveSourceEvents source={source} busy={busy} run={run} />
        </div>
      )}
      <div className="pl-6">
        <SourceCategory source={source} reload={reload} />
      </div>
      {level && (source.enabled || asking) && (
        <div className="space-y-2 pl-6">
          <LevelFields level={level} onChange={setLevel} />
          {source.enabled && changed && (
            <Button type="button" size="sm" disabled={busy} onClick={() => void save({ ...level })}>
              {t('event_source_save_level')}
            </Button>
          )}
        </div>
      )}
      {asking && !source.enabled && (
        <div className="space-y-2 pl-6 text-xs">
          <fieldset className="space-y-1">
            <legend className="sr-only">{t('event_source_how_far')}</legend>
            {[false, true].map((back) => (
              <label key={String(back)} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${id}-back`}
                  checked={lookBack === back}
                  onChange={() => setLookBack(back)}
                />
                {t(back ? 'event_source_look_back' : 'event_source_from_now')}
              </label>
            ))}
          </fieldset>
          {lookBack && preview && (
            <p aria-live="polite">{t('event_source_preview', { count: preview.count })}</p>
          )}
          {lookBack && failed && (
            <p role="alert" className="break-words text-destructive">
              {t('event_source_preview_failed', { error: failed })}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy || (lookBack && !preview)}
              onClick={() =>
                void save({ enabled: true, lang: locale, look_back: lookBack, ...level })
              }
            >
              {t('event_source_turn_on')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t('common_cancel')}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** The automatic sources of the Event log. All are off until the user turns one on. */
export function EventSources() {
  const t = useT();
  const [sources, setSources] = useState<EventSource[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const found = await api.getEventSources();
      setSources(found);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);
  useEffect(() => {
    void load();
    return subscribeEventMarksChanged(() => void load());
  }, [load]);

  if (sources === null) {
    return error ? (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    ) : (
      <Loading />
    );
  }
  return (
    <div className="max-w-3xl space-y-2">
      <p className="text-sm text-muted-foreground">{t('event_sources_intro')}</p>
      <ul className="divide-y divide-border">
        {sources.map((source) =>
          source.id === 'spam_site' ? (
            <SpamSiteSource key={source.id} source={source} reload={load} />
          ) : (
            <SourceRow key={source.id} source={source} reload={load} />
          )
        )}
      </ul>
    </div>
  );
}
