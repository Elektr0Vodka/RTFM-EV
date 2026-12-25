import { useIsOwnSetting } from '../../hooks/useSharedSettings';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import {
  setThisDeviceOnly,
  type RawValues,
  type SharedSettingId,
} from '../../utils/sharedSettings';
import { Checkbox } from '../ui/checkbox';

/** The name of each shared setting, as its own screen calls it. */
export const SHARED_SETTING_LABELS: Record<SharedSettingId, string> = {
  theme: 'shared_settings_name_theme',
  crt: 'shared_settings_name_crt',
  map_tint: 'shared_settings_name_map_tint',
  winter: 'winter_heading',
  sounds: 'shared_settings_name_sounds',
  buddy: 'shared_settings_name_buddy',
  event_marks: 'shared_settings_name_event_marks',
};

/**
 * The small box beside a shared setting. Off: this browser follows the value
 * all browsers share. On: it keeps its own. `values` says what the own value
 * starts from, where that is not simply the shared one.
 */
export function ThisDeviceOnly({
  setting,
  values,
  className,
}: {
  setting: SharedSettingId;
  values?: () => RawValues;
  className?: string;
}) {
  const t = useT();
  const own = useIsOwnSetting(setting);
  return (
    <label
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs font-normal text-muted-foreground pointer-coarse:min-h-9',
        className
      )}
      title={t(own ? 'shared_settings_own_hint' : 'shared_settings_following_hint')}
      data-shared-setting={setting}
    >
      <Checkbox
        size="sm"
        checked={own}
        aria-label={t('shared_settings_this_device_aria', {
          setting: t(SHARED_SETTING_LABELS[setting]),
        })}
        onCheckedChange={(checked) => setThisDeviceOnly(setting, checked, values?.())}
      />
      {t('shared_settings_this_device')}
    </label>
  );
}
