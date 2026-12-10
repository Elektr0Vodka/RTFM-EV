import { Monitor, RadioTower, Server, type LucideIcon } from 'lucide-react';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import type { SettingsScope } from './settingsRegistry';

const SCOPE_ICONS: Record<SettingsScope, LucideIcon> = {
  browser: Monitor,
  server: Server,
  radio: RadioTower,
};

/** Small chip that says where a setting is kept: this browser, the server or the radio. */
export function SettingsScopeBadge({
  scope,
  className,
}: {
  scope: SettingsScope;
  className?: string;
}) {
  const t = useT();
  const Icon = SCOPE_ICONS[scope];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[0.6875rem] font-medium leading-4 text-muted-foreground',
        className
      )}
      title={t(`settings_scope_${scope}_desc`)}
      data-settings-scope={scope}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {t(`settings_scope_${scope}`)}
    </span>
  );
}

/** One badge per scope, right-aligned next to a block heading. */
export function SettingsScopeBadges({
  scopes,
  className,
}: {
  scopes: SettingsScope[];
  className?: string;
}) {
  if (scopes.length === 0) return null;
  return (
    <span className={cn('flex flex-wrap justify-end gap-1', className)}>
      {scopes.map((scope) => (
        <SettingsScopeBadge key={scope} scope={scope} />
      ))}
    </span>
  );
}
