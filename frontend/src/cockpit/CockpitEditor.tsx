import { useEffect, useId, useMemo, useState } from 'react';
import { X } from 'lucide-react';

import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SegmentedControl } from '../components/ui/segmented';
import { Select } from '../components/ui/select';
import { SettingRow } from '../components/ui/setting-row';
import { Slider } from '../components/ui/slider';
import { useT } from '../i18n';
import { THEME_CHANGE_EVENT } from '../utils/theme';
import {
  COCKPIT_LAYOUTS,
  WARP_MAX,
  WARP_MIN,
  effectiveLayout,
  setCockpitPrefs,
  useCockpitPrefs,
} from './cockpitSettings';
import { INSTRUMENTS } from './instruments/catalogue';
import { SLOTS, slotPlacement, type SlotId } from './instruments/slots';
import { HULL_STYLE_IDS, hullStyleOf } from './scene/hullStyles';
import { WARP_STYLES, warpStyleOf } from './scene/warp';
import { getActiveCockpit, setActiveCockpit, useActiveCockpit } from './setup/activeCockpit';
import { notePick, oneAtATime, pickCount, useEditorBusy } from './setup/editorWork';
import {
  COMPACT_TURNS,
  coloursOf,
  hexToRgb,
  ownColoursReadable,
  setupFromCockpit,
} from './setup/applyCockpit';
import {
  deleteSavedCockpit,
  listSavedCockpits,
  saveCockpit,
  type SavedCockpit,
} from './setup/madeCockpits';
import { MADE_COCKPITS_STALE_EVENT } from './setup/madeCockpitEvents';
import {
  checkCockpit,
  cleanCockpitText,
  COCKPIT_SCHEMA,
  type CockpitDocument,
} from './setup/parseCockpit';
import { COCKPIT_PRESETS, COLOUR_PRESETS } from './setup/presets';
import { readThemePalette } from './setup/themePalette';

const LIMITS = COCKPIT_SCHEMA.limits;
const SAVED_PREFIX = 'saved:';
const PRESET_PREFIX = 'preset:';
const CURRENT = 'current';

/** A name for the copy that is kept when another browser saved the cockpit first. */
function copyName(name: string): string {
  const mark = ' (2)';
  return `${[...name]
    .slice(0, LIMITS.name - mark.length)
    .join('')
    .trimEnd()}${mark}`;
}

/**
 * A text field of the cockpit file. The file keeps a text cleaned and trimmed;
 * the field keeps what is being typed (a space at the end, on the way to the
 * next word) and follows the file when the text changes from somewhere else.
 */
function TextField({
  value,
  onText,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: string;
  onText: (text: string) => void;
}) {
  const [typed, setTyped] = useState(value);
  useEffect(() => {
    setTyped((now) => (cleanCockpitText(now) === value ? now : value));
  }, [value]);
  return (
    <Input
      {...props}
      value={typed}
      onChange={(event) => {
        setTyped(event.target.value);
        onText(event.target.value);
      }}
      onBlur={() => setTyped(value)}
    />
  );
}

/**
 * A whole number in a range. It can be typed freely (cleared, "2" on the way
 * to "20"); it is taken when the field is left or Enter is pressed, and a
 * number outside the range goes back to the last good one then.
 */
function NumberField({
  value,
  range,
  onNumber,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
  value: number;
  range: readonly number[];
  onNumber: (value: number) => void;
}) {
  const [typed, setTyped] = useState(String(value));
  useEffect(() => setTyped(String(value)), [value]);
  const take = () => {
    const number = Number(typed);
    if (typed.trim() && Number.isInteger(number) && number >= range[0] && number <= range[1]) {
      if (number !== value) onNumber(number);
    }
    setTyped(String(value));
  };
  return (
    <Input
      {...props}
      type="number"
      min={range[0]}
      max={range[1]}
      value={typed}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={take}
      onKeyDown={(event) => {
        if (event.key === 'Enter') take();
      }}
    />
  );
}

/**
 * The cockpit editor: which instrument stands where, the hull, own colours
 * and the warp. Every change is shown in the scene at once: the editor writes
 * the cockpit this browser shows (`activeCockpit.ts`), and the scene follows
 * it. Saving puts a copy on the server, so it can be picked on another
 * device. Nothing here sends over the radio; the only requests are to the
 * cockpit's own store.
 *
 * Every control is a native one, so the keyboard does all the pointer does.
 */
/** What a request to the server was about: the saved cockpit it named, and the picks so far. */
interface Asked {
  id: string | null;
  picks: number;
}

export default function CockpitEditor() {
  const t = useT();
  const active = useActiveCockpit();
  const prefs = useCockpitPrefs();
  const nameId = useId();
  const pickId = useId();
  const [saved, setSaved] = useState<SavedCockpit[] | null>(null);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [confirmUnreadable, setConfirmUnreadable] = useState<string | null>(null);
  /** What this version left out of the saved cockpit that was picked. */
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [themeTick, setThemeTick] = useState(0);
  const busy = useEditorBusy();
  // The layout this window gets: a narrow upright one has three screens, not six.
  const [windowSize, setWindowSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  useEffect(() => {
    const measure = () => setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const arrangement = effectiveLayout(prefs.layout, windowSize);

  // The saved cockpits, read at the start and again whenever the server says
  // they changed (this browser or another one saved or deleted one).
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      listSavedCockpits()
        .then((list) => {
          if (cancelled) return;
          setSaved(list.saved);
          setUnreadable(list.unreadable);
        })
        .catch(() => !cancelled && setSaved((before) => before ?? []));
    // Also when a save or delete ends: it may have been begun by an editor that was closed since.
    if (!busy) void load();
    window.addEventListener(MADE_COCKPITS_STALE_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(MADE_COCKPITS_STALE_EVENT, load);
    };
  }, [busy]);
  useEffect(() => {
    const repaint = () => setThemeTick((n) => n + 1);
    window.addEventListener(THEME_CHANGE_EVENT, repaint);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, repaint);
  }, []);

  const id = active?.id ?? null;
  const cockpit = useMemo<CockpitDocument>(
    () =>
      active?.cockpit ?? {
        format: COCKPIT_SCHEMA.format,
        version: COCKPIT_SCHEMA.version,
        name: t('cockpit_editor_new_name'),
      },
    [active, t]
  );

  /** Change the cockpit on screen. What does not pass the file check is not taken. */
  const change = (edit: (draft: CockpitDocument) => void, keepId = true) => {
    const draft = JSON.parse(JSON.stringify(cockpit)) as CockpitDocument;
    edit(draft);
    const result = checkCockpit(draft);
    if (!result.ok) return;
    setConfirmDelete(false);
    setStatus('');
    setActiveCockpit(
      keepId && id !== null
        ? { id, revision: active?.revision, cockpit: result.cockpit }
        : { id: null, cockpit: result.cockpit }
    );
  };

  const setup = useMemo(() => setupFromCockpit(cockpit, 'full'), [cockpit]);
  const instrumentsIn = (slot: SlotId): string[] => [...(setup[slot]?.instruments ?? [])];
  const writeSlot = (slot: SlotId, instruments: string[]) =>
    change((draft) => {
      const before = draft.slots?.[slot] ?? setup[slot];
      draft.slots = { ...draft.slots };
      draft.slots[slot] = {
        instruments,
        ...(before?.turnSeconds !== undefined ? { turnSeconds: before.turnSeconds } : {}),
        // The line belongs to the text instrument: without it there is no line.
        ...(before?.text !== undefined && instruments.includes('text')
          ? { text: before.text }
          : {}),
      };
    });
  /** In the compact layout the right screen takes turns for the places without a screen. */
  const sharesTurns = (slot: SlotId) => arrangement === 'compact' && slot === COMPACT_TURNS;
  const patchSlot = (slot: SlotId, patch: { turnSeconds?: number; text?: string }) =>
    change((draft) => {
      const before = setup[slot];
      const next = {
        instruments: instrumentsIn(slot),
        turnSeconds: patch.turnSeconds ?? before?.turnSeconds,
        text: patch.text ?? before?.text,
      };
      if (next.turnSeconds === undefined) delete next.turnSeconds;
      if (!next.text) delete next.text;
      draft.slots = { ...draft.slots, [slot]: next };
    });

  // The colours as the theme gives them, for a field that is not set.
  const themePalette = useMemo(
    () => readThemePalette(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the theme changes
    [themeTick]
  );
  const themeColours = useMemo(() => coloursOf(themePalette), [themePalette]);
  const ownColours = cockpit.colors !== undefined;
  const readable = ownColoursReadable(themePalette, cockpit.colors);

  const pick = (value: string) => {
    if (value === CURRENT) return;
    notePick();
    if (value.startsWith(SAVED_PREFIX)) {
      const found = saved?.find((each) => each.id === value.slice(SAVED_PREFIX.length));
      if (found) {
        setActiveCockpit({ id: found.id, revision: found.revision, cockpit: found.cockpit });
        setLeftOut(found.ignored);
      }
    } else if (value.startsWith(PRESET_PREFIX)) {
      const preset = COCKPIT_PRESETS.find((each) => each.id === value.slice(PRESET_PREFIX.length));
      const result = preset && checkCockpit({ ...preset.cockpit, name: t(preset.nameKey) });
      if (result?.ok) setActiveCockpit({ id: null, cockpit: result.cockpit });
    } else {
      setActiveCockpit(null);
    }
    if (!value.startsWith(SAVED_PREFIX)) setLeftOut([]);
    setConfirmDelete(false);
    setStatus('');
  };

  /** A save or a delete is under way: a second one does not start. */
  const once = (work: () => Promise<void>) =>
    oneAtATime(work).catch(() => setStatus(t('cockpit_editor_save_failed')));

  /**
   * Tie the cockpit on screen to a saved copy. What is on screen is taken as
   * it is now, not as it was when the save started: a change made while the
   * server answered stays, as a change that is not saved yet.
   */
  const tie = (stored: SavedCockpit, from: Asked, name?: string) => {
    setSaved((list) => [...(list ?? []).filter((each) => each.id !== stored.id), stored]);
    const now = getActiveCockpit();
    // Something else was picked meanwhile: that choice stands. An unsaved
    // cockpit and a ready-made one both have no id, so the picks are counted.
    if (pickCount() !== from.picks || (now !== null && now.id !== from.id)) return;
    const shown = now?.cockpit ?? cockpit;
    setActiveCockpit({
      id: stored.id,
      revision: stored.revision,
      cockpit: name === undefined ? shown : { ...shown, name },
    });
  };
  /** The cockpit on screen, tied to no saved copy any more. */
  const untie = (from: Asked) => {
    const now = getActiveCockpit();
    if (pickCount() !== from.picks || (now !== null && now.id !== from.id)) return;
    setActiveCockpit({ id: null, cockpit: now?.cockpit ?? cockpit });
  };

  const save = (asNew: boolean) =>
    once(async () => {
      // The revision this copy started from; one from before revisions were kept
      // takes the one the list has.
      const revision = active?.revision ?? saved?.find((each) => each.id === id)?.revision;
      const over = asNew || id === null || revision === undefined ? null : { id, revision };
      const asked: Asked = { id, picks: pickCount() };
      const outcome = await saveCockpit(cockpit, over);
      if (outcome.kind === 'saved') {
        tie(outcome.saved, asked);
        setStatus(t('cockpit_editor_saved', { name: outcome.saved.cockpit.name }));
        return;
      }
      if (outcome.kind === 'full') {
        setStatus(t('cockpit_editor_save_full'));
        return;
      }
      if (outcome.kind === 'gone') {
        // Deleted in another browser: it stays on screen, and Save makes a new one of it.
        setSaved((list) => (list ?? []).filter((each) => each.id !== id));
        untie(asked);
        setStatus(t('cockpit_editor_gone'));
        return;
      }
      // Another browser saved this cockpit first. Its version stays; what was
      // made here is kept beside it, under a name of its own.
      const copy = await saveCockpit({ ...cockpit, name: copyName(cockpit.name) }, null);
      if (copy.kind === 'saved') {
        tie(copy.saved, asked, copy.saved.cockpit.name);
        setStatus(t('cockpit_editor_saved_copy', { name: copy.saved.cockpit.name }));
      } else {
        // No room for a copy: it stays on screen, tied to nothing, so nothing is lost.
        untie(asked);
        setStatus(t('cockpit_editor_stale_full'));
      }
    });

  const remove = () =>
    once(async () => {
      if (id === null) return;
      setConfirmDelete(false);
      const asked: Asked = { id, picks: pickCount() };
      await deleteSavedCockpit(id);
      setSaved((list) => (list ?? []).filter((each) => each.id !== id));
      // What is on screen stays, as a cockpit that is not saved.
      untie(asked);
      setStatus(t('cockpit_editor_deleted'));
    });

  const heading = (text: string) => (
    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{text}</h3>
  );
  const isSaved = id !== null && saved?.some((each) => each.id === id) === true;
  // A cockpit that is on screen but not saved has an entry of its own in the list.
  const picked = isSaved ? `${SAVED_PREFIX}${id}` : active ? CURRENT : '';

  return (
    <section className="space-y-5" data-testid="cockpit-editor">
      <p className="text-xs text-muted-foreground">{t('cockpit_editor_intro')}</p>

      <div className="space-y-2">
        {heading(t('cockpit_editor_cockpit'))}
        <label htmlFor={pickId} className="block text-xs text-muted-foreground">
          {t('cockpit_editor_pick')}
        </label>
        <Select
          id={pickId}
          fieldSize="sm"
          value={picked}
          onChange={(event) => pick(event.target.value)}
          disabled={busy}
          data-testid="cockpit-editor-pick"
        >
          <option value="">{t('cockpit_editor_pick_starting')}</option>
          {picked === CURRENT && (
            <option value={CURRENT}>{t('cockpit_editor_pick_current')}</option>
          )}
          <optgroup label={t('cockpit_editor_pick_presets')}>
            {COCKPIT_PRESETS.map((preset) => (
              <option key={preset.id} value={`${PRESET_PREFIX}${preset.id}`}>
                {t(preset.nameKey)}
              </option>
            ))}
          </optgroup>
          {saved && saved.length > 0 && (
            <optgroup label={t('cockpit_editor_pick_saved')}>
              {saved.map((each) => (
                <option key={each.id} value={`${SAVED_PREFIX}${each.id}`}>
                  {each.cockpit.name}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
        {leftOut.length > 0 && (
          <div className="text-xs text-muted-foreground" data-testid="cockpit-editor-left-out">
            <p>{t('cockpit_editor_left_out')}</p>
            <ul className="list-disc pl-4">
              {leftOut.map((each, index) => (
                <li key={`${index}:${each}`}>{each}</li>
              ))}
            </ul>
          </div>
        )}
        <label htmlFor={nameId} className="block text-xs text-muted-foreground">
          {t('cockpit_editor_name')}
        </label>
        <TextField
          id={nameId}
          fieldSize="sm"
          maxLength={LIMITS.name}
          value={cockpit.name}
          onText={(name) => {
            // An empty name is not a cockpit; the last good one stays until there is one.
            if (name.trim()) change((draft) => void (draft.name = name));
          }}
          data-testid="cockpit-editor-name"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => void save(false)}
            disabled={busy}
            data-testid="cockpit-editor-save"
          >
            {t('cockpit_editor_save')}
          </Button>
          {id !== null && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void save(true)}
              disabled={busy}
              data-testid="cockpit-editor-save-new"
            >
              {t('cockpit_editor_save_new')}
            </Button>
          )}
          {id !== null && !confirmDelete && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setConfirmDelete(true)}
              data-testid="cockpit-editor-delete"
            >
              {t('cockpit_editor_delete')}
            </Button>
          )}
          {id !== null && confirmDelete && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => void remove()}
              disabled={busy}
              data-testid="cockpit-editor-delete-confirm"
            >
              {t('cockpit_editor_delete_confirm')}
            </Button>
          )}
        </div>
        <p className="min-h-4 text-xs text-muted-foreground" role="status" aria-live="polite">
          {status}
        </p>
        {unreadable.length > 0 && (
          <div
            className="space-y-1 rounded-md border border-border p-2"
            data-testid="cockpit-editor-unreadable"
          >
            <p className="text-xs text-muted-foreground">
              {t('cockpit_editor_unreadable', { count: unreadable.length })}
            </p>
            <ul className="space-y-1">
              {unreadable.map((each, index) => (
                <li key={each} className="flex items-center justify-between gap-2 text-xs">
                  <span>{t('cockpit_editor_unreadable_one', { number: index + 1 })}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant={confirmUnreadable === each ? 'destructive' : 'outline'}
                    onClick={() => {
                      if (confirmUnreadable !== each) {
                        setConfirmUnreadable(each);
                        return;
                      }
                      setConfirmUnreadable(null);
                      deleteSavedCockpit(each)
                        .then(() => setUnreadable((list) => list.filter((id) => id !== each)))
                        .catch(() => setStatus(t('cockpit_editor_save_failed')));
                    }}
                    data-testid={`cockpit-editor-unreadable-delete-${index}`}
                  >
                    {t(
                      confirmUnreadable === each
                        ? 'cockpit_editor_delete_confirm'
                        : 'cockpit_editor_unreadable_delete'
                    )}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="space-y-2">
        {heading(t('cockpit_editor_hull'))}
        <SegmentedControl
          aria-label={t('cockpit_editor_hull')}
          size="sm"
          value={hullStyleOf(cockpit.hull)}
          onValueChange={(hull) => change((draft) => void (draft.hull = hull))}
          data-testid="cockpit-editor-hull"
          options={HULL_STYLE_IDS.map((value) => ({ value, label: t(`cockpit_hull_${value}`) }))}
        />
      </div>

      <div className="space-y-2">
        {heading(t('cockpit_set_layout'))}
        <SegmentedControl
          aria-label={t('cockpit_set_layout')}
          size="sm"
          value={prefs.layout}
          onValueChange={(layout) => setCockpitPrefs({ layout })}
          data-testid="cockpit-editor-layout"
          options={COCKPIT_LAYOUTS.map((value) => ({
            value,
            label: t(`cockpit_set_layout_${value}`),
          }))}
        />
        <p className="text-xs text-muted-foreground" data-testid="cockpit-editor-layout-now">
          {t(
            arrangement === 'compact'
              ? 'cockpit_editor_layout_compact'
              : 'cockpit_editor_layout_full'
          )}
        </p>
      </div>

      <div className="space-y-3">
        {heading(t('cockpit_editor_instruments'))}
        <p className="text-xs text-muted-foreground">{t('cockpit_editor_instruments_hint')}</p>
        {SLOTS.map((slot) => {
          const here = instrumentsIn(slot.id);
          const slotName = t(`cockpit_slot_${slot.id.replace('-', '_')}`);
          const free = Object.values(INSTRUMENTS).filter(
            (def) => def.fits.includes(slot.size) && !here.includes(def.id)
          );
          return (
            <fieldset
              key={slot.id}
              className="space-y-1 rounded-md border border-border p-2"
              data-testid={`cockpit-editor-slot-${slot.id}`}
            >
              <legend className="px-1 text-xs font-medium text-foreground">{slotName}</legend>
              {!slotPlacement(arrangement, slot.id).visible && (
                <p
                  className="text-xs text-muted-foreground"
                  data-testid={`cockpit-editor-folded-${slot.id}`}
                >
                  {t('cockpit_editor_slot_folded')}
                </p>
              )}
              {here.length === 0 && (
                <p className="text-xs text-muted-foreground">{t('cockpit_editor_slot_empty')}</p>
              )}
              <ul className="space-y-1">
                {here.map((instrument) => {
                  const name = t(INSTRUMENTS[instrument]?.nameKey ?? 'cockpit_i_standby');
                  return (
                    <li
                      key={instrument}
                      className="flex items-center justify-between gap-2 text-sm"
                    >
                      <span>{name}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={t('cockpit_editor_remove', { name, slot: slotName })}
                        onClick={() =>
                          writeSlot(
                            slot.id,
                            here.filter((each) => each !== instrument)
                          )
                        }
                        data-testid={`cockpit-editor-remove-${slot.id}-${instrument}`}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {here.length < LIMITS.perSlot && free.length > 0 && (
                <Select
                  fieldSize="xs"
                  aria-label={t('cockpit_editor_add_to', { slot: slotName })}
                  value=""
                  onChange={(event) => {
                    if (event.target.value) writeSlot(slot.id, [...here, event.target.value]);
                  }}
                  data-testid={`cockpit-editor-add-${slot.id}`}
                >
                  <option value="">
                    {t(here.length === 0 ? 'cockpit_editor_add' : 'cockpit_editor_add_turn')}
                  </option>
                  {free.map((def) => (
                    <option key={def.id} value={def.id}>
                      {t(def.nameKey)}
                    </option>
                  ))}
                </Select>
              )}
              {(here.length > 1 || sharesTurns(slot.id)) && (
                <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  {t(sharesTurns(slot.id) ? 'cockpit_editor_turn_shared' : 'cockpit_editor_turn')}
                  <NumberField
                    fieldSize="xs"
                    className="w-16"
                    range={COCKPIT_SCHEMA.turnSeconds}
                    value={setup[slot.id]?.turnSeconds ?? 12}
                    onNumber={(seconds) => patchSlot(slot.id, { turnSeconds: seconds })}
                    data-testid={`cockpit-editor-turn-${slot.id}`}
                  />
                </label>
              )}
              {here.includes('text') && (
                <label className="block space-y-1 text-xs text-muted-foreground">
                  {t('cockpit_editor_text')}
                  <TextField
                    fieldSize="xs"
                    maxLength={LIMITS.text}
                    value={setup[slot.id]?.text ?? ''}
                    onText={(text) => patchSlot(slot.id, { text })}
                    data-testid={`cockpit-editor-text-${slot.id}`}
                  />
                </label>
              )}
            </fieldset>
          );
        })}
      </div>

      <div className="space-y-2">
        {heading(t('cockpit_editor_colours'))}
        <SettingRow
          label={t('cockpit_editor_own_colours')}
          hint={t('cockpit_editor_own_colours_hint')}
          checked={ownColours}
          onCheckedChange={(own) =>
            change((draft) => {
              if (own) draft.colors = {};
              else delete draft.colors;
            })
          }
          data-testid="cockpit-editor-own-colours"
        />
        {ownColours && (
          <>
            <div className="flex flex-wrap gap-2">
              {COLOUR_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => change((draft) => void (draft.colors = { ...preset.colours }))}
                  data-testid={`cockpit-editor-colours-${preset.id}`}
                >
                  {t(preset.nameKey)}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              {COCKPIT_SCHEMA.colors.map((name) => (
                <label
                  key={name}
                  className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                >
                  {t(`cockpit_colour_${name.replace(/-/g, '_')}`)}
                  <input
                    type="color"
                    className="h-7 w-10 cursor-pointer rounded border border-input bg-background p-0.5"
                    value={cockpit.colors?.[name] ?? themeColours[name]}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (hexToRgb(value) === null) return;
                      change((draft) => void (draft.colors = { ...draft.colors, [name]: value }));
                    }}
                    data-testid={`cockpit-editor-colour-${name}`}
                  />
                </label>
              ))}
            </div>
          </>
        )}
        {ownColours && !readable && (
          <p className="text-xs text-warning" role="status" data-testid="cockpit-editor-contrast">
            {t('cockpit_editor_contrast')}
          </p>
        )}
      </div>

      <div className="space-y-2">
        {heading(t('cockpit_editor_warp'))}
        <SegmentedControl
          aria-label={t('cockpit_editor_warp')}
          size="sm"
          value={warpStyleOf(cockpit.warp?.style)}
          onValueChange={(style) => change((draft) => void (draft.warp = { ...draft.warp, style }))}
          data-testid="cockpit-editor-warp-style"
          options={WARP_STYLES.map((value) => ({ value, label: t(`cockpit_warp_${value}`) }))}
        />
        <SettingRow
          label={t('cockpit_editor_own_warp')}
          hint={t('cockpit_editor_own_warp_hint')}
          checked={cockpit.warp?.intensity !== undefined}
          onCheckedChange={(own) =>
            change((draft) => {
              const warp = { ...draft.warp };
              if (own) warp.intensity = prefs.warp;
              else delete warp.intensity;
              draft.warp = warp;
            })
          }
          data-testid="cockpit-editor-own-warp"
        />
        {cockpit.warp?.intensity !== undefined && (
          <Slider
            label={t('cockpit_set_warp')}
            min={WARP_MIN}
            max={WARP_MAX}
            step={5}
            value={cockpit.warp.intensity}
            valueText={`${cockpit.warp.intensity}%`}
            onValueChange={(intensity) =>
              change((draft) => void (draft.warp = { ...draft.warp, intensity }))
            }
            data-testid="cockpit-editor-warp"
          />
        )}
      </div>
    </section>
  );
}
