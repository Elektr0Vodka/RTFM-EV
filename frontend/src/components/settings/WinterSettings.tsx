import { useT } from '../../i18n';
import {
  openWinterDialog,
  ownWinterValues,
  setGentle,
  setSnow,
  setSnowman,
  setWinter,
  setWinterStep,
  setWinterSwitch,
  setWinterTool,
  useWinter,
  type WinterTool,
} from '../../winter/controller';
import { WINTER_STEPS, type WinterStepKind } from '../../winter/prefs';
import { Button } from '../ui/button';
import { SettingRow } from '../ui/setting-row';
import { Slider } from '../ui/slider';
import { ThisDeviceOnly } from './ThisDeviceOnly';

/** One position per step, with what the chosen step does under it. */
function StepSlider({ kind }: { kind: WinterStepKind }) {
  const t = useT();
  const step = useWinter()[kind];
  const steps: readonly string[] = WINTER_STEPS[kind];
  return (
    <div>
      <Slider
        label={t(`winter_step_${kind}`)}
        min={0}
        max={steps.length - 1}
        step={1}
        value={Math.max(0, steps.indexOf(step))}
        valueText={t(`winter_level_${step}`)}
        onValueChange={(i) => setWinterStep(kind, steps[i])}
      />
      <p className="text-xs text-muted-foreground">{t(`winter_step_${kind}_${step}`)}</p>
    </div>
  );
}

/** Snow and the snowman. Rendered in Settings and in the theme dialog. */
export function WinterSettings() {
  const t = useT();
  const s = useWinter();
  const tools: WinterTool[] = (['ball', 'blower'] as const).filter((tool) => s[tool]);
  // A dialog of this app closes on a press outside it, and the theme dialog is
  // one: open the winter dialogs once it had its say.
  const open = (dialog: 'editor' | 'game') => setTimeout(() => openWinterDialog(dialog), 0);

  return (
    <section className="space-y-1" data-testid="winter-settings">
      <div className="flex justify-end">
        <ThisDeviceOnly setting="winter" values={ownWinterValues} />
      </div>
      <SettingRow
        label={t('winter_switch')}
        hint={t('winter_switch_hint')}
        checked={s.winter}
        onCheckedChange={setWinter}
      />
      {s.winter && (
        <>
          <SettingRow
            label={t('winter_fall')}
            checked={s.fall}
            onCheckedChange={(on) => setSnow('fall', on)}
          >
            {s.fall && <StepSlider kind="intensity" />}
          </SettingRow>
          <SettingRow
            label={t('winter_pile')}
            hint={t('winter_pile_hint')}
            checked={s.pile}
            onCheckedChange={(on) => setSnow('pile', on)}
          >
            {s.pile && (
              <>
                {s.fall && <StepSlider kind="buildup" />}
                <StepSlider kind="frost" />
              </>
            )}
          </SettingRow>
          <SettingRow
            label={t('winter_snowman')}
            hint={t('winter_snowman_hint')}
            checked={s.snowman}
            onCheckedChange={setSnowman}
          >
            {s.snowman && (
              <>
                <StepSlider kind="pace" />
                <SettingRow
                  label={t('winter_unarmed')}
                  hint={t('winter_unarmed_hint')}
                  checked={s.gentle}
                  onCheckedChange={setGentle}
                />
                <SettingRow
                  label={t('winter_talk')}
                  checked={s.talk}
                  onCheckedChange={(on) => setWinterSwitch('talk', on)}
                />
                <SettingRow
                  label={t('winter_passers')}
                  hint={t('winter_passers_hint')}
                  checked={s.passers}
                  onCheckedChange={(on) => setWinterSwitch('passers', on)}
                />
                {s.ball && s.blower && (
                  <SettingRow
                    label={t('winter_swearing')}
                    hint={t('winter_swearing_hint')}
                    checked={s.swearing}
                    onCheckedChange={(on) => setWinterSwitch('swearing', on)}
                  />
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="outline" size="sm" onClick={() => open('editor')}>
                    {t('winter_editor')}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => open('game')}>
                    {t('winter_game')}
                  </Button>
                </div>
              </>
            )}
          </SettingRow>
          {tools.map((tool) => (
            <SettingRow
              key={tool}
              label={t(`winter_${tool}`)}
              hint={t(`winter_${tool}_hint`)}
              checked={!s.gentle && s.tool === tool}
              onCheckedChange={(on) => setWinterTool(on ? tool : null)}
            />
          ))}
          {tools.length > 0 && (
            <SettingRow
              label={t('winter_sound')}
              checked={s.sound}
              onCheckedChange={(on) => setWinterSwitch('sound', on)}
            />
          )}
        </>
      )}
    </section>
  );
}
