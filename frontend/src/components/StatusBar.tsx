import { memo, useEffect, useMemo, useState } from 'react';
import {
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  BatteryWarning,
  ChevronDown,
  Menu,
  MessagesSquare,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Moon,
  RefreshCw,
  Search,
  Sun,
} from 'lucide-react';
import type { HealthStatus, RadioConfig } from '../types';
import { api } from '../api';
import { toast } from './ui/sonner';
import { handleKeyboardActivate } from '../utils/a11y';
import { useT } from '../i18n';
import { getEffectiveTheme, THEME_CHANGE_EVENT } from '../utils/theme';
import { HeaderLanguageMenu } from './HeaderLanguageMenu';
import { HeaderRadioMenu } from '../gateway/HeaderRadioMenu';
import { getGatewayContext } from '../gateway/context';
import { SoundscapeMenu } from './SoundscapeMenu';
import { ViewpointSwitch } from './viewpoint/ViewpointSwitch';
import { ReportButton } from './report/ReportButton';
import { useReportButton } from '../utils/reportButtonPreference';
import { LivePacketSparkline } from './LivePacketSparkline';
import { useUpdateStatus } from '../hooks/useUpdateStatus';
import { useHostRepeaterArmed } from '../hooks/useHostRepeaterArmed';
import { AppBrand } from './shell/AppBrand';
import { LiveDot } from './shell/LiveDot';
import { PhoneChatsButton, PhoneMenuButton } from './shell/PhoneBarButtons';
import { TopBarSearch } from './shell/TopBarSearch';
import { ThemeSettingsDialog } from './shell/ThemeSettingsDialog';
import { BUDDY_ANCHORS } from '../buddy/buddyAnchors';
import {
  BATTERY_DISPLAY_CHANGE_EVENT,
  getShowBatteryPercent,
  getShowBatteryVoltage,
  mvToPercent,
} from '../utils/batteryDisplay';
import {
  STATUS_DOT_PULSE_CHANGE_EVENT,
  STATUS_DOT_PULSE_DURATION_MS,
  STATUS_DOT_PULSE_PACKET_EVENT,
  getStatusDotPulseEnabled,
  pulseColorFor,
  type StatusDotPulseKind,
} from '../utils/statusDotPulse';
import { cn } from '@/lib/utils';
import { copyText } from '../utils/clipboard';
import { openCommandPalette } from '../utils/commandPalette';
import type { ChatsUnread } from '../utils/chatsUnread';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

interface StatusBarProps {
  health: HealthStatus | null;
  config: RadioConfig | null;
  settingsMode?: boolean;
  onSettingsClick: () => void;
  onMenuClick?: () => void;
  /** 'phonebar' only: open the list of chats, with the unread total on the button. */
  onChatsClick?: () => void;
  chatsUnread?: ChatsUnread;
  /** Open the chat-only popup window. The button is hidden when omitted. */
  onOpenChatWindow?: () => void;
  brandName?: string;
  brandHidden?: boolean;
  brandIcon?: string;
  /**
   * 'topbar' is the Atlas layout's bar inside the content column: radio state on
   * the left, the search in the middle, live traffic, sound and the node name on
   * the right. The brand and the settings, chat window, language and theme
   * controls live in the sidebar there (see shell/AtlasSidebar). 'phonebar' is
   * the Atlas layout on phones: the menu button, the radio state as a button that
   * opens its details, live traffic, chats and search. The brand and the app
   * controls are in the drawer.
   */
  variant?: 'bar' | 'topbar' | 'phonebar';
  /**
   * Open the theme dialog owned by the parent. Without it the bar keeps its own
   * dialog. The shell owns it so the dialog survives a theme pick that changes
   * the layout, which moves this bar to another place in the tree.
   */
  onOpenThemeSettings?: () => void;
}

type RadioIconState = 'connected' | 'connecting' | 'disconnected';

/** Radio state as a shape (tick, spinner ring, cross), for when the label is hidden. */
function RadioStateIcon({ state }: { state: RadioIconState }) {
  const Icon =
    state === 'connected' ? CircleCheck : state === 'connecting' ? LoaderCircle : CircleX;
  return (
    <Icon
      data-radio-icon={state}
      aria-hidden="true"
      className="h-3 w-3 shrink-0 text-muted-foreground lg:hidden"
    />
  );
}

export const StatusBar = memo(function StatusBar({
  health,
  config,
  settingsMode = false,
  onSettingsClick,
  onMenuClick,
  onChatsClick,
  chatsUnread,
  onOpenChatWindow,
  brandName,
  brandHidden = false,
  brandIcon,
  variant = 'bar',
  onOpenThemeSettings,
}: StatusBarProps) {
  const topbar = variant === 'topbar';
  const t = useT();
  const { status: updateStatus } = useUpdateStatus();
  const repeaterArmed = useHostRepeaterArmed();
  const reportButtonOn = useReportButton();
  const [showBatteryPercent, setShowBatteryPercent] = useState(getShowBatteryPercent);
  const [showBatteryVoltage, setShowBatteryVoltage] = useState(getShowBatteryVoltage);

  useEffect(() => {
    const handler = () => {
      setShowBatteryPercent(getShowBatteryPercent());
      setShowBatteryVoltage(getShowBatteryVoltage());
    };
    window.addEventListener(BATTERY_DISPLAY_CHANGE_EVENT, handler);
    return () => window.removeEventListener(BATTERY_DISPLAY_CHANGE_EVENT, handler);
  }, []);

  const batteryMv = health?.radio_stats?.battery_mv;
  const batteryReading = useMemo(() => {
    if (!batteryMv || batteryMv <= 0) return null;
    const pct = mvToPercent(batteryMv);
    const Icon =
      pct >= 80 ? BatteryFull : pct >= 40 ? BatteryMedium : pct >= 15 ? BatteryLow : BatteryWarning;
    const color =
      pct >= 40 ? 'text-status-connected' : pct >= 15 ? 'text-warning' : 'text-destructive';
    return { pct, Icon, color, mv: batteryMv };
  }, [batteryMv]);
  // What the bar shows of it is a setting; the phone's radio panel always has it.
  const batteryInfo = useMemo(() => {
    if ((!showBatteryPercent && !showBatteryVoltage) || !batteryReading) return null;
    const { pct, mv } = batteryReading;
    const label =
      showBatteryPercent && showBatteryVoltage
        ? t('status_battery_percent_and_mv', { pct, mv })
        : showBatteryPercent
          ? t('status_battery_percent', { pct })
          : t('status_battery_mv', { mv });
    return { ...batteryReading, label };
  }, [batteryReading, showBatteryPercent, showBatteryVoltage, t]);

  const radioState =
    health?.radio_state ??
    (health?.radio_initializing
      ? 'initializing'
      : health?.radio_connected
        ? 'connected'
        : 'disconnected');
  const connected = health?.radio_connected ?? false;
  const statusLabel =
    radioState === 'paused'
      ? t('status_radio_paused')
      : radioState === 'connecting'
        ? t('status_radio_connecting')
        : radioState === 'initializing'
          ? t('status_radio_initializing')
          : connected
            ? t('status_radio_ok')
            : t('status_radio_disconnected');
  const [reconnecting, setReconnecting] = useState(false);
  // Track the *effective* theme (follow-os is resolved to original/light) so the
  // header icon matches what the user currently sees rendered.
  const [currentTheme, setCurrentTheme] = useState(getEffectiveTheme);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [pulseEnabled, setPulseEnabled] = useState(getStatusDotPulseEnabled);
  const [pulseKind, setPulseKind] = useState<StatusDotPulseKind | null>(null);

  useEffect(() => {
    const handler = () => setPulseEnabled(getStatusDotPulseEnabled());
    window.addEventListener(STATUS_DOT_PULSE_CHANGE_EVENT, handler);
    return () => window.removeEventListener(STATUS_DOT_PULSE_CHANGE_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!pulseEnabled) {
      setPulseKind(null);
      return;
    }
    let timer: number | null = null;
    const handler = (event: Event) => {
      const kind = (event as CustomEvent<StatusDotPulseKind>).detail;
      setPulseKind(kind);
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        setPulseKind(null);
        timer = null;
      }, STATUS_DOT_PULSE_DURATION_MS);
    };
    window.addEventListener(STATUS_DOT_PULSE_PACKET_EVENT, handler);
    return () => {
      window.removeEventListener(STATUS_DOT_PULSE_PACKET_EVENT, handler);
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [pulseEnabled]);

  useEffect(() => {
    const syncEffective = () => setCurrentTheme(getEffectiveTheme());
    window.addEventListener(THEME_CHANGE_EVENT, syncEffective);

    // When saved theme is "follow-os", OS appearance changes alter the effective
    // theme without firing a THEME_CHANGE_EVENT, so also watch matchMedia.
    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;
    if (mql) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', syncEffective);
      } else if (typeof (mql as MediaQueryList).addListener === 'function') {
        (mql as MediaQueryList).addListener(syncEffective);
      }
    }

    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, syncEffective);
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', syncEffective);
        } else if (typeof (mql as MediaQueryList).removeListener === 'function') {
          (mql as MediaQueryList).removeListener(syncEffective);
        }
      }
    };
  }, []);

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      const result = await api.reconnectRadio();
      if (result.connected) {
        toast.success(t('toast_reconnected'), { description: result.message });
      }
    } catch (err) {
      toast.error(t('toast_reconnection_failed'), {
        description: err instanceof Error ? err.message : t('toast_check_radio_connection'),
      });
    } finally {
      setReconnecting(false);
    }
  };

  const radioIconState: RadioIconState =
    radioState === 'initializing' || radioState === 'connecting'
      ? 'connecting'
      : connected
        ? 'connected'
        : 'disconnected';

  const radioDot = (
    <div
      className={cn(
        'w-2 h-2 rounded-full transition-colors',
        radioState === 'initializing' || radioState === 'connecting'
          ? 'bg-warning'
          : connected
            ? pulseKind
              ? ''
              : 'bg-status-connected shadow-[0_0_6px_hsl(var(--status-connected)/0.5)]'
            : 'bg-status-disconnected'
      )}
      style={connected && pulseKind ? { backgroundColor: pulseColorFor(pulseKind) } : undefined}
      aria-hidden="true"
    />
  );
  const radioStatus = (
    <div
      className={cn(
        'flex items-center gap-1.5',
        topbar && 'h-8 rounded-md border border-border bg-card px-2.5'
      )}
      role="status"
      aria-label={statusLabel}
      data-buddy-anchor={BUDDY_ANCHORS.radio}
    >
      {radioDot}
      {/* Below lg the label is hidden: a shape per state, so the dot's colour
            is not the only cue. */}
      {!topbar && <RadioStateIcon state={radioIconState} />}
      <span className={cn('text-muted-foreground', !topbar && 'hidden lg:inline')}>
        {statusLabel}
      </span>
    </div>
  );
  const repeaterBadge = repeaterArmed && (
    <span
      className="rounded border border-destructive/50 bg-destructive/15 px-1.5 py-0.5 text-tiny font-semibold text-destructive"
      role="status"
      title={t('status_host_repeater_armed_title')}
    >
      {t('status_host_repeater_armed')}
    </span>
  );
  const battery = connected && batteryInfo && (
    <div
      className={cn('flex items-center gap-1', batteryInfo.color)}
      title={t('status_battery_title', {
        pct: batteryInfo.pct,
        voltage: (batteryInfo.mv / 1000).toFixed(2),
      })}
      role="status"
      aria-label={t('a11y_battery_percent', { pct: batteryInfo.pct })}
      data-buddy-anchor={BUDDY_ANCHORS.battery}
    >
      <batteryInfo.Icon className="h-4 w-4" aria-hidden="true" />
      <span className={cn('hidden text-tiny', topbar ? '@min-[36rem]/topbar:inline' : 'sm:inline')}>
        {batteryInfo.label}
      </span>
    </div>
  );
  const nodeKey = config && (
    <span
      className="font-mono text-tiny text-muted-foreground cursor-pointer hover:text-primary transition-colors"
      role="button"
      tabIndex={0}
      onKeyDown={handleKeyboardActivate}
      onClick={() => {
        void copyText(config.public_key).then(
          () => {
            toast.success(t('toast_public_key_copied'));
          },
          () => {}
        );
      }}
      title={config.public_key.toLowerCase()}
      aria-label={t('a11y_copy_public_key')}
    >
      {config.public_key.toLowerCase().slice(0, (config.path_hash_mode + 1) * 2)}
    </span>
  );
  const nodeName = config && (
    <div
      className={cn(
        'hidden items-center gap-2 text-muted-foreground',
        !topbar
          ? 'lg:flex'
          : // With several radios the radio menu already names this one.
            getGatewayContext()?.radio
            ? '@min-[60rem]/topbar:flex'
            : '@min-[46rem]/topbar:flex'
      )}
    >
      <span
        className={cn('text-foreground font-medium', topbar && 'max-w-40 truncate')}
        title={topbar ? config.name : undefined}
      >
        {config.name || t('common_unnamed')}
      </span>
      {nodeKey}
    </div>
  );
  const canReconnect = radioState === 'disconnected' || radioState === 'paused';
  const reconnectLabel = reconnecting
    ? t('status_reconnecting')
    : radioState === 'paused'
      ? t('common_connect')
      : t('common_reconnect');
  const reconnectButton = canReconnect && (
    // A phone shows the icon only: with the label the bar is wider than the
    // screen, which makes the page wider and drops bottom sheets off it.
    <Button
      variant="outline"
      size="2xs"
      onClick={handleReconnect}
      disabled={reconnecting}
      title={radioState === 'paused' ? t('common_connect') : t('common_reconnect')}
      className={cn(
        'shrink-0 px-3 max-sm:px-2 max-sm:inline-flex max-sm:items-center max-sm:justify-center pointer-coarse:min-h-10 pointer-coarse:max-sm:min-w-10 bg-warning/10 border-warning/20 text-warning rounded-md cursor-pointer hover:bg-warning/15 disabled:cursor-not-allowed',
        topbar && 'h-8'
      )}
    >
      <RefreshCw
        className={cn(
          'h-4 w-4',
          topbar ? '@min-[36rem]/topbar:hidden' : 'sm:hidden',
          reconnecting && 'animate-spin'
        )}
        aria-hidden="true"
      />
      <span className={topbar ? '@max-[36rem]/topbar:sr-only' : 'max-sm:sr-only'}>
        {reconnectLabel}
      </span>
    </Button>
  );

  if (topbar) {
    // A container of its own: what fits depends on the sidebar and the chat list
    // column beside it, not on the window. The search gives way first; a narrow
    // bar also drops the node name, then the traffic graph and the battery's
    // figures. The bar is lifted only while one of its menus is open: older
    // browsers make a container a stacking context, and the page would then cover
    // the menu.
    return (
      <header className="app-statusbar app-topbar @container/topbar relative grid h-11 shrink-0 grid-cols-[minmax(max-content,1fr)_minmax(2.25rem,26.25rem)_minmax(max-content,1fr)] items-center gap-3 px-4 text-xs has-aria-expanded:z-40">
        <div className="flex items-center gap-3">
          {radioStatus}
          <HeaderRadioMenu align="left" />
          <ViewpointSwitch align="left" />
          {battery}
          {reconnectButton}
        </div>
        <TopBarSearch />
        <div className="flex items-center justify-end gap-3">
          <LivePacketSparkline className="hidden items-center gap-1.5 @min-[36rem]/topbar:flex" />
          {repeaterBadge}
          <SoundscapeMenu />
          <ReportButton />
          {nodeName}
        </div>
      </header>
    );
  }

  if (variant === 'phonebar') {
    // A container, as the top bar is: a narrow phone drops the repeater badge,
    // which the panel has too, and then the radio state shortens. With the radio
    // switcher or the report button there is room for less.
    const crowded = reportButtonOn || getGatewayContext()?.page === 'workspace';
    return (
      <header className="app-statusbar app-phonebar @container/phonebar relative flex h-14 shrink-0 items-center gap-1.5 border-b border-border px-1.5 text-xs has-aria-expanded:z-40">
        <h1 className="sr-only">{brandName?.trim() || 'RTFM-EV'}</h1>
        {onMenuClick && <PhoneMenuButton onClick={onMenuClick} unread={chatsUnread} />}
        <Popover className="relative min-w-0">
          <PopoverTrigger
            aria-label={statusLabel}
            title={statusLabel}
            data-buddy-anchor={`${BUDDY_ANCHORS.radio} ${BUDDY_ANCHORS.battery}`}
            className="flex h-10 max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-background px-2.5 text-compact text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring aria-expanded:text-foreground [&>div]:shrink-0"
          >
            {radioDot}
            <span className="truncate">{statusLabel}</span>
            {connected && batteryInfo && (
              <batteryInfo.Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  crowded && 'hidden @min-[21rem]/phonebar:block',
                  batteryInfo.color
                )}
                aria-hidden="true"
              />
            )}
            <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
          </PopoverTrigger>
          <PopoverContent
            aria-label={t('status_radio_details')}
            className="left-0 mt-2 w-72 max-w-[calc(100vw-4rem)] space-y-3 bg-card p-3 text-compact"
          >
            <div className="flex min-h-6 items-center gap-2">
              {radioDot}
              <span className="flex-1 font-medium text-foreground" role="status">
                {statusLabel}
              </span>
              {repeaterBadge}
            </div>
            {config && (
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {config.name || t('common_unnamed')}
                </span>
                {nodeKey}
              </div>
            )}
            {connected && batteryReading && (
              <div
                className="flex items-center gap-2 text-foreground"
                role="status"
                aria-label={t('a11y_battery_percent', { pct: batteryReading.pct })}
              >
                <batteryReading.Icon
                  className={cn('h-4 w-4', batteryReading.color)}
                  aria-hidden="true"
                />
                {t('status_battery_percent_and_mv', {
                  pct: batteryReading.pct,
                  mv: batteryReading.mv,
                })}
              </div>
            )}
            <LivePacketSparkline className="flex items-center gap-2" />
            {canReconnect && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleReconnect}
                disabled={reconnecting}
                className="h-10 w-full gap-2 border-warning/20 bg-warning/10 text-warning hover:bg-warning/15 hover:text-warning"
              >
                <RefreshCw
                  className={cn('h-4 w-4', reconnecting && 'animate-spin')}
                  aria-hidden="true"
                />
                {reconnectLabel}
              </Button>
            )}
            <div className="flex items-center justify-between border-t border-border pt-2">
              <span className="text-muted-foreground">{t('soundscape_title')}</span>
              <SoundscapeMenu />
            </div>
          </PopoverContent>
        </Popover>
        <HeaderRadioMenu align="left" compact />
        <ViewpointSwitch align="left" compact />
        {repeaterBadge && (
          <div
            className={cn(
              'hidden shrink-0',
              crowded ? '@min-[29rem]/phonebar:block' : '@min-[22rem]/phonebar:block'
            )}
          >
            {repeaterBadge}
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center">
          <ReportButton />
          <LiveDot className={cn('mx-2', crowded && 'hidden @min-[21rem]/phonebar:block')} />
          {onChatsClick && <PhoneChatsButton onClick={onChatsClick} unread={chatsUnread} />}
          <Button
            variant="ghost"
            size="icon"
            type="button"
            onClick={openCommandPalette}
            className="size-11 text-muted-foreground hover:text-foreground"
            title={t('nav_search_anything')}
            aria-label={t('nav_search_anything')}
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Search className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>
      </header>
    );
  }

  return (
    <header
      // Touch: the buttons' own 40px hit areas replace the gaps and side padding.
      className="app-statusbar flex items-center gap-2 text-xs sm:gap-3 px-4 py-2.5 bg-card border-b border-border pointer-coarse:gap-0 pointer-coarse:px-0.5 pointer-coarse:py-[5px]"
    >
      {/* Mobile menu button - only visible on small screens */}
      {onMenuClick && (
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onMenuClick}
          className="md:hidden text-muted-foreground hover:text-foreground pointer-coarse:inline-flex pointer-coarse:shrink-0 pointer-coarse:size-10 pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:md:hidden"
          aria-label={t('a11y_open_menu')}
          data-buddy-anchor={BUDDY_ANCHORS.menu}
        >
          <Menu className="h-4 w-4" />
        </Button>
      )}

      {/* The brand takes what is left, so on a phone it gives way first; with
          too little room for the name, only the logo stays. */}
      <h1 className="text-base font-semibold tracking-tight @container min-w-0 flex-1 basis-0 overflow-hidden text-foreground flex items-center gap-1.5 @max-[4rem]:[&>span]:hidden">
        <AppBrand brandName={brandName} brandHidden={brandHidden} brandIcon={brandIcon} />
      </h1>

      <LivePacketSparkline className="hidden lg:flex items-center gap-1.5" />

      {radioStatus}
      {repeaterBadge}
      {battery}
      {nodeName}
      {reconnectButton}
      {/* Multi-radio mode only. */}
      <HeaderRadioMenu />
      <ViewpointSwitch />
      <SoundscapeMenu />
      {/* Renders nothing unless switched on in Settings > About. */}
      <ReportButton />
      {/* The palette also opens on Ctrl+K; phones have no room for this. */}
      <Button
        variant="ghost"
        size="icon-xs"
        type="button"
        onClick={openCommandPalette}
        className="hidden md:inline-flex text-muted-foreground hover:text-foreground pointer-coarse:shrink-0 pointer-coarse:size-10"
        title={t('nav_search_anything')}
        aria-label={t('nav_search_anything')}
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search className="h-4 w-4" aria-hidden="true" />
      </Button>
      {onOpenChatWindow && (
        <Button
          variant="ghost"
          size="icon-xs"
          type="button"
          onClick={onOpenChatWindow}
          className="text-muted-foreground hover:text-foreground pointer-coarse:inline-flex pointer-coarse:shrink-0 pointer-coarse:size-10 pointer-coarse:items-center pointer-coarse:justify-center"
          title={t('popout_open_chat_window_title')}
          aria-label={t('popout_open_chat_window')}
        >
          <MessagesSquare className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
      <button
        onClick={onSettingsClick}
        data-buddy-anchor={BUDDY_ANCHORS.update}
        className={cn(
          'relative min-w-0 px-3 py-1.5 pointer-coarse:min-h-10 pointer-coarse:px-2 rounded-md text-xs cursor-pointer transition-colors',
          settingsMode
            ? 'bg-status-connected/15 border border-status-connected/30 text-status-connected hover:bg-status-connected/25'
            : 'bg-secondary border border-border text-muted-foreground hover:bg-accent hover:text-foreground'
        )}
      >
        <span className="block truncate">
          {settingsMode ? t('common_back') : t('nav_settings_heading')}
        </span>
        {updateStatus?.update_available ? (
          <span
            aria-label={t('a11y_update_available')}
            className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-primary"
          />
        ) : null}
      </button>
      <HeaderLanguageMenu />
      <button
        onClick={onOpenThemeSettings ?? (() => setThemeModalOpen(true))}
        className="p-0.5 text-muted-foreground hover:text-foreground transition-colors rounded-sm pointer-coarse:inline-flex pointer-coarse:shrink-0 pointer-coarse:size-10 pointer-coarse:items-center pointer-coarse:justify-center"
        title={t('a11y_open_theme_settings')}
        aria-label={t('a11y_open_theme_settings')}
        data-buddy-anchor={BUDDY_ANCHORS.theme}
      >
        {currentTheme === 'light' ? (
          <Moon className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Sun className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
      {!onOpenThemeSettings && (
        <ThemeSettingsDialog open={themeModalOpen} onOpenChange={setThemeModalOpen} />
      )}
    </header>
  );
});
