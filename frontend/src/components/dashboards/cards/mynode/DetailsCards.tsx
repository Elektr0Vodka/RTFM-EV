/**
 * The lower My Node sections: radio details, the radio command line, and the
 * 24-hour network blocks from /api/statistics. Each hides itself in view mode
 * while its data is missing, as the old page did.
 */
import { useT } from '../../../../i18n';
import { formatCoordinates, useCoordinateFormat } from '../../../../utils/coordinateFormat';
import { CompanionCliConsole } from '../../../CompanionCliConsole';
import { KV } from '../../../mynode/parts';
import type { CardRenderProps } from '../../cardTypes';
import { EmptySection, Section } from './common';
import { useMyNodeBase } from './data/queries';

type Props = CardRenderProps<Record<string, never>>;

// ── Radio details ─────────────────────────────────────────────────────────

export function DetailsCard(_props: Props) {
  const t = useT();
  const coordinateFormat = useCoordinateFormat();
  const { config, health } = useMyNodeBase();
  if (!config) return <EmptySection title={t('node_details_heading')} />;
  return (
    <Section title={t('node_details_heading')}>
      <div className="p-3">
        <KV label={t('node_detail_id')} value={config.public_key} mono />
        <KV
          label={t('node_detail_frequency')}
          value={t('node_value_mhz', { value: config.radio.freq })}
        />
        <KV
          label={t('node_detail_bandwidth')}
          value={t('node_value_khz', { value: config.radio.bw })}
        />
        <KV
          label={t('settings_radio_spreading_factor_label')}
          value={t('node_value_sf', { value: config.radio.sf })}
        />
        <KV
          label={t('settings_radio_coding_rate_label')}
          value={t('node_value_cr', { value: config.radio.cr })}
        />
        <KV
          label={t('repeater_tx_power_label')}
          value={t('node_tx_power_value', { power: config.tx_power, max: config.max_tx_power })}
        />
        <KV
          label={t('settings_radio_path_hash_mode_label')}
          value={
            config.path_hash_mode === 0
              ? t('settings_statistics_path_hash_1byte')
              : config.path_hash_mode === 1
                ? t('settings_statistics_path_hash_2byte')
                : t('settings_statistics_path_hash_3byte')
          }
        />
        {config.lat != null && config.lon != null && (
          <KV
            label={t('contact_location')}
            value={formatCoordinates(config.lat, config.lon, coordinateFormat, 5)}
          />
        )}
        {health?.radio_device_info?.model && (
          <KV label={t('node_detail_model')} value={health.radio_device_info.model} />
        )}
        {health?.radio_device_info?.is_openhop && (
          <KV label={t('node_detail_platform')} value={t('node_platform_openhop')} />
        )}
        {health?.radio_device_info?.firmware_version && (
          <KV
            label={t('repeater_firmware_label')}
            value={health.radio_device_info.firmware_version}
            mono
          />
        )}
        {health?.connection_info && (
          <KV label={t('settings_radio_connection_heading')} value={health.connection_info} mono />
        )}
      </div>
    </Section>
  );
}

export function useDetailsHidden(_props: Props): boolean {
  return useMyNodeBase().config === null;
}

// ── Radio command line (the one interactive My Node card) ─────────────────

/**
 * Commands run on the connected radio itself (CMD_RUN_CLI_COMMAND); the
 * console asks before risky ones, as on the old My Node page.
 */
export function CliConsoleCard(_props: Props) {
  const t = useT();
  const { health } = useMyNodeBase();
  if (!health?.radio_connected) return <EmptySection title={t('companion_cli_title_radio')} />;
  return (
    <CompanionCliConsole
      target={{ kind: 'radio' }}
      cliSupported={!!health.radio_device_info?.cli_supported}
      meshcomod={!!health.radio_device_info?.is_meshcomod}
    />
  );
}

export function useCliConsoleHidden(_props: Props): boolean {
  return !useMyNodeBase().health?.radio_connected;
}

// ── Network totals (24 h statistics) ──────────────────────────────────────

export function NetworkTotalsCard(_props: Props) {
  const t = useT();
  const { stats } = useMyNodeBase();
  if (!stats) return <EmptySection title={t('node_network_totals_heading')} />;
  return (
    <Section title={t('node_network_totals_heading')}>
      <div className="p-3">
        <KV label={t('node_total_packets_label')} value={stats.total_packets.toLocaleString()} />
        <KV
          label={t('settings_statistics_decrypted_label')}
          value={t('node_count_percent', {
            count: stats.decrypted_packets.toLocaleString(),
            percent:
              stats.total_packets > 0
                ? Math.round((stats.decrypted_packets / stats.total_packets) * 100)
                : 0,
          })}
        />
        <KV
          label={t('settings_statistics_undecrypted_label')}
          value={stats.undecrypted_packets.toLocaleString()}
        />
        <KV label={t('contact_direct_messages')} value={stats.total_dms.toLocaleString()} />
        <KV
          label={t('contact_channel_messages')}
          value={stats.total_channel_messages.toLocaleString()}
        />
        <KV label={t('repeater_series_sent')} value={stats.total_outgoing.toLocaleString()} />
        <KV label={t('settings_statistics_contacts_label')} value={stats.contact_count} />
        <KV label={t('settings_statistics_repeaters_label')} value={stats.repeater_count} />
        <KV label={t('settings_statistics_channels_label')} value={stats.channel_count} />
      </div>
    </Section>
  );
}

export function useStatsMissing(_props: Props): boolean {
  return useMyNodeBase().stats === null;
}

// ── Nodes heard ───────────────────────────────────────────────────────────

export function NodesHeardCard(_props: Props) {
  const t = useT();
  const { stats } = useMyNodeBase();
  if (!stats) return <EmptySection title={t('node_nodes_heard_heading')} />;
  const rows = [
    {
      label: t('channel_last_hour'),
      c: stats.contacts_heard.last_hour,
      r: stats.repeaters_heard.last_hour,
    },
    {
      label: t('common_last_24h'),
      c: stats.contacts_heard.last_24_hours,
      r: stats.repeaters_heard.last_24_hours,
    },
    {
      label: t('channel_last_7d'),
      c: stats.contacts_heard.last_week,
      r: stats.repeaters_heard.last_week,
    },
  ];
  return (
    <Section title={t('node_nodes_heard_heading')}>
      <div data-slot="stat-strip" className="grid grid-cols-3 gap-2 p-3">
        {rows.map(({ label, c, r }) => (
          <div key={label} className="rounded border border-border bg-background p-2 text-center">
            <div className="mb-1 text-micro text-muted-foreground">{label}</div>
            <div className="text-lg font-semibold tabular-nums text-foreground">{c + r}</div>
            <div className="text-micro text-muted-foreground">
              {t('bulkdelete_summary_repeaters', { count: r })}
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}

// ── Busiest channels (24 h) ───────────────────────────────────────────────

export function BusiestChannelsCard(_props: Props) {
  const t = useT();
  const { stats } = useMyNodeBase();
  const channels = stats?.busiest_channels_24h ?? [];
  if (channels.length === 0) return <EmptySection title={t('node_busiest_channels_24h')} />;
  const maxCount = channels[0].message_count;
  return (
    <Section title={t('node_busiest_channels_24h')}>
      <div className="p-3 space-y-1">
        {channels.map((ch) => {
          const pct = maxCount > 0 ? (ch.message_count / maxCount) * 100 : 0;
          return (
            <div key={ch.channel_key} className="flex items-center gap-2">
              <span className="w-28 shrink-0 truncate text-xs text-foreground">
                {ch.channel_name}
              </span>
              <div className="flex-1 overflow-hidden rounded-full bg-muted h-1.5">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="w-14 shrink-0 text-right tabular-nums text-micro text-muted-foreground">
                {t('common_msg_count', {
                  count: ch.message_count,
                  n: ch.message_count.toLocaleString(),
                })}
              </span>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

export function useBusiestChannelsHidden(_props: Props): boolean {
  return (useMyNodeBase().stats?.busiest_channels_24h?.length ?? 0) === 0;
}

// ── Path hash width (24 h) ────────────────────────────────────────────────

export function PathHashWidthCard(_props: Props) {
  const t = useT();
  const { stats } = useMyNodeBase();
  const width = stats?.path_hash_width_24h;
  if (!width || width.total_packets === 0) {
    return <EmptySection title={t('node_path_hash_width_24h_heading')} />;
  }
  return (
    <Section title={t('node_path_hash_width_24h_heading')}>
      <div className="p-3">
        <KV
          label={t('path_discovery_hop_width_1byte')}
          value={t('node_hop_pct_pkts', {
            percent: width.single_byte_pct.toFixed(1),
            count: width.single_byte.toLocaleString(),
          })}
        />
        <KV
          label={t('path_discovery_hop_width_2byte')}
          value={t('node_hop_pct_pkts', {
            percent: width.double_byte_pct.toFixed(1),
            count: width.double_byte.toLocaleString(),
          })}
        />
        <KV
          label={t('path_discovery_hop_width_3byte')}
          value={t('node_hop_pct_pkts', {
            percent: width.triple_byte_pct.toFixed(1),
            count: width.triple_byte.toLocaleString(),
          })}
        />
      </div>
    </Section>
  );
}

export function usePathHashWidthHidden(_props: Props): boolean {
  return (useMyNodeBase().stats?.path_hash_width_24h?.total_packets ?? 0) === 0;
}
