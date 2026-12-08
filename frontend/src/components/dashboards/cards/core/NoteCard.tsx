import { useId } from 'react';
import { useT } from '../../../../i18n';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';

export const NOTE_MAX_CHARS = 2000;

export interface NoteConfig {
  text: string;
}

/** Plain text with its line breaks; never parsed as HTML or markdown. */
export function NoteCard({ card }: CardRenderProps<NoteConfig>) {
  const t = useT();
  const text = typeof card.config.text === 'string' ? card.config.text : '';
  if (!text) {
    return <p className="text-sm text-muted-foreground">{t('dashboards_note_empty')}</p>;
  }
  return (
    <div data-testid="dashboard-note" className="whitespace-pre-wrap break-words text-sm">
      {text}
    </div>
  );
}

export function NoteSettings({ config, onChange }: CardSettingsProps<NoteConfig>) {
  const t = useT();
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {t('dashboards_note_text_label')}
      </label>
      <textarea
        id={id}
        value={typeof config.text === 'string' ? config.text : ''}
        maxLength={NOTE_MAX_CHARS}
        rows={8}
        onChange={(e) => onChange({ ...config, text: e.target.value.slice(0, NOTE_MAX_CHARS) })}
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
      />
    </div>
  );
}
