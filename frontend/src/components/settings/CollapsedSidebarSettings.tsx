import { useId } from 'react';

import { useT } from '../../i18n';
import {
  setSavedRailToolsMode,
  useRailToolsMode,
  type RailToolsMode,
} from '../../utils/railToolsPreference';
import { SegmentedControl } from '../ui/segmented';

/** Setting "Collapsed sidebar": one icon per tool group, or one per tool. Per browser. */
export function CollapsedSidebarSettings() {
  const t = useT();
  const hintId = useId();
  const mode = useRailToolsMode();
  return (
    <div className="space-y-2" role="group" aria-describedby={hintId}>
      <div className="text-sm font-medium">{t('settings_collapsed_sidebar_label')}</div>
      <SegmentedControl<RailToolsMode>
        value={mode}
        onValueChange={setSavedRailToolsMode}
        aria-label={t('settings_collapsed_sidebar_label')}
        options={[
          { value: 'groups', label: t('settings_collapsed_sidebar_groups') },
          { value: 'tools', label: t('settings_collapsed_sidebar_tools') },
        ]}
      />
      <p id={hintId} className="text-compact text-muted-foreground">
        {t('settings_collapsed_sidebar_description')}
      </p>
    </div>
  );
}
