import { useState, useEffect, useCallback, useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { errorText } from '../../../utils/localizedError';
import type { Contact } from '../../../types';
import { Checkbox } from '../../ui/checkbox';
import { EMPTY_TRACKED_KEYS, getNumberInputValue, parseIntegerInputValue } from './fanoutConfig';
import { ScopeSelector } from './ScopeSelector';

export function MqttHaConfigEditor({
  config,
  scope,
  onChange,
  onScopeChange,
}: {
  config: Record<string, unknown>;
  scope: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
  onScopeChange: (scope: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [trackedRepeaters, setTrackedRepeaters] = useState<string[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [radioConfig, setRadioConfig] = useState<{ public_key: string; name: string } | null>(null);

  // A failed load is shown, never mistaken for an empty list ("no repeaters tracked").
  const [loadErrors, setLoadErrors] = useState<
    Partial<Record<'contacts' | 'radio' | 'settings', string>>
  >({});

  useEffect(() => {
    const failed = (part: 'contacts' | 'radio' | 'settings') => (err: unknown) => {
      console.error(err);
      setLoadErrors((prev) => ({ ...prev, [part]: errorText(err, t) }));
    };
    (async () => {
      const all: Contact[] = [];
      const pageSize = 1000;
      let offset = 0;
      while (true) {
        const page = await api.getContacts(pageSize, offset);
        all.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      setContacts(all);
    })().catch(failed('contacts'));

    api
      .getRadioConfig()
      .then((radio) => setRadioConfig({ public_key: radio.public_key, name: radio.name }))
      .catch(failed('radio'));

    api
      .getSettings()
      .then((s) => setTrackedRepeaters(s.tracked_telemetry_repeaters ?? []))
      .catch(failed('settings'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  }, []);

  const selectedContacts = (config.tracked_contacts as string[]) || EMPTY_TRACKED_KEYS;
  const selectedRepeaters = (config.tracked_repeaters as string[]) || EMPTY_TRACKED_KEYS;

  const contactOptions = useMemo(
    () => contacts.filter((c) => c.type === 0 || c.type === 1 || c.type === 3),
    [contacts]
  );

  const repeaterOptions = useMemo(
    () => contacts.filter((c) => c.type === 2 && trackedRepeaters.includes(c.public_key)),
    [contacts, trackedRepeaters]
  );

  const contactSearchLower = contactSearch.toLowerCase().trim();
  const filteredContacts = useMemo(() => {
    const matches = contactOptions.filter((c) => {
      if (!contactSearchLower) return true;
      const name = (c.name || '').toLowerCase();
      const key = c.public_key.toLowerCase();
      return name.includes(contactSearchLower) || key.startsWith(contactSearchLower);
    });
    // Selected contacts sort to top
    return matches.sort((a, b) => {
      const aSelected = selectedContacts.includes(a.public_key) ? 0 : 1;
      const bSelected = selectedContacts.includes(b.public_key) ? 0 : 1;
      if (aSelected !== bSelected) return aSelected - bSelected;
      return (a.name || a.public_key).localeCompare(b.name || b.public_key);
    });
  }, [contactOptions, contactSearchLower, selectedContacts]);

  const selectedContactDetails = useMemo(
    () => contactOptions.filter((c) => selectedContacts.includes(c.public_key)),
    [contactOptions, selectedContacts]
  );
  const selectedRepeaterDetails = useMemo(
    () => repeaterOptions.filter((c) => selectedRepeaters.includes(c.public_key)),
    [repeaterOptions, selectedRepeaters]
  );
  const prefix = ((config.topic_prefix as string) || 'meshcore').trim() || 'meshcore';

  const nodeIdForKey = useCallback((publicKey: string) => publicKey.slice(0, 12).toLowerCase(), []);

  const topicSummary = useMemo(() => {
    const items: Array<{
      kind: 'radio' | 'event' | 'repeater' | 'contact';
      label: string;
      publicKey: string;
      nodeId: string;
      topics: string[];
    }> = [];

    if (radioConfig?.public_key) {
      const nodeId = nodeIdForKey(radioConfig.public_key);
      items.push({
        kind: 'radio',
        label: radioConfig.name || radioConfig.public_key.slice(0, 12),
        publicKey: radioConfig.public_key,
        nodeId,
        topics: [`${prefix}/${nodeId}/health`],
      });
      items.push({
        kind: 'event',
        label: radioConfig.name || radioConfig.public_key.slice(0, 12),
        publicKey: radioConfig.public_key,
        nodeId,
        topics: [`${prefix}/${nodeId}/events/message`],
      });
    }

    for (const repeater of selectedRepeaterDetails) {
      const nodeId = nodeIdForKey(repeater.public_key);
      items.push({
        kind: 'repeater',
        label: repeater.name || repeater.public_key.slice(0, 12),
        publicKey: repeater.public_key,
        nodeId,
        topics: [`${prefix}/${nodeId}/telemetry`],
      });
    }

    for (const contact of selectedContactDetails) {
      const nodeId = nodeIdForKey(contact.public_key);
      items.push({
        kind: 'contact',
        label: contact.name || contact.public_key.slice(0, 12),
        publicKey: contact.public_key,
        nodeId,
        topics: [`${prefix}/${nodeId}/gps`],
      });
    }

    return items;
  }, [nodeIdForKey, prefix, radioConfig, selectedContactDetails, selectedRepeaterDetails]);

  const kindLabel: Record<(typeof topicSummary)[number]['kind'], string> = {
    radio: t('settings_fanout_ha_kind_local_radio_state'),
    event: t('settings_fanout_ha_kind_message_events'),
    repeater: t('settings_fanout_ha_kind_repeater_telemetry'),
    contact: t('settings_fanout_ha_kind_contact_gps'),
  };
  const localRadioNodeId = radioConfig?.public_key
    ? nodeIdForKey(radioConfig.public_key)
    : '<radio_node_id>';
  const exampleRepeaterNodeId =
    selectedRepeaterDetails.length > 0
      ? nodeIdForKey(selectedRepeaterDetails[0].public_key)
      : '<repeater_node_id>';
  const exampleContactNodeId =
    selectedContactDetails.length > 0
      ? nodeIdForKey(selectedContactDetails[0].public_key)
      : '<contact_node_id>';

  const toggleTrackedContact = (key: string) => {
    const current = [...selectedContacts];
    const idx = current.indexOf(key);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(key);
    onChange({ ...config, tracked_contacts: current });
  };

  const toggleTrackedRepeater = (key: string) => {
    const current = [...selectedRepeaters];
    const idx = current.indexOf(key);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(key);
    onChange({ ...config, tracked_repeaters: current });
  };

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_fanout_type_mqtt_ha_discovery')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('settings_fanout_ha_intro')}</p>
        </div>

        {(['contacts', 'radio', 'settings'] as const).map(
          (part) =>
            loadErrors[part] && (
              <p key={part} className="text-sm text-destructive" role="alert">
                {t('settings_fanout_ha_load_failed', {
                  what: t(`settings_fanout_ha_load_what_${part}`),
                  error: loadErrors[part],
                })}
              </p>
            )
        )}

        <div className="grid gap-2 md:grid-cols-3">
          <div className="rounded-md border border-border/70 bg-background/80 p-3">
            <div className="text-sm font-medium text-foreground">
              {t('settings_fanout_ha_step1_title')}
            </div>
            <p className="mt-1 text-compact text-muted-foreground">
              {t('settings_fanout_ha_step1_desc')}
            </p>
          </div>
          <div className="rounded-md border border-border/70 bg-background/80 p-3">
            <div className="text-sm font-medium text-foreground">
              {t('settings_fanout_ha_step2_title')}
            </div>
            <p className="mt-1 text-compact text-muted-foreground">
              {t('settings_fanout_ha_step2_desc')}
            </p>
          </div>
          <div className="rounded-md border border-border/70 bg-background/80 p-3">
            <div className="text-sm font-medium text-foreground">
              {t('settings_fanout_ha_step3_title')}
            </div>
            <p className="mt-1 text-compact text-muted-foreground">
              {t('settings_fanout_ha_step3_desc')}
            </p>
          </div>
        </div>

        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_ha_uses_prefix')} {/* eslint-disable i18next/no-literal-string */}
          <span
            role="link"
            tabIndex={0}
            className="underline cursor-pointer hover:text-primary transition-colors"
            onClick={() =>
              window.open(
                'https://www.home-assistant.io/integrations/mqtt/#mqtt-discovery',
                '_blank'
              )
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter')
                window.open(
                  'https://www.home-assistant.io/integrations/mqtt/#mqtt-discovery',
                  '_blank'
                );
            }}
          >
            MQTT Discovery
          </span>{' '}
          {t('settings_fanout_ha_uses_suffix')}{' '}
          <span
            role="link"
            tabIndex={0}
            className="underline cursor-pointer hover:text-primary transition-colors"
            onClick={() =>
              window.open(
                'https://github.com/Elektr0Vodka/RTFM-EV/blob/main/docs/integrations/home-assistant.md',
                '_blank'
              )
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter')
                window.open(
                  'https://github.com/Elektr0Vodka/RTFM-EV/blob/main/docs/integrations/home-assistant.md',
                  '_blank'
                );
            }}
          >
            docs/integrations/home-assistant.md
          </span>
          {/* eslint-enable i18next/no-literal-string */}.
        </p>
      </div>

      <details className="group">
        <summary className="text-sm font-medium text-foreground cursor-pointer select-none flex items-center gap-1">
          <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-0 -rotate-90" />
          {t('settings_fanout_ha_created_summary_heading')}
        </summary>
        <div className="mt-2 space-y-2 text-sm text-muted-foreground rounded-md border border-border bg-muted/20 p-3">
          <div>
            <span className="font-medium text-foreground">
              {t('settings_fanout_ha_local_radio_device_label')}
            </span>{' '}
            {t('settings_fanout_ha_always_suffix')}
            <span className="ml-1">{t('settings_fanout_ha_updates_every_60s')}</span>
            <ul className="mt-0.5 ml-4 list-disc space-y-0.5">
              <li>
                <code className="text-tiny">
                  {`binary_sensor.meshcore_${localRadioNodeId}_connected`}
                </code>{' '}
                {t('settings_fanout_ha_entity_radio_online_offline')}
              </li>
              <li>
                <code className="text-tiny">
                  {`sensor.meshcore_${localRadioNodeId}_noise_floor`}
                </code>{' '}
                {t('settings_fanout_ha_entity_radio_noise_floor')}
              </li>
            </ul>
          </div>

          <div>
            <span className="font-medium text-foreground">
              {t('settings_fanout_ha_per_tracked_repeater_label')}
            </span>{' '}
            {t('settings_fanout_ha_repeater_update_desc')}
            <ul className="mt-0.5 ml-4 list-disc space-y-0.5">
              <li>
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_battery_voltage`}
                </code>{' '}
                {t('settings_fanout_ha_unit_volts')}
              </li>
              <li>
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_noise_floor`}
                </code>
                ,{' '}
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_last_rssi`}
                </code>
                ,{' '}
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_last_snr`}
                </code>{' '}
                {t('settings_fanout_ha_unit_dbm_db')}
              </li>
              <li>
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_packets_received`}
                </code>
                ,{' '}
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_packets_sent`}
                </code>
              </li>
              <li>
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_uptime`}
                </code>{' '}
                {t('settings_fanout_ha_unit_seconds')}
              </li>
              <li>
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_lpp_temperature_ch1`}
                </code>
                ,{' '}
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleRepeaterNodeId}_lpp_humidity_ch1`}
                </code>
                {t('settings_fanout_ha_cayennelpp_auto_detected')}
              </li>
            </ul>
          </div>

          <div>
            <span className="font-medium text-foreground">
              {t('settings_fanout_ha_per_tracked_contact_label')}
            </span>{' '}
            {t('settings_fanout_ha_contact_update_desc')}
            <ul className="mt-0.5 ml-4 list-disc space-y-0.5">
              <li>
                <code className="text-tiny">
                  {`device_tracker.meshcore_${exampleContactNodeId}`}
                </code>{' '}
                {t('settings_fanout_ha_entity_lat_lon')}
              </li>
              <li>
                <code className="text-tiny">
                  {`sensor.meshcore_${exampleContactNodeId}_lpp_temperature_ch1`}
                </code>
                {t('settings_fanout_ha_cayennelpp_contact_note')}
              </li>
            </ul>
          </div>

          <div>
            <span className="font-medium text-foreground">
              {t('settings_fanout_ha_message_events_label')}
            </span>{' '}
            {t('settings_fanout_ha_message_events_desc')}
            <ul className="mt-0.5 ml-4 list-disc space-y-0.5">
              <li>
                <code className="text-tiny">{`event.meshcore_${localRadioNodeId}_messages`}</code>{' '}
                {t('settings_fanout_ha_entity_trigger_automations')}
              </li>
            </ul>
          </div>

          <p className="text-tiny mt-1.5">
            {t('settings_fanout_ha_entity_ids_footer_prefix')}{' '}
            {/* eslint-disable-next-line i18next/no-literal-string */}
            <code className="text-tiny">{prefix}/&lt;node_id&gt;/health|telemetry|gps</code>.
          </p>
        </div>
      </details>

      <details className="group">
        <summary className="text-sm font-medium text-foreground cursor-pointer select-none flex items-center gap-1">
          <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-0 -rotate-90" />
          {t('settings_fanout_ha_topic_summary_heading')}
        </summary>
        <div className="mt-2 space-y-2 rounded-md border border-border bg-muted/20 p-3">
          <p className="text-xs text-muted-foreground">
            {t('settings_fanout_ha_topic_summary_intro')}
          </p>
          {topicSummary.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">
              {t('settings_fanout_ha_topic_summary_empty')}
            </p>
          ) : (
            <div className="space-y-2">
              {topicSummary.map((item) => (
                <div
                  key={`${item.kind}-${item.publicKey}`}
                  className="rounded border border-border/70 bg-background/70 p-2"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span className="font-medium text-foreground">{kindLabel[item.kind]}</span>
                    <span className="text-foreground">{item.label}</span>
                    <span className="font-mono text-tiny text-muted-foreground">
                      {t('settings_fanout_ha_node_id_label')} {item.nodeId}
                    </span>
                  </div>
                  <div className="mt-1 text-tiny text-muted-foreground font-mono break-all">
                    {t('settings_fanout_ha_key_label')} {item.publicKey}
                  </div>
                  {item.topics.map((topic) => (
                    <div
                      key={topic}
                      className="mt-1 rounded bg-muted px-2 py-1 text-tiny font-mono text-foreground break-all"
                    >
                      {topic}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          <p className="text-tiny text-muted-foreground">
            {t('settings_fanout_ha_discovery_topics_prefix')}{' '}
            {/* eslint-disable-next-line i18next/no-literal-string */}
            <code className="text-tiny">homeassistant/.../config</code>
            {t('settings_fanout_ha_discovery_topics_suffix')}
          </p>
        </div>
      </details>

      <Separator />

      <h3 className="text-base font-semibold tracking-tight">
        {t('settings_fanout_mqtt_broker_heading')}
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-ha-host">{t('settings_fanout_broker_host_label')}</Label>
          <Input
            id="fanout-ha-host"
            type="text"
            placeholder={t('settings_fanout_broker_host_placeholder')}
            value={(config.broker_host as string) || ''}
            onChange={(e) => onChange({ ...config, broker_host: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-ha-port">{t('settings_fanout_broker_port_label')}</Label>
          <Input
            id="fanout-ha-port"
            type="number"
            min="1"
            max="65535"
            value={getNumberInputValue(config.broker_port, 1883)}
            onChange={(e) =>
              onChange({ ...config, broker_port: parseIntegerInputValue(e.target.value) })
            }
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-ha-user">{t('settings_fanout_username_label')}</Label>
          <Input
            id="fanout-ha-user"
            type="text"
            placeholder={t('settings_fanout_optional_placeholder')}
            value={(config.username as string) || ''}
            onChange={(e) => onChange({ ...config, username: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-ha-pass">{t('settings_fanout_password_label')}</Label>
          <Input
            id="fanout-ha-pass"
            type="password"
            placeholder={t('settings_fanout_optional_placeholder')}
            value={(config.password as string) || ''}
            onChange={(e) => onChange({ ...config, password: e.target.value })}
          />
        </div>
      </div>

      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={!!config.use_tls}
          onCheckedChange={(checked) => onChange({ ...config, use_tls: checked === true })}
        />
        <span className="text-sm">{t('settings_fanout_use_tls_label')}</span>
      </label>

      {!!config.use_tls && (
        <label className="flex items-center gap-3 cursor-pointer ml-7">
          <Checkbox
            checked={!!config.tls_insecure}
            onCheckedChange={(checked) => onChange({ ...config, tls_insecure: checked === true })}
          />
          <span className="text-sm">{t('settings_fanout_skip_cert_verification_label')}</span>
        </label>
      )}

      <div className="space-y-2">
        <Label htmlFor="fanout-ha-prefix">{t('settings_fanout_topic_prefix_label')}</Label>
        <Input
          id="fanout-ha-prefix"
          type="text"
          placeholder="meshcore"
          value={(config.topic_prefix as string | undefined) ?? ''}
          onChange={(e) => onChange({ ...config, topic_prefix: e.target.value })}
        />
        <p className="text-tiny text-muted-foreground">
          {t('settings_fanout_ha_state_updates_prefix')}{' '}
          <code className="text-tiny">{prefix}/</code>
          {t('settings_fanout_ha_state_updates_middle')}{' '}
          {/* eslint-disable-next-line i18next/no-literal-string */}
          <code className="text-tiny">homeassistant/</code>{' '}
          {t('settings_fanout_ha_state_updates_suffix')}
        </p>
      </div>

      <Separator />

      <div className="space-y-2">
        <h3 className="text-base font-semibold tracking-tight">
          {t('settings_fanout_ha_gps_tracked_contacts_heading')}
        </h3>
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_ha_gps_tracked_contacts_desc_prefix')}{' '}
          {/* eslint-disable-next-line i18next/no-literal-string */}
          <code className="text-tiny">device_tracker</code>{' '}
          {t('settings_fanout_ha_gps_tracked_contacts_desc_suffix')}
        </p>

        {selectedContactDetails.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selectedContactDetails.map((c) => (
              <span
                key={c.public_key}
                className="inline-flex items-center gap-1 text-tiny px-2 py-0.5 rounded-full bg-primary/10 text-primary"
              >
                {c.name || c.public_key.slice(0, 12)}
                <button
                  type="button"
                  className="ml-0.5 hover:text-destructive transition-colors"
                  onClick={() => toggleTrackedContact(c.public_key)}
                  aria-label={t('settings_fanout_remove_item_aria', {
                    name: c.name || c.public_key.slice(0, 12),
                  })}
                >
                  &times;
                </button>
              </span>
            ))}
          </div>
        )}

        {contactOptions.length === 0 ? (
          <p className="text-compact text-muted-foreground italic">
            {t('settings_fanout_no_contacts_available')}
          </p>
        ) : (
          <>
            <Input
              aria-label={t('settings_fanout_search_contacts_placeholder', {
                count: contactOptions.length,
              })}
              type="text"
              placeholder={t('settings_fanout_search_contacts_placeholder', {
                count: contactOptions.length,
              })}
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              className="h-8 text-sm"
            />
            <div className="max-h-48 overflow-y-auto space-y-1 rounded border border-border p-2">
              {filteredContacts.length === 0 ? (
                <p className="text-compact text-muted-foreground italic py-1">
                  {t('settings_fanout_no_contacts_match', { search: contactSearch })}
                </p>
              ) : (
                filteredContacts.map((c) => (
                  <label
                    key={c.public_key}
                    className="flex items-center gap-2 cursor-pointer text-sm"
                  >
                    <Checkbox
                      size="sm"
                      checked={selectedContacts.includes(c.public_key)}
                      onCheckedChange={() => toggleTrackedContact(c.public_key)}
                    />
                    <span className="truncate">{c.name || c.public_key.slice(0, 12)}</span>
                    <span className="text-micro text-muted-foreground ml-auto font-mono shrink-0">
                      {c.public_key.slice(0, 12)}
                    </span>
                  </label>
                ))
              )}
            </div>
          </>
        )}
      </div>

      <Separator />

      <div className="space-y-2">
        <h3 className="text-base font-semibold tracking-tight">
          {t('settings_fanout_ha_telemetry_tracked_repeaters_heading')}
        </h3>
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_ha_telemetry_tracked_repeaters_desc')}
        </p>
        {loadErrors.settings ? null : trackedRepeaters.length === 0 ? (
          <div className="rounded-md border border-muted bg-muted/30 px-3 py-2 text-compact text-muted-foreground">
            {t('settings_fanout_ha_no_repeaters_tracked')}
          </div>
        ) : repeaterOptions.length === 0 ? (
          <p className="text-compact text-muted-foreground italic">
            {t('settings_fanout_ha_repeaters_not_found')}
          </p>
        ) : (
          <div className="max-h-40 overflow-y-auto space-y-1 rounded border border-border p-2">
            {repeaterOptions.map((c) => (
              <label key={c.public_key} className="flex items-center gap-2 cursor-pointer text-sm">
                <Checkbox
                  size="sm"
                  checked={selectedRepeaters.includes(c.public_key)}
                  onCheckedChange={() => toggleTrackedRepeater(c.public_key)}
                />
                <span className="truncate">{c.name || c.public_key.slice(0, 12)}</span>
                <span className="text-micro text-muted-foreground ml-auto font-mono">
                  {c.public_key.slice(0, 12)}
                </span>
              </label>
            ))}
          </div>
        )}
      </div>

      <Separator />

      <div className="space-y-2">
        <h3 className="text-base font-semibold tracking-tight">
          {t('settings_fanout_ha_message_events_heading')}
        </h3>
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_ha_message_events_fire_prefix')}{' '}
          <code className="text-tiny">{`event.meshcore_${localRadioNodeId}_messages`}</code>{' '}
          {t('settings_fanout_ha_message_events_fire_suffix')}
        </p>
      </div>
      <ScopeSelector scope={scope} onChange={onScopeChange} />
    </div>
  );
}
