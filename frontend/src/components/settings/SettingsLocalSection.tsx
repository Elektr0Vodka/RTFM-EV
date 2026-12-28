import { useState, useRef } from 'react';
import { toast } from '../ui/sonner';
import { api } from '../../api';
import { DEFAULT_SOUND_EVENTS } from '../../lib/soundEvents';
import { useSoundSettings } from '../../hooks/useSharedSettings';
import { noteUserChange, writeOwnSounds } from '../../utils/sharedSettings';
import { EventSoundSettings } from './EventSoundSettings';
import { useT } from '../../i18n';
import type { AppSettings, AppSettingsUpdate, Channel, Contact, SoundEvents } from '../../types';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../../types';
import { contactTypeLabel } from '../ContactInfoBody';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { SettingsBlock } from './SettingsBlock';
import { SettingsScopeBadge } from './SettingsScopeBadge';
import { AccessibilitySettings } from './AccessibilitySettings';
import { ListRailSettings } from './ListRailSettings';
import { ChatListSettings } from './ChatListSettings';
import { CollapsedSidebarSettings } from './CollapsedSidebarSettings';
import { DistressAlertSettings } from './DistressAlertSettings';
import { LinkPreviewSiteList } from './LinkPreviewSiteList';
import { NodeWatchSettings } from '../nodeWatch/NodeWatchSettings';
import { cn } from '../../lib/utils';
import {
  captureLastViewedConversationFromHash,
  getReopenLastConversationEnabled,
  setReopenLastConversationEnabled,
} from '../../utils/lastViewedConversation';
import { ThemeSelector } from './ThemeSelector';
import { MadeThemes } from '../themeEditor/MadeThemes';
import { SharedSettingsPanel } from './SharedSettingsPanel';
import { ThisDeviceOnly } from './ThisDeviceOnly';
import { CrtEffects } from './CrtEffects';
import { WinterSettings } from './WinterSettings';
import { CockpitSettingsPanel } from '../../cockpit/CockpitSettingsPanel';
import { EventMarksSettings } from '../eventLog/EventMarksSettings';
import { BuddySettings, WhatsNewSetting } from './BuddySettings';
import { BrandingSettings } from './BrandingSettings';
import { LanguageSelector } from './LanguageSelector';
import { getLocalLabel, setLocalLabel, type LocalLabel } from '../../utils/localLabel';
import { getAuthRedirectUrl, setAuthRedirectUrl } from '../../utils/authRedirect';
import {
  DISTANCE_UNIT_LABELS,
  DISTANCE_UNITS,
  setSavedDistanceUnit,
} from '../../utils/distanceUnits';
import { useDistanceUnit } from '../../contexts/DistanceUnitContext';
import {
  COORDINATE_FORMATS,
  setSavedCoordinateFormat,
  useCoordinateFormat,
  type CoordinateFormat,
} from '../../utils/coordinateFormat';
import { useRichPayloads } from '../../contexts/RichPayloadContext';
import { setSavedRenderRichPayloads } from '../../utils/richPayloadPreference';
import { usePathHopWidth } from '../../contexts/PathHopWidthContext';
import { setSavedShowPathHopWidth } from '../../utils/pathHopWidthPreference';
import { useLocationPreview } from '../../contexts/LocationPreviewContext';
import { setSavedLocationMapPreview } from '../../utils/locationPreviewPreference';
import { setSavedSmazIndicator, useSmazIndicator } from '../../utils/smazIndicatorPreference';
import {
  setSavedSplitGrouping,
  setSavedSplitGroupingBare,
  useSplitGrouping,
  useSplitGroupingBare,
} from '../../utils/splitMessages';
import {
  setSavedChatMarkup,
  setSavedReplyQuote,
  useChatMarkup,
  useReplyQuote,
} from '../../utils/chatMarkupPreference';
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_SLIDER_STEP,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  getSavedFontScale,
  setSavedFontScale,
} from '../../utils/fontScale';
import { getAutoFocusInputEnabled, setAutoFocusInputEnabled } from '../../utils/autoFocusInput';
import {
  getTextReplaceEnabled,
  setTextReplaceEnabled as saveTextReplaceEnabled,
  getTextReplaceMapJson,
  setTextReplaceMapJson,
  DEFAULT_MAP_JSON,
} from '../../utils/textReplace';
import {
  BATTERY_DISPLAY_CHANGE_EVENT,
  getShowBatteryPercent,
  setShowBatteryPercent as saveBatteryPercent,
  getShowBatteryVoltage,
  setShowBatteryVoltage as saveBatteryVoltage,
} from '../../utils/batteryDisplay';
import {
  STATUS_DOT_PULSE_CHANGE_EVENT,
  getStatusDotPulseEnabled,
  setStatusDotPulseEnabled as saveStatusDotPulse,
} from '../../utils/statusDotPulse';
import { Select } from '../ui/select';
import { Textarea } from '../ui/textarea';
import { ThemePreview } from './local/ThemePreview';
import { PushDeviceManagement } from './local/PushDeviceManagement';

/** Resolve a state key like "contact-abc123" or "channel-def456" to a display name. */
const COORDINATE_FORMAT_LABEL_KEYS: Record<CoordinateFormat, string> = {
  decimal: 'settings_coordinate_format_decimal',
  dms: 'settings_coordinate_format_dms',
  mgrs: 'settings_coordinate_format_mgrs',
};

export function SettingsLocalSection({
  onLocalLabelChange,
  contacts,
  channels,
  className,
  appSettings,
  onSaveAppSettings,
  newNodeNotificationsSupported,
  newNodeNotificationsPermission,
  newNodeNotificationsEnabled,
  newNodeNotificationTypes,
  onSetNewNodeNotificationsEnabled,
  onSetNewNodeNotificationType,
  onOpenBotLists,
  onOpenContactInfo,
  onOpenWatches,
}: {
  onLocalLabelChange?: (label: LocalLabel) => void;
  contacts?: Contact[];
  channels?: Channel[];
  className?: string;
  appSettings?: AppSettings | null;
  onSaveAppSettings?: (update: AppSettingsUpdate) => void;
  newNodeNotificationsSupported?: boolean;
  newNodeNotificationsPermission?: NotificationPermission | 'unsupported';
  newNodeNotificationsEnabled?: boolean;
  newNodeNotificationTypes?: number[];
  onSetNewNodeNotificationsEnabled?: (enabled: boolean) => Promise<void>;
  onSetNewNodeNotificationType?: (type: number, checked: boolean) => void;
  /** Opens the Bot lists tab of the Spam Guard page. */
  onOpenBotLists?: () => void;
  /** Opens a node's contact page (Node watch list). */
  onOpenContactInfo?: (publicKey: string, name: string) => void;
  /** Opens the Watches page, where the watched nodes are listed and managed. */
  onOpenWatches?: () => void;
}) {
  const t = useT();
  const { distanceUnit, setDistanceUnit } = useDistanceUnit();
  const coordinateFormat = useCoordinateFormat();
  const { renderRichPayloads, setRenderRichPayloads } = useRichPayloads();
  const { showPathHopWidth, setShowPathHopWidth } = usePathHopWidth();
  const showSmazIndicator = useSmazIndicator();
  const splitGrouping = useSplitGrouping();
  const splitGroupingBare = useSplitGroupingBare();
  const renderChatMarkup = useChatMarkup();
  const replyQuote = useReplyQuote();
  const { showLocationPreview, setShowLocationPreview } = useLocationPreview();
  const [reopenLastConversation, setReopenLastConversation] = useState(
    getReopenLastConversationEnabled
  );
  const [localLabelText, setLocalLabelText] = useState(() => getLocalLabel().text);
  const [localLabelColor, setLocalLabelColor] = useState(() => getLocalLabel().color);
  const [authRedirectUrl, setAuthRedirectUrlText] = useState(getAuthRedirectUrl);
  const [authRedirectInvalid, setAuthRedirectInvalid] = useState(false);
  const [autoFocusInput, setAutoFocusInput] = useState(getAutoFocusInputEnabled);
  const [batteryPercent, setBatteryPercent] = useState(getShowBatteryPercent);
  const [batteryVoltage, setBatteryVoltage] = useState(getShowBatteryVoltage);
  const [statusDotPulse, setStatusDotPulse] = useState(getStatusDotPulseEnabled);
  const [textReplaceEnabled, setTextReplaceEnabled] = useState(getTextReplaceEnabled);
  const [textReplaceJson, setTextReplaceJson] = useState(getTextReplaceMapJson);
  const [textReplaceError, setTextReplaceError] = useState<string | null>(null);
  const [fontScale, setFontScale] = useState(getSavedFontScale);
  const [fontScaleSlider, setFontScaleSlider] = useState(getSavedFontScale);
  const [fontScaleInput, setFontScaleInput] = useState(() => String(getSavedFontScale()));

  // Event-sound settings controls (the rows themselves are EventSoundSettings).
  const soundFileRef = useRef<HTMLInputElement>(null);
  const [soundUploadBusy, setSoundUploadBusy] = useState(false);
  const sounds = useSoundSettings(appSettings);
  const soundEvents = sounds.events;

  /** To this browser when it keeps its own sounds, else to the server for all of them. */
  const saveSounds = (update: Pick<AppSettingsUpdate, 'sound_events' | 'mention_sound_volume'>) => {
    if (!sounds.own) {
      void onSaveAppSettings?.(update);
      noteUserChange('sounds');
      return;
    }
    const { sound_events, mention_sound_volume } = update;
    writeOwnSounds({
      ...(sound_events && { events: JSON.stringify(sound_events) }),
      ...(mention_sound_volume !== undefined && { volume: String(mention_sound_volume) }),
    });
  };

  const handleMentionSoundFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 256 * 1024) {
      toast.error(t('settings_mention_sound_too_large'));
      return;
    }
    setSoundUploadBusy(true);
    try {
      await api.uploadMentionSound(file);
      // As the server does: the events the one sound covered take the upload.
      const custom = { choice: 'custom' };
      saveSounds({
        sound_events: {
          ...soundEvents,
          dm: { ...soundEvents.dm, ...custom },
          mention: { ...soundEvents.mention, ...custom },
          room: { ...soundEvents.room, ...custom },
        },
      });
      // The upload also switched the shared sounds to it; this browser has its own.
      if (sounds.own) void onSaveAppSettings?.({ sound_events: appSettings?.sound_events });
    } catch (err) {
      toast.error(t('settings_mention_sound_upload_error'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSoundUploadBusy(false);
    }
  };

  const handleRemoveMentionSound = async () => {
    try {
      await api.deleteMentionSound();
      const events = { ...soundEvents };
      for (const id of Object.keys(events) as (keyof SoundEvents)[]) {
        if (events[id].choice === 'custom') {
          const choice = DEFAULT_SOUND_EVENTS[id].choice;
          events[id] = { ...events[id], choice } as SoundEvents['mention'];
        }
      }
      saveSounds({ sound_events: events });
    } catch {
      toast.error(t('settings_mention_sound_upload_error'));
    }
  };

  const commitFontScale = (nextScale: number) => {
    const normalized = setSavedFontScale(nextScale);
    setFontScale(normalized);
    setFontScaleSlider(normalized);
    setFontScaleInput(String(normalized));
  };

  const restoreFontScaleInput = () => {
    setFontScaleInput(String(fontScale));
  };

  const handleSliderChange = (nextScale: number) => {
    setFontScaleSlider(nextScale);
    setFontScaleInput(String(nextScale));
  };

  const handleSliderCommit = (nextScale: number) => {
    commitFontScale(nextScale);
  };

  const handleToggleReopenLastConversation = (enabled: boolean) => {
    setReopenLastConversation(enabled);
    setReopenLastConversationEnabled(enabled);
    if (enabled) {
      captureLastViewedConversationFromHash();
    }
  };

  return (
    <div className={className}>
      <SettingsBlock id="language">
        <div className="space-y-1">
          <h3 className="text-base font-semibold tracking-tight">{t('settings_language')}</h3>
          <LanguageSelector />
        </div>
      </SettingsBlock>

      <SettingsBlock id="shared-settings">
        <SharedSettingsPanel />
      </SettingsBlock>

      <SettingsBlock id="theme">
        <div className="space-y-1">
          <h3 className="text-base font-semibold tracking-tight">{t('settings_customisation')}</h3>
          <ThemeSelector />
          <MadeThemes />
          {/* CRT phosphor colours are themes in the selector above; the CRT screen
              effects (universal overlay) toggle here. */}
          <CrtEffects />
          {/* Desktop buddy: always under Windows 95, elsewhere once Windows 95 was used. */}
          <BuddySettings />
          <WhatsNewSetting />
          <ThemePreview className="mt-6" />
        </div>
      </SettingsBlock>

      <SettingsBlock id="winter">
        <div className="space-y-2">
          <h3 className="text-base font-semibold tracking-tight">{t('winter_heading')}</h3>
          <WinterSettings />
        </div>
      </SettingsBlock>

      <SettingsBlock id="cockpit">
        <div className="space-y-2">
          <h3 className="text-base font-semibold tracking-tight">{t('cockpit_set_heading')}</h3>
          <CockpitSettingsPanel />
        </div>
      </SettingsBlock>

      <SettingsBlock id="event-marks">
        <EventMarksSettings />
      </SettingsBlock>

      <SettingsBlock id="branding">
        <BrandingSettings
          appSettings={appSettings ?? null}
          onSave={(update) => onSaveAppSettings?.(update)}
        />
      </SettingsBlock>

      <SettingsBlock id="local-label">
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_local_label_heading')}
          </h3>
          <div className="flex items-center gap-2">
            <Input
              value={localLabelText}
              onChange={(e) => {
                const text = e.target.value;
                setLocalLabelText(text);
                setLocalLabel(text, localLabelColor);
                onLocalLabelChange?.({ text, color: localLabelColor });
              }}
              placeholder={t('settings_local_label_placeholder')}
              aria-label={t('settings_local_label_text_aria')}
              className="flex-1"
            />
            <input
              type="color"
              value={localLabelColor}
              onChange={(e) => {
                const color = e.target.value;
                setLocalLabelColor(color);
                setLocalLabel(localLabelText, color);
                onLocalLabelChange?.({ text: localLabelText, color });
              }}
              aria-label={t('settings_local_label_color_aria')}
              className="w-10 h-9 rounded border border-input cursor-pointer bg-transparent p-0.5"
            />
          </div>
          <p className="text-compact text-muted-foreground">
            {t('settings_local_label_description')}
          </p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="auth-redirect">
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_auth_redirect_heading')}
          </h3>
          <Input
            value={authRedirectUrl}
            onChange={(e) => {
              const url = e.target.value;
              setAuthRedirectUrlText(url);
              setAuthRedirectInvalid(!setAuthRedirectUrl(url));
            }}
            placeholder={t('settings_auth_redirect_placeholder')}
            aria-label={t('settings_auth_redirect_aria')}
            aria-invalid={authRedirectInvalid}
            className={authRedirectInvalid ? 'border-destructive' : undefined}
          />
          {authRedirectInvalid && (
            <p role="alert" className="text-xs text-destructive">
              {t('settings_auth_redirect_invalid')}
            </p>
          )}
          <p className="text-compact text-muted-foreground">
            {t('settings_auth_redirect_description')}
          </p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="units-formats">
        <div className="space-y-3">
          <Label htmlFor="distance-units">{t('settings_distance_units_label')}</Label>
          <Select
            id="distance-units"
            value={distanceUnit}
            onChange={(event) => {
              const nextUnit = event.target.value as (typeof DISTANCE_UNITS)[number];
              setSavedDistanceUnit(nextUnit);
              setDistanceUnit(nextUnit);
            }}
          >
            {DISTANCE_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {DISTANCE_UNIT_LABELS[unit]}
              </option>
            ))}
          </Select>
          <p className="text-compact text-muted-foreground">
            {t('settings_distance_units_description')}
          </p>
        </div>

        <div className="space-y-3">
          <Label htmlFor="coordinate-format">{t('settings_coordinate_format_label')}</Label>
          <Select
            id="coordinate-format"
            value={coordinateFormat}
            onChange={(event) => setSavedCoordinateFormat(event.target.value as CoordinateFormat)}
          >
            {COORDINATE_FORMATS.map((format) => (
              <option key={format} value={format}>
                {t(COORDINATE_FORMAT_LABEL_KEYS[format])}
              </option>
            ))}
          </Select>
          <p className="text-compact text-muted-foreground">
            {t('settings_coordinate_format_description')}
          </p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="date-time-format">
        <div className="space-y-3">
          <Label htmlFor="date-time-format">{t('settings_date_time_format_label')}</Label>
          <Select
            id="date-time-format"
            value={appSettings?.date_time_format ?? 'auto'}
            onChange={(event) =>
              onSaveAppSettings?.({
                date_time_format: event.target.value as 'auto' | '12h_mdy' | '24h_dmy',
              })
            }
          >
            <option value="auto">{t('settings_date_time_format_auto')}</option>
            <option value="12h_mdy">{t('settings_date_time_format_12h_mdy')}</option>
            <option value="24h_dmy">{t('settings_date_time_format_24h_dmy')}</option>
          </Select>
          <p className="text-compact text-muted-foreground">
            {t('settings_date_time_format_description')}
          </p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="chat-display">
        <div className="space-y-2">
          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="reopen-last"
              checked={reopenLastConversation}
              onCheckedChange={(checked) => handleToggleReopenLastConversation(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="reopen-last">{t('settings_reopen_last_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_reopen_last_description')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="auto-focus-input"
              checked={autoFocusInput}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setAutoFocusInput(v);
                setAutoFocusInputEnabled(v);
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="auto-focus-input">{t('settings_auto_focus_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_auto_focus_description')}
              </p>
            </div>
          </div>

          {/* eslint-disable i18next/no-literal-string -- illustrative code samples, not product copy */}
          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="render-rich-payloads"
              checked={renderRichPayloads}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setRenderRichPayloads(v);
                setSavedRenderRichPayloads(v);
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="render-rich-payloads">
                {t('settings_render_rich_payloads_label')}
              </Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_render_rich_payloads_desc_1')}{' '}
                <code className="text-xs">g:abc123</code>{' '}
                {t('settings_render_rich_payloads_desc_2')}{' '}
                <code className="text-xs">r:1a2b:05</code>
                {t('settings_render_rich_payloads_desc_3')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="show-path-hop-width"
              checked={showPathHopWidth}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setShowPathHopWidth(v);
                setSavedShowPathHopWidth(v);
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="show-path-hop-width">{t('settings_path_hop_width_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_path_hop_width_desc_1')} <code className="text-xs">(2 · 2B)</code>{' '}
                {t('settings_path_hop_width_desc_2')}
              </p>
            </div>
          </div>
          {/* eslint-enable i18next/no-literal-string */}

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="chat-markup"
              checked={renderChatMarkup}
              onCheckedChange={(checked) => setSavedChatMarkup(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="chat-markup">{t('settings_chat_markup_label')}</Label>
              <p className="text-compact text-muted-foreground">{t('settings_chat_markup_desc')}</p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="reply-quote"
              checked={replyQuote}
              onCheckedChange={(checked) => setSavedReplyQuote(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="reply-quote">{t('settings_reply_quote_label')}</Label>
              <p className="text-compact text-muted-foreground">{t('settings_reply_quote_desc')}</p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="smaz-indicator"
              checked={showSmazIndicator}
              onCheckedChange={(checked) => setSavedSmazIndicator(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="smaz-indicator">{t('settings_smaz_indicator_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_smaz_indicator_desc')}
              </p>
            </div>
          </div>

          <div className="space-y-3 rounded-md border border-border/60 p-3">
            <div className="flex items-start gap-3">
              <Checkbox
                id="split-grouping"
                checked={splitGrouping}
                onCheckedChange={(checked) => setSavedSplitGrouping(checked === true)}
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor="split-grouping">{t('settings_split_grouping_label')}</Label>
                <p className="text-compact text-muted-foreground">
                  {t('settings_split_grouping_desc')}
                </p>
              </div>
            </div>
            <div className="ml-7 flex items-start gap-3">
              <Checkbox
                id="split-grouping-bare"
                checked={splitGroupingBare}
                disabled={!splitGrouping}
                onCheckedChange={(checked) => setSavedSplitGroupingBare(checked === true)}
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor="split-grouping-bare">
                  {t('settings_split_grouping_bare_label')}
                </Label>
                <p className="text-compact text-muted-foreground">
                  {t('settings_split_grouping_bare_desc')}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="location-map-preview"
              checked={showLocationPreview}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setShowLocationPreview(v);
                setSavedLocationMapPreview(v);
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="location-map-preview">{t('settings_location_preview_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_location_preview_desc')}
              </p>
            </div>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="status-display">
        <div className="space-y-2">
          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="battery-percent"
              checked={batteryPercent}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setBatteryPercent(v);
                saveBatteryPercent(v);
                window.dispatchEvent(new Event(BATTERY_DISPLAY_CHANGE_EVENT));
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="battery-percent">{t('settings_battery_percent_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_battery_percent_description')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="battery-voltage"
              checked={batteryVoltage}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setBatteryVoltage(v);
                saveBatteryVoltage(v);
                window.dispatchEvent(new Event(BATTERY_DISPLAY_CHANGE_EVENT));
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="battery-voltage">{t('settings_battery_voltage_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_battery_voltage_description')}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-border/60 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="battery-chemistry">{t('settings_battery_chemistry_label')}</Label>
              <SettingsScopeBadge scope="server" />
            </div>
            <Select
              id="battery-chemistry"
              value={appSettings?.battery_chemistry ?? 'lipo'}
              onChange={(event) =>
                onSaveAppSettings?.({
                  battery_chemistry: event.target.value as 'lipo' | 'lifepo4' | 'lipo_hv' | 'nmc',
                })
              }
            >
              <option value="lipo">{t('settings_battery_chemistry_lipo')}</option>
              <option value="lifepo4">{t('settings_battery_chemistry_lifepo4')}</option>
              <option value="lipo_hv">{t('settings_battery_chemistry_lipo_hv')}</option>
              <option value="nmc">{t('settings_battery_chemistry_nmc')}</option>
            </Select>
            <p className="text-compact text-muted-foreground">
              {t('settings_battery_chemistry_description')}
            </p>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="status-dot-pulse"
              checked={statusDotPulse}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setStatusDotPulse(v);
                saveStatusDotPulse(v);
                window.dispatchEvent(new Event(STATUS_DOT_PULSE_CHANGE_EVENT));
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="status-dot-pulse">{t('settings_status_dot_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_status_dot_description')}
              </p>
            </div>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="mention-sound">
        <div className="space-y-2">
          <div className="flex justify-end">
            <ThisDeviceOnly
              setting="sounds"
              values={() => ({
                events: JSON.stringify(soundEvents),
                volume: String(sounds.volume),
              })}
            />
          </div>
          <EventSoundSettings
            events={soundEvents}
            volume={sounds.volume}
            custom={appSettings?.mention_sound_custom ?? null}
            onChange={(sound_events) => saveSounds({ sound_events })}
          />

          <div className="space-y-3 rounded-md border border-border/60 p-3">
            <div className="flex items-center gap-2">
              <Label htmlFor="mention-sound-volume" className="w-20 shrink-0">
                {t('settings_mention_sound_volume_label')}
              </Label>
              <input
                id="mention-sound-volume"
                type="range"
                min={0}
                max={100}
                value={sounds.volume}
                onChange={(e) => saveSounds({ mention_sound_volume: Number(e.target.value) })}
                className="flex-1"
              />
              <span className="w-8 text-right text-sm text-muted-foreground">{sounds.volume}</span>
            </div>

            <div className="space-y-1">
              <Label>{t('settings_mention_sound_custom_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {appSettings?.mention_sound_custom
                  ? appSettings.mention_sound_custom.filename
                  : t('settings_mention_sound_custom_none')}
              </p>
              <div className="flex gap-2 pt-1">
                <input
                  ref={soundFileRef}
                  type="file"
                  accept=".mp3,.wav,.ogg,.m4a,.aac,audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleMentionSoundFile(file);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={soundUploadBusy}
                  onClick={() => soundFileRef.current?.click()}
                >
                  {appSettings?.mention_sound_custom
                    ? t('settings_mention_sound_custom_replace')
                    : t('settings_mention_sound_custom_upload')}
                </Button>
                {appSettings?.mention_sound_custom ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleRemoveMentionSound()}
                  >
                    {t('settings_mention_sound_custom_remove')}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="distress-alerts">
        <DistressAlertSettings />
      </SettingsBlock>

      <SettingsBlock id="node-watch">
        <NodeWatchSettings onOpenContactInfo={onOpenContactInfo} onOpenWatches={onOpenWatches} />
      </SettingsBlock>

      <SettingsBlock id="new-node-notifications">
        <div className="space-y-2">
          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="new-node-notifications-enabled"
              checked={newNodeNotificationsEnabled ?? false}
              onCheckedChange={(checked) =>
                void onSetNewNodeNotificationsEnabled?.(checked === true)
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="new-node-notifications-enabled">
                {t('settings_new_node_notifications_enable_label')}
              </Label>
              <p className="text-compact text-muted-foreground">
                {newNodeNotificationsSupported === false
                  ? t('settings_new_node_notifications_unsupported_desc')
                  : newNodeNotificationsPermission === 'denied'
                    ? t('settings_new_node_notifications_denied_desc')
                    : t('settings_new_node_notifications_enable_desc')}
              </p>
            </div>
          </div>

          {newNodeNotificationsEnabled ? (
            <div className="space-y-2 rounded-md border border-border/60 p-3">
              <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('settings_new_node_notifications_types_label')}
              </span>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {[
                  CONTACT_TYPE_CLIENT,
                  CONTACT_TYPE_REPEATER,
                  CONTACT_TYPE_ROOM,
                  CONTACT_TYPE_SENSOR,
                ].map((type) => (
                  <div key={type} className="flex items-center gap-2">
                    <Checkbox
                      id={`new-node-notifications-type-${type}`}
                      checked={newNodeNotificationTypes?.includes(type) ?? false}
                      onCheckedChange={(checked) =>
                        onSetNewNodeNotificationType?.(type, checked === true)
                      }
                    />
                    <Label htmlFor={`new-node-notifications-type-${type}`} className="font-normal">
                      {contactTypeLabel(type, t)}
                    </Label>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </SettingsBlock>

      <SettingsBlock id="chat-parsing">
        <div className="space-y-2">
          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="chat-linkify-urls"
              checked={appSettings?.chat_linkify_urls ?? true}
              onCheckedChange={(checked) =>
                onSaveAppSettings?.({ chat_linkify_urls: checked === true })
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="chat-linkify-urls">{t('settings_chat_linkify_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_chat_linkify_desc')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="chat-url-previews"
              checked={appSettings?.chat_url_previews ?? false}
              onCheckedChange={(checked) =>
                onSaveAppSettings?.({ chat_url_previews: checked === true })
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="chat-url-previews">{t('settings_chat_url_previews_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_chat_url_previews_desc')}
              </p>
              {appSettings?.chat_url_previews && <LinkPreviewSiteList />}
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="chat-parse-pubkeys"
              checked={appSettings?.chat_parse_pubkeys ?? false}
              onCheckedChange={(checked) =>
                onSaveAppSettings?.({ chat_parse_pubkeys: checked === true })
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="chat-parse-pubkeys">{t('settings_chat_parse_pubkeys_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_chat_parse_pubkeys_desc')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="chat-parse-coordinates"
              checked={appSettings?.chat_parse_coordinates ?? false}
              onCheckedChange={(checked) =>
                onSaveAppSettings?.({ chat_parse_coordinates: checked === true })
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="chat-parse-coordinates">
                {t('settings_chat_parse_coordinates_label')}
              </Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_chat_parse_coordinates_desc')}
              </p>
            </div>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="spam-guard">
        <div className="space-y-2">
          <div className="space-y-3 rounded-md border border-border/60 p-3">
            <div className="flex items-start gap-3">
              <Checkbox
                id="spam-guard-enabled"
                checked={appSettings?.spam_guard_enabled ?? false}
                onCheckedChange={(checked) =>
                  onSaveAppSettings?.({ spam_guard_enabled: checked === true })
                }
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor="spam-guard-enabled">{t('settings_spam_guard_enabled_label')}</Label>
                <p className="text-compact text-muted-foreground">
                  {t('settings_spam_guard_enabled_desc')}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Checkbox
                id="spam-guard-hide"
                checked={appSettings?.hide_spam ?? false}
                disabled={!(appSettings?.spam_guard_enabled ?? false)}
                onCheckedChange={(checked) => onSaveAppSettings?.({ hide_spam: checked === true })}
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor="spam-guard-hide">{t('settings_spam_guard_hide_label')}</Label>
                <p className="text-compact text-muted-foreground">
                  {t('settings_spam_guard_hide_desc')}
                </p>
              </div>
            </div>
          </div>

          {onOpenBotLists && (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-border/60 p-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-sm font-semibold">{t('settings_bot_lists_heading')}</div>
                <p className="text-compact text-muted-foreground">
                  {t('settings_bot_lists_moved')}
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={onOpenBotLists}>
                {t('settings_bot_lists_open')}
              </Button>
            </div>
          )}
        </div>
      </SettingsBlock>

      <SettingsBlock id="text-replace">
        <div className="rounded-md border border-border/60 p-3 space-y-2">
          <div className="flex items-start gap-3">
            <Checkbox
              id="text-replace"
              checked={textReplaceEnabled}
              onCheckedChange={(checked) => {
                const v = checked === true;
                setTextReplaceEnabled(v);
                saveTextReplaceEnabled(v);
              }}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="text-replace">{t('settings_text_replace_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_text_replace_description')}
              </p>
            </div>
          </div>
          {textReplaceEnabled && (
            <div className="space-y-2 pl-7">
              <Textarea
                value={textReplaceJson}
                onChange={(e) => {
                  const val = e.target.value;
                  setTextReplaceJson(val);
                  setTextReplaceError(setTextReplaceMapJson(val));
                }}
                spellCheck={false}
                rows={10}
                className={cn('font-mono', textReplaceError && 'border-destructive')}
                aria-label={t('settings_text_replace_map_aria')}
              />
              {textReplaceError && (
                <p className="text-xs text-destructive">
                  {textReplaceError} {t('settings_text_replace_unsaved_suffix')}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setTextReplaceJson(DEFAULT_MAP_JSON);
                  setTextReplaceMapJson(DEFAULT_MAP_JSON);
                  setTextReplaceError(null);
                }}
                className="inline-flex h-8 items-center justify-center rounded-md border border-input px-3 text-sm font-medium transition-colors hover:bg-accent"
              >
                {t('settings_reset_to_default')}
              </button>
            </div>
          )}
        </div>
      </SettingsBlock>

      <SettingsBlock id="chat-list">
        <ChatListSettings />
      </SettingsBlock>

      <SettingsBlock id="list-rail">
        <ListRailSettings />
      </SettingsBlock>

      <SettingsBlock id="collapsed-sidebar">
        <CollapsedSidebarSettings />
      </SettingsBlock>

      <SettingsBlock id="font-size">
        <div className="space-y-3">
          <Label htmlFor="font-scale-input">{t('settings_font_size_label')}</Label>
          <p className="text-compact text-muted-foreground">{t('settings_per_screen_note')}</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              type="range"
              min={MIN_FONT_SCALE}
              max={MAX_FONT_SCALE}
              step={FONT_SCALE_SLIDER_STEP}
              value={fontScaleSlider}
              onChange={(event) => handleSliderChange(Number(event.target.value))}
              onMouseUp={(event) => handleSliderCommit(Number(event.currentTarget.value))}
              onTouchEnd={(event) => handleSliderCommit(Number(event.currentTarget.value))}
              onKeyUp={(event) => handleSliderCommit(Number(event.currentTarget.value))}
              onBlur={(event) => handleSliderCommit(Number(event.currentTarget.value))}
              aria-label={t('settings_font_size_slider_aria')}
              className="w-full accent-primary sm:flex-1"
            />
            <div className="flex items-center gap-2 sm:w-40">
              <Input
                id="font-scale-input"
                type="number"
                inputMode="decimal"
                min={MIN_FONT_SCALE}
                max={MAX_FONT_SCALE}
                step="any"
                value={fontScaleInput}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setFontScaleInput(nextValue);

                  if (nextValue === '') {
                    return;
                  }

                  if (event.target.validity.valid && Number.isFinite(event.target.valueAsNumber)) {
                    commitFontScale(event.target.valueAsNumber);
                  }
                }}
                onBlur={() => {
                  const parsed = Number.parseFloat(fontScaleInput);
                  if (!Number.isFinite(parsed)) {
                    restoreFontScaleInput();
                    return;
                  }
                  commitFontScale(parsed);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') {
                    return;
                  }
                  event.preventDefault();
                  const parsed = Number.parseFloat(fontScaleInput);
                  if (!Number.isFinite(parsed)) {
                    restoreFontScaleInput();
                    return;
                  }
                  commitFontScale(parsed);
                }}
                aria-label={t('settings_font_size_percentage_aria')}
              />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => commitFontScale(DEFAULT_FONT_SCALE)}
              className="font-medium disabled:cursor-not-allowed bg-transparent"
              disabled={fontScale === DEFAULT_FONT_SCALE}
            >
              {t('settings_reset')}
            </Button>
          </div>
          <p className="text-compact text-muted-foreground">
            {t('settings_font_size_description')}
          </p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="accessibility">
        <AccessibilitySettings />
      </SettingsBlock>

      <SettingsBlock id="push">
        <PushDeviceManagement contacts={contacts} channels={channels} />
      </SettingsBlock>
    </div>
  );
}
