import { useT } from '../i18n';
import { useDatabaseUpdate } from '../stores/databaseUpdateStore';

/** Shown while the server migrates its database and refuses everything else. */
export function DatabaseUpdateBanner() {
  const t = useT();
  const update = useDatabaseUpdate();
  if (!update) return null;
  return (
    <div
      role="status"
      className="border-b border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground"
    >
      {t('database_update_banner', { step: update.step, total: update.total })}
    </div>
  );
}
