import { api } from '../../api';
import { useT } from '../../i18n';
import type { EventSource } from '../../types';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { toast } from '../ui/sonner';
import { filesNote } from './attachments';

/** Take everything one automatic source added out of the log, after a yes. */
export function RemoveSourceEvents({
  source,
  busy,
  run,
}: {
  source: EventSource;
  busy: boolean;
  /** Does it, then reads the sources and marks again. */
  run: (action: () => Promise<unknown>) => Promise<unknown>;
}) {
  const t = useT();
  const confirm = useConfirm();
  if (source.events === 0) return null;

  const remove = async () => {
    const ok = await confirm({
      title: t('event_source_remove_title'),
      description:
        t('event_source_remove_confirm', {
          name: t(`event_source_${source.id}`),
          count: source.events,
        }) + (await filesNote(t)),
      confirmLabel: t('event_source_remove_yes'),
      destructive: true,
    });
    if (!ok) return;
    await run(async () => {
      const { removed } = await api.removeEventSourceEvents(source.id);
      toast.success(t('event_source_removed', { count: removed }));
    });
  };

  return (
    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>
      {t('event_source_remove')}
    </Button>
  );
}
