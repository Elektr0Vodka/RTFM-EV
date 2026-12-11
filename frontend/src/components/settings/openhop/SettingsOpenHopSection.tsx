import { useState } from 'react';
import type { AppSettings, AppSettingsUpdate, HealthStatus } from '../../../types';
import { useT } from '../../../i18n';
import { OpenHopPolicyPane } from './OpenHopPolicyPane';
import { OpenHopPluginsPane } from './plugins/OpenHopPluginsPane';
import { OpenHopConfigPane } from './config/OpenHopConfigPane';
import { OpenHopSystemPane } from './system/OpenHopSystemPane';
import { OpenHopUpdatePane } from './update/OpenHopUpdatePane';
import { OpenHopCadPane } from './cad/OpenHopCadPane';
import { OpenHopTransportPane } from './transport/OpenHopTransportPane';
import { OpenHopMqttPane } from './mqtt/OpenHopMqttPane';
import { PageTabs } from '../../ui/tabs';
import { SettingsUnsavedScope, useSettingsLeaveGuard } from '../settingsUnsavedGuard';

interface Props {
  health: HealthStatus | null;
  appSettings: AppSettings;
  onSaveAppSettings: (u: AppSettingsUpdate) => Promise<void>;
}

type OpenHopTab =
  'policy' | 'plugins' | 'config' | 'system' | 'update' | 'cad' | 'transport' | 'mqtt';

const NODE_TABS: OpenHopTab[] = ['config', 'system', 'update', 'cad'];
const MESH_TABS: OpenHopTab[] = ['policy', 'plugins', 'transport', 'mqtt'];

/**
 * Detection-gated OpenHop settings section. Hosts a two-row sub-nav over the
 * OpenHop management panes: a "Node" row (Config, System, Update, CAD) and a
 * "Mesh" row (Policy, Plugins, Transport, MQTT). Renders nothing for non-OpenHop
 * nodes.
 *
 * While Spam Guard is switched on the policy editor lives on its page (the
 * Policy tab), so the Policy pane is left out here and a line says where it is.
 */
export function SettingsOpenHopSection(props: Props) {
  // The scope limits the tab switch question to edits made in the open pane.
  return (
    <SettingsUnsavedScope>
      <OpenHopTabs {...props} />
    </SettingsUnsavedScope>
  );
}

function OpenHopTabs(props: Props) {
  const t = useT();
  const leaveGuard = useSettingsLeaveGuard();
  const isOpenHop = props.health?.radio_device_info?.is_openhop ?? false;
  const policyElsewhere = props.appSettings.spam_guard_enabled ?? false;
  const [chosen, setTab] = useState<OpenHopTab>('policy');
  if (!isOpenHop) return null;
  const meshTabs = MESH_TABS.filter((id) => id !== 'policy' || !policyElsewhere);
  const tab = chosen === 'policy' && policyElsewhere ? meshTabs[0] : chosen;

  const switchTab = (next: OpenHopTab) => {
    if (next === tab) return;
    void leaveGuard().then((ok) => {
      if (ok) setTab(next);
    });
  };

  const labels: Record<OpenHopTab, string> = {
    policy: t('openhop_tab_policy'),
    plugins: t('openhop_tab_plugins'),
    config: t('openhop_tab_config'),
    system: t('openhop_tab_system'),
    update: t('openhop_tab_update'),
    cad: t('openhop_tab_cad'),
    transport: t('openhop_tab_transport'),
    mqtt: t('openhop_tab_mqtt'),
  };

  const row = (title: string, tabs: OpenHopTab[]) => (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-micro uppercase text-muted-foreground">{title}</span>
      <PageTabs
        aria-label={title}
        value={tab}
        onValueChange={switchTab}
        activationMode="manual"
        items={tabs.map((id) => ({ value: id, label: labels[id] }))}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {row(t('openhop_group_node'), NODE_TABS)}
        {row(t('openhop_group_mesh'), meshTabs)}
      </div>
      {policyElsewhere && (
        <p className="text-xs text-muted-foreground">{t('openhop_policy_moved')}</p>
      )}
      {tab === 'policy' && <OpenHopPolicyPane health={props.health} />}
      {tab === 'plugins' && <OpenHopPluginsPane health={props.health} />}
      {tab === 'config' && <OpenHopConfigPane health={props.health} />}
      {tab === 'system' && <OpenHopSystemPane />}
      {tab === 'update' && <OpenHopUpdatePane />}
      {tab === 'cad' && <OpenHopCadPane />}
      {tab === 'transport' && <OpenHopTransportPane />}
      {tab === 'mqtt' && <OpenHopMqttPane />}
    </div>
  );
}
