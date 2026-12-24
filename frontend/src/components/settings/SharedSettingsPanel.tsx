import { useOwnSettings } from '../../hooks/useSharedSettings';
import { useT } from '../../i18n';
import { followAllSharedSettings, shareSettingsFromHere } from '../../utils/sharedSettings';
import { Button } from '../ui/button';
import { SHARED_SETTING_LABELS } from './ThisDeviceOnly';

/** What all browsers share, what this one keeps to itself, and both ways out of that. */
export function SharedSettingsPanel() {
  const t = useT();
  const own = useOwnSettings();
  const none = own.length === 0;
  return (
    <div className="space-y-3" data-testid="shared-settings">
      <div className="space-y-1">
        <h3 className="text-base font-semibold tracking-tight">{t('shared_settings_heading')}</h3>
        <p className="text-compact text-muted-foreground">{t('shared_settings_intro')}</p>
      </div>
      <p className="text-sm" role="status">
        {none
          ? t('shared_settings_status_follows')
          : t('shared_settings_status_own', {
              settings: own.map((id) => t(SHARED_SETTING_LABELS[id])).join(', '),
            })}
      </p>
      {!none && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={shareSettingsFromHere}>
              {t('shared_settings_use_everywhere')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={followAllSharedSettings}>
              {t('shared_settings_follow_here')}
            </Button>
          </div>
          <p className="text-compact text-muted-foreground">{t('shared_settings_actions_hint')}</p>
        </>
      )}
    </div>
  );
}
