import { useEffect, useState } from 'react';
import { toast } from '../ui/sonner';
import { api } from '../../api';
import { useT } from '../../i18n';
import {
  DISTRESS_SIREN_CHANGE_EVENT,
  getDistressSirenPrefs,
  setDistressSirenPrefs,
  sharedSiren,
  type DistressSirenPrefs,
} from '../../lib/distressSiren';
import type { DistressSettings } from '../../types';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

type DetectorKey = 'mecp' | 'fieldmesh' | 'keyword' | 'push';

/**
 * Distress alerts: which received formats raise an alarm (server-wide), the
 * keyword, Web Push, and this browser's siren. Receive only: nothing here sends.
 */
export function DistressAlertSettings() {
  const t = useT();
  const [settings, setSettings] = useState<DistressSettings | null>(null);
  const [keyword, setKeyword] = useState('');
  const [siren, setSiren] = useState<DistressSirenPrefs>(() => getDistressSirenPrefs());

  useEffect(() => {
    let cancelled = false;
    api
      .getDistressSettings()
      .then((loaded) => {
        if (cancelled) return;
        setSettings(loaded);
        setKeyword(loaded.keyword_text);
      })
      .catch((err) => console.error('distress: failed to load settings', err));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const sync = () => setSiren(getDistressSirenPrefs());
    window.addEventListener(DISTRESS_SIREN_CHANGE_EVENT, sync);
    return () => window.removeEventListener(DISTRESS_SIREN_CHANGE_EVENT, sync);
  }, []);

  const save = async (next: DistressSettings) => {
    const previous = settings;
    setSettings(next);
    try {
      const stored = await api.updateDistressSettings(next);
      setSettings(stored);
      setKeyword(stored.keyword_text);
    } catch (err) {
      setSettings(previous);
      toast.error(t('distress_settings_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const toggle = (key: DetectorKey, checked: boolean) => {
    if (settings) void save({ ...settings, [key]: checked });
  };

  const commitKeyword = () => {
    if (!settings) return;
    const trimmed = keyword.trim();
    if (trimmed === settings.keyword_text) return;
    void save({ ...settings, keyword_text: trimmed });
  };

  const updateSiren = (next: DistressSirenPrefs) => {
    setSiren(next);
    setDistressSirenPrefs(next);
  };

  const detectors: { key: DetectorKey; label: string; desc: string }[] = [
    {
      key: 'mecp',
      label: t('settings_distress_mecp_label'),
      desc: t('settings_distress_mecp_desc'),
    },
    {
      key: 'fieldmesh',
      label: t('settings_distress_fieldmesh_label'),
      desc: t('settings_distress_fieldmesh_desc'),
    },
    {
      key: 'keyword',
      label: t('settings_distress_keyword_label'),
      desc: t('settings_distress_keyword_desc'),
    },
    {
      key: 'push',
      label: t('settings_distress_push_label'),
      desc: t('settings_distress_push_desc'),
    },
  ];

  return (
    <div className="space-y-2" data-testid="distress-alert-settings">
      <div className="pt-1 text-tiny font-medium uppercase tracking-wider text-muted-foreground">
        {t('settings_distress_group_title')}
      </div>
      <p className="text-compact text-muted-foreground">{t('settings_distress_intro')}</p>

      {detectors.map(({ key, label, desc }) => (
        <div key={key} className="flex items-start gap-3 rounded-md border border-border/60 p-3">
          <Checkbox
            id={`distress-${key}`}
            checked={settings?.[key] ?? false}
            disabled={!settings}
            onCheckedChange={(checked) => toggle(key, checked === true)}
            className="mt-0.5"
          />
          <div className="flex-1 space-y-1">
            <Label htmlFor={`distress-${key}`}>{label}</Label>
            <p className="text-compact text-muted-foreground">{desc}</p>
            {key === 'keyword' && settings?.keyword && (
              <div className="flex items-center gap-2 pt-1">
                <Label htmlFor="distress-keyword-text" className="w-20 shrink-0">
                  {t('settings_distress_keyword_text_label')}
                </Label>
                <Input
                  id="distress-keyword-text"
                  value={keyword}
                  maxLength={32}
                  className="h-8 max-w-[12rem]"
                  onChange={(e) => setKeyword(e.target.value)}
                  onBlur={commitKeyword}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitKeyword();
                  }}
                />
              </div>
            )}
          </div>
        </div>
      ))}

      <div className="space-y-3 rounded-md border border-border/60 p-3">
        <div className="flex items-start gap-3">
          <Checkbox
            id="distress-siren-enabled"
            checked={siren.enabled}
            onCheckedChange={(checked) => updateSiren({ ...siren, enabled: checked === true })}
            className="mt-0.5"
          />
          <div className="space-y-1">
            <Label htmlFor="distress-siren-enabled">{t('settings_distress_siren_label')}</Label>
            <p className="text-compact text-muted-foreground">
              {t('settings_distress_siren_desc')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="distress-siren-volume" className="w-20 shrink-0">
            {t('settings_mention_sound_volume_label')}
          </Label>
          <input
            id="distress-siren-volume"
            type="range"
            min={0}
            max={100}
            value={siren.volume}
            onChange={(e) => updateSiren({ ...siren, volume: Number(e.target.value) })}
            className="flex-1"
          />
          <span className="w-8 text-right text-sm text-muted-foreground">{siren.volume}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => sharedSiren().play(siren.volume)}
          >
            {t('settings_distress_siren_test')}
          </Button>
        </div>
      </div>
    </div>
  );
}
