import type { ReactNode } from 'react';
import { ArrowLeft, MessagesSquare, Moon, Settings, Sun } from 'lucide-react';

import { useT } from '../../i18n';
import { useIsDarkTheme } from '../../hooks/useIsDarkTheme';
import { useUpdateStatus } from '../../hooks/useUpdateStatus';
import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { HeaderLanguageMenu } from '../HeaderLanguageMenu';
import { AppBrand, type AppBrandProps } from './AppBrand';
import { FOOT_ICON_CLASS } from './footIcon';
import { cn } from '@/lib/utils';

// The Atlas layout (themes with `layout: 'atlas'`) moves the brand and the
// app-level controls out of the top bar and into the sidebar: the head carries
// the brand and the collapse button, the foot carries settings, chat window,
// language and theme. `rail` is the sidebar collapsed to icons.

interface AtlasSidebarHeadProps extends AppBrandProps {
  rail?: boolean;
  /** The sidebar's own collapse / expand button. The settings menu has none. */
  railToggle?: ReactNode;
}

/**
 * The brand row, as high as the top bar beside it (h-11, StatusBar). On the rail
 * the button takes that row and the logo sits under it.
 */
export function AtlasSidebarHead({ rail = false, railToggle, ...brand }: AtlasSidebarHeadProps) {
  const heading = (
    <h1
      className={cn(
        'flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight text-foreground',
        !rail && 'flex-1'
      )}
    >
      <AppBrand {...brand} iconOnly={rail} iconClassName="h-6 w-6" />
    </h1>
  );
  if (rail) {
    return (
      <div className="atlas-side-head flex shrink-0 flex-col items-center border-b border-border pb-2">
        <div className="flex h-11 items-center">{railToggle}</div>
        {heading}
      </div>
    );
  }
  return (
    <div className="atlas-side-head flex h-11 shrink-0 items-center gap-1 pl-4 pr-2">
      {heading}
      {railToggle}
    </div>
  );
}

interface FootRowProps {
  icon: ReactNode;
  label: string;
  title?: string;
  rail: boolean;
  onClick: () => void;
  buddyAnchor?: string;
  children?: ReactNode;
}

function FootRow({ icon, label, title, rail, onClick, buddyAnchor, children }: FootRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? (rail ? label : undefined)}
      aria-label={rail ? label : undefined}
      data-buddy-anchor={buddyAnchor}
      className={cn(
        'atlas-foot-row relative flex items-center border-l-2 border-transparent text-compact transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        rail ? 'w-full justify-center py-2' : 'w-full gap-2 px-3 py-2 text-left'
      )}
    >
      <span className="relative flex h-4 w-4 items-center justify-center text-muted-foreground">
        {icon}
        {children}
      </span>
      {!rail && <span className="flex-1 truncate">{label}</span>}
    </button>
  );
}

interface AtlasSidebarFootProps {
  /**
   * `icons` (the desktop sidebar): a Settings row, then the rest as one row of
   * icon buttons. `rail`: an icon each, stacked. `rows` (the phone drawer): a
   * named row each.
   */
  form?: 'icons' | 'rail' | 'rows';
  settingsMode: boolean;
  onSettingsClick: () => void;
  /** Open the chat-only popup window. The row is hidden when omitted. */
  onOpenChatWindow?: () => void;
  onOpenThemeSettings: () => void;
}

export function AtlasSidebarFoot({
  form = 'rows',
  settingsMode,
  onSettingsClick,
  onOpenChatWindow,
  onOpenThemeSettings,
}: AtlasSidebarFootProps) {
  const t = useT();
  const dark = useIsDarkTheme();
  const { status: updateStatus } = useUpdateStatus();
  const rail = form === 'rail';
  const ThemeIcon = dark ? Sun : Moon;

  return (
    <div className="atlas-side-foot relative border-t border-border py-1">
      <FootRow
        rail={rail}
        icon={
          settingsMode ? (
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Settings className="h-4 w-4" aria-hidden="true" />
          )
        }
        label={settingsMode ? t('common_back') : t('nav_settings_heading')}
        onClick={onSettingsClick}
        buddyAnchor={BUDDY_ANCHORS.update}
      >
        {updateStatus?.update_available ? (
          <span
            aria-label={t('a11y_update_available')}
            className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary"
          />
        ) : null}
      </FootRow>
      {form === 'icons' ? (
        // `relative`: the language menu hangs from this row, not from its button.
        <div className="relative flex gap-1 px-1.5 pt-0.5">
          {onOpenChatWindow && (
            <button
              type="button"
              onClick={onOpenChatWindow}
              aria-label={t('popout_open_chat_window')}
              title={t('popout_open_chat_window_title')}
              className={FOOT_ICON_CLASS}
            >
              <MessagesSquare className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <HeaderLanguageMenu variant="icon" />
          <button
            type="button"
            onClick={onOpenThemeSettings}
            aria-label={t('settings_color_scheme')}
            title={t('a11y_open_theme_settings')}
            data-buddy-anchor={BUDDY_ANCHORS.theme}
            className={FOOT_ICON_CLASS}
          >
            <ThemeIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <>
          {onOpenChatWindow && (
            <FootRow
              rail={rail}
              icon={<MessagesSquare className="h-4 w-4" aria-hidden="true" />}
              label={t('popout_open_chat_window')}
              title={t('popout_open_chat_window_title')}
              onClick={onOpenChatWindow}
            />
          )}
          {/* The language menu opens upwards and needs the sidebar's width, so the
          rail leaves it out; it is in Settings and one click away when expanded. */}
          {!rail && <HeaderLanguageMenu variant="row" />}
          <FootRow
            rail={rail}
            icon={<ThemeIcon className="h-4 w-4" aria-hidden="true" />}
            label={t('settings_color_scheme')}
            title={t('a11y_open_theme_settings')}
            onClick={onOpenThemeSettings}
            buddyAnchor={BUDDY_ANCHORS.theme}
          />
        </>
      )}
    </div>
  );
}
