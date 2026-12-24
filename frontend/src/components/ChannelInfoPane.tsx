import { lazy, Suspense, useEffect, useState } from 'react';
import { ExternalLink, Library, Star } from 'lucide-react';
import { api } from '../api';
import { formatTime } from '../utils/messageParser';
import { handleKeyboardActivate } from '../utils/a11y';
import { buildChannelLookupUrl } from '../utils/analyzerLink';
import { useEntranceSettled } from '../hooks/useEntranceSettled';
import { useT, type TFn } from '../i18n';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet';
import { toast } from './ui/sonner';
import { useContactGroupActions } from '../hooks/useContactGroupActions';
import {
  addGroupMember,
  createContactGroup,
  findGroupByName,
  GROUP_NAME_MAX_LENGTH,
  normalizeGroupName,
  toggleGroupMember,
} from '../utils/sidebarLayout';
import { GroupEditRow } from './contacts/GroupEditRow';
import type { AnalyzerSite, Channel, ChannelDetail, ContactGroup } from '../types';
import { PaneSkeleton } from './ui/skeleton';
import { PageErrorBoundary } from './PageErrorBoundary';
import { copyText } from '../utils/clipboard';
import { isPublicChannelKey } from '../utils/publicChannel';
import { Textarea } from './ui/textarea';
import { Checkbox } from './ui/checkbox';
import { Button } from './ui/button';
import { ChannelShareSection } from './ChannelShareSection';

// The pie chart brings recharts; loaded with the pane's first chart, not with the app.
const HopWidthChart = lazy(() =>
  import('./ChannelHopWidthChart').then((m) => ({ default: m.HopWidthChart }))
);

interface ChannelInfoPaneProps {
  channelKey: string | null;
  onClose: () => void;
  channels: Channel[];
  onToggleFavorite: (type: 'channel' | 'contact', id: string) => void;
  analyzerSites?: AnalyzerSite[];
  /** User-defined contact/channel groups (server-persisted); omit to hide the
   *  Groups section entirely (e.g. when the caller has no settings loaded). */
  contactGroups?: ContactGroup[];
  onUpdateContactGroups?: (next: ContactGroup[]) => void | Promise<void>;
  /** Open this channel's Channel Registry entry in edit mode. */
  onEditInRegistry?: (channelKey: string) => void;
}

export function ChannelInfoPane({
  channelKey,
  onClose,
  channels,
  onToggleFavorite,
  analyzerSites = [],
  contactGroups,
  onUpdateContactGroups,
  onEditInRegistry,
}: ChannelInfoPaneProps) {
  const t = useT();
  const [detail, setDetail] = useState<ChannelDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [showKey, setShowKey] = useState(false);

  // Get live channel data from channels array (real-time via WS)
  const liveChannel = channelKey ? (channels.find((c) => c.key === channelKey) ?? null) : null;

  // Defer mounting the Recharts pie until the pane's slide-in animation settles;
  // mounting it mid-transform crashes Safari (React #185). See #317.
  const chartReady = useEntranceSettled(channelKey !== null);

  useEffect(() => {
    setShowKey(false);
    if (!channelKey) {
      setDetail(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    api
      .getChannelDetail(channelKey)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to fetch channel detail:', err);
          toast.error(t('toast_failed_load_channel_info'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [channelKey, t]);

  // Use live channel data where available, fall back to detail snapshot
  const channel = liveChannel ?? detail?.channel ?? null;

  // Display name used for {name}-based analyzer lookups: hashtag channels carry
  // a leading '#' (matching the pane header), which every analyzer expects.
  const channelDisplayName =
    channel && channel.is_hashtag && !channel.name.startsWith('#')
      ? `#${channel.name}`
      : (channel?.name ?? '');

  // Resolve per-site channel deep links up front; drop sites without a usable
  // channel template so the section only renders when there is something to show.
  const channelAnalyzerLinks = channel
    ? analyzerSites
        .map((site) => ({
          site,
          url: buildChannelLookupUrl(site, { name: channelDisplayName, key: channel.key }),
        }))
        .filter((link): link is { site: AnalyzerSite; url: string } => link.url !== null)
    : [];

  return (
    <Sheet open={channelKey !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-[400px] p-0 flex flex-col">
        <SheetHeader className="sr-only">
          <SheetTitle>{t('channel_info_title')}</SheetTitle>
          <SheetDescription>{t('channel_info_description')}</SheetDescription>
        </SheetHeader>

        {loading && !detail ? (
          <PaneSkeleton label={t('common_loading')} />
        ) : channel ? (
          <div className="flex-1 overflow-y-auto">
            {/* Header */}
            <div className="px-5 pt-5 pb-4 border-b border-border">
              <h2 className="text-lg font-semibold truncate">
                {channel.is_hashtag && !channel.name.startsWith('#')
                  ? `#${channel.name}`
                  : channel.name}
              </h2>
              {!channel.is_hashtag && !showKey ? (
                <Button
                  variant="link"
                  size="inline"
                  className="text-xs font-mono text-muted-foreground hover:text-primary"
                  onClick={() => setShowKey(true)}
                  title={t('a11y_reveal_channel_key')}
                >
                  {t('chat_show_key')}
                </Button>
              ) : (
                <span
                  className="text-xs font-mono text-muted-foreground cursor-pointer hover:text-primary transition-colors block truncate"
                  role="button"
                  tabIndex={0}
                  onKeyDown={handleKeyboardActivate}
                  onClick={() => {
                    void copyText(channel.key).then(
                      () => {
                        toast.success(t('toast_channel_key_copied'));
                      },
                      () => {}
                    );
                  }}
                  title={t('a11y_click_to_copy')}
                >
                  {channel.key.toLowerCase()}
                </span>
              )}
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">
                  {isPublicChannelKey(channel.key)
                    ? t('channel_type_public')
                    : channel.is_hashtag
                      ? t('channel_type_hashtag')
                      : t('channel_type_private_key')}
                </span>
                {channel.on_radio && (
                  <span className="text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">
                    {t('channel_on_radio')}
                  </span>
                )}
              </div>
            </div>

            <ChannelShareSection channel={channel} />

            {/* Favorite toggle */}
            <div className="px-5 py-3 border-b border-border">
              <button
                type="button"
                className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
                onClick={() => onToggleFavorite('channel', channel.key)}
              >
                {channel.favorite ? (
                  <>
                    <Star className="h-6 w-6 fill-current text-favorite" aria-hidden="true" />
                    <span>{t('common_remove_from_favorites')}</span>
                  </>
                ) : (
                  <>
                    <Star className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                    <span>{t('common_add_to_favorites')}</span>
                  </>
                )}
              </button>
            </div>

            {/* Groups */}
            {contactGroups && onUpdateContactGroups && (
              <ChannelGroupsSection
                t={t}
                channelKey={channel.key}
                contactGroups={contactGroups}
                onUpdateContactGroups={onUpdateContactGroups}
              />
            )}

            {onEditInRegistry && (
              <div className="px-5 py-3 border-b border-border">
                <button
                  type="button"
                  className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
                  onClick={() => onEditInRegistry(channel.key)}
                >
                  <Library className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                  <span>{t('channel_edit_in_registry')}</span>
                </button>
              </div>
            )}

            {/* Open this channel on external analyzer(s). Hidden when no site has
                a channel template. Opens a third-party site in a new tab; see the
                privacy note in the analyzer-sites settings editor. */}
            {channelAnalyzerLinks.length > 0 && (
              <div className="px-5 py-3 border-b border-border space-y-2">
                {channelAnalyzerLinks.map(({ site, url }) => (
                  <button
                    key={site.name}
                    type="button"
                    className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
                    onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                    title={t('channel_analyzer_lookup_title', { name: site.name })}
                  >
                    <ExternalLink className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                    <span>{t('channel_analyzer_lookup_label', { name: site.name })}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Message Activity */}
            {detail && detail.message_counts.all_time > 0 && (
              <div className="px-5 py-3 border-b border-border">
                <SectionLabel>{t('channel_message_activity')}</SectionLabel>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <InfoItem
                    label={t('channel_last_hour')}
                    value={detail.message_counts.last_1h.toLocaleString()}
                  />
                  <InfoItem
                    label={t('common_last_24h')}
                    value={detail.message_counts.last_24h.toLocaleString()}
                  />
                  <InfoItem
                    label={t('channel_last_48h')}
                    value={detail.message_counts.last_48h.toLocaleString()}
                  />
                  <InfoItem
                    label={t('channel_last_7d')}
                    value={detail.message_counts.last_7d.toLocaleString()}
                  />
                  <InfoItem
                    label={t('channel_all_time')}
                    value={detail.message_counts.all_time.toLocaleString()}
                  />
                  <InfoItem
                    label={t('channel_unique_senders')}
                    value={detail.unique_sender_count.toLocaleString()}
                  />
                </div>
              </div>
            )}

            {/* First Message */}
            {detail && detail.first_message_at && (
              <div className="px-5 py-3 border-b border-border">
                <SectionLabel>{t('channel_first_message')}</SectionLabel>
                <p className="text-sm font-medium">{formatTime(detail.first_message_at)}</p>
              </div>
            )}

            {/* Hop Byte Widths (24h) */}
            {detail && detail.path_hash_width_24h.total_packets > 0 && (
              <div className="px-5 py-3 border-b border-border">
                <SectionLabel>{t('channel_hop_byte_widths_24h')}</SectionLabel>
                <PageErrorBoundary resetKey={channelKey ?? ''}>
                  <Suspense fallback={<div style={{ height: 90 }} />}>
                    <HopWidthChart stats={detail.path_hash_width_24h} ready={chartReady} t={t} />
                  </Suspense>
                </PageErrorBoundary>
              </div>
            )}

            {/* Top Senders 24h */}
            {detail && detail.top_senders_24h.length > 0 && (
              <div className="px-5 py-3">
                <SectionLabel>{t('channel_top_senders_24h')}</SectionLabel>
                <div className="space-y-1">
                  {detail.top_senders_24h.map((sender, idx) => (
                    <div
                      key={sender.sender_key ?? idx}
                      className="flex justify-between items-center text-sm"
                    >
                      <span className="truncate">{sender.sender_name}</span>
                      <span className="text-xs text-muted-foreground shrink-0 ml-2">
                        {t('common_msg_count', {
                          count: sender.message_count,
                          n: sender.message_count.toLocaleString(),
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <ChannelDataSendSection t={t} channelKey={channel.key} />
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            {t('channel_not_found')}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// MAX_GROUP_DATA_LENGTH in MeshCore.h; mirrors MAX_CHANNEL_DATA_BYTES in the backend.
const MAX_CHANNEL_DATA_BYTES = 165;

function hexBytes(value: string): number | null {
  const hex = value.replace(/\s+/g, '');
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  return hex.length / 2;
}

/** Developer tool: flood a binary datagram (GRP_DATA) to this channel. */
function ChannelDataSendSection({ t, channelKey }: { t: TFn; channelKey: string }) {
  const [dataType, setDataType] = useState('FF00');
  const [payload, setPayload] = useState('');
  const [sending, setSending] = useState(false);

  const typeValue = /^[0-9a-fA-F]{1,4}$/.test(dataType.trim())
    ? Number.parseInt(dataType.trim(), 16)
    : null;
  const size = hexBytes(payload);
  const typeError = typeValue === null || typeValue === 0;
  const payloadError = size === null || size === 0 || size > MAX_CHANNEL_DATA_BYTES;

  const send = async () => {
    if (typeError || payloadError || typeValue === null) return;
    setSending(true);
    try {
      const result = await api.sendChannelData(channelKey, typeValue, payload.replace(/\s+/g, ''));
      toast.success(t('channel_data_sent', { bytes: result.bytes }));
    } catch (err) {
      toast.error(t('channel_data_send_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <details className="px-5 py-3 border-t border-border">
      <summary className="cursor-pointer text-sm font-medium">{t('channel_data_heading')}</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-muted-foreground">{t('channel_data_help')}</p>
        <label className="block text-xs">
          <span className="text-muted-foreground">{t('channel_data_type_label')}</span>
          <input
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1 font-mono text-sm"
            value={dataType}
            onChange={(e) => setDataType(e.target.value)}
            aria-invalid={typeError}
          />
        </label>
        <label className="block text-xs">
          <span className="text-muted-foreground">{t('channel_data_payload_label')}</span>
          <Textarea
            fieldSize="xs"
            className="mt-1 font-mono text-sm"
            rows={3}
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            aria-invalid={payload !== '' && payloadError}
          />
        </label>
        <p
          className={`text-xs ${size !== null && size > MAX_CHANNEL_DATA_BYTES ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {size === null
            ? t('channel_data_not_hex')
            : t('channel_data_size', { size, max: MAX_CHANNEL_DATA_BYTES })}
        </p>
        <Button
          variant="outline"
          size="xs"
          type="button"
          className="border-border px-3 text-sm font-normal bg-transparent"
          disabled={sending || typeError || payloadError}
          onClick={() => void send()}
        >
          {t('channel_data_send')}
        </Button>
      </div>
    </details>
  );
}

/** Group membership editor for a channel - see the contact-side counterpart
 *  in ContactInfoBody.tsx (ContactGroupsSection) for the shared design note. */
function ChannelGroupsSection({
  t,
  channelKey,
  contactGroups,
  onUpdateContactGroups,
}: {
  t: TFn;
  channelKey: string;
  contactGroups: ContactGroup[];
  onUpdateContactGroups: (next: ContactGroup[]) => void | Promise<void>;
}) {
  const [newGroupName, setNewGroupName] = useState('');
  const actions = useContactGroupActions(contactGroups, onUpdateContactGroups);

  const createAndAdd = () => {
    const name = normalizeGroupName(newGroupName);
    if (!name) return;
    // A name already in use (in any case) means that group, not a second one.
    const existing = findGroupByName(contactGroups, name);
    const group = existing ?? createContactGroup(name);
    void onUpdateContactGroups(
      addGroupMember(
        existing ? contactGroups : [...contactGroups, group],
        group.id,
        'channel',
        channelKey
      )
    );
    setNewGroupName('');
  };

  return (
    <div className="px-5 py-3 border-b border-border">
      <SectionLabel>{t('channel_groups_heading')}</SectionLabel>
      {contactGroups.length === 0 ? (
        <p className="text-xs text-muted-foreground mb-2">{t('nav_contact_groups_empty')}</p>
      ) : (
        <div className="space-y-1.5 mb-2">
          {contactGroups.map((group) => (
            <GroupEditRow
              key={group.id}
              name={group.name}
              onRename={(name) => void actions.rename(group.id, name)}
              onDelete={() => void actions.remove(group.id)}
            >
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={group.channel_keys.includes(channelKey)}
                  onChange={() =>
                    void onUpdateContactGroups(
                      toggleGroupMember(contactGroups, group.id, 'channel', channelKey)
                    )
                  }
                />
                <span className="truncate">{group.name}</span>
              </label>
            </GroupEditRow>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={newGroupName}
          maxLength={GROUP_NAME_MAX_LENGTH}
          onChange={(e) => setNewGroupName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') createAndAdd();
          }}
          placeholder={t('nav_group_name_placeholder')}
          aria-label={t('nav_group_name_placeholder')}
          className="w-full text-sm rounded border border-border bg-background px-2 py-1"
        />
        <Button
          variant="outline"
          size="2xs"
          type="button"
          className="border-border bg-transparent"
          disabled={!newGroupName.trim()}
          onClick={createAndAdd}
        >
          {t('channel_group_create_and_add')}
        </Button>
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-micro uppercase tracking-wider text-muted-foreground font-medium mb-1.5">
      {children}
    </h3>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-muted-foreground text-xs">{label}</span>
      <p className="font-medium text-sm leading-tight">{value}</p>
    </div>
  );
}
