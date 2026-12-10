import { useT } from '../../i18n';
import type { NavFeatures } from '../../navigation/pageRegistry';

/**
 * A page behind a switched-off feature has no sidebar row; Customize is where
 * people look for it, so it says there how to switch it on.
 */
export function OffToolsHint({ spamGuardEnabled, wardriveEnabled }: NavFeatures) {
  const t = useT();
  if (spamGuardEnabled && wardriveEnabled) return null;
  return (
    <div className="mt-1.5 space-y-1 text-xs text-muted-foreground">
      {!spamGuardEnabled && (
        <p>{t('nav_tool_off_spam_guard', { section: t('settings_section_protection') })}</p>
      )}
      {!wardriveEnabled && <p>{t('nav_tool_off_wardrive')}</p>}
    </div>
  );
}
