import { describe, expect, it } from 'vitest';
import { EvAnimator } from '../buddy/own/evAnimator';
import { EV_CHARACTER_IDS, EV_CHARACTERS } from '../buddy/own/evCharacters';
import {
  decodeEvCustomBuddy,
  encodeEvCustomBuddy,
  EV_CUSTOM_LIMITS,
  EV_EDITOR_FIELDS,
  EV_EDITOR_GROUPS,
  evCharacterOf,
  newEvCustomBuddy,
  parseEvCustomBuddy,
  randomEvOptions,
} from '../buddy/own/evEditor';
import { evFaceLines, layoutEvFace } from '../buddy/own/evFace';
import { hasEvGlyph } from '../buddy/own/evFont';
import {
  EV_DEFAULT_OPTIONS,
  EV_TEXT_LIMITS,
  evPropsOf,
  normaliseEvOptions,
  type EvOptions,
} from '../buddy/own/evOptions';

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) % 4294967296;
    return a / 4294967296;
  };
}

describe('character editor: the fields', () => {
  it('has one field for every option except the outline, each in a known group', () => {
    const keys = EV_EDITOR_FIELDS.map((field) => field.key).sort();
    const expected = Object.keys(EV_DEFAULT_OPTIONS)
      .filter((key) => key !== 'outline')
      .sort();
    expect(keys).toEqual(expected);
    expect(new Set(keys).size).toBe(keys.length);
    for (const field of EV_EDITOR_FIELDS) expect(EV_EDITOR_GROUPS).toContain(field.group);
    for (const group of EV_EDITOR_GROUPS) {
      expect(EV_EDITOR_FIELDS.some((field) => field.group === group)).toBe(true);
    }
  });

  it('offers only values the options accept, and every preset value is among them', () => {
    for (const field of EV_EDITOR_FIELDS) {
      const values =
        field.kind === 'choice'
          ? field.choices
          : field.kind === 'colour'
            ? Object.keys(field.presets)
            : ['Ab-1'.slice(0, field.maxLength)];
      for (const value of values) {
        const options = normaliseEvOptions({ ...EV_DEFAULT_OPTIONS, [field.key]: value });
        expect(options[field.key]).toBe(value);
      }
      if (field.kind !== 'text') {
        for (const id of EV_CHARACTER_IDS) {
          expect(values).toContain(EV_CHARACTERS[id].options[field.key]);
        }
      }
    }
  });

  it('takes any colour from a picker as a number', () => {
    for (const field of EV_EDITOR_FIELDS) {
      if (field.kind !== 'colour') continue;
      const options = normaliseEvOptions({ ...EV_DEFAULT_OPTIONS, [field.key]: 0x12ab9f });
      expect(options[field.key]).toBe(0x12ab9f);
    }
  });

  it('keeps lettering to what can be drawn and to its length', () => {
    const options = normaliseEvOptions({
      ...EV_DEFAULT_OPTIONS,
      badge: '  KAS-2000  ',
      chestText: 'meshcore forever',
      mugText: 'thé\tvert €',
    });
    expect(options.badge).toBe('KAS-2');
    expect(options.chestText).toBe('meshcore f');
    expect(options.mugText).toBe('thé vert');
    for (const text of [options.badge, options.chestText, options.mugText]) {
      for (const ch of text) expect(hasEvGlyph(ch)).toBe(true);
    }
    expect(options.badge.length).toBeLessThanOrEqual(EV_TEXT_LIMITS.badge);
    expect(normaliseEvOptions({ badge: 42 }).badge).toBe('EV-1');
    expect(normaliseEvOptions({ badge: '' }).badge).toBe('');
  });

  it('makes random looks that are always valid, and different from each other', () => {
    const random = seeded(7);
    const looks = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const options = randomEvOptions(random, EV_DEFAULT_OPTIONS);
      expect(normaliseEvOptions(options, EV_DEFAULT_OPTIONS)).toEqual(options);
      expect(options.outline).toBe('dark');
      // Whatever came out, he can stand and move with it.
      const animator = new EvAnimator({ props: evPropsOf(options), fidgets: false });
      expect(Number.isFinite(animator.tick(1 / 60).pose.handFx)).toBe(true);
      looks.add(JSON.stringify(options));
    }
    expect(looks.size).toBeGreaterThan(55);
  });
});

describe('character editor: a buddy somebody made', () => {
  const made = () => {
    const buddy = newEvCustomBuddy('sarkasper', 'Nachtuil');
    buddy.options = {
      ...buddy.options,
      headwear: 'beanie',
      headwearColour: 'orange',
      glasses: 'shades',
      chestText: 'PA3XYZ',
      topColour: 0x335577,
      handItem: 'radio',
    };
    buddy.prompt = '#';
    buddy.bigWord = '73!';
    return buddy;
  };

  it('starts as a copy of one of the family', () => {
    for (const id of EV_CHARACTER_IDS) {
      const buddy = newEvCustomBuddy(id);
      expect(buddy).toEqual({
        version: 1,
        name: EV_CHARACTERS[id].name,
        base: id,
        options: EV_CHARACTERS[id].options,
        prompt: EV_CHARACTERS[id].voice.prompt,
        bigWord: EV_CHARACTERS[id].voice.bigWord,
      });
      expect(buddy.options).not.toBe(EV_CHARACTERS[id].options);
    }
  });

  it('survives being saved as JSON and read back', () => {
    const buddy = made();
    expect(parseEvCustomBuddy(JSON.parse(JSON.stringify(buddy)))).toEqual(buddy);
  });

  it('goes into a short code and comes back the same', () => {
    const buddy = made();
    const code = encodeEvCustomBuddy(buddy);
    expect(code).toMatch(/^ev1\.[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(400);
    expect(decodeEvCustomBuddy(code)).toEqual(buddy);
    expect(decodeEvCustomBuddy(`  ${code}\n`)).toEqual(buddy);
    // An unchanged copy of a character is a very short code.
    const plain = newEvCustomBuddy('richard');
    expect(encodeEvCustomBuddy(plain).length).toBeLessThan(80);
    expect(decodeEvCustomBuddy(encodeEvCustomBuddy(plain))).toEqual(plain);
    // Names in any script survive.
    const named = { ...made(), name: 'Grüße ☕ 你好' };
    expect(decodeEvCustomBuddy(encodeEvCustomBuddy(named))?.name).toBe('Grüße ☕ 你好');
  });

  it('refuses what is not a buddy and never throws', () => {
    const junk: unknown[] = [
      null,
      undefined,
      42,
      'hello',
      'ev1.',
      'ev1.!!!!',
      'ev1.e30',
      `ev1.${'A'.repeat(5000)}`,
      {},
      { version: 2, base: 'richard' },
      { version: 1, base: 'clippy' },
      [],
    ];
    for (const input of junk) {
      expect(parseEvCustomBuddy(input)).toBeNull();
      expect(decodeEvCustomBuddy(input)).toBeNull();
    }
  });

  it('cleans up what somebody else sent', () => {
    const buddy = parseEvCustomBuddy({
      version: 1,
      base: 'elektrovodka',
      name: `  <img src=x onerror=alert(1)>\u0000\n${'x'.repeat(80)}  `,
      prompt: 'rm -rf',
      bigWord: 'averyverylongword',
      options: {
        screen: 'javascript:alert(1)',
        topColour: 99999999,
        headwear: { toString: () => 'cap' },
        chestText: '<script>',
        outline: 'none',
        __proto__: { polluted: true },
        extra: 'ignored',
      },
    })!;
    expect(buddy.name.length).toBe(EV_CUSTOM_LIMITS.name);
    expect(buddy.name.includes('\u0000')).toBe(false);
    expect(buddy.name.includes('\n')).toBe(false);
    expect(buddy.prompt).toBe('rm');
    expect(buddy.bigWord).toBe('averyve');
    expect(buddy.options.screen).toBe('green');
    expect(buddy.options.topColour).toBe('petrol');
    expect(buddy.options.headwear).toBe('none');
    expect(buddy.options.chestText).toBe('<script>');
    expect(buddy.options.outline).toBe('dark');
    expect(Object.keys(buddy.options).sort()).toEqual(Object.keys(EV_DEFAULT_OPTIONS).sort());
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('plays as a character: his look, his prompt and word, the habits of his base', () => {
    const buddy = made();
    const character = evCharacterOf(buddy);
    expect(character.name).toBe('Nachtuil');
    expect(character.id).toBe('sarkasper');
    expect(character.habits).toBe(EV_CHARACTERS.sarkasper.habits);
    expect(character.options).toEqual(buddy.options);
    const style = { ...character.voice, eyes: character.options.eyes };
    expect(evFaceLines(layoutEvFace({ expr: 'idle', cursorOn: true }, 16, 9, true, style))[7]).toBe(
      ' # _            '
    );
    const word = layoutEvFace({ expr: 'rtfm' }, 16, 9, true, style);
    expect(word.big.map((glyph) => glyph.ch).join('')).toBe('73!');
    // With another prompt his base's own lines (which start with the old one) are dropped.
    expect(evFaceLines(layoutEvFace({ expr: 'unimpressed' }, 16, 9, true, style))[7]).toBe(
      ' # sigh         '
    );
    const same = evCharacterOf(newEvCustomBuddy('sarkasper'));
    expect(same.voice.lines).toBe(EV_CHARACTERS.sarkasper.voice.lines);
  });

  it('gives the new things to carry their own movements', () => {
    const withManual = new EvAnimator({
      props: evPropsOf({ ...EV_DEFAULT_OPTIONS, handItem: 'manual' } as EvOptions),
      fidgets: false,
    });
    expect(withManual.play('showManual')).toBe(true);
    expect(withManual.play('type')).toBe(false);
    expect(withManual.play('radioCall')).toBe(false);
    const withRadio = new EvAnimator({
      props: evPropsOf({ ...EV_DEFAULT_OPTIONS, handItem: 'radio' } as EvOptions),
      fidgets: false,
    });
    expect(withRadio.play('radioCall')).toBe(true);
    expect(withRadio.play('showManual')).toBe(false);
  });

  it('reads an option or a value it does not know as the base character has it', () => {
    // The server stores such a code as it is (typed values only); this side decides what it means.
    const compact = { b: 'richard', n: 'Cape', o: { cape: 'red', top: 'armour', hair: 'mohawk' } };
    const code = 'ev1.' + btoa(JSON.stringify(compact)).replace(/=+$/, '');
    const buddy = decodeEvCustomBuddy(code);
    expect(buddy?.name).toBe('Cape');
    expect(buddy?.options.top).toBe(EV_CHARACTERS.richard.options.top);
    expect(buddy?.options.hair).toBe('mohawk');
    expect(buddy?.options).not.toHaveProperty('cape');
    expect(Object.keys(buddy?.options ?? {}).sort()).toEqual(
      Object.keys(EV_CHARACTERS.richard.options).sort()
    );
  });
});
