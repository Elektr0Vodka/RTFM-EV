import type { ComponentProps } from 'react';

import type { AppShell } from '../components/AppShell';
import type { SearchNavigateTarget } from '../components/SearchView';
import type { TFn } from '../i18n';
import type { useConversationNavigation } from '../hooks';
import type {
  AppSettings,
  Channel,
  Contact,
  ContactGroup,
  HealthStatus,
  RadioConfig,
} from '../types';
import { getContactDisplayName } from '../utils/pubkey';

type ShellProps = ComponentProps<typeof AppShell>;
type ContactInfoPaneProps = ShellProps['contactInfoPaneProps'];
type ChannelInfoPaneProps = ShellProps['channelInfoPaneProps'];
type ContactInfoViewProps = NonNullable<
  ShellProps['conversationPaneProps']['contactInfoViewProps']
>;

interface InfoPaneDeps {
  t: TFn;
  nav: ReturnType<typeof useConversationNavigation>;
  contacts: Contact[];
  channels: Channel[];
  config: RadioConfig | null;
  health: HealthStatus | null;
  appSettings: AppSettings | null;
  onToggleFavorite: ChannelInfoPaneProps['onToggleFavorite'];
  onToggleBlockedKey: (key: string) => Promise<void>;
  onToggleBlockedName: (name: string) => Promise<void>;
  onToggleTrackedTelemetryContact: ContactInfoPaneProps['onToggleTrackedTelemetryContact'];
  onUpdateContactGroups: (next: ContactGroup[]) => Promise<void>;
}

const quoteSearchOperatorValue = (value: string): string => {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
};

/**
 * Props of the contact and channel info panes (side sheets) and of the
 * full-page contact view, which show the same actions.
 */
export function buildInfoPaneProps({
  t,
  nav,
  contacts,
  channels,
  config,
  health,
  appSettings,
  onToggleFavorite,
  onToggleBlockedKey,
  onToggleBlockedName,
  onToggleTrackedTelemetryContact,
  onUpdateContactGroups,
}: InfoPaneDeps): {
  contactInfoViewProps: ContactInfoViewProps;
  contactInfoPaneProps: ContactInfoPaneProps;
  channelInfoPaneProps: ChannelInfoPaneProps;
} {
  const {
    infoPaneContactKey,
    infoPaneFromChannel,
    infoPaneChannelKey,
    handleOpenContactInfo,
    handleCloseContactInfo,
    handleCloseChannelInfo,
    handleSelectConversationWithTargetReset,
    handleNavigateToChannel,
    handleNavigateToMessage,
    handleOpenSearchWithQuery,
  } = nav;

  const openContactChat = (publicKey: string) => {
    const target = contacts.find((c) => c.public_key === publicKey);
    handleSelectConversationWithTargetReset({
      type: 'contact',
      id: publicKey,
      name: getContactDisplayName(
        target?.name ?? null,
        publicKey,
        target?.last_advert ?? null,
        target?.nickname
      ),
    });
  };
  const handleOpenFleetAsset = (assetId: number) => {
    handleSelectConversationWithTargetReset({
      type: 'fleet',
      id: String(assetId),
      name: t('nav_fleet'),
    });
  };

  const contactInfoViewProps: ContactInfoViewProps = {
    onNavigateToChannel: handleNavigateToChannel,
    onNavigateToMessage: handleNavigateToMessage,
    onSearchMessagesByKey: (publicKey: string) => {
      handleOpenSearchWithQuery(`user:${publicKey}`);
    },
    onToggleBlockedKey,
    onToggleBlockedName,
    trackedTelemetryContacts: appSettings?.tracked_telemetry_contacts ?? [],
    onToggleTrackedTelemetryContact,
    contactGroups: appSettings?.contact_groups ?? [],
    onUpdateContactGroups,
    onOpenConversation: openContactChat,
    onOpenFleetAsset: handleOpenFleetAsset,
  };

  const contactInfoPaneProps: ContactInfoPaneProps = {
    cliSupported: !!health?.radio_device_info?.cli_supported,
    contactKey: infoPaneContactKey,
    fromChannel: infoPaneFromChannel,
    onClose: handleCloseContactInfo,
    contacts,
    config,
    onToggleFavorite,
    onNavigateToChannel: handleNavigateToChannel,
    onNavigateToMessage: (target: SearchNavigateTarget) => {
      handleCloseContactInfo();
      handleNavigateToMessage(target);
    },
    onSearchMessagesByKey: (publicKey: string) => {
      handleOpenSearchWithQuery(`user:${publicKey}`);
    },
    onSearchMessagesByName: (name: string) => {
      handleOpenSearchWithQuery(`user:${quoteSearchOperatorValue(name)}`);
    },
    onToggleBlockedKey,
    onToggleBlockedName,
    blockedKeys: appSettings?.blocked_keys ?? [],
    blockedNames: appSettings?.blocked_names ?? [],
    trackedTelemetryContacts: appSettings?.tracked_telemetry_contacts ?? [],
    onToggleTrackedTelemetryContact,
    analyzerSites: appSettings?.analyzer_sites ?? [],
    contactGroups: appSettings?.contact_groups ?? [],
    onUpdateContactGroups,
    onOpenContactInfo: handleOpenContactInfo,
    onOpenConversation: (publicKey: string) => {
      openContactChat(publicKey);
      handleCloseContactInfo();
    },
    onOpenFleetAsset: (assetId: number) => {
      handleOpenFleetAsset(assetId);
      handleCloseContactInfo();
    },
  };

  const channelInfoPaneProps: ChannelInfoPaneProps = {
    channelKey: infoPaneChannelKey,
    onClose: handleCloseChannelInfo,
    channels,
    onToggleFavorite,
    analyzerSites: appSettings?.analyzer_sites ?? [],
    contactGroups: appSettings?.contact_groups ?? [],
    onUpdateContactGroups,
    onEditInRegistry: (channelKey: string) => {
      handleCloseChannelInfo();
      handleSelectConversationWithTargetReset({
        type: 'channel-registry',
        id: 'channel-registry',
        name: t('channel_registry_title'),
        registryEditKey: channelKey,
      });
    },
  };

  return { contactInfoViewProps, contactInfoPaneProps, channelInfoPaneProps };
}
