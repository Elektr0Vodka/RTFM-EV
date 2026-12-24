import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '../api';
import { toast } from './ui/sonner';
import { Button } from './ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet';
import type {
  Contact,
  PaneState,
  RepeaterAclResponse,
  RepeaterLppTelemetryResponse,
  RepeaterStatusResponse,
} from '../types';
import { TelemetryPane } from './repeater/RepeaterTelemetryPane';
import { AclPane } from './repeater/RepeaterAclPane';
import { LppTelemetryPane } from './repeater/RepeaterLppTelemetryPane';
import { ConsolePane } from './repeater/RepeaterConsolePane';
import { RepeaterConfigHistoryPane } from './repeater/RepeaterConfigHistoryPane';
import { RepeaterLogin } from './RepeaterLogin';
import { RoomClockNotice } from './RoomClockNotice';
import { ServerLoginStatusBanner } from './ServerLoginStatusBanner';
import { useRememberedServerPassword } from '../hooks/useRememberedServerPassword';
import {
  buildServerLoginAttemptFromError,
  buildServerLoginAttemptFromResponse,
  type ServerLoginAttemptState,
} from '../utils/serverLoginState';
import { useT } from '../i18n';

interface RoomServerPanelProps {
  contact: Contact;
  onAuthenticatedChange?: (authenticated: boolean) => void;
  /**
   * Log in once on mount when a password is remembered. A login is an RF
   * transmission, so only the room conversation asks for it; the contact info
   * page mounts this panel too and must stay silent.
   */
  autoLogin?: boolean;
}

type RoomPaneKey = 'status' | 'acl' | 'lppTelemetry';

type RoomPaneData = {
  status: RepeaterStatusResponse | null;
  acl: RepeaterAclResponse | null;
  lppTelemetry: RepeaterLppTelemetryResponse | null;
};

type RoomPaneStates = Record<RoomPaneKey, PaneState>;

type ConsoleEntry = {
  command: string;
  response: string;
  timestamp: number;
  outgoing: boolean;
};

const INITIAL_PANE_STATE: PaneState = {
  loading: false,
  attempt: 0,
  error: null,
  fetched_at: null,
};

function createInitialPaneStates(): RoomPaneStates {
  return {
    status: { ...INITIAL_PANE_STATE },
    acl: { ...INITIAL_PANE_STATE },
    lppTelemetry: { ...INITIAL_PANE_STATE },
  };
}

function createInitialPaneData(): RoomPaneData {
  return { status: null, acl: null, lppTelemetry: null };
}

// ---------------------------------------------------------------------------
// In-memory LRU cache so room login state survives conversation switches
// ---------------------------------------------------------------------------

interface RoomCacheEntry {
  authenticated: boolean;
  loginError: string | null;
  lastLoginAttempt: ServerLoginAttemptState | null;
  paneData: RoomPaneData;
  paneStates: RoomPaneStates;
  consoleHistory: ConsoleEntry[];
}

const MAX_CACHED_ROOMS = 8;
const roomCache = new Map<string, RoomCacheEntry>();

function getCachedRoom(publicKey: string): RoomCacheEntry | null {
  const cached = roomCache.get(publicKey);
  if (!cached) return null;
  // Touch for LRU
  roomCache.delete(publicKey);
  roomCache.set(publicKey, cached);
  return {
    ...cached,
    paneData: { ...cached.paneData },
    paneStates: {
      status: { ...cached.paneStates.status, loading: false },
      acl: { ...cached.paneStates.acl, loading: false },
      lppTelemetry: { ...cached.paneStates.lppTelemetry, loading: false },
    },
    consoleHistory: cached.consoleHistory.map((e) => ({ ...e })),
  };
}

function setCachedRoom(publicKey: string, entry: RoomCacheEntry) {
  roomCache.delete(publicKey);
  roomCache.set(publicKey, {
    ...entry,
    paneData: { ...entry.paneData },
    paneStates: {
      status: { ...entry.paneStates.status, loading: false },
      acl: { ...entry.paneStates.acl, loading: false },
      lppTelemetry: { ...entry.paneStates.lppTelemetry, loading: false },
    },
    consoleHistory: entry.consoleHistory.map((e) => ({ ...e })),
  });
  if (roomCache.size > MAX_CACHED_ROOMS) {
    const lruKey = roomCache.keys().next().value as string | undefined;
    if (lruKey) roomCache.delete(lruKey);
  }
}

export function resetRoomCacheForTests() {
  roomCache.clear();
}

export function RoomServerPanel({
  contact,
  onAuthenticatedChange,
  autoLogin = false,
}: RoomServerPanelProps) {
  const t = useT();
  const {
    password,
    storedPassword,
    setPassword,
    rememberPassword,
    setRememberPassword,
    persistAfterLogin,
  } = useRememberedServerPassword('room', contact.public_key);

  const cached = useMemo(() => getCachedRoom(contact.public_key), [contact.public_key]);

  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(cached?.loginError ?? null);
  const [authenticated, setAuthenticated] = useState(cached?.authenticated ?? false);
  const [lastLoginAttempt, setLastLoginAttempt] = useState<ServerLoginAttemptState | null>(
    cached?.lastLoginAttempt ?? null
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [paneData, setPaneData] = useState<RoomPaneData>(cached?.paneData ?? createInitialPaneData);
  const [paneStates, setPaneStates] = useState<RoomPaneStates>(
    cached?.paneStates ?? createInitialPaneStates
  );
  const [consoleHistory, setConsoleHistory] = useState<ConsoleEntry[]>(
    cached?.consoleHistory ?? []
  );
  const [consoleLoading, setConsoleLoading] = useState(false);
  // Bumped after a resync, so the clock notice reads the room's state again.
  const [resyncCount, setResyncCount] = useState(0);

  // Persist to cache on every state change
  useEffect(() => {
    setCachedRoom(contact.public_key, {
      authenticated,
      loginError,
      lastLoginAttempt,
      paneData,
      paneStates,
      consoleHistory,
    });
  }, [
    contact.public_key,
    authenticated,
    loginError,
    lastLoginAttempt,
    paneData,
    paneStates,
    consoleHistory,
  ]);

  useEffect(() => {
    onAuthenticatedChange?.(authenticated);
  }, [authenticated, onAuthenticatedChange]);

  const refreshPane = useCallback(
    async <K extends RoomPaneKey>(pane: K, loader: () => Promise<RoomPaneData[K]>) => {
      setPaneStates((prev) => ({
        ...prev,
        [pane]: {
          ...prev[pane],
          loading: true,
          attempt: prev[pane].attempt + 1,
          error: null,
        },
      }));

      try {
        const data = await loader();
        setPaneData((prev) => ({ ...prev, [pane]: data }));
        setPaneStates((prev) => ({
          ...prev,
          [pane]: {
            loading: false,
            attempt: prev[pane].attempt,
            error: null,
            fetched_at: Date.now(),
          },
        }));
      } catch (err) {
        setPaneStates((prev) => ({
          ...prev,
          [pane]: {
            ...prev[pane],
            loading: false,
            error: err instanceof Error ? err.message : t('error_unknown'),
          },
        }));
      }
    },
    [t]
  );

  const performLogin = useCallback(
    async (
      nextPassword: string,
      method: 'password' | 'blank',
      resyncHistory = false
    ): Promise<boolean> => {
      if (loginLoading) return false;

      setLoginLoading(true);
      setLoginError(null);
      try {
        const result = resyncHistory
          ? await api.roomLogin(contact.public_key, nextPassword, true)
          : await api.roomLogin(contact.public_key, nextPassword);
        setLastLoginAttempt(buildServerLoginAttemptFromResponse(t, method, result, 'room'));
        setAuthenticated(true);
        if (resyncHistory) setResyncCount((count) => count + 1);
        if (result.authenticated) {
          toast.success(
            resyncHistory ? t('room_resync_started_toast') : t('room_login_confirmed_toast')
          );
        } else {
          toast.warning(t('room_login_unconfirmed_toast_title'), {
            description: result.message ?? t('room_login_unconfirmed_toast_default_desc'),
          });
        }
        return result.authenticated;
      } catch (err) {
        const message = err instanceof Error ? err.message : t('error_unknown');
        setLastLoginAttempt(buildServerLoginAttemptFromError(t, method, message, 'room'));
        setAuthenticated(true);
        setLoginError(message);
        toast.error(t('room_login_failed_toast_title'), {
          description: t('room_login_failed_toast_desc', { message }),
        });
        return false;
      } finally {
        setLoginLoading(false);
      }
    },
    [contact.public_key, loginLoading, t]
  );

  const handleLogin = useCallback(
    async (nextPassword: string) => {
      // A password is remembered only once the room confirmed it.
      if (await performLogin(nextPassword, 'password')) persistAfterLogin(nextPassword);
    },
    [performLogin, persistAfterLogin]
  );

  const handleLoginAsGuest = useCallback(async () => {
    if (await performLogin('', 'blank')) persistAfterLogin('');
  }, [performLogin, persistAfterLogin]);

  // Log in once on open when we already know the password, so reopening a room
  // pulls the backlog without a manual click. The ref guard is deliberate: a
  // failed login must never retry, because every login is scarce mesh traffic.
  const autoLoginFiredRef = useRef(false);
  useEffect(() => {
    if (!autoLogin) return;
    if (autoLoginFiredRef.current || authenticated || loginLoading || !storedPassword) return;
    autoLoginFiredRef.current = true;
    void handleLogin(storedPassword);
  }, [autoLogin, storedPassword, authenticated, loginLoading, handleLogin]);

  const handleConsoleCommand = useCallback(
    async (command: string) => {
      setConsoleLoading(true);
      const timestamp = Date.now();
      setConsoleHistory((prev) => [
        ...prev,
        { command, response: command, timestamp, outgoing: true },
      ]);
      try {
        const response = await api.sendRepeaterCommand(contact.public_key, command);
        setConsoleHistory((prev) => [
          ...prev,
          {
            command,
            response: response.response,
            timestamp: Date.now(),
            outgoing: false,
          },
        ]);
      } catch (err) {
        const message = err instanceof Error ? err.message : t('error_unknown');
        setConsoleHistory((prev) => [
          ...prev,
          {
            command,
            response: t('repeater_console_error_response', { message }),
            timestamp: Date.now(),
            outgoing: false,
          },
        ]);
      } finally {
        setConsoleLoading(false);
      }
    },
    [contact.public_key, t]
  );

  // Resync history replays up to 32 posts over RF, so it takes a second click.
  const [confirmResync, setConfirmResync] = useState(false);
  useEffect(() => {
    if (!confirmResync) return;
    const timer = setTimeout(() => setConfirmResync(false), 5000);
    return () => clearTimeout(timer);
  }, [confirmResync]);

  const handleResyncHistory = useCallback(() => {
    if (!confirmResync) {
      setConfirmResync(true);
      return;
    }
    setConfirmResync(false);
    void performLogin(password, password.trim() ? 'password' : 'blank', true);
  }, [confirmResync, password, performLogin]);

  const panelTitle = useMemo(() => contact.name || contact.public_key.slice(0, 12), [contact]);
  const showLoginFailureState =
    lastLoginAttempt !== null && lastLoginAttempt.outcome !== 'confirmed';

  if (!authenticated) {
    return (
      <div className="flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
          <RepeaterLogin
            repeaterName={panelTitle}
            loading={loginLoading}
            error={loginError}
            password={password}
            onPasswordChange={setPassword}
            rememberPassword={rememberPassword}
            onRememberPasswordChange={setRememberPassword}
            onLogin={handleLogin}
            onLoginAsGuest={handleLoginAsGuest}
            description={t('room_login_description')}
            passwordPlaceholder={t('room_password_placeholder')}
            guestLabel={t('room_login_guest_label')}
          />
        </div>
      </div>
    );
  }

  return (
    <section className="border-b border-border bg-muted/20 px-4 py-3">
      <div className="space-y-3">
        <RoomClockNotice
          contact={contact}
          refreshKey={resyncCount}
          resync={{
            label: loginLoading
              ? t('room_syncing')
              : confirmResync
                ? t('room_resync_history_confirm')
                : t('room_resync_history'),
            disabled: loginLoading,
            confirming: confirmResync,
            onClick: handleResyncHistory,
          }}
        />
        {showLoginFailureState ? (
          <ServerLoginStatusBanner
            attempt={lastLoginAttempt}
            loading={loginLoading}
            canRetryPassword={password.trim().length > 0}
            onRetryPassword={() => handleLogin(password)}
            onRetryBlank={handleLoginAsGuest}
            blankRetryLabel={t('repeater_retry_existing_access_login')}
            showRetryActions={false}
          />
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showLoginFailureState ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleLogin(password)}
                disabled={loginLoading || password.trim().length === 0}
              >
                {t('repeater_retry_password_login')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleLoginAsGuest}
                disabled={loginLoading}
              >
                {t('repeater_retry_existing_access_login')}
              </Button>
            </div>
          ) : (
            <div />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loginLoading}
              title={t('room_sync_now_title')}
              onClick={() => performLogin(password, password.trim() ? 'password' : 'blank')}
            >
              {loginLoading ? t('room_syncing') : t('room_sync_now')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAdvancedOpen((prev) => !prev)}
            >
              {advancedOpen ? t('room_hide_tools') : t('room_show_tools')}
            </Button>
          </div>
        </div>
      </div>
      <Sheet open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <SheetContent side="right" className="w-full sm:max-w-4xl p-0 flex flex-col">
          <SheetHeader className="sr-only">
            <SheetTitle>{t('room_tools_title')}</SheetTitle>
            <SheetDescription>{t('room_tools_description')}</SheetDescription>
          </SheetHeader>
          <div className="border-b border-border px-4 py-3 pr-14">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold">{t('room_tools_title')}</h2>
                <p className="text-sm text-muted-foreground">{panelTitle}</p>
              </div>
              <Button
                type="button"
                variant={confirmResync ? 'destructive' : 'outline'}
                size="sm"
                className="shrink-0"
                disabled={loginLoading}
                title={t('room_resync_history_title')}
                onClick={handleResyncHistory}
              >
                {loginLoading
                  ? t('room_syncing')
                  : confirmResync
                    ? t('room_resync_history_confirm')
                    : t('room_resync_history')}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t('room_resync_history_hint')}</p>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <div className="grid gap-3 xl:grid-cols-2">
              <TelemetryPane
                data={paneData.status}
                state={paneStates.status}
                onRefresh={() => refreshPane('status', () => api.roomStatus(contact.public_key))}
              />
              <AclPane
                data={paneData.acl}
                state={paneStates.acl}
                onRefresh={() => refreshPane('acl', () => api.roomAcl(contact.public_key))}
              />
              <LppTelemetryPane
                data={paneData.lppTelemetry}
                state={paneStates.lppTelemetry}
                onRefresh={() =>
                  refreshPane('lppTelemetry', () => api.roomLppTelemetry(contact.public_key))
                }
              />
              <ConsolePane
                history={consoleHistory}
                loading={consoleLoading}
                onSend={handleConsoleCommand}
              />
              {/* Stored ACL snapshots with per-change diffs (plan 14) - full width */}
              <div className="xl:col-span-2">
                <RepeaterConfigHistoryPane
                  publicKey={contact.public_key}
                  reloadKey={String(paneStates.acl.fetched_at ?? 0)}
                  loadHistory={api.roomConfigHistory}
                  noteKey="room_config_history_note"
                />
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
