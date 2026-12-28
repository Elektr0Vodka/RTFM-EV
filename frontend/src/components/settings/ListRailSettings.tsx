import { useT } from '../../i18n';
import { setSavedListRail, useListRailEnabled } from '../../utils/listRailPreference';
import { SettingRow } from '../ui/setting-row';

/** Setting "Jump rail": the ticks beside a long list. Per browser. */
export function ListRailSettings() {
  const t = useT();
  return (
    <div className="space-y-1">
      <SettingRow
        label={t('settings_list_rail_switch')}
        checked={useListRailEnabled()}
        onCheckedChange={setSavedListRail}
      />
      <p className="text-compact text-muted-foreground">{t('settings_list_rail_hint')}</p>
    </div>
  );
}
