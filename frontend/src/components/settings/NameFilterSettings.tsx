import { useEffect, useState } from 'react';

import { PERSONA_NAME_PATTERNS } from '../../filterTemplates/filterTemplates';
import { useT } from '../../i18n';
import type { AppSettings, AppSettingsUpdate } from '../../types';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { toast } from '../ui/sonner';
import { markSettingsSaveErrorHandled } from '../../utils/settingsSaveError';
import { Textarea } from '../ui/textarea';
import { useSettingsUnsaved } from './settingsUnsavedGuard';

const PLACEHOLDER = 'Adriaan\\d{2,4}\nB2-\\d{2,4}';

interface NameFilterSettingsProps {
  appSettings: Pick<AppSettings, 'name_filter_patterns' | 'hide_name_filtered'>;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
}

const splitLines = (draft: string) =>
  draft
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/**
 * Regular expressions for sender names (`app/name_filter.py`). The server
 * checks them and re-checks stored messages on save, so a refused list stays in
 * the box to be corrected.
 */
export function NameFilterSettings({ appSettings, onSaveAppSettings }: NameFilterSettingsProps) {
  const t = useT();
  const saved = (appSettings.name_filter_patterns ?? []).join('\n');
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(saved);
  }, [saved]);
  useSettingsUnsaved('name-filter', splitLines(draft).join('\n') !== saved && !saving);

  // The template only edits the box above the Save button; removing it is its undo.
  const lines = splitLines(draft);
  const hasPersonas = PERSONA_NAME_PATTERNS.every((p) => lines.includes(p));
  const togglePersonas = () => {
    const others = lines.filter((line) => !PERSONA_NAME_PATTERNS.includes(line));
    setDraft((hasPersonas ? others : [...others, ...PERSONA_NAME_PATTERNS]).join('\n'));
  };

  const save = async () => {
    setSaving(true);
    try {
      await onSaveAppSettings({ name_filter_patterns: splitLines(draft) });
      toast.success(t('settings_name_filter_saved'));
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      toast.error(t('settings_name_filter_save_failed'), {
        description: err instanceof Error ? err.message : t('error_unknown'),
      });
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (hide: boolean) => {
    try {
      await onSaveAppSettings({ hide_name_filtered: hide });
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      toast.error(t('settings_name_filter_save_failed'), {
        description: err instanceof Error ? err.message : t('error_unknown'),
      });
    }
  };

  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold">{t('settings_name_filter_heading')}</h4>
      <p className="text-compact text-muted-foreground">{t('settings_name_filter_desc')}</p>

      <div className="flex items-start gap-3">
        <Checkbox
          id="name-filter-hide"
          checked={appSettings.hide_name_filtered ?? false}
          onCheckedChange={(checked) => void toggle(checked === true)}
          className="mt-0.5"
        />
        <Label htmlFor="name-filter-hide" className="font-normal">
          {t('settings_name_filter_enable')}
        </Label>
      </div>

      <div className="space-y-2">
        <Label htmlFor="name-filter-patterns">{t('settings_name_filter_patterns_label')}</Label>
        <Textarea
          id="name-filter-patterns"
          className="font-mono min-h-[80px]"
          placeholder={PLACEHOLDER}
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={4}
        />
        <p className="text-compact text-muted-foreground">
          {t('settings_name_filter_personas_desc')}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={togglePersonas}>
          {t(
            hasPersonas
              ? 'settings_name_filter_personas_remove'
              : 'settings_name_filter_personas_add'
          )}
        </Button>
      </div>

      <Button
        variant="outline"
        className="w-full"
        disabled={saving || splitLines(draft).join('\n') === saved}
        onClick={() => void save()}
      >
        {t('settings_name_filter_save')}
      </Button>
    </div>
  );
}
