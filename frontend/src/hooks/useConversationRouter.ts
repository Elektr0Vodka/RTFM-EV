import { useState, useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import {
  parseHashConversation,
  parseHashSettingsSection,
  isAddContactHash,
  isUnknownHash,
  updateUrlHash,
  pushUrlHash,
  resolveChannelFromHashToken,
  resolveContactFromHashToken,
} from '../utils/urlHash';
import {
  getLastViewedConversation,
  getReopenLastConversationEnabled,
  saveLastViewedConversation,
} from '../utils/lastViewedConversation';
import { findPublicChannel } from '../utils/publicChannel';
import { getContactDisplayName } from '../utils/pubkey';
import { toast } from '../components/ui/sonner';
import { useT, type TFn } from '../i18n';
import type { Channel, Contact, Conversation } from '../types';

function resolvePublicFromChannels(channels: Channel[]): Conversation | null {
  const publicChannel = findPublicChannel(channels);
  return publicChannel
    ? { type: 'channel', id: publicChannel.key, name: publicChannel.name }
    : null;
}

function resolveConversationFromHash(
  channels: Channel[],
  contacts: Contact[],
  t: TFn
): Conversation | null {
  const hashConv = parseHashConversation();
  if (!hashConv) return null;

  switch (hashConv.type) {
    case 'raw':
      return { type: 'raw', id: 'raw', name: t('nav_packet_feed') };
    case 'map':
      return {
        type: 'map',
        id: 'map',
        name: t('nav_node_map'),
        mapFocusKey: hashConv.mapFocusKey,
        ...(hashConv.mapFocusLatLon && { mapFocusLatLon: hashConv.mapFocusLatLon }),
      };
    case 'visualizer':
      return { type: 'visualizer', id: 'visualizer', name: t('nav_mesh_visualizer') };
    case 'search':
      return { type: 'search', id: 'search', name: t('nav_message_search') };
    case 'trace':
      return { type: 'trace', id: 'trace', name: t('nav_trace') };
    case 'node':
      return { type: 'node', id: 'node', name: t('nav_my_node') };
    case 'mesh-health':
      return { type: 'mesh-health', id: 'mesh-health', name: t('nav_mesh_health') };
    case 'mesh-trends':
      return { type: 'mesh-trends', id: 'mesh-trends', name: t('nav_mesh_trends') };
    case 'mesh-discovery':
      return { type: 'mesh-discovery', id: 'mesh-discovery', name: t('nav_mesh_discovery') };
    case 'snmp':
      return { type: 'snmp', id: hashConv.name, name: t('nav_snmp') };
    case 'lan-scan':
      return { type: 'lan-scan', id: 'lan-scan', name: t('nav_lan_scan') };
    case 'wardrive':
      return { type: 'wardrive', id: hashConv.name, name: t('nav_wardrive') };
    case 'mentions':
      return { type: 'mentions', id: 'mentions', name: t('nav_mentions') };
    case 'bookmarks':
      return { type: 'bookmarks', id: 'bookmarks', name: t('nav_bookmarks') };
    case 'meshdeck':
      return { type: 'meshdeck', id: 'meshdeck', name: t('nav_meshdeck') };
    case 'dashboard':
      return { type: 'dashboard', id: hashConv.name, name: t('nav_dashboards') };
    case 'fleet':
      return { type: 'fleet', id: hashConv.name, name: t('nav_fleet') };
    case 'spam-guard':
      return { type: 'spam-guard', id: 'spam-guard', name: t('nav_spam_guard') };
    case 'performance':
      return { type: 'performance', id: 'performance', name: t('nav_performance') };
    case 'soundscape':
      return { type: 'soundscape', id: 'soundscape', name: t('nav_soundscape') };
    case 'analyze':
      return { type: 'analyze', id: 'analyze', name: t('nav_analyze_packet') };
    case 'packet-history':
      return { type: 'packet-history', id: 'packet-history', name: t('nav_packet_history') };
    case 'manual':
      return { type: 'manual', id: 'manual', name: t('nav_user_guide') };
    case 'knowledge-base':
      return { type: 'knowledge-base', id: 'knowledge-base', name: t('nav_knowledge_base') };
    case 'link':
      return { type: 'link', id: hashConv.name, name: t('nav_link') };
    case 'channel-registry':
      return {
        type: 'channel-registry',
        id: 'channel-registry',
        name: t('channel_registry_title'),
      };
    case 'channel': {
      const channel = resolveChannelFromHashToken(hashConv.name, channels);
      return channel ? { type: 'channel', id: channel.key, name: channel.name } : null;
    }
    case 'contact':
    case 'contact-info': {
      const contact = resolveContactFromHashToken(hashConv.name, contacts);
      return contact
        ? {
            type: hashConv.type,
            id: contact.public_key,
            name: getContactDisplayName(contact.name, contact.public_key, contact.last_advert),
          }
        : null;
    }
    default:
      return null;
  }
}

interface UseConversationRouterArgs {
  channels: Channel[];
  contacts: Contact[];
  contactsLoaded: boolean;
  suspendHashSync: boolean;
  setSidebarOpen: (open: boolean) => void;
  pendingDeleteFallbackRef: MutableRefObject<boolean>;
  hasSetDefaultConversation: MutableRefObject<boolean>;
  /**
   * Called before a conversation is selected. Returning true means the caller
   * dealt with it elsewhere (the chat popup hands non-chat views to the main
   * app) and the selection here is dropped.
   */
  redirectConversation?: (conv: Conversation) => boolean;
}

export function useConversationRouter({
  channels,
  contacts,
  contactsLoaded,
  suspendHashSync,
  setSidebarOpen,
  pendingDeleteFallbackRef,
  hasSetDefaultConversation,
  redirectConversation,
}: UseConversationRouterArgs) {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const [activeConversation, setActiveConversationState] = useState<Conversation | null>(null);
  const activeConversationRef = useRef<Conversation | null>(null);
  const hashSyncEnabledRef = useRef(
    typeof window !== 'undefined'
      ? window.location.hash.length > 0 && parseHashSettingsSection() === null
      : false
  );
  const shouldPushHistoryRef = useRef(false);
  const isHandlingPopstateRef = useRef(false);
  const channelsRef = useRef(channels);
  const contactsRef = useRef(contacts);

  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);
  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  const redirectConversationRef = useRef(redirectConversation);
  redirectConversationRef.current = redirectConversation;

  const reportUnknownHash = useCallback(() => {
    if (!isUnknownHash()) return;
    const hash = window.location.hash;
    toast.error(
      tRef.current('toast_page_not_found', {
        name: hash.length > 32 ? `${hash.substring(0, 32)}…` : hash,
      })
    );
  }, []);

  // Once per page load. The fallback itself is the normal "no hash" route below.
  const reportedInitialHashRef = useRef(false);
  useEffect(() => {
    if (reportedInitialHashRef.current) return;
    reportedInitialHashRef.current = true;
    reportUnknownHash();
  }, [reportUnknownHash]);

  const setActiveConversation = useCallback((conv: Conversation | null) => {
    if (conv && redirectConversationRef.current?.(conv)) return;
    hashSyncEnabledRef.current = true;
    shouldPushHistoryRef.current = true;
    setActiveConversationState(conv);
  }, []);

  const getPublicChannelConversation = useCallback(
    (): Conversation | null => resolvePublicFromChannels(channels),
    [channels]
  );

  // Phase 1: Set initial conversation from URL hash or default to Public channel
  // Only needs channels (fast path) - doesn't wait for contacts
  useEffect(() => {
    if (hasSetDefaultConversation.current || activeConversation) return;

    const hashConv = parseHashSettingsSection() ? null : parseHashConversation();

    // Handle non-data views immediately
    if (hashConv?.type === 'raw') {
      setActiveConversationState({ type: 'raw', id: 'raw', name: t('nav_packet_feed') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'map') {
      setActiveConversationState({
        type: 'map',
        id: 'map',
        name: t('nav_node_map'),
        mapFocusKey: hashConv.mapFocusKey,
        ...(hashConv.mapFocusLatLon && { mapFocusLatLon: hashConv.mapFocusLatLon }),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'visualizer') {
      setActiveConversationState({
        type: 'visualizer',
        id: 'visualizer',
        name: t('nav_mesh_visualizer'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'search') {
      setActiveConversationState({ type: 'search', id: 'search', name: t('nav_message_search') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'trace') {
      setActiveConversationState({ type: 'trace', id: 'trace', name: t('nav_trace') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'node') {
      setActiveConversationState({ type: 'node', id: 'node', name: t('nav_my_node') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'mesh-health') {
      setActiveConversationState({
        type: 'mesh-health',
        id: 'mesh-health',
        name: t('nav_mesh_health'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'mesh-trends') {
      setActiveConversationState({
        type: 'mesh-trends',
        id: 'mesh-trends',
        name: t('nav_mesh_trends'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'spam-guard') {
      setActiveConversationState({
        type: 'spam-guard',
        id: 'spam-guard',
        name: t('nav_spam_guard'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'performance') {
      setActiveConversationState({
        type: 'performance',
        id: 'performance',
        name: t('nav_performance'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'soundscape') {
      setActiveConversationState({
        type: 'soundscape',
        id: 'soundscape',
        name: t('nav_soundscape'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'mesh-discovery') {
      setActiveConversationState({
        type: 'mesh-discovery',
        id: 'mesh-discovery',
        name: t('nav_mesh_discovery'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'snmp') {
      setActiveConversationState({ type: 'snmp', id: hashConv.name, name: t('nav_snmp') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'lan-scan') {
      setActiveConversationState({ type: 'lan-scan', id: 'lan-scan', name: t('nav_lan_scan') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'wardrive') {
      setActiveConversationState({ type: 'wardrive', id: hashConv.name, name: t('nav_wardrive') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'mentions') {
      setActiveConversationState({ type: 'mentions', id: 'mentions', name: t('nav_mentions') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'bookmarks') {
      setActiveConversationState({ type: 'bookmarks', id: 'bookmarks', name: t('nav_bookmarks') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'meshdeck') {
      setActiveConversationState({ type: 'meshdeck', id: 'meshdeck', name: t('nav_meshdeck') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'dashboard') {
      setActiveConversationState({
        type: 'dashboard',
        id: hashConv.name,
        name: t('nav_dashboards'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'fleet') {
      setActiveConversationState({ type: 'fleet', id: hashConv.name, name: t('nav_fleet') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'analyze') {
      setActiveConversationState({ type: 'analyze', id: 'analyze', name: t('nav_analyze_packet') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'packet-history') {
      setActiveConversationState({
        type: 'packet-history',
        id: 'packet-history',
        name: t('nav_packet_history'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'manual') {
      setActiveConversationState({ type: 'manual', id: 'manual', name: t('nav_user_guide') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'knowledge-base') {
      setActiveConversationState({
        type: 'knowledge-base',
        id: 'knowledge-base',
        name: t('nav_knowledge_base'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'link') {
      setActiveConversationState({ type: 'link', id: hashConv.name, name: t('nav_link') });
      hasSetDefaultConversation.current = true;
      return;
    }
    if (hashConv?.type === 'channel-registry') {
      setActiveConversationState({
        type: 'channel-registry',
        id: 'channel-registry',
        name: t('channel_registry_title'),
      });
      hasSetDefaultConversation.current = true;
      return;
    }

    // No hash: optionally restore last-viewed non-data conversation if enabled on this device.
    if (!hashConv && getReopenLastConversationEnabled()) {
      const lastViewed = getLastViewedConversation();
      if (
        lastViewed &&
        (lastViewed.type === 'raw' ||
          lastViewed.type === 'map' ||
          lastViewed.type === 'visualizer' ||
          lastViewed.type === 'trace')
      ) {
        setActiveConversationState(lastViewed);
        hasSetDefaultConversation.current = true;
        return;
      }
    }

    if (channels.length === 0) return;

    // Handle channel hash (ID-first with legacy-name fallback)
    if (hashConv?.type === 'channel') {
      const channel = resolveChannelFromHashToken(hashConv.name, channels);
      if (channel) {
        setActiveConversationState({ type: 'channel', id: channel.key, name: channel.name });
        hasSetDefaultConversation.current = true;
        return;
      }
    }

    // Contact hash - wait for phase 2
    if (hashConv?.type === 'contact' || hashConv?.type === 'contact-info') return;

    // No hash: optionally restore last-viewed conversation if enabled on this device.
    if (!hashConv && getReopenLastConversationEnabled()) {
      const lastViewed = getLastViewedConversation();
      if (lastViewed?.type === 'channel') {
        const channel =
          channels.find((c) => c.key.toLowerCase() === lastViewed.id.toLowerCase()) ||
          resolveChannelFromHashToken(lastViewed.id, channels);
        if (channel) {
          setActiveConversationState({
            type: 'channel',
            id: channel.key,
            name: channel.name,
          });
          hasSetDefaultConversation.current = true;
          return;
        }
      }
      // Last-viewed contact resolution waits for contacts in phase 2.
      if (lastViewed?.type === 'contact') return;
    }

    // No hash or unresolvable - default to Public
    const publicConversation = getPublicChannelConversation();
    if (publicConversation) {
      if (hashConv?.type === 'channel') {
        const token =
          hashConv.name.length > 16 ? hashConv.name.substring(0, 16) + '…' : hashConv.name;
        toast.error(tRef.current('toast_channel_not_found', { name: token }));
      }
      setActiveConversationState(publicConversation);
      hasSetDefaultConversation.current = true;
    }
  }, [channels, activeConversation, getPublicChannelConversation, hasSetDefaultConversation, t]);

  // Phase 2: Resolve contact hash (only if phase 1 didn't set a conversation)
  useEffect(() => {
    if (hasSetDefaultConversation.current || activeConversation) return;

    const hashConv = parseHashSettingsSection() ? null : parseHashConversation();
    if (hashConv?.type === 'contact' || hashConv?.type === 'contact-info') {
      if (!contactsLoaded) return;

      const contact = resolveContactFromHashToken(hashConv.name, contacts);
      if (contact) {
        setActiveConversationState({
          type: hashConv.type,
          id: contact.public_key,
          name: getContactDisplayName(contact.name, contact.public_key, contact.last_advert),
        });
        hasSetDefaultConversation.current = true;
        return;
      }

      // Contact hash didn't match - fall back to Public if channels loaded.
      const token =
        hashConv.name.length > 16 ? hashConv.name.substring(0, 16) + '…' : hashConv.name;
      toast.error(tRef.current('toast_contact_not_found', { name: token }));
      const publicConversation = getPublicChannelConversation();
      if (publicConversation) {
        setActiveConversationState(publicConversation);
        hasSetDefaultConversation.current = true;
      }
      return;
    }

    // No hash: optionally restore a last-viewed contact once contacts are loaded.
    if (!hashConv && getReopenLastConversationEnabled()) {
      const lastViewed = getLastViewedConversation();
      if (lastViewed?.type !== 'contact') return;
      if (!contactsLoaded) return;

      const contact =
        contacts.find((item) => item.public_key.toLowerCase() === lastViewed.id.toLowerCase()) ||
        resolveContactFromHashToken(lastViewed.id, contacts);
      if (contact) {
        setActiveConversationState({
          type: 'contact',
          id: contact.public_key,
          name: getContactDisplayName(contact.name, contact.public_key, contact.last_advert),
        });
        hasSetDefaultConversation.current = true;
        return;
      }

      const publicConversation = getPublicChannelConversation();
      if (publicConversation) {
        setActiveConversationState(publicConversation);
        hasSetDefaultConversation.current = true;
      }
    }
  }, [
    contacts,
    channels,
    activeConversation,
    contactsLoaded,
    getPublicChannelConversation,
    hasSetDefaultConversation,
  ]);

  // Keep ref in sync and update URL hash
  useEffect(() => {
    activeConversationRef.current = activeConversation;
    if (isHandlingPopstateRef.current) {
      // URL is already correct from the browser's popstate - no update needed
      isHandlingPopstateRef.current = false;
    } else if (activeConversation) {
      if (hashSyncEnabledRef.current && !suspendHashSync) {
        if (shouldPushHistoryRef.current) {
          shouldPushHistoryRef.current = false;
          pushUrlHash(activeConversation);
        } else {
          updateUrlHash(activeConversation);
        }
      }
    }
    if (activeConversation && activeConversation.type !== 'search') {
      saveLastViewedConversation(activeConversation);
    }
  }, [activeConversation, suspendHashSync]);

  // Respond to browser back/forward by updating the active conversation
  useEffect(() => {
    const handlePopstate = () => {
      // Settings hash transitions are handled by useAppShell
      if (parseHashSettingsSection() !== null) return;
      // An #add-contact link only opens the New contact form (useAddContactHashRoute);
      // it is not a conversation, so keep the current one.
      if (isAddContactHash()) return;
      reportUnknownHash();

      // Resolve the target from the hash. When the hash is empty or doesn't
      // resolve (e.g. back/forward to the bare URL), fall back to the Public
      // channel rather than clearing to null: the initial-load phases are gated
      // by hasSetDefaultConversation and won't re-resolve, so a null here would
      // strand the app on an empty view with no recovery.
      const conv =
        resolveConversationFromHash(channelsRef.current, contactsRef.current, tRef.current) ??
        resolvePublicFromChannels(channelsRef.current);
      if (!conv) return;
      hashSyncEnabledRef.current = true;
      isHandlingPopstateRef.current = true;
      setActiveConversationState(conv);
    };

    window.addEventListener('popstate', handlePopstate);
    return () => window.removeEventListener('popstate', handlePopstate);
  }, [reportUnknownHash]);

  // If a delete action left us without an active conversation, recover to Public
  useEffect(() => {
    if (!pendingDeleteFallbackRef.current) return;
    if (activeConversation) {
      pendingDeleteFallbackRef.current = false;
      return;
    }

    const publicChannel = findPublicChannel(channels);
    if (!publicChannel) return;

    hasSetDefaultConversation.current = true;
    pendingDeleteFallbackRef.current = false;
    setActiveConversationState({
      type: 'channel',
      id: publicChannel.key,
      name: publicChannel.name,
    });
  }, [activeConversation, channels, hasSetDefaultConversation, pendingDeleteFallbackRef]);

  // Handle conversation selection (closes sidebar on mobile)
  const handleSelectConversation = useCallback(
    (conv: Conversation) => {
      setActiveConversation(conv);
      setSidebarOpen(false);
    },
    [setActiveConversation, setSidebarOpen]
  );

  return {
    activeConversation,
    setActiveConversation,
    activeConversationRef,
    handleSelectConversation,
  };
}
