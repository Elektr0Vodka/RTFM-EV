import { createContext, useContext, type ReactNode } from 'react';
import { settingsBlockAnchor } from '../../buddy/buddyAnchors';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import { getSettingsBlock } from './settingsRegistry';
import { SettingsScopeBadges } from './SettingsScopeBadge';

/**
 * The block ids the current section shows. `null` (no provider) shows every
 * block, so a section component rendered on its own still renders in full.
 */
const SettingsBlockFilterContext = createContext<ReadonlySet<string> | null>(null);

export function SettingsBlockFilter({
  blocks,
  children,
}: {
  blocks: ReadonlySet<string>;
  children: ReactNode;
}) {
  return (
    <SettingsBlockFilterContext.Provider value={blocks}>
      {children}
    </SettingsBlockFilterContext.Provider>
  );
}

export function settingsBlockElementId(id: string): string {
  return `settings-block-${id}`;
}

/**
 * One group of settings: a divider, the scope badges from the registry and,
 * for blocks without a heading of their own, the registry title. Renders
 * nothing when the current section does not hold this block.
 */
export function SettingsBlock({
  id,
  className,
  hidden = false,
  needsRadio = false,
  children,
}: {
  id: string;
  className?: string;
  /** Leave the block out (it has nothing to show without a radio). */
  hidden?: boolean;
  /** No radio is connected: say so under the heading and disable every control. */
  needsRadio?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const filter = useContext(SettingsBlockFilterContext);
  if (hidden || (filter && !filter.has(id))) return null;
  const def = getSettingsBlock(id);
  const scopes = def?.scopes ?? [];
  return (
    <div
      id={settingsBlockElementId(id)}
      data-settings-block={id}
      data-buddy-anchor={settingsBlockAnchor(id)}
      className={cn(
        'settings-block flow-root min-w-0 scroll-mt-20 rounded-sm border-t border-border pt-4',
        className
      )}
    >
      {def?.showTitle ? (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 text-base font-semibold tracking-tight">{t(def.titleKey)}</h3>
          <SettingsScopeBadges scopes={scopes} />
        </div>
      ) : (
        // Floated, so the block's own heading wraps around it.
        scopes.length > 0 && (
          <SettingsScopeBadges scopes={scopes} className="float-right mb-1 ml-2 mt-0.5" />
        )
      )}
      {needsRadio ? (
        <>
          <p className="mb-3 text-compact text-muted-foreground" data-testid="settings-needs-radio">
            {t('settings_needs_radio_note')}
          </p>
          {/* A disabled fieldset disables every button, input and select inside it. */}
          <fieldset disabled className="m-0 min-w-0 space-y-4 border-0 p-0 opacity-60">
            {children}
          </fieldset>
        </>
      ) : (
        <div className="space-y-4">{children}</div>
      )}
    </div>
  );
}
