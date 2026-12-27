import { useState } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';

import { useT } from '../../i18n';
import type { AlikePair } from '../../lib/themes/alikeColors';
import { ratioText, toHex, type ContrastPair } from '../../lib/themes/pageColors';
import { THEME_SCHEMA, type ThemeColors, type ThemeVersion } from '../../lib/themes/parseTheme';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { DataSample, hasSample } from './DataSample';
import { useAlikeText, usePairName, useTokenName } from './tokenNames';

interface ColorFieldProps {
  name: string;
  value: string;
  changed: boolean;
  /** What is harder to read or to tell apart than in the built-in theme because of this colour. */
  warning?: string;
  onChange: (hex: string | null) => void;
}

/** One colour: a picker, its value as text, and back to the built-in one. */
function ColorField({ name, value, changed, warning, onChange }: ColorFieldProps) {
  const t = useT();
  // What is being typed; null shows the colour itself.
  const [text, setText] = useState<string | null>(null);
  const type = (next: string) => {
    setText(next);
    const hex = toHex(next.startsWith('#') ? next : `#${next}`);
    if (hex) onChange(hex);
  };
  return (
    <div className="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11">
      <input
        type="color"
        value={value}
        aria-label={name}
        className="h-7 w-10 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0 pointer-coarse:h-9"
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="min-w-0 flex-1 text-xs break-words">{name}</span>
      {warning && (
        <span title={warning} role="img" aria-label={warning} className="shrink-0 text-warning">
          <TriangleAlert size={14} aria-hidden />
        </span>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className={
          changed ? 'text-muted-foreground pointer-coarse:h-9 pointer-coarse:w-9' : 'invisible'
        }
        aria-label={t('theme_editor_reset_value', { name })}
        title={t('theme_editor_reset_value', { name })}
        onClick={() => onChange(null)}
      >
        <RotateCcw size={14} aria-hidden />
      </Button>
      <Input
        value={text ?? value}
        aria-label={t('theme_editor_hex', { name })}
        maxLength={7}
        spellCheck={false}
        className="h-7 w-20 shrink-0 px-1.5 font-mono text-xs"
        onChange={(e) => type(e.target.value)}
        onBlur={() => setText(null)}
      />
    </div>
  );
}

interface ColorsTabProps {
  version: ThemeVersion;
  shown: ThemeColors;
  pairs: ContrastPair[];
  alike: AlikePair[];
  onColor: (token: string, hex: string | null) => void;
}

/** Every colour of a theme, in groups that open and close. */
export function ColorsTab({ version, shown, pairs, alike, onColor }: ColorsTabProps) {
  const t = useT();
  const nameOf = useTokenName();
  const pairName = usePairName();
  const alikeText = useAlikeText();
  const warningFor = (token: string) =>
    [
      ...pairs
        .filter((pair) => pair.worse && (pair.text === token || pair.ground === token))
        .map((pair) =>
          t('theme_editor_contrast_low', {
            pair: pairName(pair.text, pair.ground),
            ratio: ratioText(pair.ratio),
          })
        ),
      ...alike.filter(({ a, b }) => a === token || b === token).map(alikeText),
    ].join('\n');
  return (
    <div className="flex flex-col">
      {Object.entries(THEME_SCHEMA.colors).map(([group, tokens], index) => {
        const changed = tokens.filter((token) => version.colors[token]).length;
        return (
          <details key={group} open={index === 0} className="border-b border-border">
            <summary className="flex min-h-9 cursor-pointer items-center justify-between gap-2 text-sm font-medium pointer-coarse:min-h-11">
              {t(`theme_group_${group}`)}
              {changed > 0 && (
                <span className="text-xs font-normal text-muted-foreground">
                  {t('theme_editor_changed', { count: changed })}
                </span>
              )}
            </summary>
            <div className="pb-2">
              {hasSample(group) && (
                <>
                  <DataSample group={group} colors={shown} />
                  <p className="pb-1 text-xs text-muted-foreground">
                    {t(`theme_editor_${group}_hint`)}
                  </p>
                </>
              )}
              {tokens
                .filter((token) => shown[token])
                .map((token) => (
                  <ColorField
                    key={token}
                    name={nameOf(token)}
                    value={shown[token]}
                    changed={!!version.colors[token]}
                    warning={warningFor(token)}
                    onChange={(hex) => onColor(token, hex)}
                  />
                ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}
