import { useEffect, useRef, useState } from 'react';

import { api } from '../../api';
import { Button } from '../ui/button';
import { RepeaterLogin } from '../RepeaterLogin';
import { ServerLoginStatusBanner } from '../ServerLoginStatusBanner';
import { useRememberedServerPassword } from '../../hooks/useRememberedServerPassword';
import { useRepeaterDashboard } from '../../hooks/useRepeaterDashboard';
import { isValidLocation } from '../../utils/pathUtils';
import type { Contact, Conversation, TelemetryHistoryEntry } from '../../types';
import { TelemetryPane } from './RepeaterTelemetryPane';
import { NeighborsPane } from './RepeaterNeighborsPane';
import { AclPane } from './RepeaterAclPane';
import { NodeInfoPane } from './RepeaterNodeInfoPane';
import { RadioSettingsPane } from './RepeaterRadioSettingsPane';
import { SettingsEditorPane } from './RepeaterSettingsEditorPane';
import { LppTelemetryPane } from './RepeaterLppTelemetryPane';
import { SensorPushPane } from './SensorPushPane';
import { OwnerInfoPane } from './RepeaterOwnerInfoPane';
import { RegionsPane } from './RepeaterRegionsPane';
import { ActionsPane } from './RepeaterActionsPane';
import { ConsolePane } from './RepeaterConsolePane';
import { TelemetryHistoryPane } from './RepeaterTelemetryHistoryPane';
import { RepeaterConfigHistoryPane } from './RepeaterConfigHistoryPane';
import { useT } from '../../i18n';
import { setVisibleInterval } from '../../utils/visibleInterval';

const SENSOR_HISTORY_REFRESH_MS = 5 * 60_000;

interface RepeaterDashboardBodyProps {
  conversation: Conversation;
  contacts: Contact[];
  trackedTelemetryRepeaters: string[];
  onToggleTrackedTelemetry: (publicKey: string) => Promise<void>;
  onSeedKnownRegions?: (codes: string[]) => Promise<number>;
}

/**
 * The login form + logged-in pane grid of the repeater dashboard, without the
 * standalone header. Shared by `RepeaterDashboard` (mobile standalone view) and
 * the embedded, minimizable login region in `ContactInfoView` (desktop). Owns
 * the dashboard hook, remembered-password hook, and telemetry-history state.
 */
export function RepeaterDashboardBody({
  conversation,
  contacts,
  trackedTelemetryRepeaters,
  onToggleTrackedTelemetry,
  onSeedKnownRegions,
}: RepeaterDashboardBodyProps) {
  const t = useT();
  const contact = contacts.find((c) => c.public_key === conversation.id) ?? null;
  const hasAdvertLocation = isValidLocation(contact?.lat ?? null, contact?.lon ?? null);
  const {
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
  } = useRepeaterDashboard(conversation, { hasAdvertLocation });
  const { password, setPassword, rememberPassword, setRememberPassword, persistAfterLogin } =
    useRememberedServerPassword('repeater', conversation.id);

  // Telemetry history: preload from stored data, refresh from live status
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetryHistoryEntry[]>([]);
  const telemetryHistorySourceRef = useRef<'none' | 'preload' | 'live'>('none');
  const telemetryHistoryRequestRef = useRef(0);

  useEffect(() => {
    telemetryHistoryRequestRef.current += 1;
    telemetryHistorySourceRef.current = 'none';
    setTelemetryHistory([]);

    if (!loggedIn) return;

    const requestId = telemetryHistoryRequestRef.current;
    api
      .repeaterTelemetryHistory(conversation.id)
      .then((history) => {
        if (telemetryHistoryRequestRef.current !== requestId) return;
        if (telemetryHistorySourceRef.current === 'live') return;
        telemetryHistorySourceRef.current = 'preload';
        setTelemetryHistory(history);
      })
      .catch(() => {});
  }, [loggedIn, conversation.id]);

  // When a live status fetch returns embedded telemetry_history, replace local state
  useEffect(() => {
    const liveHistory = paneData.status?.telemetry_history;
    if (!liveHistory) return;
    telemetryHistorySourceRef.current = 'live';
    setTelemetryHistory(liveHistory);
  }, [paneData.status?.telemetry_history]);

  // Telemetry pushes and LPP fetches are stored in the contact telemetry
  // history, not with the status snapshots. Read again after an LPP fetch and on
  // a slow timer, since pushes arrive by themselves (a DB read, no radio traffic).
  const [sensorHistory, setSensorHistory] = useState<TelemetryHistoryEntry[]>([]);
  useEffect(() => {
    setSensorHistory([]);
  }, [conversation.id]);
  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    const load = () =>
      api
        .contactTelemetryHistory(conversation.id)
        .then((history) => {
          if (!cancelled) setSensorHistory(history);
        })
        .catch(() => {});
    void load();
    const stop = setVisibleInterval(load, SENSOR_HISTORY_REFRESH_MS);
    return () => {
      cancelled = true;
      stop();
    };
  }, [loggedIn, conversation.id, paneStates.lppTelemetry.fetched_at]);

  // A password is remembered only once the repeater confirmed it.
  const handleRepeaterLogin = async (nextPassword: string) => {
    if (await login(nextPassword)) persistAfterLogin(nextPassword);
  };
  const handleRepeaterGuestLogin = async () => {
    if (await loginAsGuest()) persistAfterLogin('');
  };

  const anyLoading = Object.values(paneStates).some((s) => s.loading);
  // Changes when a snapshot-producing pane finishes a fetch, so the History
  // block re-reads the stored snapshots (a DB read, no radio traffic).
  const configHistoryReloadKey = [
    paneStates.nodeInfo,
    paneStates.radioSettings,
    paneStates.advertIntervals,
    paneStates.ownerInfo,
    paneStates.regions,
  ]
    .map((s) => s.fetched_at ?? 0)
    .join(':');

  if (!loggedIn) {
    return (
      <RepeaterLogin
        repeaterName={conversation.name}
        loading={loginLoading}
        error={loginError}
        password={password}
        onPasswordChange={setPassword}
        rememberPassword={rememberPassword}
        onRememberPasswordChange={setRememberPassword}
        onLogin={handleRepeaterLogin}
        onLoginAsGuest={handleRepeaterGuestLogin}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <ServerLoginStatusBanner
          attempt={lastLoginAttempt}
          loading={loginLoading}
          canRetryPassword={password.trim().length > 0}
          onRetryPassword={() => handleRepeaterLogin(password)}
          onRetryBlank={handleRepeaterGuestLogin}
          blankRetryLabel={t('repeater_retry_existing_access_login')}
        />
        <div className="ml-auto flex shrink-0 flex-col gap-2 sm:flex-row">
          <Button
            variant="outline"
            size="xs"
            onClick={showLogin}
            disabled={loginLoading}
            className="shrink-0 text-tiny leading-none sm:h-8 sm:px-3 sm:text-xs"
          >
            {t('repeater_log_in_again')}
          </Button>
          <Button
            variant="outline"
            size="xs"
            onClick={loadAll}
            disabled={anyLoading}
            className="shrink-0 text-tiny leading-none border-success text-success hover:bg-success/10 hover:text-success sm:h-8 sm:px-3 sm:text-xs"
          >
            {anyLoading ? t('common_loading') : t('repeater_load_all')}
          </Button>
        </div>
      </div>
      {/* Top row: Telemetry + Radio Settings | Node Info + Neighbors */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-stretch">
        <div className="flex flex-col gap-4">
          <NodeInfoPane
            data={paneData.nodeInfo}
            state={paneStates.nodeInfo}
            onRefresh={() => refreshPane('nodeInfo')}
            disabled={anyLoading}
          />
          <TelemetryPane
            data={paneData.status}
            state={paneStates.status}
            onRefresh={() => refreshPane('status')}
            disabled={anyLoading}
          />
          <RadioSettingsPane
            data={paneData.radioSettings}
            state={paneStates.radioSettings}
            onRefresh={() => refreshPane('radioSettings')}
            disabled={anyLoading}
            advertData={paneData.advertIntervals}
            advertState={paneStates.advertIntervals}
            onRefreshAdvert={() => refreshPane('advertIntervals')}
          />
          <LppTelemetryPane
            data={paneData.lppTelemetry}
            state={paneStates.lppTelemetry}
            onRefresh={() => refreshPane('lppTelemetry')}
            disabled={anyLoading}
          />
          <SensorPushPane
            publicKey={conversation.id}
            nodeKind="repeater"
            channels={(paneData.lppTelemetry?.sensors ?? []).map((s) => ({
              channel: s.channel,
              type_name: s.type_name,
            }))}
          />
        </div>
        <div className="flex min-h-0 flex-col gap-4">
          <NeighborsPane
            data={paneData.neighbors}
            state={paneStates.neighbors}
            onRefresh={() => refreshPane('neighbors')}
            disabled={anyLoading}
            repeaterContact={contact}
            contacts={contacts}
            nodeInfo={paneData.nodeInfo}
            nodeInfoState={paneStates.nodeInfo}
            repeaterName={conversation.name}
          />
        </div>
      </div>

      {/* Structured settings editor - full width. Each change is one CLI set
          over RF, confirmed per change and read back. */}
      <SettingsEditorPane
        seed={{
          radioSettings: paneData.radioSettings,
          advertIntervals: paneData.advertIntervals,
          nodeInfo: paneData.nodeInfo,
          ownerInfo: paneData.ownerInfo,
        }}
        repeaterName={conversation.name || conversation.id.slice(0, 12)}
        confirmPhrase={conversation.name?.trim() || conversation.id.slice(0, 12)}
        onRead={readSettings}
        onApply={applySetting}
        disabled={anyLoading || consoleLoading}
      />

      {/* Remaining panes: ACL + Regions | Owner Info + Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col gap-4">
          <AclPane
            data={paneData.acl}
            state={paneStates.acl}
            onRefresh={() => refreshPane('acl')}
            disabled={anyLoading}
          />
          <RegionsPane
            data={paneData.regions}
            state={paneStates.regions}
            onRefresh={() => refreshPane('regions')}
            disabled={anyLoading}
            onSeedKnownRegions={onSeedKnownRegions}
          />
        </div>
        <div className="flex flex-col gap-4">
          <OwnerInfoPane
            data={paneData.ownerInfo}
            state={paneStates.ownerInfo}
            onRefresh={() => refreshPane('ownerInfo')}
            disabled={anyLoading}
            publicKey={conversation.id}
            onSaveOwnerInfo={async (pk, info) => {
              await api.updateContactAnnotations(pk, { owner_info: info });
              await refreshPane('ownerInfo');
            }}
          />
          <ActionsPane
            onSendZeroHopAdvert={sendZeroHopAdvert}
            onSendFloodAdvert={sendFloodAdvert}
            onSyncClock={syncClock}
            onReboot={rebootRepeater}
            consoleLoading={consoleLoading}
          />
        </div>
      </div>

      {/* Console - full width */}
      <ConsolePane history={consoleHistory} loading={consoleLoading} onSend={sendConsoleCommand} />

      {/* Telemetry history chart - full width, below console */}
      <TelemetryHistoryPane
        entries={telemetryHistory}
        sensorEntries={sensorHistory}
        publicKey={conversation.id}
        contacts={contacts}
        trackedTelemetryRepeaters={trackedTelemetryRepeaters}
        onToggleTrackedTelemetry={onToggleTrackedTelemetry}
      />

      {/* Stored pane snapshots with per-change diffs (plan 14) - full width */}
      <RepeaterConfigHistoryPane publicKey={conversation.id} reloadKey={configHistoryReloadKey} />
    </div>
  );
}
