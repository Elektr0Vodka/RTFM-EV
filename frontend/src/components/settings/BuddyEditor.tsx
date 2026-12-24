import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { THEME_CHANGE_EVENT } from '../../utils/theme';
import type { EvBuddy } from '../../buddy/own/evBuddy';
import { EV_CHARACTERS, type EvCharacterId } from '../../buddy/own/evCharacters';
import {
  decodeEvCustomBuddy,
  encodeEvCustomBuddy,
  EV_CUSTOM_LIMITS,
  EV_EDITOR_BASES,
  EV_EDITOR_FIELDS,
  EV_EDITOR_GROUPS,
  evCharacterOf,
  newEvCustomBuddy,
  parseEvCustomBuddy,
  randomEvOptions,
  type EvCustomBuddy,
  type EvEditorField,
} from '../../buddy/own/evEditor';
import {
  deleteMadeBuddy,
  readMadeBuddies,
  saveMadeBuddy,
  type MadeBuddyEntry,
} from '../../buddy/own/madeBuddies';
import type { MadeBuddy } from '../../types';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';
import { Textarea } from '../ui/textarea';

/** His height in the preview, CSS pixels. */
const PREVIEW_HEIGHT = 200;
const OWN_COLOUR = '';

const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;

/** Dark pages get the light contour and the other way round. */
function outlineForPage(): 'dark' | 'light' {
  return document.documentElement.dataset.tone === 'light' ? 'dark' : 'light';
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * The character editor: start from one of the family, change parts, colours and
 * lettering, and keep the result as a buddy of your own. What can be changed
 * comes from `EV_EDITOR_FIELDS`; this only draws the controls and a live figure.
 */
export function BuddyEditor({
  entry,
  startFrom,
  onSaved,
  onDeleted,
  onClose,
}: {
  /** The made buddy being edited; null for a new one. */
  entry: MadeBuddyEntry | null;
  /** The character a new buddy starts as. */
  startFrom: EvCharacterId;
  onSaved: (entry: MadeBuddyEntry) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const ids = useId();
  const [custom, setCustom] = useState<EvCustomBuddy>(
    () => entry?.buddy ?? newEvCustomBuddy(startFrom)
  );
  const [code, setCode] = useState(() => encodeEvCustomBuddy(custom));
  const [busy, setBusy] = useState(false);
  const [noPicture, setNoPicture] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buddyRef = useRef<EvBuddy | null>(null);
  const customRef = useRef(custom);

  const change = (next: EvCustomBuddy) => {
    const safe = parseEvCustomBuddy(next) ?? next;
    customRef.current = safe;
    setCustom(safe);
    setCode(encodeEvCustomBuddy(safe));
    buddyRef.current?.setCharacter(evCharacterOf(safe));
  };

  // The live figure. Its code (and three.js) is only fetched when the editor opens.
  useEffect(() => {
    let live = true;
    let buddy: EvBuddy | null = null;
    const onTheme = () => buddy?.setOptions({ outline: outlineForPage() });
    void import('../../buddy/own/evBuddy').then(({ EvBuddy: Buddy }) => {
      const canvas = canvasRef.current;
      if (!live || !canvas) return;
      buddy = new Buddy({
        canvas,
        heightPx: PREVIEW_HEIGHT,
        character: evCharacterOf(customRef.current),
        options: { outline: outlineForPage() },
        fidgets: true,
        restAfter: 20,
      });
      buddyRef.current = buddy;
      setNoPicture(!buddy.renderer.hasContext);
      window.addEventListener(THEME_CHANGE_EVENT, onTheme);
    });
    return () => {
      live = false;
      window.removeEventListener(THEME_CHANGE_EVENT, onTheme);
      buddyRef.current = null;
      buddy?.dispose();
    };
  }, []);

  const setOption = (field: EvEditorField, value: string | number) =>
    change({ ...custom, options: { ...custom.options, [field.key]: value } });

  const save = async (asNew: boolean) => {
    setBusy(true);
    try {
      const saved = await saveMadeBuddy(custom, asNew ? undefined : entry?.id);
      toast.success(t('buddy_editor_saved'));
      onSaved(saved);
    } catch (err) {
      const full = /409|At most/.test(errorText(err));
      toast.error(t(full ? 'buddy_editor_limit' : 'buddy_editor_save_failed'), {
        description: full ? undefined : errorText(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!entry) return;
    const sure = await confirm({
      description: t('buddy_editor_delete_confirm', { name: entry.buddy.name }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!sure) return;
    setBusy(true);
    try {
      await deleteMadeBuddy(entry.id);
      toast.success(t('buddy_editor_deleted'));
      onDeleted(entry.id);
    } catch (err) {
      toast.error(t('buddy_editor_save_failed'), { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const loadCode = () => {
    const loaded = decodeEvCustomBuddy(code);
    if (!loaded) {
      toast.error(t('buddy_editor_code_bad'));
      return;
    }
    change(loaded);
  };

  const textRow = (
    key: string,
    label: string,
    value: string,
    maxLength: number,
    onChange: (value: string) => void,
    hint?: string
  ) => (
    <div key={key} className="space-y-1">
      <Label htmlFor={`${ids}-${key}`}>{label}</Label>
      <Input
        id={`${ids}-${key}`}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && <p className="text-compact text-muted-foreground">{hint}</p>}
    </div>
  );

  const fieldRow = (field: EvEditorField) => {
    const label = t(`buddy_editor_field_${field.key}`);
    const value = custom.options[field.key];
    if (field.kind === 'text') {
      return textRow(field.key, label, String(value), field.maxLength, (text) =>
        setOption(field, text)
      );
    }
    const id = `${ids}-${field.key}`;
    const choices = field.kind === 'choice' ? field.choices : Object.keys(field.presets);
    const own = typeof value === 'number';
    return (
      <div key={field.key} className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <div className="flex items-center gap-2">
          <Select
            id={id}
            fieldSize="sm"
            value={own ? OWN_COLOUR : String(value)}
            onChange={(event) => {
              if (event.target.value !== OWN_COLOUR) setOption(field, event.target.value);
            }}
          >
            {own && <option value={OWN_COLOUR}>{t('buddy_editor_own_colour')}</option>}
            {choices.map((choice) => (
              <option key={choice} value={choice}>
                {t(`buddy_editor_value_${choice}`)}
              </option>
            ))}
          </Select>
          {field.kind === 'colour' && (
            <Input
              type="color"
              className="h-9 w-12 shrink-0 p-1"
              aria-label={t('buddy_editor_pick_colour', { field: label })}
              value={hex(own ? value : field.presets[String(value)])}
              onChange={(event) => setOption(field, parseInt(event.target.value.slice(1), 16))}
            />
          )}
        </div>
      </div>
    );
  };

  const baseId = `${ids}-base`;
  const codeId = `${ids}-code`;
  return (
    <section
      className="mt-3 space-y-4 rounded-md border border-border p-3"
      data-testid="buddy-editor"
      aria-label={t('buddy_editor_title')}
    >
      <p className="text-compact text-muted-foreground">{t('buddy_editor_intro')}</p>
      <div className="flex flex-col items-center gap-1">
        <canvas ref={canvasRef} role="img" aria-label={t('buddy_editor_preview')} />
        {noPicture && (
          <p className="text-compact text-warning-text">{t('buddy_editor_needs_webgl')}</p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {textRow('name', t('buddy_editor_name'), custom.name, EV_CUSTOM_LIMITS.name, (name) =>
          change({ ...custom, name })
        )}
        <div className="space-y-1">
          <Label htmlFor={baseId}>{t('buddy_editor_base')}</Label>
          <Select
            id={baseId}
            fieldSize="sm"
            value={custom.base}
            onChange={(event) => {
              const base = event.target.value as EvCharacterId;
              change({ ...newEvCustomBuddy(base), name: custom.name });
            }}
          >
            {EV_EDITOR_BASES.map((base) => (
              <option key={base} value={base}>
                {EV_CHARACTERS[base].name}
              </option>
            ))}
          </Select>
          <p className="text-compact text-muted-foreground">{t('buddy_editor_base_hint')}</p>
        </div>
        {textRow(
          'prompt',
          t('buddy_editor_prompt'),
          custom.prompt,
          EV_CUSTOM_LIMITS.prompt,
          (prompt) => change({ ...custom, prompt })
        )}
        {textRow(
          'bigWord',
          t('buddy_editor_big_word'),
          custom.bigWord,
          EV_CUSTOM_LIMITS.bigWord,
          (bigWord) => change({ ...custom, bigWord }),
          t('buddy_editor_big_word_hint')
        )}
      </div>

      {EV_EDITOR_GROUPS.map((group) => (
        <fieldset key={group} className="space-y-2">
          <legend className="text-xs font-semibold uppercase text-muted-foreground">
            {t(`buddy_editor_group_${group}`)}
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {EV_EDITOR_FIELDS.filter((field) => field.group === group).map(fieldRow)}
          </div>
        </fieldset>
      ))}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            change({ ...custom, options: randomEvOptions(Math.random, custom.options) })
          }
        >
          {t('buddy_editor_surprise')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => change({ ...newEvCustomBuddy(custom.base), name: custom.name })}
        >
          {t('buddy_editor_reset')}
        </Button>
      </div>

      <div className="space-y-1">
        <Label htmlFor={codeId}>{t('buddy_editor_code')}</Label>
        <Textarea
          id={codeId}
          rows={2}
          spellCheck={false}
          className="font-mono text-xs"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <p className="text-compact text-muted-foreground">{t('buddy_editor_code_hint')}</p>
        <Button type="button" variant="outline" size="sm" onClick={loadCode}>
          {t('buddy_editor_code_load')}
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {entry && (
          <Button type="button" size="sm" disabled={busy} onClick={() => void save(false)}>
            {t('buddy_editor_save')}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={entry ? 'outline' : 'default'}
          disabled={busy}
          onClick={() => void save(true)}
        >
          {t('buddy_editor_save_new')}
        </Button>
        {entry && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() => void remove()}
          >
            {t('buddy_editor_delete')}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          {t('buddy_editor_close')}
        </Button>
      </div>
    </section>
  );
}

/** The editor for a made buddy as the server lists it; what the settings page loads on demand. */
export function BuddyEditorForRow({
  row,
  ...rest
}: Omit<Parameters<typeof BuddyEditor>[0], 'entry'> & { row: MadeBuddy | null }) {
  return <BuddyEditor entry={row ? (readMadeBuddies([row])[0] ?? null) : null} {...rest} />;
}
