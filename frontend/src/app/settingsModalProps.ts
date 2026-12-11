import type { ComponentProps } from 'react';

import type { AppShell } from '../components/AppShell';
import type {
  useAppSettings,
  useContactsAndChannels,
  useNewNodeNotifications,
  useRadioControl,
} from '../hooks';
import type { TFn } from '../i18n';
import { pageConversation } from '../navigation/pageRegistry';
import type { Conversation } from '../types';

interface SettingsModalDeps {
  t: TFn;
  radio: ReturnType<typeof useRadioControl>;
  settings: ReturnType<typeof useAppSettings>;
  directory: ReturnType<typeof useContactsAndChannels>;
  newNode: ReturnType<typeof useNewNodeNotifications>;
  handleCloseSettingsView: () => void;
  handleSelectConversation: (conversation: Conversation) => void;
}

/** Props of the settings view. */
export function buildSettingsModalProps({
  t,
  radio,
  settings,
  directory,
  newNode,
  handleCloseSettingsView,
  handleSelectConversation,
}: SettingsModalDeps): ComponentProps<typeof AppShell>['settingsProps'] {
  const {
    health,
    config,
    handleSaveConfig,
    handleSetPrivateKey,
    handleReboot,
    handleDisconnect,
    handleReconnect,
    handleAdvertise,
    handleHealthRefresh,
  } = radio;
  const {
    appSettings,
    fetchAppSettings,
    handleSaveAppSettings,
    handleToggleTrackedTelemetry,
    handleToggleTrackedTelemetryContact,
  } = settings;
  const { contacts, channels, setChannels } = directory;
  const {
    newNodeNotificationsSupported,
    newNodeNotificationsPermission,
    newNodeNotificationsEnabled,
    newNodeNotificationTypes,
    setNewNodeNotificationsEnabled,
    setNewNodeNotificationType,
  } = newNode;

  return {
    config,
    health,
    appSettings,
    onSave: handleSaveConfig,
    onSaveAppSettings: handleSaveAppSettings,
    onSetPrivateKey: handleSetPrivateKey,
    onReboot: handleReboot,
    onDisconnect: handleDisconnect,
    onReconnect: handleReconnect,
    onAdvertise: handleAdvertise,
    onHealthRefresh: handleHealthRefresh,
    onRefreshAppSettings: fetchAppSettings,
    onOpenContactsPage: () => {
      handleCloseSettingsView();
      handleSelectConversation(pageConversation('contacts', t));
    },
    contacts,
    channels,
    onBulkDeleteChannels: (deletedKeys: string[]) => {
      const keySet = new Set(deletedKeys.map((k) => k.toLowerCase()));
      setChannels((prev) => prev.filter((c) => !keySet.has(c.key.toLowerCase())));
    },
    trackedTelemetryRepeaters: appSettings?.tracked_telemetry_repeaters ?? [],
    onToggleTrackedTelemetry: handleToggleTrackedTelemetry,
    trackedTelemetryContacts: appSettings?.tracked_telemetry_contacts ?? [],
    onToggleTrackedTelemetryContact: handleToggleTrackedTelemetryContact,
    newNodeNotificationsSupported,
    newNodeNotificationsPermission,
    newNodeNotificationsEnabled,
    newNodeNotificationTypes,
    onSetNewNodeNotificationsEnabled: setNewNodeNotificationsEnabled,
    onSetNewNodeNotificationType: setNewNodeNotificationType,
  };
}
