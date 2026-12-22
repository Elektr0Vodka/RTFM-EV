import { useEffect, useState } from 'react';

import { useT } from '../../i18n';
import type { AppSettings, AppSettingsUpdate, LlmProvider } from '../../types';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';

interface UnreadSummarySettingsProps {
  appSettings: Pick<
    AppSettings,
    | 'ollama_enabled'
    | 'ollama_base_url'
    | 'ollama_model'
    | 'llm_provider'
    | 'llm_base_url'
    | 'llm_model'
    | 'llm_api_key_set'
  >;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
}

/** A text field that saves on blur and goes back to the saved value when saving fails. */
function BlurField({
  id,
  label,
  saved,
  placeholder,
  help,
  onSave,
}: {
  id: string;
  label: string;
  saved: string;
  placeholder: string;
  help?: string;
  onSave: (value: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={draft}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const next = draft.trim();
          // The parent reports a failed save itself; here only the field is put back.
          if (next !== saved) onSave(next).catch(() => setDraft(saved));
        }}
      />
      {help && <p className="text-compact text-muted-foreground">{help}</p>}
    </div>
  );
}

/** Write-only: the server only says whether a key is stored, so the field starts empty. */
function ApiKeyField({
  keySet,
  hasAddress,
  onSave,
}: {
  keySet: boolean;
  hasAddress: boolean;
  onSave: (key: string) => Promise<void>;
}) {
  const t = useT();
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const save = (value: string) => {
    setSaving(true);
    onSave(value)
      .then(() => setKey(''))
      .catch(() => {})
      .finally(() => setSaving(false));
  };
  return (
    <div className="space-y-2">
      <Label htmlFor="llm-api-key">{t('settings_llm_key_label')}</Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="llm-api-key"
          type="password"
          autoComplete="off"
          className="min-w-0 flex-1 basis-48"
          value={key}
          disabled={!hasAddress}
          placeholder={keySet ? t('settings_llm_key_saved_placeholder') : ''}
          onChange={(e) => setKey(e.target.value)}
        />
        <Button
          type="button"
          disabled={saving || !hasAddress || !key.trim()}
          onClick={() => save(key.trim())}
        >
          {t('settings_llm_key_save')}
        </Button>
        {keySet && (
          <Button type="button" variant="outline" disabled={saving} onClick={() => save('')}>
            {t('settings_llm_key_remove')}
          </Button>
        )}
      </div>
      <p className="text-compact text-muted-foreground">
        {keySet ? t('settings_llm_key_set') : t('settings_llm_key_unset')}{' '}
        {t('settings_llm_key_help')}
      </p>
    </div>
  );
}

/**
 * Unread-summary and Translate settings: the model provider and its address,
 * model and key. The RTFM-EV server calls the provider, so the address must be
 * reachable from the server, not from this browser. Off until the switch is on
 * and a model is named; the server switches it off again on a new provider.
 */
export function UnreadSummarySettings({
  appSettings,
  onSaveAppSettings,
}: UnreadSummarySettingsProps) {
  const t = useT();
  const provider = appSettings.llm_provider ?? 'ollama';
  const llmBaseUrl = appSettings.llm_base_url ?? '';

  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold tracking-tight">{t('settings_ollama_heading')}</h3>
      <p className="text-compact text-muted-foreground">
        {t(provider === 'ollama' ? 'settings_ollama_description' : 'settings_llm_description')}
      </p>

      <div className="space-y-2">
        <Label htmlFor="llm-provider">{t('settings_llm_provider_label')}</Label>
        <Select
          id="llm-provider"
          value={provider}
          onChange={(e) => {
            onSaveAppSettings({ llm_provider: e.target.value as LlmProvider }).catch(() => {});
          }}
        >
          <option value="ollama">{t('settings_llm_provider_ollama')}</option>
          <option value="openai">{t('settings_llm_provider_openai')}</option>
          <option value="anthropic">{t('settings_llm_provider_anthropic')}</option>
        </Select>
        <p className="text-compact text-muted-foreground">{t('settings_llm_provider_help')}</p>
      </div>

      {provider !== 'ollama' && (
        <p
          role="note"
          className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
        >
          {t(
            provider === 'anthropic'
              ? 'settings_llm_privacy_anthropic'
              : 'settings_llm_privacy_openai'
          )}
        </p>
      )}

      <div className="flex items-start gap-3">
        <Checkbox
          id="ollama-enabled"
          checked={appSettings.ollama_enabled}
          onCheckedChange={(checked) => {
            onSaveAppSettings({ ollama_enabled: checked === true }).catch(() => {});
          }}
          className="mt-0.5"
        />
        <Label htmlFor="ollama-enabled" className="font-normal">
          {t('settings_ollama_enable_label')}
        </Label>
      </div>

      {provider === 'ollama' ? (
        <>
          <BlurField
            id="ollama-base-url"
            label={t('settings_ollama_url_label')}
            saved={appSettings.ollama_base_url}
            placeholder="http://localhost:11434"
            onSave={(value) => onSaveAppSettings({ ollama_base_url: value })}
          />
          <BlurField
            id="ollama-model"
            label={t('settings_ollama_model_label')}
            saved={appSettings.ollama_model}
            placeholder="phi3:mini"
            help={t('settings_ollama_model_help')}
            onSave={(value) => onSaveAppSettings({ ollama_model: value })}
          />
        </>
      ) : (
        // Keyed by provider: a typed but unsaved value never moves to the other one.
        <div key={provider} className="space-y-3">
          <BlurField
            id="llm-base-url"
            label={t('settings_llm_url_label')}
            saved={llmBaseUrl}
            placeholder={
              provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://host.example/v1'
            }
            help={t(
              provider === 'anthropic'
                ? 'settings_llm_url_help_anthropic'
                : 'settings_llm_url_help_openai'
            )}
            onSave={(value) => onSaveAppSettings({ llm_base_url: value })}
          />
          <ApiKeyField
            // A half-typed key belongs to the address it was typed for.
            key={llmBaseUrl}
            keySet={!!appSettings.llm_api_key_set}
            hasAddress={!!llmBaseUrl}
            // The address goes along, so the key is stored for the server shown here.
            onSave={(key) => onSaveAppSettings({ llm_base_url: llmBaseUrl, llm_api_key: key })}
          />
          <BlurField
            id="llm-model"
            label={t('settings_llm_model_label')}
            saved={appSettings.llm_model ?? ''}
            placeholder=""
            help={t('settings_llm_model_help')}
            onSave={(value) => onSaveAppSettings({ llm_model: value })}
          />
        </div>
      )}
    </div>
  );
}
