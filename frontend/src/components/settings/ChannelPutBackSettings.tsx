import type { AppSettings, AppSettingsUpdate, ChannelSet, ChannelsPutBackWhat } from '../../types';
import { useT } from '../../i18n';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { Select } from '../ui/select';

/** Next to the loadouts: what happens to the radio's channel slots on connect and disconnect. */
export function ChannelPutBackSettings({
  appSettings,
  onSaveAppSettings,
  sets,
}: {
  appSettings: AppSettings;
  onSaveAppSettings: (update: AppSettingsUpdate) => void;
  sets: ChannelSet[];
}) {
  const t = useT();
  const kept = appSettings.channels_kept ?? false;
  const on = appSettings.channels_put_back ?? false;
  const what = appSettings.channels_put_back_what ?? 'original';
  const setId = appSettings.channels_put_back_set ?? '';
  const setKnown = sets.some((set) => set.id === setId);

  const chooseWhat = (value: ChannelsPutBackWhat) =>
    onSaveAppSettings({
      channels_put_back_what: value,
      ...(value !== 'original' && !setKnown && sets[0]
        ? { channels_put_back_set: sets[0].id }
        : {}),
    });

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <Checkbox
          id="channels-kept"
          checked={kept}
          onCheckedChange={(checked) => onSaveAppSettings({ channels_kept: checked === true })}
          className="mt-0.5"
        />
        <div className="space-y-1">
          <Label htmlFor="channels-kept">{t('channels_kept_label')}</Label>
          <p className="text-compact text-muted-foreground">{t('channels_kept_desc')}</p>
          <p className="text-compact text-muted-foreground">{t('channels_kept_limits')}</p>
        </div>
      </div>
      <div className="flex items-start gap-3">
        <Checkbox
          id="channels-put-back"
          checked={on}
          onCheckedChange={(checked) => onSaveAppSettings({ channels_put_back: checked === true })}
          className="mt-0.5"
        />
        <div className="space-y-1">
          <Label htmlFor="channels-put-back">{t('channels_put_back_label')}</Label>
          <p className="text-compact text-muted-foreground">
            {t(kept ? 'channels_put_back_desc_kept' : 'channels_put_back_desc')}
          </p>
          {!kept && (
            <p className="text-compact text-muted-foreground">{t('channels_put_back_limits')}</p>
          )}
        </div>
      </div>
      {on && !kept && (
        <div className="space-y-3 pl-7">
          <div className="space-y-1.5">
            <Label htmlFor="channels-put-back-what">{t('channels_put_back_what_label')}</Label>
            <Select
              fieldSize="sm"
              id="channels-put-back-what"
              value={what}
              onChange={(e) => chooseWhat(e.target.value as ChannelsPutBackWhat)}
              className="block"
            >
              <option value="original">{t('channels_put_back_what_original')}</option>
              <option value="loadout" disabled={sets.length === 0}>
                {t('channels_put_back_what_loadout')}
              </option>
              <option value="both" disabled={sets.length === 0}>
                {t('channels_put_back_what_both')}
              </option>
            </Select>
          </div>
          {what !== 'original' && (
            <div className="space-y-1.5">
              <Label htmlFor="channels-put-back-set">{t('channels_put_back_set_label')}</Label>
              <Select
                fieldSize="sm"
                id="channels-put-back-set"
                value={setKnown ? setId : ''}
                onChange={(e) => onSaveAppSettings({ channels_put_back_set: e.target.value })}
                className="block"
              >
                {!setKnown && <option value="" disabled />}
                {sets.map((set) => (
                  <option key={set.id} value={set.id}>
                    {set.name}
                  </option>
                ))}
              </Select>
              {setKnown ? (
                <p className="text-compact text-muted-foreground">
                  {t('channels_put_back_set_note')}
                </p>
              ) : (
                <p role="alert" className="text-compact text-destructive">
                  {t('channels_put_back_set_gone')}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
