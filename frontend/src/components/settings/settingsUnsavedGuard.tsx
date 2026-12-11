import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import { parseHashSettingsSection, pushSettingsHash } from '../../utils/urlHash';
import type { SettingsSection } from './settingsConstants';

interface UnsavedRegistry {
  setDirty: (id: string, dirty: boolean) => void;
  hasUnsaved: () => boolean;
  clear: () => void;
}

const UnsavedContext = createContext<UnsavedRegistry | null>(null);

// The history guard has to see `popstate` before the app's own listeners, which
// switch the view synchronously. Browsers call `window` listeners in the order
// they were added (capture or not), so this one is added when the module loads.
let historyInterceptor: ((event: PopStateEvent) => void) | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (event) => historyInterceptor?.(event));
}

/**
 * Tracks which settings forms hold edits that are not saved yet. Wrap the
 * settings page (navigation and content) in one provider.
 */
export function SettingsUnsavedProvider({ children }: { children: ReactNode }) {
  const dirtyRef = useRef(new Set<string>());
  const value = useMemo<UnsavedRegistry>(
    () => ({
      setDirty: (id, dirty) => {
        if (dirty) dirtyRef.current.add(id);
        else dirtyRef.current.delete(id);
      },
      hasUnsaved: () => dirtyRef.current.size > 0,
      clear: () => dirtyRef.current.clear(),
    }),
    []
  );
  return <UnsavedContext.Provider value={value}>{children}</UnsavedContext.Provider>;
}

/**
 * A part of a section with its own sub-navigation (the OpenHop tabs). Forms
 * inside report here and to the page, so `useSettingsLeaveGuard()` called inside
 * only asks about edits that switching the sub-navigation would drop.
 */
export function SettingsUnsavedScope({ children }: { children: ReactNode }) {
  const parent = useContext(UnsavedContext);
  const dirtyRef = useRef(new Set<string>());
  const value = useMemo<UnsavedRegistry>(
    () => ({
      setDirty: (id, dirty) => {
        if (dirty) dirtyRef.current.add(id);
        else dirtyRef.current.delete(id);
        parent?.setDirty(id, dirty);
      },
      hasUnsaved: () => dirtyRef.current.size > 0,
      clear: () => {
        dirtyRef.current.forEach((id) => parent?.setDirty(id, false));
        dirtyRef.current.clear();
      },
    }),
    [parent]
  );
  return <UnsavedContext.Provider value={value}>{children}</UnsavedContext.Provider>;
}

/** Reports a form's unsaved state; the entry is dropped when the form unmounts. */
export function useSettingsUnsaved(id: string, dirty: boolean): void {
  const registry = useContext(UnsavedContext);
  // A form can be mounted twice (two open sections on a phone): one entry each.
  const key = `${id}:${useId()}`;
  useEffect(() => {
    registry?.setDirty(key, dirty);
  }, [registry, key, dirty]);
  useEffect(() => () => registry?.setDirty(key, false), [registry, key]);
}

/**
 * Resolves true when it is fine to leave the current section: nothing is
 * unsaved, or the user chose to discard the edits.
 */
export function useSettingsLeaveGuard(): () => Promise<boolean> {
  const registry = useContext(UnsavedContext);
  const confirm = useConfirm();
  const t = useT();
  return useCallback(async () => {
    if (!registry?.hasUnsaved()) return true;
    const ok = await confirm({
      title: t('settings_unsaved_title'),
      description: t('settings_unsaved_description'),
      confirmLabel: t('settings_unsaved_discard'),
      cancelLabel: t('settings_unsaved_stay'),
      destructive: true,
    });
    if (ok) registry.clear();
    return ok;
  }, [registry, confirm, t]);
}

/**
 * Browser back/forward and a typed `#...` address leave the section without
 * going through the app's navigation. While edits are unsaved this puts the
 * settings address back, keeps the app's own history listeners from running and
 * asks; "discard" then steps back to the address the browser had moved to.
 * `openSection` is the section on screen, or null when settings are closed.
 */
export function useSettingsHistoryGuard(openSection: SettingsSection | null): void {
  const registry = useContext(UnsavedContext);
  const leaveGuard = useSettingsLeaveGuard();
  useEffect(() => {
    if (openSection === null) return;
    const onPopState = (event: PopStateEvent) => {
      if (!registry?.hasUnsaved() || parseHashSettingsSection() === openSection) return;
      event.stopImmediatePropagation();
      pushSettingsHash(openSection);
      void leaveGuard().then((ok) => {
        if (ok) window.history.back();
      });
    };
    historyInterceptor = onPopState;
    return () => {
      if (historyInterceptor === onPopState) historyInterceptor = null;
    };
  }, [openSection, registry, leaveGuard]);
}
