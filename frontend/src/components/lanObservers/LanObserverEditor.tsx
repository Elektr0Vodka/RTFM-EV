import { useState } from 'react';
import { api } from '../../api';
import { useT } from '../../i18n';
import type { LanObserver } from '../../types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { lanObserverErrorText } from './lanObserverShared';

const DEFAULT_COLOR = '#0ea5e9';

/** Add an observer (`observer` left out) or change the name and colour of one. */
export function LanObserverEditor({
  observer,
  initialKey = '',
  onSaved,
  onCancel,
}: {
  observer?: LanObserver;
  initialKey?: string;
  onSaved: (observer: LanObserver) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [publicKey, setPublicKey] = useState(observer?.public_key ?? initialKey);
  const [name, setName] = useState(observer?.name ?? '');
  const [color, setColor] = useState<string | null>(observer ? observer.color : DEFAULT_COLOR);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = publicKey.trim().toLowerCase();
  const keyOk = /^[0-9a-f]{64}$/.test(key);
  const id = observer?.public_key ?? 'new';

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const fields = { name: name.trim(), color };
      onSaved(
        observer
          ? await api.updateLanObserver(observer.public_key, fields)
          : await api.addLanObserver({ public_key: key, ...fields })
      );
    } catch (err) {
      setError(lanObserverErrorText(err, t));
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-3 rounded-lg border border-border bg-card p-4"
      data-testid="lan-obs-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (keyOk && name.trim()) void save();
      }}
    >
      <h3 className="text-sm font-semibold text-foreground">
        {observer ? t('lan_obs_edit_title') : t('lan_obs_add_title')}
      </h3>
      {!observer && (
        <div className="space-y-1.5">
          <Label htmlFor={`lan-obs-key-${id}`}>{t('lan_obs_key')}</Label>
          <Input
            id={`lan-obs-key-${id}`}
            value={publicKey}
            onChange={(e) => setPublicKey(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={key !== '' && !keyOk}
            className="font-mono"
          />
          <p className="text-xs text-muted-foreground">{t('lan_obs_key_help')}</p>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1 space-y-1.5">
          <Label htmlFor={`lan-obs-name-${id}`}>{t('common_name')}</Label>
          <Input
            id={`lan-obs-name-${id}`}
            value={name}
            maxLength={64}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`lan-obs-color-${id}`}>{t('lan_obs_color')}</Label>
          <input
            id={`lan-obs-color-${id}`}
            type="color"
            value={color ?? DEFAULT_COLOR}
            onChange={(e) => setColor(e.target.value)}
            className="block h-10 w-14 cursor-pointer rounded-md border border-input bg-background p-1"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={saving || !keyOk || name.trim() === ''}>
          {observer ? t('common_save') : t('lan_obs_add')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          {t('common_cancel')}
        </Button>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {t('lan_obs_save_failed', { error })}
        </p>
      )}
    </form>
  );
}
