import { useCallback, useEffect, useState } from 'react';

import { api } from '../../api';
import { momentText } from '../../eventMarks/labels';
import { useT, type TFn } from '../../i18n';
import type { EventImport, EventMark, EventSource } from '../../types';
import { eventMarksChanged, subscribeEventMarksChanged } from '../../utils/eventMarkEvents';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';
import { filesNote } from './attachments';
import { RemoveSourceEvents } from './RemoveSourceEvents';

/** What added events, as far as it still has any in the log. */
interface Origins {
  imports: EventImport[];
  sources: EventSource[];
}

/** Read again when an event changes. Without an answer the choice is All or You. */
export function useEventOrigins(): Origins {
  const [origins, setOrigins] = useState<Origins>({ imports: [], sources: [] });
  useEffect(() => {
    let current = 0;
    const load = async () => {
      const mine = ++current;
      try {
        const [imports, sources] = await Promise.all([
          api.getEventImports(),
          api.getEventSources(),
        ]);
        if (mine !== current) return;
        setOrigins({ imports, sources: sources.filter((s) => s.events > 0) });
      } catch {
        // The list itself says when the server cannot be reached.
      }
    };
    void load();
    const stop = subscribeEventMarksChanged(() => void load());
    return () => {
      current = -1;
      stop();
    };
  }, []);
  return origins;
}

const sourceName = (id: string, t: TFn) =>
  t(id === 'spam_site' ? 'event_origin_spam_site' : `event_source_${id}`);

/** Who or what added the events to show; `value` as the server's `source` takes it. */
export function OriginFilter({
  origins: { imports, sources },
  value,
  onChange,
}: {
  origins: Origins;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const t = useT();
  const named = (name: string, count: number) => t('event_origin_count', { name, count });
  return (
    <label className="space-y-1 text-xs">
      <span className="block text-muted-foreground">{t('event_origin')}</span>
      <Select
        fieldSize="xs"
        className="w-56"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{t('event_filter_all')}</option>
        <option value="manual">{t('event_origin_manual')}</option>
        {imports.length > 0 && (
          <optgroup label={t('event_origin_import')}>
            {imports.length > 1 && <option value="import">{t('event_origin_import_all')}</option>}
            {imports.map((i) => (
              <option key={i.id} value={`import:${i.id}`}>
                {named(momentText(i.imported_at), i.events)}
              </option>
            ))}
          </optgroup>
        )}
        {sources.length > 0 && (
          <optgroup label={t('event_origin_auto')}>
            {sources.length > 1 && <option value="auto">{t('event_origin_auto_all')}</option>}
            {sources.map((s) => (
              <option key={s.id} value={`auto:${s.id}`}>
                {named(sourceName(s.id, t), s.events)}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
    </label>
  );
}

/** Take out everything the chosen import or automatic source added, after a yes. */
export function RemoveOrigin({
  origins,
  value,
  onRemoved,
}: {
  origins: Origins;
  value: string | null;
  onRemoved: () => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      try {
        await action();
        onRemoved();
        eventMarksChanged();
      } catch (err) {
        toast.error(t('event_change_failed'), {
          description: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setBusy(false);
      }
    },
    [onRemoved, t]
  );
  const source = origins.sources.find((s) => value === `auto:${s.id}`);
  if (source) return <RemoveSourceEvents source={source} busy={busy} run={run} />;
  const imported = origins.imports.find((i) => value === `import:${i.id}`);
  if (!imported) return null;

  const remove = async () => {
    const ok = await confirm({
      title: t('event_import_remove_title'),
      description:
        t('event_import_remove_confirm', {
          when: momentText(imported.imported_at),
          count: imported.events,
        }) + (await filesNote(t)),
      confirmLabel: t('event_source_remove_yes'),
      destructive: true,
    });
    if (!ok) return;
    await run(async () => {
      const { removed } = await api.removeEventImport(imported.id);
      toast.success(t('event_source_removed', { count: removed }));
    });
  };
  return (
    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>
      {t('event_import_remove')}
    </Button>
  );
}

/** Says so on an event the user did not type. */
export function OriginBadge({ source }: { source: EventMark['source'] | undefined }) {
  const t = useT();
  const key = source?.startsWith('import:')
    ? 'event_import_badge'
    : source === 'auto:spam_site'
      ? 'event_origin_spam_site'
      : source?.startsWith('auto:')
        ? 'event_auto_badge'
        : null;
  return key && <Badge className="bg-muted text-muted-foreground">{t(key)}</Badge>;
}
