import { describe, expect, it } from 'vitest';
import { EvAnimator } from '../buddy/own/evAnimator';
import { evCellsFromPixels, evCellText, evPlaceFace } from '../buddy/own/evCells';
import {
  EV_CHARACTER_IDS,
  EV_CHARACTERS,
  evFaceStyleOf,
  isEvCharacterId,
} from '../buddy/own/evCharacters';
import { EV_ACTION_NAMES, EV_ACTIONS, idlePose, type EvClip } from '../buddy/own/evClips';
import { EV_SPOTS } from '../buddy/own/evDims';
import { EV_EXPRESSIONS, evFaceLines, layoutEvFace, type EvFaceState } from '../buddy/own/evFace';
import { hasEvGlyph } from '../buddy/own/evFont';
import {
  EV_DEFAULT_OPTIONS,
  evPropsOf,
  normaliseEvOptions,
  resolveEvColours,
} from '../buddy/own/evOptions';
import { EV_POSE_KEYS } from '../buddy/own/evPose';

const DT = 1 / 60;
const styleOf = (id: (typeof EV_CHARACTER_IDS)[number]) =>
  evFaceStyleOf(EV_CHARACTERS[id], EV_CHARACTERS[id].options);
const lines = (id: (typeof EV_CHARACTER_IDS)[number], state: EvFaceState, big = true) =>
  evFaceLines(layoutEvFace(state, 16, 9, big, styleOf(id)));

describe('the buddy family: presets', () => {
  it('has three characters on one set of options', () => {
    expect(EV_CHARACTER_IDS).toEqual(['elektrovodka', 'sarkasper', 'richard']);
    for (const id of EV_CHARACTER_IDS) {
      const character = EV_CHARACTERS[id];
      expect(character.id).toBe(id);
      expect(isEvCharacterId(id)).toBe(true);
      // A preset is complete and valid: checking it against itself changes nothing.
      expect(normaliseEvOptions(character.options, character.options)).toEqual(character.options);
      expect(Object.keys(character.options).sort()).toEqual(Object.keys(EV_DEFAULT_OPTIONS).sort());
      expect(Object.isFrozen(character.options)).toBe(true);
    }
    expect(isEvCharacterId('clippy')).toBe(false);
    expect(EV_CHARACTERS.elektrovodka.options).toEqual(EV_DEFAULT_OPTIONS);
  });

  it('gives each his own look', () => {
    const { sarkasper, richard } = EV_CHARACTERS;
    expect(sarkasper.options).toMatchObject({
      screen: 'cyan',
      eyes: 'slant',
      headwear: 'cap',
      moustache: 'none',
      top: 'hoodie',
      topColour: 'black',
      chestText: '</>',
      shoes: 'sneakers',
      mug: 'none',
      handItem: 'none',
    });
    expect(richard.options).toMatchObject({
      screen: 'green',
      eyes: 'round',
      glasses: 'round',
      hair: 'sprig',
      top: 'tshirt',
      chestText: 'slackware',
      mug: 'lettered',
      mugText: '#!/bin/sh',
      handItem: 'laptop',
    });
  });

  it('falls back to the character, not to ElektroVodka, for a bad value', () => {
    const base = EV_CHARACTERS.sarkasper.options;
    const options = normaliseEvOptions(
      { ...base, screen: 'pink', top: 'cape', glasses: 'yes' },
      base
    );
    expect(options).toEqual(base);
  });

  it('knows what each of them carries and wears', () => {
    const none = {
      mug: false,
      item: false,
      laptop: false,
      manual: false,
      radio: false,
      bowTie: false,
    };
    expect(evPropsOf(EV_DEFAULT_OPTIONS)).toEqual({ ...none, mug: true, bowTie: true });
    expect(evPropsOf(EV_CHARACTERS.sarkasper.options)).toEqual(none);
    expect(evPropsOf(EV_CHARACTERS.richard.options)).toEqual({
      ...none,
      mug: true,
      item: true,
      laptop: true,
    });
    expect(evPropsOf({ ...EV_DEFAULT_OPTIONS, handItem: 'manual', neckwear: 'tie' })).toEqual({
      ...none,
      mug: true,
      item: true,
      manual: true,
    });
    expect(resolveEvColours({ ...EV_DEFAULT_OPTIONS, neckwearColour: 0x112233 }).neckwear).toBe(
      0x112233
    );
  });

  it('only has habits he can actually do', () => {
    for (const id of EV_CHARACTER_IDS) {
      const character = EV_CHARACTERS[id];
      const animator = new EvAnimator({ props: evPropsOf(character.options) });
      expect(character.habits.length).toBeGreaterThan(0);
      for (const habit of character.habits) {
        expect(EV_ACTION_NAMES).toContain(habit.action);
        expect(habit.weight).toBeGreaterThan(0);
        expect(animator.canPlay(habit.action)).toBe(true);
      }
    }
  });
});

describe('the buddy family: props and movements', () => {
  const animatorFor = (id: (typeof EV_CHARACTER_IDS)[number]) =>
    new EvAnimator({
      props: evPropsOf(EV_CHARACTERS[id].options),
      habits: EV_CHARACTERS[id].habits,
      fidgets: false,
    });

  it('lets a character do only what he has the props for', () => {
    const ev = animatorFor('elektrovodka');
    const kasper = animatorFor('sarkasper');
    const richard = animatorFor('richard');
    expect(ev.play('sip')).toBe(true);
    expect(ev.play('bowtie')).toBe(true);
    expect(ev.play('type')).toBe(false);
    expect(kasper.play('sip')).toBe(false);
    expect(kasper.play('bowtie')).toBe(false);
    expect(kasper.play('shrug')).toBe(true);
    expect(richard.play('type')).toBe(true);
    expect(richard.play('sip')).toBe(true);
    expect(richard.play('bowtie')).toBe(false);
    // Everyone can knock, point, cross his arms and hop.
    for (const animator of [ev, kasper, richard]) {
      for (const name of ['tap', 'point', 'crossArms', 'hop', 'antenna'] as const) {
        expect(animator.canPlay(name)).toBe(true);
      }
    }
  });

  it('stands with what he carries: mug on one side, laptop on the other', () => {
    const empty = idlePose(0, { mug: false, item: false }, 0);
    const loaded = idlePose(0, { mug: true, item: true }, 0);
    expect([loaded.handMx, loaded.handMy, loaded.handMz]).toEqual(EV_SPOTS.mugCarry);
    expect([loaded.handFx, loaded.handFy, loaded.handFz]).toEqual(EV_SPOTS.laptopCarry);
    expect(empty.handFx).toBeCloseTo(-empty.handMx);
    expect(empty.handFy).toBeCloseTo(empty.handMy);
  });

  it('puts the mug and laptop away while both hands are needed, and brings them back', () => {
    const richard = animatorFor('richard');
    richard.tick(DT);
    richard.play('crossArms');
    let hidden = 0;
    let last = richard.tick(DT).pose;
    for (let t = 0; t < 5; t += DT) {
      last = richard.tick(DT).pose;
      hidden = Math.max(hidden, Math.min(last.mugHide, last.laptopHide));
    }
    expect(hidden).toBeGreaterThan(0.99);
    expect(last.mugHide).toBe(0);
    expect(last.laptopHide).toBe(0);
  });

  it('turns the laptop side-on and types on it', () => {
    const richard = animatorFor('richard');
    richard.play('type', { text: '$ grep spam' });
    let turned = 0;
    const texts = new Set<string>();
    for (let t = 0; t < 3; t += DT) {
      const frame = richard.tick(DT);
      turned = Math.max(turned, frame.pose.laptopTurn);
      if (frame.face.expr === 'talk') texts.add(frame.face.text ?? '');
    }
    expect(turned).toBeGreaterThan(0.99);
    expect(texts).toContain('$ grep spam');
    expect(texts.size).toBeGreaterThan(5);
  });

  it('every action drives only channels that exist and returns to rest weight', () => {
    for (const name of EV_ACTION_NAMES) {
      const clip: EvClip = EV_ACTIONS[name];
      expect(clip.fadeIn + clip.fadeOut).toBeLessThanOrEqual(clip.duration);
      for (const t of [0, clip.duration / 3, clip.duration / 2, clip.duration]) {
        const partial = clip.sample(t, { mug: true, item: true });
        for (const [key, value] of Object.entries(partial)) {
          expect(EV_POSE_KEYS).toContain(key);
          expect(Number.isFinite(value)).toBe(true);
        }
      }
    }
  });

  it('picks fidgets from his own habits', () => {
    const seen = new Set<string>();
    const kasper = new EvAnimator({
      seed: 11,
      props: evPropsOf(EV_CHARACTERS.sarkasper.options),
      habits: EV_CHARACTERS.sarkasper.habits,
      restAfter: 1,
    });
    for (let t = 0; t < 400; t += 1 / 20) {
      const frame = kasper.tick(1 / 20);
      if (frame.face.expr === 'music') seen.add('leanBack');
      if (
        frame.pose.elbowF > 0.3 &&
        frame.pose.mugHide > 0.9 &&
        frame.face.expr === 'unimpressed'
      ) {
        seen.add('crossArms');
      }
      if (Math.abs(frame.pose.headRy) > 0.3) seen.add('judge');
    }
    expect(seen).toContain('judge');
    expect(seen).toContain('leanBack');
    expect(seen).toContain('crossArms');
  });
});

describe('the buddy family: faces', () => {
  it('ElektroVodka: block cursors, brows, a > prompt', () => {
    const face = lines('elektrovodka', { expr: 'idle', cursorOn: true });
    expect(face[2]).toBe('  ⎺⎻─      ─⎻⎺  ');
    expect(face[4]).toBe('   ██      ██   ');
    expect(face[7]).toBe(' > _            ');
  });

  it('Sarkasper: wide half-lidded eyes with a slanted lower edge, no brows', () => {
    const face = lines('sarkasper', { expr: 'idle', cursorOn: true });
    expect(face[2].trim()).toBe('');
    expect(face[3].trim()).toBe('');
    expect(face[4]).toBe('  ███      ███  ');
    expect(face[5]).toBe('  ◥██      ██◤  ');
    expect(face[7]).toBe(' > _            ');
    // Bored: only slits are left.
    const bored = lines('sarkasper', { expr: 'unimpressed' });
    expect(bored[4].trim()).toBe('');
    expect(bored[5]).toBe('  ▀▀▀      ▀▀▀  ');
    expect(bored[7]).toBe(' > srsly?       ');
    expect(lines('sarkasper', { expr: 'idle', blink: true })[5]).toBe('  ───      ───  ');
  });

  it('Richard: round eyes, a shell prompt, a wink drawn as <', () => {
    const grid = layoutEvFace({ expr: 'idle', cursorOn: true }, 16, 9, true, styleOf('richard'));
    expect(grid.big.map((glyph) => [glyph.ch, glyph.col, glyph.row])).toEqual([
      ['●', 3, 3],
      ['●', 11, 3],
    ]);
    expect(evFaceLines(grid)[7]).toBe(' $ _            ');
    const wink = layoutEvFace({ expr: 'wink' }, 16, 9, true, styleOf('richard'));
    expect(wink.big.map((glyph) => glyph.ch)).toEqual(['●', '<']);
    expect(evFaceLines(wink)[7]).toBe(' $ ;)           ');
    expect(lines('richard', { expr: 'pleased' })[7]).toBe(' $ exit 0       ');
    // In plain cells a round eye is two half discs.
    expect(lines('richard', { expr: 'idle', cursorOn: true }, false)[4]).toBe('   ◖◗      ◖◗   ');
  });

  it('each has his own large word, and it fits', () => {
    const words = { elektrovodka: 'RTFM.', sarkasper: 'AGAIN?', richard: 'man man' };
    for (const id of EV_CHARACTER_IDS) {
      const grid = layoutEvFace({ expr: 'rtfm' }, 16, 9, true, styleOf(id));
      const big = grid.big.filter((glyph) => glyph.row === 6);
      expect(big.map((glyph) => glyph.ch).join('')).toBe(words[id].replace(/ /g, ''));
      for (const glyph of big) expect(glyph.col + 2).toBeLessThanOrEqual(15);
    }
  });

  it('shows the count large for every character', () => {
    for (const id of EV_CHARACTER_IDS) {
      const grid = layoutEvFace(
        { expr: 'message', count: 3, label: '#test' },
        16,
        9,
        true,
        styleOf(id)
      );
      expect(grid.big.filter((glyph) => glyph.row === 6).map((glyph) => glyph.ch)).toEqual([
        '[',
        '3',
        ']',
      ]);
      expect(evFaceLines(grid)[7]).toBe('        #test   ');
    }
  });

  it('has a question mark and music notes', () => {
    const question = layoutEvFace({ expr: 'question' });
    expect(question.big.map((glyph) => glyph.ch)).toEqual(['?']);
    for (const phase of [0, 1, 2]) {
      const music = layoutEvFace(
        { expr: 'music', zPhase: phase },
        16,
        9,
        true,
        styleOf('sarkasper')
      );
      expect(music.big.filter((glyph) => glyph.ch === '♪' || glyph.ch === '♫')).toHaveLength(
        phase + 1
      );
    }
  });

  it('draws every expression of every character with glyphs the font has, at every size', () => {
    const sizes: [number, number][] = [
      [16, 9],
      [13, 5],
      [10, 4],
      [8, 3],
      [6, 3],
    ];
    for (const id of EV_CHARACTER_IDS) {
      for (const expr of EV_EXPRESSIONS) {
        for (const [cols, rows] of sizes) {
          for (const big of [true, false]) {
            const grid = layoutEvFace(
              { expr, count: 12, label: '#kanaal' },
              cols,
              rows,
              big,
              styleOf(id)
            );
            for (const cell of grid.cells) expect(hasEvGlyph(cell.ch)).toBe(true);
            for (const glyph of grid.big) {
              expect(hasEvGlyph(glyph.ch)).toBe(true);
              expect(glyph.col).toBeGreaterThanOrEqual(0);
              expect(glyph.col + 2).toBeLessThanOrEqual(cols);
              expect(glyph.row + 2).toBeLessThanOrEqual(rows);
            }
            if (!big) expect(grid.big).toHaveLength(0);
          }
        }
      }
    }
  });

  it('keeps the three faces apart in the character-cell output too', () => {
    const picture = new Uint8Array(40 * 40 * 4).fill(255);
    const texts = EV_CHARACTER_IDS.map((id) => {
      const frame = evCellsFromPixels(picture, 40, 20);
      evPlaceFace(
        frame,
        { col: 13, row: 4, cols: 13, rows: 5 },
        { expr: 'idle', cursorOn: true },
        styleOf(id)
      );
      return evCellText(frame).join('\n');
    });
    expect(new Set(texts).size).toBe(3);
    expect(texts[2]).toContain('$ _');
    expect(texts[2]).toContain('◖◗');
  });
});
