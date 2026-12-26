import type { ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

import { useT } from '../../i18n';
import {
  FONT_ROLES,
  THEME_SCHEMA,
  type FontRole,
  type MadeTheme,
  type ThemeShape,
} from '../../lib/themes/parseTheme';
import { getSavedReadingFont } from '../../utils/accessibility';
import { isCrtThemeId } from '../../utils/crt';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { SettingRow } from '../ui/setting-row';
import { Slider } from '../ui/slider';
import { FONT_NAMES } from './tokenNames';

const { fonts: FONTS, shape: SHAPE, effects: EFFECTS } = THEME_SCHEMA;

function Choice({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string | undefined;
  options: readonly (readonly [string, string])[];
  onChange: (value: string | undefined) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
      <Select
        id={id}
        fieldSize="xs"
        className="pointer-coarse:h-10"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{t('theme_editor_as_built_in')}</option>
        {options.map(([option, name]) => (
          <option key={option} value={option}>
            {name}
          </option>
        ))}
      </Select>
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="pt-1 text-sm font-medium">{children}</h3>;
}

interface ShapeTabProps {
  theme: MadeTheme;
  base: string;
  /** Corner size of the built-in theme, px. */
  builtInRadius: number;
  onChange: (change: (theme: MadeTheme) => MadeTheme, key: string) => void;
}

/** Fonts, corners, lines, shadows and screen effects. */
export function ShapeTab({ theme, base, builtInRadius, onChange }: ShapeTabProps) {
  const t = useT();
  const { fonts = {}, shape = {}, effects } = theme;
  const setFont = (role: FontRole, font: string | undefined) =>
    onChange((now) => ({ ...now, fonts: { ...now.fonts, [role]: font } }), `font ${role}`);
  const setShape = (part: Partial<ThemeShape>, key: string) =>
    onChange((now) => ({ ...now, shape: { ...now.shape, ...part } }), key);
  // A theme that says something about the effects says it about all of them.
  const effectOn = (effect: string) => (effects ? !!effects[effect] : isCrtThemeId(base));
  const setEffect = (effect: string, on: boolean) =>
    onChange(
      (now) => ({
        ...now,
        effects: {
          ...Object.fromEntries(EFFECTS.map((name) => [name, effectOn(name)])),
          [effect]: on,
        },
      }),
      `effect ${effect}`
    );
  const fontName = (font: string) => FONT_NAMES[font] ?? t(`theme_font_${font.replace(/-/g, '_')}`);
  const widths = Array.from({ length: SHAPE.borderWidth[1] }, (_, i) => String(i + 1));

  return (
    <div className="flex flex-col gap-3">
      <Heading>{t('theme_editor_fonts')}</Heading>
      {FONT_ROLES.map((role) => (
        <Choice
          key={role}
          id={`theme-font-${role}`}
          label={t(`theme_editor_font_${role}`)}
          value={fonts[role]}
          options={FONTS.map((font) => [font, fontName(font)] as const)}
          onChange={(font) => setFont(role, font)}
        />
      ))}
      {getSavedReadingFont() !== 'theme' && (
        <p className="text-xs text-muted-foreground">{t('theme_editor_reading_font')}</p>
      )}

      <Heading>{t('theme_editor_shape')}</Heading>
      <div className="flex items-end gap-2">
        <Slider
          className="flex-1"
          label={t('theme_editor_radius')}
          min={SHAPE.radius[0]}
          max={SHAPE.radius[1]}
          step={1}
          value={shape.radius ?? builtInRadius}
          valueText={`${shape.radius ?? builtInRadius} px`}
          onValueChange={(radius) => setShape({ radius }, 'radius')}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          className={shape.radius === undefined ? 'invisible' : 'text-muted-foreground'}
          aria-label={t('theme_editor_reset_value', { name: t('theme_editor_radius') })}
          title={t('theme_editor_reset_value', { name: t('theme_editor_radius') })}
          onClick={() => setShape({ radius: undefined }, 'radius reset')}
        >
          <RotateCcw size={14} aria-hidden />
        </Button>
      </div>
      <Choice
        id="theme-border-width"
        label={t('theme_editor_border_width')}
        value={shape.borderWidth?.toString()}
        options={widths.map((width) => [width, `${width} px`] as const)}
        onChange={(width) => setShape({ borderWidth: width ? Number(width) : undefined }, 'width')}
      />
      <Choice
        id="theme-border-style"
        label={t('theme_editor_border_style')}
        value={shape.borderStyle}
        options={SHAPE.borderStyle.map((style) => [style, t(`theme_border_${style}`)] as const)}
        onChange={(borderStyle) =>
          setShape({ borderStyle: borderStyle as ThemeShape['borderStyle'] }, 'style')
        }
      />
      {shape.borderStyle === 'double' && (shape.borderWidth ?? 1) < 3 && (
        <p className="text-xs text-muted-foreground">{t('theme_editor_double_hint')}</p>
      )}
      <Choice
        id="theme-shadow"
        label={t('theme_editor_shadow')}
        value={shape.shadow}
        options={SHAPE.shadow.map((shadow) => [shadow, t(`theme_shadow_${shadow}`)] as const)}
        onChange={(shadow) => setShape({ shadow: shadow as ThemeShape['shadow'] }, 'shadow')}
      />

      <Heading>{t('theme_editor_effects')}</Heading>
      <div>
        {EFFECTS.map((effect) => (
          <SettingRow
            key={effect}
            label={t(`settings_crt_effect_${effect}`)}
            checked={effectOn(effect)}
            onCheckedChange={(on) => setEffect(effect, on)}
          />
        ))}
        {effects && (
          <Button
            variant="link"
            size="2xs"
            className="px-0"
            onClick={() => onChange((now) => ({ ...now, effects: undefined }), 'effects reset')}
          >
            {t('theme_editor_effects_reset')}
          </Button>
        )}
        <p className="text-xs text-muted-foreground">{t('theme_editor_effects_hint')}</p>
      </div>
    </div>
  );
}
