import { startTransition, useCallback, useEffect, useRef, useState } from 'react';

import { getLocalLabel, type LocalLabel } from '../utils/localLabel';
import { getSavedDistanceUnit, type DistanceUnit } from '../utils/distanceUnits';
import { getSavedRenderRichPayloads } from '../utils/richPayloadPreference';
import { getSavedShowPathHopWidth } from '../utils/pathHopWidthPreference';
import { getSavedLocationMapPreview } from '../utils/locationPreviewPreference';
import type { SettingsSection } from '../components/settings/settingsConstants';
import { requestSettingsSection } from '../utils/settingsNavigation';
import { parseHashSettingsSection, updateSettingsHash, pushSettingsHash } from '../utils/urlHash';

interface UseAppShellResult {
  showNewMessage: boolean;
  showSettings: boolean;
  settingsSection: SettingsSection;
  sidebarOpen: boolean;
  showCracker: boolean;
  crackerRunning: boolean;
  localLabel: LocalLabel;
  distanceUnit: DistanceUnit;
  renderRichPayloads: boolean;
  showPathHopWidth: boolean;
  showLocationPreview: boolean;
  setSettingsSection: (section: SettingsSection) => void;
  setSidebarOpen: (open: boolean) => void;
  setCrackerRunning: (running: boolean) => void;
  setLocalLabel: (label: LocalLabel) => void;
  setDistanceUnit: (unit: DistanceUnit) => void;
  setRenderRichPayloads: (enabled: boolean) => void;
  setShowPathHopWidth: (enabled: boolean) => void;
  setShowLocationPreview: (enabled: boolean) => void;
  handleCloseSettingsView: () => void;
  handleToggleSettingsView: () => void;
  handleOpenNewMessage: () => void;
  handleCloseNewMessage: () => void;
  handleToggleCracker: () => void;
}

export function useAppShell(): UseAppShellResult {
  const initialSettingsSection = typeof window === 'undefined' ? null : parseHashSettingsSection();
  const [showNewMessage, setShowNewMessage] = useState(false);
  const [showSettings, setShowSettings] = useState(() => initialSettingsSection !== null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(
    () => initialSettingsSection ?? 'radio'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showCracker, setShowCracker] = useState(false);
  const [crackerRunning, setCrackerRunning] = useState(false);
  const [localLabel, setLocalLabel] = useState(getLocalLabel);
  const [distanceUnit, setDistanceUnit] = useState(getSavedDistanceUnit);
  const [renderRichPayloads, setRenderRichPayloads] = useState(getSavedRenderRichPayloads);
  const [showPathHopWidth, setShowPathHopWidth] = useState(getSavedShowPathHopWidth);
  const [showLocationPreview, setShowLocationPreview] = useState(getSavedLocationMapPreview);
  const previousHashRef = useRef('');
  const isOpeningSettingsRef = useRef(false);
  const pushedSettingsEntryRef = useRef(false);

  useEffect(() => {
    if (showSettings) {
      if (isOpeningSettingsRef.current) {
        pushSettingsHash(settingsSection);
        isOpeningSettingsRef.current = false;
      } else {
        updateSettingsHash(settingsSection);
      }
    }
  }, [settingsSection, showSettings]);

  const handleCloseSettingsView = useCallback(() => {
    startTransition(() => setShowSettings(false));
    setSidebarOpen(false);
    if (typeof window !== 'undefined') {
      if (pushedSettingsEntryRef.current) {
        pushedSettingsEntryRef.current = false;
        window.history.back();
      } else if (parseHashSettingsSection() !== null) {
        window.history.replaceState(null, '', previousHashRef.current || window.location.pathname);
      }
    }
  }, []);

  const handleToggleSettingsView = useCallback(() => {
    if (showSettings) {
      handleCloseSettingsView();
      return;
    }

    if (typeof window !== 'undefined') {
      previousHashRef.current =
        parseHashSettingsSection() === null ? window.location.hash : previousHashRef.current;
    }
    isOpeningSettingsRef.current = true;
    pushedSettingsEntryRef.current = true;
    startTransition(() => {
      setShowSettings(true);
    });
    setSidebarOpen(false);
  }, [handleCloseSettingsView, showSettings]);

  // A `#settings/<section>` link the app was opened with: the phone layout is a
  // list of folded sections, so ask for that one to be unfolded.
  const linkedSectionRef = useRef(initialSettingsSection);
  useEffect(() => {
    if (linkedSectionRef.current) requestSettingsSection(linkedSectionRef.current);
  }, []);

  // Respond to browser back/forward navigating into or out of settings
  useEffect(() => {
    const handlePopstate = () => {
      const section = parseHashSettingsSection();
      if (section !== null) {
        // Don't set pushedSettingsEntryRef here - the user arrived via
        // back/forward, not by opening settings.  Closing settings should
        // replaceState, not history.back(), to avoid popping an unrelated entry.
        requestSettingsSection(section);
        startTransition(() => {
          setShowSettings(true);
          setSettingsSection(section);
        });
      } else {
        // After the other popstate listeners: closing settings lets the
        // conversation router rewrite the hash, so it has to have read it first.
        window.setTimeout(() => startTransition(() => setShowSettings(false)), 0);
      }
    };

    window.addEventListener('popstate', handlePopstate);
    return () => window.removeEventListener('popstate', handlePopstate);
  }, []);

  const handleOpenNewMessage = useCallback(() => {
    setShowNewMessage(true);
    setSidebarOpen(false);
  }, []);

  const handleCloseNewMessage = useCallback(() => {
    setShowNewMessage(false);
  }, []);

  const handleToggleCracker = useCallback(() => {
    setShowCracker((prev) => !prev);
  }, []);

  return {
    showNewMessage,
    showSettings,
    settingsSection,
    sidebarOpen,
    showCracker,
    crackerRunning,
    localLabel,
    distanceUnit,
    renderRichPayloads,
    showPathHopWidth,
    showLocationPreview,
    setSettingsSection,
    setSidebarOpen,
    setCrackerRunning,
    setLocalLabel,
    setDistanceUnit,
    setRenderRichPayloads,
    setShowPathHopWidth,
    setShowLocationPreview,
    handleCloseSettingsView,
    handleToggleSettingsView,
    handleOpenNewMessage,
    handleCloseNewMessage,
    handleToggleCracker,
  };
}
