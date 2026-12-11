import { useState } from 'react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';
import { useT } from '../../../i18n';
import { Select } from '../../ui/select';
import { Textarea } from '../../ui/textarea';
import { ScopeSelector } from './ScopeSelector';

export function WebhookConfigEditor({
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
  const headersStr = JSON.stringify(config.headers ?? {}, null, 2);
  const [headersText, setHeadersText] = useState(headersStr);
  const [headersError, setHeadersError] = useState<string | null>(null);

  const handleHeadersChange = (text: string) => {
    setHeadersText(text);
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed !== 'object' || Array.isArray(parsed)) {
        setHeadersError(t('settings_fanout_webhook_headers_must_be_object'));
        return;
      }
      setHeadersError(null);
      onChange({ ...config, headers: parsed });
    } catch {
      setHeadersError(t('settings_fanout_webhook_headers_invalid_json'));
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-compact text-muted-foreground">{t('settings_fanout_webhook_desc')}</p>

      <div className="space-y-2">
        <Label htmlFor="fanout-webhook-url">{t('settings_fanout_url_label')}</Label>
        <Input
          id="fanout-webhook-url"
          type="url"
          placeholder="https://example.com/webhook"
          value={(config.url as string) || ''}
          onChange={(e) => onChange({ ...config, url: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-webhook-method">{t('settings_fanout_http_method_label')}</Label>
          <Select
            id="fanout-webhook-method"
            value={(config.method as string) || 'POST'}
            onChange={(e) => onChange({ ...config, method: e.target.value })}
          >
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="PATCH">PATCH</option>
          </Select>
        </div>
      </div>

      <Separator />

      <div className="space-y-3">
        <h3 className="text-base font-semibold tracking-tight">
          {t('settings_fanout_hmac_signing_heading')}
        </h3>
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_hmac_signing_desc_prefix')}{' '}
          {/* eslint-disable-next-line i18next/no-literal-string */}
          <code className="bg-muted px-1 rounded">sha256=ab12cd...</code>
          {t('settings_fanout_hmac_signing_desc_suffix')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="fanout-webhook-hmac-secret">
              {t('settings_fanout_hmac_secret_label')}
            </Label>
            <Input
              id="fanout-webhook-hmac-secret"
              type="password"
              placeholder={t('settings_fanout_hmac_secret_placeholder')}
              value={(config.hmac_secret as string) || ''}
              onChange={(e) => onChange({ ...config, hmac_secret: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="fanout-webhook-hmac-header">
              {t('settings_fanout_signature_header_name_label')}
            </Label>
            <Input
              id="fanout-webhook-hmac-header"
              type="text"
              placeholder="X-Webhook-Signature"
              value={(config.hmac_header as string) || ''}
              onChange={(e) => onChange({ ...config, hmac_header: e.target.value })}
            />
          </div>
        </div>
      </div>

      <Separator />

      <div className="space-y-2">
        <Label htmlFor="fanout-webhook-headers">
          {t('settings_fanout_extra_headers_json_label')}
        </Label>
        <Textarea
          id="fanout-webhook-headers"
          className="font-mono min-h-[60px]"
          value={headersText}
          onChange={(e) => handleHeadersChange(e.target.value)}
          placeholder='{"Authorization": "Bearer ..."}'
        />
        {headersError && <p className="text-xs text-destructive">{headersError}</p>}
      </div>

      <Separator />

      <ScopeSelector scope={scope} onChange={onScopeChange} />
    </div>
  );
}
