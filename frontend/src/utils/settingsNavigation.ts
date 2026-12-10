import type { SettingsSection } from '../components/settings/settingsConstants';

/**
 * Ask Settings to unfold a section. On a wide screen the section named in the
 * URL is the page, but the phone layout is a list of folded sections: the
 * caller requests one and opens Settings; `SettingsModal` takes it when it
 * mounts, or right away when it is already open.
 */
export const SETTINGS_SECTION_EVENT = 'rtfm-settings-section';

let pending: SettingsSection | null = null;

export function requestSettingsSection(section: SettingsSection): void {
  pending = section;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SETTINGS_SECTION_EVENT));
}

/** The requested section, once; null when none is waiting. */
export function takeSettingsSection(): SettingsSection | null {
  const section = pending;
  pending = null;
  return section;
}
