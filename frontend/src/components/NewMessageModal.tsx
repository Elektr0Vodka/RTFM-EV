import { lazy, Suspense, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { Dice5 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Checkbox } from './ui/checkbox';
import { Button } from './ui/button';
import { toast } from './ui/sonner';
import { useT, useLocale, type TFn } from '../i18n';
import { splitChannelNames } from '../utils/channelNameList';
import { HASHTAG_CHANNEL_NAME_PATTERN } from '../utils/messageParser';
import { formatNumber } from '../utils/localeFormat';
import { parseContactPaste, type ContactPasteResult } from '../utils/analyzerLink';
import type { AnalyzerSite, Contact } from '../types';
import { parseLatLon } from '../utils/latLon';
import { isValidLocation } from '../utils/pathUtils';
import { api } from '../api';
import { findNameClash, parseChannelShareLink, type ChannelShare } from '../utils/channelShare';
import { cn } from '@/lib/utils';
import { Select } from './ui/select';
import { Textarea } from './ui/textarea';

const LocationPickerModal = lazy(() =>
  import('./LocationPickerModal').then((m) => ({ default: m.LocationPickerModal }))
);

type Tab = 'new-contact' | 'contact-link' | 'new-channel' | 'hashtag' | 'bulk-hashtag';

// Decrypting stored packets for a new channel is local work (nothing goes on
// air), so the channel tabs try it by default.
function tryHistoricalByDefault(tab: Tab): boolean {
  return tab === 'new-channel' || tab === 'hashtag' || tab === 'bulk-hashtag';
}

const TAB_GRID_COLS: Record<number, string> = {
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
  5: 'sm:grid-cols-5',
};

interface BulkParseResult {
  channelNames: string[];
  invalidNames: string[];
}

interface NewMessageModalProps {
  open: boolean;
  undecryptedCount: number;
  showBulkAddChannelTab?: boolean;
  prefillRequest?:
    | {
        tab: 'hashtag';
        hashtagName: string;
        nonce: number;
      }
    | {
        tab: 'new-contact';
        publicKey: string;
        name: string;
        /** Set when the pre-fill came from an `#add-contact` link: shows a check-first note. */
        fromLink?: boolean;
        nonce: number;
      }
    | {
        /** Open on the Contact link tab, empty (Contacts page "Import link"). */
        tab: 'contact-link';
        nonce: number;
      }
    | null;
  /** Analyzer sites whose node links the New contact paste field recognises. */
  analyzerSites?: AnalyzerSite[];
  onClose: () => void;
  onCreateContact: (
    name: string,
    publicKey: string,
    tryHistorical: boolean,
    type?: number,
    location?: { manual_lat: number; manual_lon: number }
  ) => Promise<void>;
  /** For the location map picker: the node markers, and where it opens. */
  contacts?: Contact[];
  radioPosition?: { lat: number; lon: number } | null;
  onCreateChannel: (name: string, key: string, tryHistorical: boolean) => Promise<void>;
  onCreateHashtagChannel: (name: string, tryHistorical: boolean) => Promise<void>;
  onBulkAddHashtagChannels: (channelNames: string[], tryHistorical: boolean) => Promise<void>;
  /** Import a contact from a meshcore:// link. The tab is hidden when omitted. */
  onImportContactUri?: (uri: string) => Promise<void>;
  /** Add a channel from a share link. The link field is hidden when omitted. */
  /** `allowNameClash`: the user was warned about a channel of the same name and clicked again. */
  onImportChannelLink?: (
    share: ChannelShare,
    tryHistorical: boolean,
    allowNameClash?: boolean
  ) => Promise<void>;
}

function validateHashtagName(channelName: string, permitExtended: boolean, t: TFn): string | null {
  if (!channelName) {
    return t('chat_channel_name_required');
  }
  // The on-radio channel name field holds 32 UTF-8 bytes including the leading '#'.
  if (new TextEncoder().encode(`#${channelName}`).length > 32) {
    return t('chat_channel_name_too_long');
  }
  if (permitExtended) {
    // Hashed verbatim, matching meshcore_py / meshcore-cli / meshcore.js - any character
    // (capitals, whitespace, '&', accents, …) yields a valid SHA256-derived key.
    return null;
  }
  if (!/^[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*$/.test(channelName)) {
    return t('chat_channel_name_invalid_chars');
  }
  return null;
}

/** A channel name without the "#" in front, however many were typed or pasted. */
function withoutHash(channelName: string): string {
  return channelName.trim().replace(/^#+/, '').trim();
}

function parseBulkHashtagNames(rawText: string, permitExtended: boolean, t: TFn): BulkParseResult {
  // When extended names are permitted, whitespace can be part of a name, so split on
  // newlines, commas and semicolons only. Otherwise whitespace separates too.
  const tokens = splitChannelNames(rawText, { spaces: !permitExtended });

  const invalidNames: string[] = [];
  const channelNames: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const stripped = token.replace(/^#+/, '');
    const validationError = validateHashtagName(stripped, permitExtended, t);
    if (validationError) {
      invalidNames.push(token);
      continue;
    }

    const normalized = permitExtended ? stripped : stripped.toLowerCase();
    const channelName = `#${normalized}`;
    if (seen.has(channelName)) {
      continue;
    }
    seen.add(channelName);
    channelNames.push(channelName);
  }

  return { channelNames, invalidNames };
}

export function NewMessageModal({
  open,
  undecryptedCount,
  showBulkAddChannelTab = false,
  prefillRequest = null,
  onClose,
  onCreateContact,
  onCreateChannel,
  onCreateHashtagChannel,
  onBulkAddHashtagChannels,
  onImportContactUri,
  onImportChannelLink,
  analyzerSites = [],
  contacts = [],
  radioPosition = null,
}: NewMessageModalProps) {
  const t = useT();
  const { locale } = useLocale();
  const [tab, setTab] = useState<Tab>('new-contact');
  const [name, setName] = useState('');
  const [contactType, setContactType] = useState(1);
  const [contactKey, setContactKey] = useState('');
  const [contactLat, setContactLat] = useState('');
  const [contactLon, setContactLon] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [contactUri, setContactUri] = useState('');
  const [contactPaste, setContactPaste] = useState('');
  const [contactPasteResult, setContactPasteResult] = useState<ContactPasteResult | null>(null);
  const [prefilledFromLink, setPrefilledFromLink] = useState(false);
  const [channelKey, setChannelKey] = useState('');
  const [channelLink, setChannelLink] = useState('');
  // What to say under the link field about a channel of the same name; the
  // counter drops the answer to an earlier paste.
  const [linkClash, setLinkClash] = useState<string | null>(null);
  const linkCheckRef = useRef(0);
  // The name and key the user was warned about: a second Create adds them.
  const clashWarnedRef = useRef<string | null>(null);
  // Set while the name and key fields still hold what a pasted link filled in.
  const [linkedShare, setLinkedShare] = useState<ChannelShare | null>(null);
  const [bulkChannelText, setBulkChannelText] = useState('');
  const [tryHistorical, setTryHistorical] = useState(false);
  const [permitExtended, setPermitExtended] = useState(false);
  // A "#" typed or pasted in the hashtag field, which already has one in front:
  // what to do once the user has said which name they meant.
  const [doubleHash, setDoubleHash] = useState<'create' | 'another' | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const hashtagInputRef = useRef<HTMLInputElement>(null);
  const bulkTextareaRef = useRef<HTMLTextAreaElement>(null);

  const resetForm = (nextTab: Tab) => {
    setName('');
    setContactType(1);
    setContactKey('');
    setContactLat('');
    setContactLon('');
    setContactUri('');
    setContactPaste('');
    setContactPasteResult(null);
    setPrefilledFromLink(false);
    setChannelKey('');
    setChannelLink('');
    setLinkedShare(null);
    setBulkChannelText('');
    setTryHistorical(tryHistoricalByDefault(nextTab));
    setPermitExtended(false);
    setDoubleHash(null);
    setError('');
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    setDoubleHash(null);

    if (prefillRequest) {
      setTab(prefillRequest.tab);
      setContactLat('');
      setContactLon('');
      setChannelKey('');
      setBulkChannelText('');
      setTryHistorical(tryHistoricalByDefault(prefillRequest.tab));
      // "#Test" is another channel than "#test": keep a linked name as it was written.
      setPermitExtended(
        prefillRequest.tab === 'hashtag' &&
          !HASHTAG_CHANNEL_NAME_PATTERN.test(prefillRequest.hashtagName)
      );
      setError('');
      setLoading(false);
      setContactPaste('');
      setContactPasteResult(null);
      setPrefilledFromLink(prefillRequest.tab === 'new-contact' && !!prefillRequest.fromLink);
      if (prefillRequest.tab === 'contact-link') {
        setName('');
        setContactKey('');
        setContactUri('');
      } else if (prefillRequest.tab === 'hashtag') {
        setName(prefillRequest.hashtagName);
        setContactKey('');
        requestAnimationFrame(() => {
          hashtagInputRef.current?.focus();
        });
      } else {
        // new-contact prefill ("add contact from analyzer" / #add-contact link).
        // Only fills the form: the contact is added when the user clicks Create.
        setName(prefillRequest.name);
        setContactKey(prefillRequest.publicKey);
        setContactType(1);
      }
      return;
    }

    if (showBulkAddChannelTab) {
      setTab('bulk-hashtag');
      setName('');
      setContactKey('');
      setChannelKey('');
      setBulkChannelText('');
      setTryHistorical(tryHistoricalByDefault('bulk-hashtag'));
      setPermitExtended(false);
      setError('');
      setLoading(false);
      requestAnimationFrame(() => {
        bulkTextareaRef.current?.focus();
      });
      return;
    }

    setTab('new-contact');
  }, [open, prefillRequest, showBulkAddChannelTab]);

  // Fill the form from a pasted analyzer node link, add-contact link or bare
  // key. Only the form changes; nothing is added until the user clicks Create.
  const handleContactPaste = (value: string) => {
    setContactPaste(value);
    const result = parseContactPaste(value, analyzerSites);
    setContactPasteResult(result.ok || result.reason !== 'empty' ? result : null);
    if (!result.ok) return;
    setContactKey(result.publicKey);
    if (result.name) setName(result.name);
  };

  const contactPasteMessage = (() => {
    if (!contactPasteResult) return null;
    if (contactPasteResult.ok) {
      if (contactPasteResult.siteName) {
        return t('chat_contact_paste_filled_site', { site: contactPasteResult.siteName });
      }
      return contactPasteResult.name
        ? t('chat_contact_paste_filled_key_name')
        : t('chat_contact_paste_filled_key');
    }
    return contactPasteResult.reason === 'unknown-link'
      ? t('chat_contact_paste_unknown_link')
      : t('chat_contact_paste_invalid');
  })();

  // Only fills the form: the channel is added when the user clicks Create.
  const handleChannelLink = (value: string) => {
    setChannelLink(value);
    setError('');
    const share = parseChannelShareLink(value);
    setLinkedShare(share);
    setLinkClash(null);
    clashWarnedRef.current = null;
    if (!share) return;
    setName(share.name);
    setChannelKey(share.key);
    // Say at once when the user already has a channel of that name with
    // another key: Create would add a second one.
    const checked = ++linkCheckRef.current;
    api
      .getChannels()
      .then((channels) => {
        if (checked !== linkCheckRef.current) return;
        const clash = findNameClash(share, channels);
        setLinkClash(clash ? t('channel_link_confirm_clash', { name: clash.name }) : null);
      })
      .catch(() => {
        if (checked === linkCheckRef.current) setLinkClash(t('channel_link_check_failed'));
      });
  };

  const fillLocation = (lat: number, lon: number) => {
    setContactLat(String(Number(lat.toFixed(6))));
    setContactLon(String(Number(lon.toFixed(6))));
  };

  // A pasted "lat, lon" pair fills both fields. A lone "52,1" is a decimal
  // comma, not a pair, so it is left as typed.
  const handleLocationPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text').trim();
    const pair = /^-?\d+,\d+$/.test(text) ? null : parseLatLon(text);
    if (!pair) return;
    e.preventDefault();
    fillLocation(pair.lat, pair.lon);
  };

  const typedLocation = (): { manual_lat: number; manual_lon: number } | null => {
    if (!contactLat.trim() || !contactLon.trim()) return null;
    const lat = Number(contactLat);
    const lon = Number(contactLon);
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
    return { manual_lat: lat, manual_lon: lon };
  };

  const pickerStart = (() => {
    const typed = typedLocation();
    if (typed && isValidLocation(typed.manual_lat, typed.manual_lon)) {
      return { center: [typed.manual_lat, typed.manual_lon] as [number, number], zoom: 13 };
    }
    if (radioPosition && isValidLocation(radioPosition.lat, radioPosition.lon)) {
      return { center: [radioPosition.lat, radioPosition.lon] as [number, number], zoom: 11 };
    }
    return { center: [0, 0] as [number, number], zoom: 1 };
  })();

  /**
   * The name of the hashtag channel to add, without its "#". Null when there is
   * something to fix or to answer first. `answer` is the name the user picked.
   */
  const hashtagNameToCreate = (then: 'create' | 'another', answer?: string): string | null => {
    const typed = answer ?? name.trim();
    const bare = withoutHash(typed);
    setDoubleHash(null);
    if (permitExtended && answer === undefined && bare && bare !== typed) {
      setDoubleHash(then);
      return null;
    }
    const channelName = permitExtended ? typed : bare;
    const validationError = validateHashtagName(channelName, permitExtended, t);
    if (validationError) {
      setError(validationError);
      return null;
    }
    return permitExtended ? channelName : channelName.toLowerCase();
  };

  const handleCreate = async (hashtagAnswer?: string) => {
    setError('');
    setLoading(true);

    try {
      if (tab === 'new-contact') {
        if (!name.trim() || !contactKey.trim()) {
          setError(t('chat_name_and_key_required'));
          return;
        }
        const location = typedLocation();
        if (!location && (contactLat.trim() || contactLon.trim())) {
          setError(t('chat_contact_location_invalid'));
          return;
        }
        await onCreateContact(
          name.trim(),
          contactKey.trim(),
          tryHistorical,
          contactType,
          ...(location ? [location] : [])
        );
      } else if (tab === 'contact-link') {
        const uri = contactUri.trim();
        if (!onImportContactUri || !uri.toLowerCase().startsWith('meshcore://')) {
          setError(t('chat_import_contact_link_invalid'));
          return;
        }
        await onImportContactUri(uri);
      } else if (tab === 'new-channel') {
        if (!name.trim() || !channelKey.trim()) {
          setError(t('chat_channel_name_and_key_required'));
          return;
        }
        // With a link in the field, Create checks the channels afresh: the
        // check on paste may not be back yet, may have failed, or the fields
        // may have been edited since.
        let allowNameClash = false;
        if (onImportChannelLink && parseChannelShareLink(channelLink)) {
          const candidate: ChannelShare = linkedShare ?? {
            name: name.trim(),
            key: channelKey.trim().toUpperCase(),
            regionScope: null,
          };
          linkCheckRef.current += 1; // an answer to the check on paste is out of date now
          let channels: Awaited<ReturnType<typeof api.getChannels>>;
          try {
            channels = await api.getChannels();
          } catch {
            setLinkClash(t('channel_link_check_failed'));
            return;
          }
          const known = channels.some((c) => c.key.toUpperCase() === candidate.key);
          const clash = known ? null : findNameClash(candidate, channels);
          const warned = `${candidate.name}\n${candidate.key}`;
          if (clash && clashWarnedRef.current !== warned) {
            clashWarnedRef.current = warned;
            setLinkClash(
              `${t('channel_link_confirm_clash', { name: clash.name })} ${t('channel_link_clash_again')}`
            );
            return;
          }
          allowNameClash = clash !== null;
        }
        if (linkedShare && onImportChannelLink) {
          await onImportChannelLink(linkedShare, tryHistorical, ...(allowNameClash ? [true] : []));
        } else {
          await onCreateChannel(name.trim(), channelKey.trim(), tryHistorical);
        }
      } else if (tab === 'hashtag') {
        const channelName = hashtagNameToCreate('create', hashtagAnswer);
        if (channelName === null) return;
        await onCreateHashtagChannel(`#${channelName}`, tryHistorical);
      } else {
        const { channelNames, invalidNames } = parseBulkHashtagNames(
          bulkChannelText,
          permitExtended,
          t
        );
        if (channelNames.length === 0) {
          setError(t('chat_enter_valid_channel_name'));
          return;
        }
        if (invalidNames.length > 0) {
          setError(t('chat_invalid_channel_names', { names: invalidNames.join(', ') }));
          return;
        }
        await onBulkAddHashtagChannels(channelNames, tryHistorical);
      }

      resetForm('new-contact');
      onClose();
    } catch (err) {
      toast.error(t('toast_failed_create_conversation'), {
        description: err instanceof Error ? err.message : undefined,
      });
      setError(err instanceof Error ? err.message : t('error_failed_to_create'));
    } finally {
      setLoading(false);
    }
  };

  const handleCreateAndAddAnother = async (hashtagAnswer?: string) => {
    setError('');
    const channelName = hashtagNameToCreate('another', hashtagAnswer);
    if (channelName === null) return;

    setLoading(true);
    try {
      await onCreateHashtagChannel(`#${channelName}`, tryHistorical);
      setName('');
      hashtagInputRef.current?.focus();
    } catch (err) {
      toast.error(t('toast_failed_create_conversation'), {
        description: err instanceof Error ? err.message : undefined,
      });
      setError(err instanceof Error ? err.message : t('error_failed_to_create'));
    } finally {
      setLoading(false);
    }
  };

  const answerDoubleHash = (channelName: string) =>
    void (doubleHash === 'another'
      ? handleCreateAndAddAnother(channelName)
      : handleCreate(channelName));

  const showHistoricalOption = undecryptedCount > 0 && tab !== 'contact-link';
  const tabCount = 3 + (showBulkAddChannelTab ? 1 : 0) + (onImportContactUri ? 1 : 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          resetForm('new-contact');
          onClose();
        }
      }}
    >
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t('chat_new_conversation')}</DialogTitle>
          <DialogDescription className="sr-only">
            {tab === 'new-contact' && t('chat_new_contact_description')}
            {tab === 'contact-link' && t('chat_import_contact_link_help')}
            {tab === 'new-channel' && t('chat_new_channel_description')}
            {tab === 'hashtag' && t('chat_new_hashtag_description')}
            {tab === 'bulk-hashtag' && t('chat_bulk_hashtag_description')}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(value as Tab);
            resetForm(value as Tab);
          }}
          className="w-full"
        >
          {/* Long labels (German, Dutch) wrap; two per row on a phone. */}
          <TabsList
            className={cn(
              'grid h-auto w-full grid-cols-2 max-sm:[&>button:last-child:nth-child(odd)]:col-span-2 [&>button]:h-full [&>button]:whitespace-normal',
              TAB_GRID_COLS[tabCount]
            )}
          >
            <TabsTrigger value="new-contact">{t('common_contact')}</TabsTrigger>
            {onImportContactUri && (
              <TabsTrigger value="contact-link">{t('contact_link_label')}</TabsTrigger>
            )}
            <TabsTrigger value="new-channel">{t('chat_private_channel')}</TabsTrigger>
            <TabsTrigger value="hashtag">{t('chat_hashtag_channel')}</TabsTrigger>
            {showBulkAddChannelTab && (
              <TabsTrigger value="bulk-hashtag">{t('chat_bulk_add_channel')}</TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="new-contact" className="mt-4 space-y-4">
            {prefilledFromLink && (
              <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {t('chat_contact_prefilled_from_link')}
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="contact-paste">{t('chat_contact_paste_label')}</Label>
              <Input
                id="contact-paste"
                value={contactPaste}
                onChange={(e) => handleContactPaste(e.target.value)}
                placeholder={t('chat_contact_paste_placeholder')}
                spellCheck={false}
                autoComplete="off"
                aria-describedby="contact-paste-help"
              />
              {contactPasteMessage &&
                (contactPasteResult?.ok ? (
                  <p className="text-xs text-muted-foreground" role="status">
                    {contactPasteMessage}
                  </p>
                ) : (
                  <p className="text-xs text-destructive" role="alert">
                    {contactPasteMessage}
                  </p>
                ))}
              <p id="contact-paste-help" className="text-xs text-muted-foreground">
                {t('chat_contact_paste_help')}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-name">{t('common_name')}</Label>
              <Input
                id="contact-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('chat_placeholder_contact_name')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-key">{t('common_public_key')}</Label>
              <Input
                id="contact-key"
                value={contactKey}
                onChange={(e) => setContactKey(e.target.value)}
                placeholder={t('chat_placeholder_public_key_hex')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-type">{t('common_type')}</Label>
              <Select
                fieldSize="sm"
                id="contact-type"
                value={contactType}
                onChange={(e) => setContactType(Number(e.target.value))}
                className="block shadow-xs px-3"
              >
                <option value={1}>{t('common_client')}</option>
                <option value={2}>{t('common_repeater')}</option>
                <option value={3}>{t('common_room_server')}</option>
              </Select>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">
                {t('chat_contact_location_label')}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  aria-label={t('contact_manual_lat')}
                  value={contactLat}
                  onChange={(e) => setContactLat(e.target.value)}
                  onPaste={handleLocationPaste}
                  placeholder={t('contact_manual_lat')}
                  autoComplete="off"
                />
                <Input
                  aria-label={t('contact_manual_lon')}
                  value={contactLon}
                  onChange={(e) => setContactLon(e.target.value)}
                  onPaste={handleLocationPaste}
                  placeholder={t('contact_manual_lon')}
                  autoComplete="off"
                />
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                {t('chat_pick_on_map')}
              </Button>
              <p className="text-xs text-muted-foreground">{t('chat_contact_location_help')}</p>
            </fieldset>
          </TabsContent>

          {onImportContactUri && (
            <TabsContent value="contact-link" className="mt-4 space-y-2">
              <Label htmlFor="contact-link">{t('contact_link_label')}</Label>
              <Textarea
                id="contact-link"
                value={contactUri}
                onChange={(e) => setContactUri(e.target.value)}
                placeholder={t('chat_import_contact_link_placeholder')}
                spellCheck={false}
                className="min-h-24 break-all font-mono shadow-xs outline-hidden transition-colors text-xs"
              />
              <p className="text-xs text-muted-foreground">{t('chat_import_contact_link_help')}</p>
            </TabsContent>
          )}

          <TabsContent value="new-channel" className="mt-4 space-y-4">
            {onImportChannelLink && (
              <div className="space-y-2">
                <Label htmlFor="channel-link">{t('channel_link_label')}</Label>
                <Input
                  id="channel-link"
                  value={channelLink}
                  onChange={(e) => handleChannelLink(e.target.value)}
                  placeholder="meshcore://channel/add?..."
                  spellCheck={false}
                  autoComplete="off"
                  aria-describedby="channel-link-status"
                />
                <p
                  id="channel-link-status"
                  className={cn(
                    'text-xs',
                    channelLink.trim() && !parseChannelShareLink(channelLink)
                      ? 'text-destructive'
                      : 'text-muted-foreground'
                  )}
                  role="status"
                >
                  {!channelLink.trim()
                    ? t('channel_link_help')
                    : !parseChannelShareLink(channelLink)
                      ? t('channel_link_invalid')
                      : linkedShare?.regionScope
                        ? t('channel_link_filled_region', { region: linkedShare.regionScope })
                        : linkedShare
                          ? t('channel_link_filled')
                          : t('channel_link_edited')}
                </p>
                {linkClash && (
                  <p
                    className="text-xs text-destructive"
                    role="alert"
                    data-testid="channel-link-clash"
                  >
                    {linkClash}
                  </p>
                )}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="channel-name">{t('chat_channel_name_label')}</Label>
              <Input
                id="channel-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setLinkedShare(null);
                }}
                placeholder={t('chat_placeholder_channel_name')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="channel-key">{t('chat_channel_key_label')}</Label>
              <div className="flex gap-2">
                <Input
                  id="channel-key"
                  value={channelKey}
                  onChange={(e) => {
                    setChannelKey(e.target.value);
                    setLinkedShare(null);
                  }}
                  placeholder={t('chat_placeholder_preshared_key')}
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    const bytes = new Uint8Array(16);
                    crypto.getRandomValues(bytes);
                    const hex = Array.from(bytes)
                      .map((byte) => byte.toString(16).padStart(2, '0'))
                      .join('');
                    setChannelKey(hex);
                    setLinkedShare(null);
                  }}
                  title={t('chat_generate_random_key')}
                  aria-label={t('chat_generate_random_key')}
                >
                  <Dice5 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="hashtag" className="mt-4">
            <div className="space-y-2">
              <Label htmlFor="hashtag-name">{t('chat_hashtag_channel')}</Label>
              <div className="flex items-center gap-1">
                <span className="text-sm text-muted-foreground">#</span>
                <Input
                  ref={hashtagInputRef}
                  id="hashtag-name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setDoubleHash(null);
                  }}
                  placeholder={t('chat_placeholder_hashtag_name')}
                  className="flex-1"
                />
              </div>
              {doubleHash && (
                <div
                  role="alert"
                  className="space-y-2 rounded-md border border-warning p-3 text-sm"
                  data-testid="double-hash-question"
                >
                  <p className="break-words">
                    {t('chat_double_hash_question', { name: `#${name.trim()}` })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      className="h-auto min-h-9 max-w-full whitespace-normal break-all"
                      disabled={loading}
                      onClick={() => answerDoubleHash(withoutHash(name))}
                    >
                      {t('chat_double_hash_add', { name: `#${withoutHash(name)}` })}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-9 max-w-full whitespace-normal break-all"
                      disabled={loading}
                      onClick={() => answerDoubleHash(name.trim())}
                    >
                      {t('chat_double_hash_add', { name: `#${name.trim()}` })}
                    </Button>
                  </div>
                </div>
              )}
            </div>
            <div className="mt-3 space-y-1">
              <label className="flex cursor-pointer items-center gap-3">
                <Checkbox
                  checked={permitExtended}
                  onChange={(e) => {
                    setPermitExtended(e.target.checked);
                    setDoubleHash(null);
                  }}
                />
                <span className="text-sm">{t('chat_permit_extended_chars')}</span>
              </label>
              <p className="pl-7 text-xs text-muted-foreground">
                {t('chat_permit_extended_help_single')}
              </p>
            </div>
          </TabsContent>

          {showBulkAddChannelTab && (
            <TabsContent value="bulk-hashtag" className="mt-4 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="bulk-hashtag-names">{t('chat_bulk_add_channel')}</Label>
                <Textarea
                  ref={bulkTextareaRef}
                  id="bulk-hashtag-names"
                  aria-label={t('a11y_bulk_channel_names')}
                  value={bulkChannelText}
                  onChange={(e) => setBulkChannelText(e.target.value)}
                  placeholder={'#ops\nmesh-chat\nanother-channel'}
                  className="min-h-48 shadow-xs outline-hidden transition-colors"
                />
                <p className="text-xs text-muted-foreground">
                  {permitExtended ? t('chat_bulk_help_extended') : t('chat_bulk_help_normal')}
                </p>
              </div>
              <div className="space-y-1">
                <label className="flex cursor-pointer items-center gap-3">
                  <Checkbox
                    checked={permitExtended}
                    onChange={(e) => setPermitExtended(e.target.checked)}
                  />
                  <span className="text-sm">{t('chat_permit_extended_chars')}</span>
                </label>
                <p className="pl-7 text-xs text-muted-foreground">
                  {t('chat_permit_extended_help_bulk')}
                </p>
              </div>
            </TabsContent>
          )}
        </Tabs>

        {showHistoricalOption && (
          <div className="space-y-1">
            <div className="flex items-center justify-end space-x-2">
              <Label
                htmlFor="try-historical"
                className="cursor-pointer text-sm text-muted-foreground"
              >
                {t('chat_try_decrypt', {
                  count: undecryptedCount,
                  n: formatNumber(locale, undecryptedCount),
                })}
              </Label>
              <Checkbox
                id="try-historical"
                checked={tryHistorical}
                onCheckedChange={(checked) => setTryHistorical(checked === true)}
              />
            </div>
            {tryHistorical && (
              <p className="text-right text-xs text-muted-foreground">
                {t('chat_messages_stream_in_background')}
              </p>
            )}
          </div>
        )}

        {error && (
          <div className="text-sm text-destructive" role="alert">
            {error}
          </div>
        )}

        {pickerOpen && (
          <Suspense fallback={null}>
            <LocationPickerModal
              open
              onClose={() => setPickerOpen(false)}
              onConfirm={(lat, lon) => {
                setPickerOpen(false);
                // The map can be panned past the date line onto a copy of the world.
                fillLocation(lat, ((((lon + 180) % 360) + 360) % 360) - 180);
              }}
              contacts={contacts}
              initialCenter={pickerStart.center}
              initialZoom={pickerStart.zoom}
              pickOnlyLabel={t('chat_contact_location_use')}
            />
          </Suspense>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              resetForm('new-contact');
              onClose();
            }}
          >
            {t('common_cancel')}
          </Button>
          {tab === 'hashtag' && (
            <Button
              variant="secondary"
              onClick={() => void handleCreateAndAddAnother()}
              disabled={loading}
            >
              {loading ? t('common_creating') : t('chat_create_and_add_another')}
            </Button>
          )}
          <Button onClick={() => void handleCreate()} disabled={loading}>
            {loading
              ? tab === 'bulk-hashtag'
                ? t('common_adding')
                : tab === 'contact-link'
                  ? t('common_importing')
                  : t('common_creating')
              : tab === 'bulk-hashtag'
                ? t('chat_add_channels')
                : tab === 'contact-link'
                  ? t('common_import')
                  : t('common_create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
