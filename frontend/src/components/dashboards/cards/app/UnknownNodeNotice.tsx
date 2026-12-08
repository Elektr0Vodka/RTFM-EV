import { useT } from '../../../../i18n';

/** A card whose node key is not on this install (for example after an import). */
export function UnknownNodeNotice({ hint, editing }: { hint: string; editing: boolean }) {
  const t = useT();
  return (
    <div className="space-y-1 text-sm" data-testid="dashboard-unknown-node">
      <p className="font-medium">{t('dashboards_app_node_unknown')}</p>
      {hint && (
        <p className="text-muted-foreground">
          {t('dashboards_app_node_unknown_hint', { name: hint })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {editing
          ? t('dashboards_app_pick_in_settings_editing')
          : t('dashboards_app_pick_in_settings')}
      </p>
    </div>
  );
}
