import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';
import { useT } from '../../../i18n';
import { Checkbox } from '../../ui/checkbox';
import { getNumberInputValue, parseIntegerInputValue } from './fanoutConfig';
import { ScopeSelector } from './ScopeSelector';

export function MqttPrivateConfigEditor({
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
  return (
    <div className="space-y-3">
      <p className="text-compact text-muted-foreground">{t('settings_fanout_mqtt_private_desc')}</p>

      <div className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs text-warning">
        {t('settings_fanout_mqtt_private_plaintext_warning')}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-mqtt-host">{t('settings_fanout_broker_host_label')}</Label>
          <Input
            id="fanout-mqtt-host"
            type="text"
            placeholder={t('settings_fanout_broker_host_placeholder')}
            value={(config.broker_host as string) || ''}
            onChange={(e) => onChange({ ...config, broker_host: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-mqtt-port">{t('settings_fanout_broker_port_label')}</Label>
          <Input
            id="fanout-mqtt-port"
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
          <Label htmlFor="fanout-mqtt-user">{t('settings_fanout_username_label')}</Label>
          <Input
            id="fanout-mqtt-user"
            type="text"
            placeholder={t('settings_fanout_optional_placeholder')}
            value={(config.username as string) || ''}
            onChange={(e) => onChange({ ...config, username: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-mqtt-pass">{t('settings_fanout_password_label')}</Label>
          <Input
            id="fanout-mqtt-pass"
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

      <Separator />

      <div className="space-y-2">
        <Label htmlFor="fanout-mqtt-prefix">{t('settings_fanout_topic_prefix_label')}</Label>
        <Input
          id="fanout-mqtt-prefix"
          type="text"
          placeholder="meshcore"
          value={(config.topic_prefix as string | undefined) ?? ''}
          onChange={(e) => onChange({ ...config, topic_prefix: e.target.value })}
        />
      </div>

      <Separator />

      <ScopeSelector scope={scope} onChange={onScopeChange} showRawPackets />
    </div>
  );
}
