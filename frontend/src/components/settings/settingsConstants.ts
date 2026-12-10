import {
  Bell,
  Car,
  Database,
  Info,
  MapPin,
  MessageSquare,
  Palette,
  Plug,
  RadioTower,
  Repeat,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { TFn } from '../../i18n';

/**
 * Settings sections, grouped by what the user wants to do. The blocks inside
 * each section are listed in `settingsRegistry.ts`.
 */
export type SettingsSection =
  | 'radio'
  | 'connection'
  | 'host-repeater'
  | 'openhop'
  | 'chat'
  | 'notifications'
  | 'contacts'
  | 'protection'
  | 'map'
  | 'appearance'
  | 'integrations'
  | 'wardrive'
  | 'data'
  | 'about';

export const SETTINGS_SECTION_ORDER: SettingsSection[] = [
  'radio',
  'connection',
  'host-repeater',
  'openhop',
  'chat',
  'notifications',
  'contacts',
  'protection',
  'map',
  'appearance',
  'integrations',
  'wardrive',
  'data',
  'about',
];

/**
 * Section keys from before the task grouping (2026-12). `#settings/<old>`
 * links and bookmarks still open the section that now holds that content.
 */
export const LEGACY_SETTINGS_SECTION_ALIASES: Readonly<Record<string, SettingsSection>> = {
  local: 'appearance',
  'radio-app': 'contacts',
  fanout: 'integrations',
  database: 'data',
  'handy-info': 'about',
};

/** A current or legacy section key to the current section, or null when unknown. */
export function resolveSettingsSection(raw: string | null | undefined): SettingsSection | null {
  if (!raw) return null;
  if ((SETTINGS_SECTION_ORDER as string[]).includes(raw)) return raw as SettingsSection;
  return Object.prototype.hasOwnProperty.call(LEGACY_SETTINGS_SECTION_ALIASES, raw)
    ? LEGACY_SETTINGS_SECTION_ALIASES[raw]
    : null;
}

/** Sections that only exist for some radios or server features. */
export function isSettingsSectionAvailable(
  section: SettingsSection,
  features: { isOpenHop: boolean; isWardrive: boolean }
): boolean {
  if (section === 'openhop') return features.isOpenHop;
  if (section === 'wardrive') return features.isWardrive;
  return true;
}

const SETTINGS_SECTION_LABEL_KEYS: Record<SettingsSection, string> = {
  radio: 'settings_section_radio',
  connection: 'settings_section_connection',
  'host-repeater': 'settings_section_host_repeater',
  openhop: 'settings_section_openhop',
  chat: 'settings_section_chat',
  notifications: 'settings_section_notifications',
  contacts: 'settings_section_contacts',
  protection: 'settings_section_protection',
  map: 'settings_section_map',
  appearance: 'settings_section_appearance',
  integrations: 'settings_section_integrations',
  wardrive: 'settings_section_wardrive',
  data: 'settings_section_data',
  about: 'settings_section_about',
};

export function settingsSectionLabelKey(section: SettingsSection): string {
  return SETTINGS_SECTION_LABEL_KEYS[section];
}

export function settingsSectionLabel(section: SettingsSection, t: TFn): string {
  return t(SETTINGS_SECTION_LABEL_KEYS[section]);
}

export const SETTINGS_SECTION_ICONS: Record<SettingsSection, LucideIcon> = {
  radio: RadioTower,
  connection: Plug,
  'host-repeater': Repeat,
  openhop: ShieldAlert,
  chat: MessageSquare,
  notifications: Bell,
  contacts: Users,
  protection: ShieldCheck,
  map: MapPin,
  appearance: Palette,
  integrations: Share2,
  wardrive: Car,
  data: Database,
  about: Info,
};
