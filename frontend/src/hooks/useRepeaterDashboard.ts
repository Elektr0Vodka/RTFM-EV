import { useState, useCallback, useRef, useEffect, useSyncExternalStore } from 'react';
import { ApiError, api } from '../api';
import { toast } from '../components/ui/sonner';
import type {
  Conversation,
  PaneName,
  PaneState,
  RepeaterStatusResponse,
  RepeaterNeighborsResponse,
  RepeaterAclResponse,
  RepeaterNodeInfoResponse,
  RepeaterRadioSettingsResponse,
  RepeaterAdvertIntervalsResponse,
  RepeaterOwnerInfoResponse,
  RepeaterLppTelemetryResponse,
  RepeaterRegionsResponse,
  RepeaterSettingSetResponse,
  RepeaterSettingsReadResponse,
  CommandResponse,
  SensorMmaResponse,
} from '../types';
import {
  buildServerLoginAttemptFromAction,
  buildServerLoginAttemptFromError,
  buildServerLoginAttemptFromResponse,
  type ServerLoginAttemptState,
} from '../utils/serverLoginState';
import {
  forgetRepeaterLogin,
  getConnectedRadioKey,
  isRepeaterLoginRemembered,
  onRadioIdentityChange,
  rememberRepeaterLogin,
  subscribeConnectedRadioKey,
} from '../utils/repeaterLoginMemory';
import { useT, type TFn } from '../i18n';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;
const MAX_CACHED_REPEATERS = 20;

interface ConsoleEntry {
  command: string;
  response: string;
  timestamp: number;
  outgoing: boolean;
}

export interface PaneData {
  status: RepeaterStatusResponse | null;
  nodeInfo: RepeaterNodeInfoResponse | null;
  neighbors: RepeaterNeighborsResponse | null;
  acl: RepeaterAclResponse | null;
  radioSettings: RepeaterRadioSettingsResponse | null;
  advertIntervals: RepeaterAdvertIntervalsResponse | null;
  ownerInfo: RepeaterOwnerInfoResponse | null;
  lppTelemetry: RepeaterLppTelemetryResponse | null;
  regions: RepeaterRegionsResponse | null;
  mma: SensorMmaResponse | null;
}

interface RepeaterDashboardCacheEntry {
  loggedIn: boolean;
  loginError: string | null;
  lastLoginAttempt: ServerLoginAttemptState | null;
  paneData: PaneData;
  paneStates: Record<PaneName, PaneState>;
  consoleHistory: ConsoleEntry[];
}

const INITIAL_PANE_STATE: PaneState = { loading: false, attempt: 0, error: null, fetched_at: null };

function createInitialPaneStates(): Record<PaneName, PaneState> {
  return {
    status: { ...INITIAL_PANE_STATE },
    nodeInfo: { ...INITIAL_PANE_STATE },
    neighbors: { ...INITIAL_PANE_STATE },
    acl: { ...INITIAL_PANE_STATE },
    radioSettings: { ...INITIAL_PANE_STATE },
    advertIntervals: { ...INITIAL_PANE_STATE },
    ownerInfo: { ...INITIAL_PANE_STATE },
    lppTelemetry: { ...INITIAL_PANE_STATE },
    regions: { ...INITIAL_PANE_STATE },
    mma: { ...INITIAL_PANE_STATE },
  };
}

function createInitialPaneData(): PaneData {
  return {
    status: null,
    nodeInfo: null,
    neighbors: null,
    acl: null,
    radioSettings: null,
    advertIntervals: null,
    ownerInfo: null,
    lppTelemetry: null,
    regions: null,
    mma: null,
  };
}

const repeaterDashboardCache = new Map<string, RepeaterDashboardCacheEntry>();
onRadioIdentityChange(() => repeaterDashboardCache.clear());

function getLoginToastTitle(t: TFn, status: string): string {
  switch (status) {
    case 'timeout':
      return t('toast_login_confirmation_not_heard');
    case 'error':
      return t('toast_login_not_confirmed');
    default:
      return t('toast_repeater_login_not_confirmed');
  }
}

function clonePaneData(data: PaneData): PaneData {
  return { ...data };
}

function normalizePaneStates(paneStates: Record<PaneName, PaneState>): Record<PaneName, PaneState> {
  return {
    status: { ...paneStates.status, loading: false },
    nodeInfo: { ...paneStates.nodeInfo, loading: false },
    neighbors: { ...paneStates.neighbors, loading: false },
    acl: { ...paneStates.acl, loading: false },
    radioSettings: { ...paneStates.radioSettings, loading: false },
    advertIntervals: { ...paneStates.advertIntervals, loading: false },
    ownerInfo: { ...paneStates.ownerInfo, loading: false },
    lppTelemetry: { ...paneStates.lppTelemetry, loading: false },
    regions: { ...paneStates.regions, loading: false },
    // Older cache entries predate the sensor min/max/avg pane.
    mma: { ...(paneStates.mma ?? INITIAL_PANE_STATE), loading: false },
  };
}

function cloneConsoleHistory(consoleHistory: ConsoleEntry[]): ConsoleEntry[] {
  return consoleHistory.map((entry) => ({ ...entry }));
}

function getCachedState(publicKey: string | null): RepeaterDashboardCacheEntry | null {
  if (!publicKey) return null;
  const cached = repeaterDashboardCache.get(publicKey);
  if (!cached) return null;

  repeaterDashboardCache.delete(publicKey);
  repeaterDashboardCache.set(publicKey, cached);

  return {
    loggedIn: cached.loggedIn,
    loginError: cached.loginError,
    lastLoginAttempt: cached.lastLoginAttempt,
    paneData: clonePaneData(cached.paneData),
    paneStates: normalizePaneStates(cached.paneStates),
    consoleHistory: cloneConsoleHistory(cached.consoleHistory),
  };
}

function cacheState(publicKey: string, entry: RepeaterDashboardCacheEntry) {
  repeaterDashboardCache.delete(publicKey);
  repeaterDashboardCache.set(publicKey, {
    loggedIn: entry.loggedIn,
    loginError: entry.loginError,
    lastLoginAttempt: entry.lastLoginAttempt,
    paneData: clonePaneData(entry.paneData),
    paneStates: normalizePaneStates(entry.paneStates),
    consoleHistory: cloneConsoleHistory(entry.consoleHistory),
  });

  if (repeaterDashboardCache.size > MAX_CACHED_REPEATERS) {
    const lruKey = repeaterDashboardCache.keys().next().value as string | undefined;
    if (lruKey) {
      repeaterDashboardCache.delete(lruKey);
    }
  }
}

export function resetRepeaterDashboardCacheForTests() {
  repeaterDashboardCache.clear();
}

// Maps pane name to the API call
function fetchPaneData(publicKey: string, pane: PaneName) {
  switch (pane) {
    case 'status':
      return api.repeaterStatus(publicKey);
    case 'nodeInfo':
      return api.repeaterNodeInfo(publicKey);
    case 'neighbors':
      return api.repeaterNeighbors(publicKey);
    case 'acl':
      return api.repeaterAcl(publicKey);
    case 'radioSettings':
      return api.repeaterRadioSettings(publicKey);
    case 'advertIntervals':
      return api.repeaterAdvertIntervals(publicKey);
    case 'ownerInfo':
      return api.repeaterOwnerInfo(publicKey);
    case 'lppTelemetry':
      return api.repeaterLppTelemetry(publicKey);
    case 'regions':
      return api.repeaterRegions(publicKey);
    case 'mma':
      return api.sensorMma(publicKey);
  }
}

export interface UseRepeaterDashboardResult {
  loggedIn: boolean;
  loginLoading: boolean;
  loginError: string | null;
  lastLoginAttempt: ServerLoginAttemptState | null;
  paneData: PaneData;
  paneStates: Record<PaneName, PaneState>;
  consoleHistory: ConsoleEntry[];
  consoleLoading: boolean;
  /** Resolves true only when the server confirmed the login. */
  login: (password: string) => Promise<boolean>;
  loginAsGuest: () => Promise<boolean>;
  /** Back to the login form. Sends nothing, and forgets the login of this tab. */
  showLogin: () => void;
  refreshPane: (pane: PaneName) => Promise<void>;
  loadAll: () => Promise<void>;
  sendConsoleCommand: (command: string) => Promise<void>;
  sendZeroHopAdvert: () => Promise<void>;
  sendFloodAdvert: () => Promise<void>;
  rebootRepeater: () => Promise<void>;
  syncClock: () => Promise<void>;
  /** Read allow-listed editor settings (`get` only). Throws on request failure. */
  readSettings: (settings?: string[]) => Promise<RepeaterSettingsReadResponse>;
  /** Send ONE allow-listed `set` over RF + read-back. Throws on request failure. */
  applySetting: (setting: string, value: string) => Promise<RepeaterSettingSetResponse>;
}

/**
 * Mirror an editor read-back into the read-only pane that shows the same
 * setting, so those rows stay in step without another RF round trip.
 */
export function applyReadbackToPaneData(
  data: PaneData,
  setting: string,
  readback: string
): PaneData {
  const patchRadio = (field: keyof RepeaterRadioSettingsResponse, value: string) =>
    data.radioSettings
      ? { ...data, radioSettings: { ...data.radioSettings, [field]: value } }
      : data;
  const patchAdvert = (field: keyof RepeaterAdvertIntervalsResponse) =>
    data.advertIntervals
      ? { ...data, advertIntervals: { ...data.advertIntervals, [field]: readback } }
      : data;
  const patchNode = (field: keyof RepeaterNodeInfoResponse) =>
    data.nodeInfo ? { ...data, nodeInfo: { ...data.nodeInfo, [field]: readback } } : data;
  switch (setting) {
    case 'radio':
      return patchRadio('radio', readback);
    case 'tx':
      return patchRadio('tx_power', readback);
    case 'dutycycle':
      return patchRadio('duty_cycle_limit', readback);
    case 'repeat':
      return patchRadio('repeat_enabled', readback);
    case 'flood.max':
      return patchRadio('flood_max', readback);
    case 'advert.interval':
      return patchAdvert('advert_interval');
    case 'flood.advert.interval':
      return patchAdvert('flood_advert_interval');
    case 'name':
      return patchNode('name');
    case 'lat':
      return patchNode('lat');
    case 'lon':
      return patchNode('lon');
    case 'guest.password':
      return data.ownerInfo
        ? { ...data, ownerInfo: { ...data.ownerInfo, guest_password: readback } }
        : data;
    default:
      return data;
  }
}

interface UseRepeaterDashboardOptions {
  hasAdvertLocation?: boolean;
  /** 'sensor' loads only the panes a sensor node answers (telemetry, min/max/avg, ACL). */
  role?: 'repeater' | 'sensor';
}

export function useRepeaterDashboard(
  activeConversation: Conversation | null,
  options: UseRepeaterDashboardOptions = {}
): UseRepeaterDashboardResult {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const conversationId =
    activeConversation && activeConversation.type === 'contact' ? activeConversation.id : null;
  const cachedState = getCachedState(conversationId);

  const [loggedIn, setLoggedIn] = useState(cachedState?.loggedIn ?? false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(cachedState?.loginError ?? null);
  const [lastLoginAttempt, setLastLoginAttempt] = useState<ServerLoginAttemptState | null>(
    cachedState?.lastLoginAttempt ?? null
  );

  const lastLoginAttemptRef = useRef<ServerLoginAttemptState | null>(
    cachedState?.lastLoginAttempt ?? null
  );

  const [paneData, setPaneData] = useState<PaneData>(
    cachedState?.paneData ?? createInitialPaneData
  );
  const [paneStates, setPaneStates] = useState<Record<PaneName, PaneState>>(
    cachedState?.paneStates ?? createInitialPaneStates
  );
  const paneDataRef = useRef<PaneData>(cachedState?.paneData ?? createInitialPaneData());
  const paneStatesRef = useRef<Record<PaneName, PaneState>>(
    cachedState?.paneStates ?? createInitialPaneStates()
  );

  const [consoleHistory, setConsoleHistory] = useState<ConsoleEntry[]>(
    cachedState?.consoleHistory ?? []
  );
  const [consoleLoading, setConsoleLoading] = useState(false);

  // Track which conversation we're operating on to avoid stale updates after
  // unmount. Initialised from activeConversation because the parent renders
  // <RepeaterDashboard key={id}>, so this hook only ever sees one conversation.
  const activeIdRef = useRef(activeConversation?.id ?? null);

  // Restore a login this tab made before a reload, once the radio is known. The
  // session on the repeater is that radio's, so another identity starts over.
  const radio = useSyncExternalStore(subscribeConnectedRadioKey, getConnectedRadioKey);
  const radioRef = useRef(radio);
  useEffect(() => {
    const previous = radioRef.current;
    radioRef.current = radio;
    if (previous && previous !== radio) {
      setLoggedIn(false);
      setLastLoginAttempt(null);
      setLoginError(null);
      return;
    }
    if (!radio || !conversationId || !isRepeaterLoginRemembered(conversationId)) return;
    setLoggedIn(true);
    // Only confirmed logins are remembered, so no warning banner.
    setLastLoginAttempt(
      (prior) =>
        prior ?? {
          method: 'blank',
          outcome: 'confirmed',
          summary: tRef.current('login_attempt_confirmed_repeater'),
          details: null,
          heardBack: true,
          at: Date.now(),
        }
    );
  }, [radio, conversationId]);

  // Guard against setting state after unmount (retry timers firing late)
  const mountedRef = useRef(true);
  useEffect(() => {
    activeIdRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!conversationId) return;
    cacheState(conversationId, {
      loggedIn,
      loginError,
      lastLoginAttempt,
      paneData,
      paneStates,
      consoleHistory,
    });
  }, [
    consoleHistory,
    conversationId,
    loggedIn,
    loginError,
    lastLoginAttempt,
    paneData,
    paneStates,
  ]);

  useEffect(() => {
    lastLoginAttemptRef.current = lastLoginAttempt;
  }, [lastLoginAttempt]);

  // The repeater answered a request it only answers after a login, so the
  // login held: drop a warning left by a confirmation that was never heard.
  const markLoginConfirmedByAction = useCallback(() => {
    const prior = lastLoginAttemptRef.current;
    if (!prior || prior.outcome === 'confirmed') return;
    setLastLoginAttempt(buildServerLoginAttemptFromAction(tRef.current, prior));
    setLoginError(null);
    if (conversationId) rememberRepeaterLogin(conversationId);
  }, [conversationId]);

  useEffect(() => {
    paneDataRef.current = paneData;
  }, [paneData]);

  useEffect(() => {
    paneStatesRef.current = paneStates;
  }, [paneStates]);

  const getPublicKey = useCallback((): string | null => {
    if (!activeConversation || activeConversation.type !== 'contact') return null;
    return activeConversation.id;
  }, [activeConversation]);

  /** Resolves true only when the server confirmed the login. */
  const login = useCallback(
    async (password: string): Promise<boolean> => {
      const publicKey = getPublicKey();
      if (!publicKey) return false;
      const conversationId = publicKey;
      const method = password.trim().length > 0 ? 'password' : 'blank';

      setLoginLoading(true);
      setLoginError(null);
      const radioAtStart = getConnectedRadioKey();
      forgetRepeaterLogin(publicKey);
      try {
        const result = await api.repeaterLogin(publicKey, password);
        if (result.authenticated && radioAtStart === getConnectedRadioKey()) {
          rememberRepeaterLogin(publicKey);
        }
        if (activeIdRef.current !== conversationId) return false;
        setLastLoginAttempt(
          buildServerLoginAttemptFromResponse(tRef.current, method, result, 'repeater')
        );
        setLoggedIn(true);
        if (!result.authenticated) {
          const msg = result.message ?? tRef.current('toast_repeater_login_was_not_confirmed');
          setLoginError(msg);
          toast.error(getLoginToastTitle(tRef.current, result.status), { description: msg });
        }
        return result.authenticated;
      } catch (err) {
        if (activeIdRef.current !== conversationId) return false;
        const msg = err instanceof Error ? err.message : tRef.current('toast_login_failed');
        setLastLoginAttempt(
          buildServerLoginAttemptFromError(tRef.current, method, msg, 'repeater')
        );
        setLoggedIn(true);
        setLoginError(msg);
        toast.error(tRef.current('toast_login_request_failed'), {
          description: tRef.current('toast_login_request_failed_desc', { message: msg }),
        });
        return false;
      } finally {
        if (activeIdRef.current === conversationId) {
          setLoginLoading(false);
        }
      }
    },
    [getPublicKey]
  );

  const loginAsGuest = useCallback(async () => login(''), [login]);

  const showLogin = useCallback(() => {
    if (conversationId) forgetRepeaterLogin(conversationId);
    setLoggedIn(false);
    setLastLoginAttempt(null);
    setLoginError(null);
  }, [conversationId]);

  const refreshPane = useCallback(
    async (pane: PaneName) => {
      const publicKey = getPublicKey();
      if (!publicKey) return;
      const conversationId = publicKey;

      if (pane === 'neighbors' && !options.hasAdvertLocation) {
        const nodeInfoState = paneStatesRef.current.nodeInfo;
        const nodeInfoData = paneDataRef.current.nodeInfo;
        const needsNodeInfoPrefetch =
          nodeInfoState.error !== null ||
          (nodeInfoState.fetched_at == null && nodeInfoData == null);

        if (needsNodeInfoPrefetch) {
          await refreshPane('nodeInfo');
          if (!mountedRef.current || activeIdRef.current !== conversationId) return;
        }
      }

      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        if (!mountedRef.current || activeIdRef.current !== conversationId) return;

        const loadingState = {
          loading: true,
          attempt,
          error: null,
          fetched_at: paneStatesRef.current[pane].fetched_at ?? null,
        };
        paneStatesRef.current = {
          ...paneStatesRef.current,
          [pane]: loadingState,
        };
        setPaneStates((prev) => ({
          ...prev,
          [pane]: loadingState,
        }));

        try {
          const data = await fetchPaneData(publicKey, pane);
          if (!mountedRef.current || activeIdRef.current !== conversationId) return;

          paneDataRef.current = {
            ...paneDataRef.current,
            [pane]: data,
          };
          const successState = {
            loading: false,
            attempt,
            error: null,
            fetched_at: Date.now(),
          };
          paneStatesRef.current = {
            ...paneStatesRef.current,
            [pane]: successState,
          };

          setPaneData((prev) => ({ ...prev, [pane]: data }));
          setPaneStates((prev) => ({
            ...prev,
            [pane]: successState,
          }));
          markLoginConfirmedByAction();
          return; // Success
        } catch (err) {
          if (!mountedRef.current || activeIdRef.current !== conversationId) return;

          const msg = err instanceof Error ? err.message : 'Request failed';
          // 4xx means the request itself failed (e.g. 422 mesh timeout); retrying
          // just floods the mesh with duplicate requests.
          const retryable = !(err instanceof ApiError && err.status >= 400 && err.status < 500);

          if (attempt === MAX_RETRIES || !retryable) {
            const errorState = {
              loading: false,
              attempt,
              error: msg,
              fetched_at: paneStatesRef.current[pane].fetched_at ?? null,
            };
            paneStatesRef.current = {
              ...paneStatesRef.current,
              [pane]: errorState,
            };
            setPaneStates((prev) => ({
              ...prev,
              [pane]: errorState,
            }));
            toast.error(tRef.current('toast_fetch_pane_failed', { pane }), { description: msg });
            return;
          } else {
            // Wait before retrying
            await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
          }
        }
      }
    },
    [getPublicKey, options.hasAdvertLocation, markLoginConfirmedByAction]
  );

  const role = options.role ?? 'repeater';
  const loadAll = useCallback(async () => {
    const panes: PaneName[] =
      role === 'sensor'
        ? ['lppTelemetry', 'mma', 'acl']
        : [
            'status',
            'nodeInfo',
            'neighbors',
            'radioSettings',
            'acl',
            'advertIntervals',
            'ownerInfo',
            'lppTelemetry',
            'regions',
          ];
    // Serial execution - parallel calls just queue behind the radio lock anyway
    for (const pane of panes) {
      await refreshPane(pane);
    }
  }, [refreshPane, role]);

  const sendConsoleCommand = useCallback(
    async (command: string) => {
      const publicKey = getPublicKey();
      if (!publicKey) return;
      const conversationId = publicKey;

      const now = Math.floor(Date.now() / 1000);

      // Add outgoing command entry
      setConsoleHistory((prev) => [
        ...prev,
        { command, response: '', timestamp: now, outgoing: true },
      ]);

      setConsoleLoading(true);
      try {
        const result: CommandResponse = await api.sendRepeaterCommand(publicKey, command);
        if (activeIdRef.current !== conversationId) return;

        setConsoleHistory((prev) => [
          ...prev,
          {
            command,
            response: result.response,
            timestamp: result.sender_timestamp ?? now,
            outgoing: false,
          },
        ]);
        markLoginConfirmedByAction();
      } catch (err) {
        if (activeIdRef.current !== conversationId) return;
        const msg = err instanceof Error ? err.message : 'Command failed';
        setConsoleHistory((prev) => [
          ...prev,
          { command, response: `Error: ${msg}`, timestamp: now, outgoing: false },
        ]);
      } finally {
        if (activeIdRef.current === conversationId) {
          setConsoleLoading(false);
        }
      }
    },
    [getPublicKey, markLoginConfirmedByAction]
  );

  const sendZeroHopAdvert = useCallback(async () => {
    await sendConsoleCommand('advert.zerohop');
  }, [sendConsoleCommand]);

  const sendFloodAdvert = useCallback(async () => {
    await sendConsoleCommand('advert');
  }, [sendConsoleCommand]);

  const rebootRepeater = useCallback(async () => {
    await sendConsoleCommand('reboot');
  }, [sendConsoleCommand]);

  const syncClock = useCallback(async () => {
    const epochSeconds = Math.floor(Date.now() / 1000);
    await sendConsoleCommand(`time ${epochSeconds}`);
  }, [sendConsoleCommand]);

  const readSettings = useCallback(
    async (settings?: string[]) => {
      const publicKey = getPublicKey();
      if (!publicKey) throw new Error('No repeater selected');
      return api.repeaterSettingsRead(publicKey, settings);
    },
    [getPublicKey]
  );

  const applySetting = useCallback(
    async (setting: string, value: string) => {
      const publicKey = getPublicKey();
      if (!publicKey) throw new Error('No repeater selected');
      const conversationId = publicKey;
      const result = await api.repeaterSettingSet(publicKey, setting, value);
      const readback = result.readback;
      if (
        readback != null &&
        result.status !== 'unverified' &&
        mountedRef.current &&
        activeIdRef.current === conversationId
      ) {
        const next = applyReadbackToPaneData(paneDataRef.current, setting, readback);
        if (next !== paneDataRef.current) {
          paneDataRef.current = next;
          setPaneData(next);
        }
      }
      return result;
    },
    [getPublicKey]
  );

  return {
    loggedIn,
    loginLoading,
    loginError,
    lastLoginAttempt,
    paneData,
    paneStates,
    consoleHistory,
    consoleLoading,
    login,
    loginAsGuest,
    showLogin,
    refreshPane,
    loadAll,
    sendConsoleCommand,
    sendZeroHopAdvert,
    sendFloodAdvert,
    rebootRepeater,
    syncClock,
    readSettings,
    applySetting,
  };
}
