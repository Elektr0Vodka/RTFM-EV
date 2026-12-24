import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actingFor } from '../buddy/buddyActing';
import type { BuddyFigure } from '../buddy/buddyFigure';
import { EvAnimator } from '../buddy/own/evAnimator';
import { evCellsFromPixels, evCellText, evPlaceFace } from '../buddy/own/evCells';
import { EV_CHARACTER_IDS, EV_CHARACTERS, evFaceStyleOf } from '../buddy/own/evCharacters';
import { EV_ACTIONS, type EvClip } from '../buddy/own/evClips';
import { EV_EXPRESSIONS, evFaceLines, layoutEvFace } from '../buddy/own/evFace';
import { createOwnPlayer, EV_MOVE_NAMES } from '../buddy/own/evFigure';
import { evPropsOf } from '../buddy/own/evOptions';
import { evPresetOf, loadEvPreset, parseEvPreset } from '../buddy/own/evPreset';

/**
 * Every preset file in `buddy/own/presets/`, the template included. A new
 * character that lacks something fails here first, with the reason in words.
 * Nothing is drawn (jsdom has no WebGL): looks are checked with `npm run buddies`.
 */
const files = import.meta.glob('../buddy/own/presets/*.json', { eager: true, import: 'default' });
const presets = Object.entries(files).map(([path, data]) => ({
  file: path.split('/').pop() as string,
  data,
}));
const errorsOf = (input: unknown): string[] => {
  const result = parseEvPreset(input);
  return result.ok ? [] : result.errors;
};
const template = () =>
  JSON.parse(JSON.stringify(presets.find((p) => p.file === '_template.json')?.data)) as Record<
    string,
    Record<string, unknown>
  > & { habits: Record<string, unknown>[] };

describe('buddy presets: the files', () => {
  it('finds the presets and the template', () => {
    expect(presets.map((p) => p.file).sort()).toEqual(
      ['_template.json', ...EV_CHARACTER_IDS.map((id) => `${id}.json`)].sort()
    );
  });

  it.each(presets)('$file is valid', ({ file, data }) => {
    expect(errorsOf(data)).toEqual([]);
    const character = loadEvPreset(data, file);
    // A file is named after its id; the template is the one exception.
    if (!file.startsWith('_')) expect(file).toBe(`${character.id}.json`);
    // Data only: it survives JSON and reads back the same.
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(loadEvPreset(JSON.parse(JSON.stringify(evPresetOf(character))), file)).toEqual(
      character
    );
  });

  it('has every preset that is not a template in the family, and nothing else', () => {
    const ids = presets.filter((p) => !p.file.startsWith('_')).map((p) => p.file.slice(0, -5));
    expect([...ids].sort()).toEqual([...EV_CHARACTER_IDS].sort());
    for (const id of EV_CHARACTER_IDS) expect(EV_CHARACTERS[id].id).toBe(id);
  });
});

describe('buddy presets: what a character must be able to do', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(presets)(
    '$file: every mapped animation plays to its end',
    ({ file, data }) => {
      const character = loadEvPreset(data, file);
      const player = createOwnPlayer(character);
      player.show();
      vi.advanceTimersByTime(4000);
      const names = [
        ...EV_MOVE_NAMES,
        ...Object.keys(character.moves ?? {}),
        ...character.habits.map((_, i) => `Idle${i + 1}`),
      ];
      // What the player cannot do without.
      for (const name of [
        'Show',
        'GetAttention',
        'Alert',
        'GestureLeft',
        'GestureRight',
        'Idle1',
      ]) {
        expect(player.has(name), `${file} lacks ${name}`).toBe(true);
      }
      // Every mood and direction of the acting table is one of his own movements.
      const acting = actingFor(character.id, {
        names: () => names.filter((n) => player.has(n)),
        has: (n: string) => player.has(n),
        moves: (n: string) => player.has(n),
      } as unknown as BuddyFigure);
      for (const cue of [
        'attention',
        'happy',
        'alert',
        'info',
        'explain',
        'pointLeft',
        'pointRight',
        'pointUp',
        'pointDown',
      ] as const) {
        const scene = acting.scene(cue);
        expect(scene.animation && player.has(scene.animation), `${file}: ${cue}`).toBe(true);
        expect(scene.motion, `${file}: ${cue}`).toBeUndefined();
      }
      expect(acting.idles.length).toBeGreaterThan(0);
      for (const name of names.filter((n) => player.has(n))) {
        const ended = vi.fn();
        player.play(name, { maxMs: 5000, onEnd: ended });
        vi.advanceTimersByTime(7000);
        expect(ended, `${file}: ${name} did not end`).toHaveBeenCalledTimes(1);
      }
      player.dispose();
      // Many frames of fake time: slow on a loaded machine.
    },
    60000
  );

  it.each(presets)('$file: every movement he uses ends by itself', ({ file, data }) => {
    const character = loadEvPreset(data, file);
    const used = new Set([
      ...character.habits.map((habit) => habit.action),
      ...Object.values(character.moves ?? {}),
    ]);
    for (const action of used) {
      const animator = new EvAnimator({ props: evPropsOf(character.options), fidgets: false });
      expect(animator.canPlay(action), `${file}: cannot play ${action}`).toBe(true);
      animator.play(action);
      const clip: EvClip = EV_ACTIONS[action];
      for (let t = 0; t < clip.duration + 1.5; t += 1 / 30) animator.tick(1 / 30);
      expect(animator.isBusy, `${file}: ${action} is still on`).toBe(false);
    }
  });

  it.each(presets)('$file: his face fits the screen and the character cells', ({ file, data }) => {
    const character = loadEvPreset(data, file);
    const style = evFaceStyleOf(character, character.options);
    for (const expr of EV_EXPRESSIONS) {
      const lines = evFaceLines(
        layoutEvFace({ expr, count: 3, label: '#test' }, 16, 9, true, style)
      );
      expect(lines).toHaveLength(9);
      for (const line of lines) expect(line.length, `${file}: ${expr}`).toBeLessThanOrEqual(16);
    }
    // The cell output: a filled picture with his face laid over the screen as text.
    const rgba = new Uint8Array(40 * 40 * 4).fill(255);
    const frame = evCellsFromPixels(rgba, 40, 20);
    expect(
      evPlaceFace(frame, { col: 13, row: 4, cols: 13, rows: 5 }, { expr: 'rtfm' }, style)
    ).toBe(true);
    const text = evCellText(frame);
    expect(text).toHaveLength(20);
    expect(text.every((line) => line.length === 40)).toBe(true);
  });
});

describe('buddy presets: what is wrong is said in words', () => {
  it('names an unknown field, an unknown option and a value that is not allowed', () => {
    const bad = template();
    bad.script = { run: 'x' };
    bad.options.cape = 'red';
    bad.options.top = 'armour';
    bad.options.screen = 'url(http://example.com/x.png)';
    const errors = errorsOf(bad);
    expect(errors.some((e) => e.includes('unknown field "script"'))).toBe(true);
    expect(errors.some((e) => e.includes('unknown option "cape"'))).toBe(true);
    expect(errors.some((e) => e.startsWith('options.top') && e.includes('"hoodie"'))).toBe(true);
    expect(errors.some((e) => e.startsWith('options.screen') && e.includes('#rrggbb'))).toBe(true);
  });

  it('takes a colour by name or as #rrggbb and nothing else', () => {
    const ok = template();
    ok.options.topColour = '#336699';
    const result = parseEvPreset(ok);
    expect(result.ok && result.character.options.topColour).toBe(0x336699);
    const bad = template();
    bad.options.topColour = 0x336699;
    expect(errorsOf(bad)).toHaveLength(1);
  });

  it('refuses lettering that does not fit or cannot be drawn', () => {
    const bad = template();
    bad.options.chestText = 'much too long for a chest';
    bad.options.badge = '\u4e2d';
    bad.voice.prompt = '';
    bad.voice.lines = { happy: '> hi', pleased: 'x'.repeat(17) };
    const errors = errorsOf(bad);
    expect(errors.some((e) => e.startsWith('options.chestText') && e.includes('at most 10'))).toBe(
      true
    );
    expect(errors.some((e) => e.startsWith('options.badge'))).toBe(true);
    expect(errors.some((e) => e.startsWith('voice.prompt'))).toBe(true);
    expect(errors.some((e) => e.includes('"happy" is not an expression'))).toBe(true);
    expect(errors.some((e) => e.startsWith('voice.lines.pleased'))).toBe(true);
  });

  it('refuses a habit he cannot do, and a movement that does not exist', () => {
    const bad = template();
    bad.options.mug = 'none';
    bad.habits = [
      { action: 'sip', weight: 1 },
      { action: 'moonwalk', weight: 1 },
      { action: 'chin', weight: 0 },
    ];
    bad.moves = { Congratulate: 'backflip', 'Bad Name': 'hop' };
    const errors = errorsOf(bad);
    expect(errors.some((e) => e.includes('"sip" needs "mug"'))).toBe(true);
    expect(errors.some((e) => e.includes('"moonwalk" is not a movement'))).toBe(true);
    expect(errors.some((e) => e.startsWith('habits[2].weight'))).toBe(true);
    expect(errors.some((e) => e.startsWith('moves.Congratulate'))).toBe(true);
    expect(errors.some((e) => e.includes('"Bad Name" is not an animation name'))).toBe(true);
  });

  it('never throws on rubbish, and a broken shipped preset stops the load with the reasons', () => {
    for (const input of [null, 3, 'x', [], { format: 2 }, { format: 1, id: 'A B' }]) {
      expect(errorsOf(input).length).toBeGreaterThan(0);
    }
    expect(() => loadEvPreset({ format: 1 }, 'broken.json')).toThrow(/broken\.json is not valid/);
  });
});
