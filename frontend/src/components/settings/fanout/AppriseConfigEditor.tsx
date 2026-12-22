import { ChevronDown } from 'lucide-react';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';
import { useT } from '../../../i18n';
import { Textarea } from '../../ui/textarea';
import { Checkbox } from '../../ui/checkbox';
import {
  APPRISE_DEFAULT_CHANNEL,
  APPRISE_DEFAULT_CHANNEL_PLAIN,
  APPRISE_DEFAULT_DM,
  APPRISE_DEFAULT_DM_PLAIN,
  APPRISE_SAMPLE_VARS,
  APPRISE_SAMPLE_VARS_DM,
  appriseApplyFormat,
  appriseIsDefault,
  appriseRenderMarkdown,
} from './appriseFormat';
import { ScopeSelector } from './ScopeSelector';

function AppriseFormatPreview({
  format,
  vars,
  markdown = true,
}: {
  format: string;
  vars: Record<string, string>;
  markdown?: boolean;
}) {
  const t = useT();
  const raw = appriseApplyFormat(format, vars);
  return (
    <div className="rounded-md border border-border bg-muted/30 p-2 space-y-1.5">
      {markdown && (
        <div>
          <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
            {t('settings_fanout_apprise_rendered_label')}
          </span>
          <p className="text-xs break-all">{appriseRenderMarkdown(raw)}</p>
        </div>
      )}
      <div>
        <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
          {markdown
            ? t('settings_fanout_apprise_raw_label')
            : t('settings_fanout_apprise_preview_label')}
        </span>
        <p className="text-xs font-mono break-all text-muted-foreground">{raw}</p>
      </div>
    </div>
  );
}

export function AppriseConfigEditor({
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
  const markdown = config.markdown_format !== false;
  const defaultDm = markdown ? APPRISE_DEFAULT_DM : APPRISE_DEFAULT_DM_PLAIN;
  const defaultChan = markdown ? APPRISE_DEFAULT_CHANNEL : APPRISE_DEFAULT_CHANNEL_PLAIN;
  const dmFormat = ((config.body_format_dm as string) || '').trim() || defaultDm;
  const chanFormat = ((config.body_format_channel as string) || '').trim() || defaultChan;

  return (
    <div className="space-y-3">
      <p className="text-compact text-muted-foreground">
        {t('settings_fanout_apprise_intro_prefix')} {/* eslint-disable i18next/no-literal-string */}
        <a
          href="https://github.com/caronc/apprise"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-foreground"
        >
          Apprise
        </a>
        {/* eslint-enable i18next/no-literal-string */} {t('settings_fanout_apprise_intro_middle')}{' '}
        <a
          href="https://github.com/caronc/apprise/wiki#supported-notifications"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-foreground"
        >
          {t('settings_fanout_apprise_intro_other_services')}
        </a>
        .
      </p>

      <div className="space-y-2">
        <Label htmlFor="fanout-apprise-urls">
          {t('settings_fanout_apprise_notification_urls_label')}
        </Label>
        <Textarea
          id="fanout-apprise-urls"
          className="font-mono min-h-[80px]"
          placeholder={
            'discord://webhook_id/token\nslack://token_a/token_b/token_c\ntgram://bot_token/chat_id'
          }
          value={(config.urls as string) || ''}
          onChange={(e) => onChange({ ...config, urls: e.target.value })}
          rows={4}
        />
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_apprise_urls_hint_prefix')}{' '}
          {/* eslint-disable-next-line i18next/no-literal-string */}
          <code>?hsreq=no</code> {t('settings_fanout_apprise_urls_hint_suffix')}
        </p>
      </div>

      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.preserve_identity !== false}
          onCheckedChange={(checked) =>
            onChange({ ...config, preserve_identity: checked === true })
          }
        />
        <div>
          <span className="text-sm">{t('settings_fanout_apprise_preserve_identity_label')}</span>
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_apprise_preserve_identity_desc')}
          </p>
        </div>
      </label>

      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.include_outgoing === true}
          onCheckedChange={(checked) => onChange({ ...config, include_outgoing: checked === true })}
        />
        <div>
          <span className="text-sm">{t('settings_fanout_apprise_forward_outgoing_label')}</span>
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_apprise_forward_outgoing_desc')}
          </p>
        </div>
      </label>

      <Separator />

      <h3 className="text-base font-semibold tracking-tight">
        {t('settings_fanout_message_format_heading')}
      </h3>

      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={markdown}
          onCheckedChange={(checked) => {
            const md = checked === true;
            const updates: Record<string, unknown> = { ...config, markdown_format: md };
            const curDm = ((config.body_format_dm as string) || '').trim();
            const curChan = ((config.body_format_channel as string) || '').trim();
            if (md) {
              if (!curDm || curDm === APPRISE_DEFAULT_DM_PLAIN)
                updates.body_format_dm = APPRISE_DEFAULT_DM;
              if (!curChan || curChan === APPRISE_DEFAULT_CHANNEL_PLAIN)
                updates.body_format_channel = APPRISE_DEFAULT_CHANNEL;
            } else {
              if (!curDm || curDm === APPRISE_DEFAULT_DM)
                updates.body_format_dm = APPRISE_DEFAULT_DM_PLAIN;
              if (!curChan || curChan === APPRISE_DEFAULT_CHANNEL)
                updates.body_format_channel = APPRISE_DEFAULT_CHANNEL_PLAIN;
            }
            onChange(updates);
          }}
        />
        <div>
          <span className="text-sm">{t('settings_fanout_apprise_markdown_formatting_label')}</span>
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_apprise_markdown_formatting_desc')}
          </p>
        </div>
      </label>

      <details className="group">
        <summary className="text-sm font-medium text-foreground cursor-pointer select-none flex items-center gap-1">
          <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-0 -rotate-90" />
          {t('settings_fanout_apprise_available_variables')}
        </summary>
        <div className="mt-2 rounded-md border border-border bg-muted/30 p-2 text-xs space-y-0.5">
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{text}'}</code>
            <span className="text-muted-foreground">{t('settings_fanout_apprise_var_text')}</span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{sender_name}'}</code>
            <span className="text-muted-foreground">
              {t('settings_fanout_apprise_var_sender_name')}
            </span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{sender_key}'}</code>
            <span className="text-muted-foreground">
              {t('settings_fanout_apprise_var_sender_key')}
            </span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{channel_name}'}</code>
            <span className="text-muted-foreground">
              {t('settings_fanout_apprise_var_channel_name')}
            </span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">
              {'{conversation_key}'}
            </code>
            <span className="text-muted-foreground">
              {t('settings_fanout_apprise_var_conversation_key')}
            </span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{type}'}</code>
            <span className="text-muted-foreground">{t('settings_fanout_apprise_var_type')}</span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{hops}'}</code>
            <span className="text-muted-foreground">{t('settings_fanout_apprise_var_hops')}</span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{hops_backticked}'}</code>
            <span className="text-muted-foreground">
              {t('settings_fanout_apprise_var_hops_backticked')}
            </span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{hop_count}'}</code>
            <span className="text-muted-foreground">
              {t('settings_fanout_apprise_var_hop_count')}
            </span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{rssi}'}</code>
            <span className="text-muted-foreground">{t('settings_fanout_apprise_var_rssi')}</span>
            <code className="text-tiny font-mono bg-muted px-1 rounded">{'{snr}'}</code>
            <span className="text-muted-foreground">{t('settings_fanout_apprise_var_snr')}</span>
          </div>
          <p className="text-xs text-muted-foreground mt-1.5">
            {t('settings_fanout_apprise_empty_textareas_hint')}
          </p>
        </div>
      </details>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="fanout-apprise-fmt-dm">
            {t('settings_fanout_apprise_dm_format_label')}
          </Label>
          {!appriseIsDefault(config.body_format_dm, defaultDm) && (
            <button
              type="button"
              aria-label={t('settings_fanout_apprise_reset_dm_format_aria')}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => onChange({ ...config, body_format_dm: defaultDm })}
            >
              {t('settings_fanout_reset_to_default')}
            </button>
          )}
        </div>
        <Textarea
          id="fanout-apprise-fmt-dm"
          className="font-mono min-h-[56px]"
          placeholder={defaultDm}
          value={(config.body_format_dm as string) ?? ''}
          onChange={(e) => onChange({ ...config, body_format_dm: e.target.value })}
          rows={2}
        />
        <AppriseFormatPreview format={dmFormat} vars={APPRISE_SAMPLE_VARS_DM} markdown={markdown} />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="fanout-apprise-fmt-chan">
            {t('settings_fanout_apprise_channel_format_label')}
          </Label>
          {!appriseIsDefault(config.body_format_channel, defaultChan) && (
            <button
              type="button"
              aria-label={t('settings_fanout_apprise_reset_channel_format_aria')}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => onChange({ ...config, body_format_channel: defaultChan })}
            >
              {t('settings_fanout_reset_to_default')}
            </button>
          )}
        </div>
        <Textarea
          id="fanout-apprise-fmt-chan"
          className="font-mono min-h-[56px]"
          placeholder={defaultChan}
          value={(config.body_format_channel as string) ?? ''}
          onChange={(e) => onChange({ ...config, body_format_channel: e.target.value })}
          rows={2}
        />
        <AppriseFormatPreview format={chanFormat} vars={APPRISE_SAMPLE_VARS} markdown={markdown} />
      </div>

      <Separator />

      <ScopeSelector scope={scope} onChange={onScopeChange} />

      <label className="flex items-start gap-3 cursor-pointer">
        <Checkbox
          checked={config.mentions_only === true}
          onCheckedChange={(checked) => onChange({ ...config, mentions_only: checked === true })}
          className="mt-0.5"
        />
        <span className="text-sm">
          {t('settings_fanout_apprise_mentions_only_label')}
          <span className="block text-xs text-muted-foreground">
            {t('settings_fanout_apprise_mentions_only_desc')}
          </span>
        </span>
      </label>
    </div>
  );
}
