import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupTextCracker, type CrackOptions } from 'meshcore-hashtag-cracker';

import { FinderCpuEngine } from '../lib/finderCpuEngine';
import { ExactNames, crackWithNames, nameAsWritten, spellingsOf } from '../lib/finderNames';
import { groupTextPacket, inProcessWorkers } from './helpers/finderTestPackets';

const cleanup: { destroy(): void }[] = [];
afterEach(() => {
  for (const item of cleanup.splice(0)) item.destroy();
});

const library = () => {
  const cracker = new GroupTextCracker();
  cleanup.push(cracker);
  return cracker;
};

const cpuEngine = (words: string[]) => {
  const engine = new FinderCpuEngine(2, { createWorker: inProcessWorkers() });
  engine.setWordlist(words);
  cleanup.push(engine);
  return engine;
};

const WORDS_ONLY: CrackOptions = { useDictionary: true, maxLength: 0 };

describe('nameAsWritten', () => {
  it('keeps capitals, spaces and symbols, and drops one leading #', () => {
    expect(nameAsWritten(' #Den Haag ')).toBe('Den Haag');
    expect(nameAsWritten('R&D')).toBe('R&D');
    expect(nameAsWritten('Zürich')).toBe('Zürich');
  });

  it('allows 32 UTF-8 bytes with the #, no more', () => {
    expect(nameAsWritten('A'.repeat(31))).toBe('A'.repeat(31));
    expect(nameAsWritten('A'.repeat(32))).toBeNull();
    expect(nameAsWritten('é'.repeat(16))).toBeNull();
  });

  it('refuses what is no name', () => {
    for (const raw of ['', '  ', '###', '--', 'a\tb', 'a\u0000b']) {
      expect(nameAsWritten(raw)).toBeNull();
    }
  });
});

describe('spellingsOf', () => {
  it('gives a one-part name three spellings', () => {
    expect(spellingsOf('test').sort()).toEqual(['TEST', 'Test', 'test']);
    expect(spellingsOf('Test').sort()).toEqual(['TEST', 'Test', 'test']);
  });

  it('gives a name of several parts the likely capitals with each separator', () => {
    const den = spellingsOf('den-haag');
    for (const name of ['den haag', 'Den Haag', 'DEN HAAG', 'Den haag', 'Den_Haag', 'DenHaag']) {
      expect(den).toContain(name);
    }
    expect(spellingsOf('nl-public')).toContain('NL-Public');
    expect(spellingsOf('zuid-holland')).toContain('zuid-Holland');
  });

  it('stays at a few names, whatever the number of parts', () => {
    expect(spellingsOf('a1-b2-c3-d4-e5').length).toBeLessThanOrEqual(24);
  });

  it('leaves out a spelling that does not fit the name field', () => {
    for (const name of spellingsOf('abcdefghijklmno-abcdefghijklmno')) {
      expect(new TextEncoder().encode('#' + name).length).toBeLessThanOrEqual(32);
    }
  });
});

describe('ExactNames', () => {
  it('leaves out names the lowercase wordlist already tries', async () => {
    const names = await ExactNames.build(
      [{ names: ['test', 'Test', '#test', 'den haag'], spell: false }],
      new Set(['test', 'den haag'])
    );
    expect(names.count(true)).toBe(2); // "Test", and "den haag" that the library drops
  });

  it('counts the spellings apart from the names as written', async () => {
    const names = await ExactNames.build([{ names: ['Test'], spell: true }], new Set(['test']));
    expect(names.count(false)).toBe(1);
    expect(names.count(true)).toBe(2); // and "TEST"
  });

  it('gives up when a newer build has started', async () => {
    const names = await ExactNames.build([{ names: ['Test'], spell: true }], new Set(), () => true);
    expect(names.count(true)).toBe(0);
  });
});

const SEVEN = ['test', 'Test', 'TEST', 'Den Haag', 'den haag', 'zuid-Holland', 'Public'];

describe('crackWithNames on the CPU path', () => {
  it.each(SEVEN)('finds #%s when a list holds it as written', async (name) => {
    const packet = groupTextPacket(name, 'carol: hello');
    const names = await ExactNames.build([{ names: SEVEN, spell: false }], new Set(['test']));
    const result = await crackWithNames(
      cpuEngine(['test']),
      names,
      library(),
      packet.hex,
      WORDS_ONLY,
      false
    );
    expect(result).toMatchObject({
      found: true,
      roomName: name,
      key: packet.key,
      decryptedMessage: 'carol: hello',
    });
  });

  it.each(['Test', 'TEST', 'Den Haag', 'den haag', 'zuid-Holland', 'Public', 'NL-Public'])(
    'finds #%s from the lowercase known name with the spellings on, not with them off',
    async (name) => {
      const known = ['test', 'den-haag', 'zuid-holland', 'public', 'nl-public'];
      const names = await ExactNames.build([{ names: known, spell: true }], new Set(known));
      const packet = groupTextPacket(name, 'carol: hello');
      const run = (spellings: boolean) =>
        crackWithNames(cpuEngine(known), names, library(), packet.hex, WORDS_ONLY, spellings);
      expect(await run(true)).toMatchObject({ found: true, roomName: name, key: packet.key });
      expect((await run(false)).found).toBe(false);
    }
  );
});

describe('crackWithNames before any engine', () => {
  const engineThat = (result: { found: boolean }) => ({ crack: vi.fn(async () => result) });

  it('works the same in front of the GPU library, which is then not asked', async () => {
    const names = await ExactNames.build([{ names: ['Den Haag'], spell: false }], new Set());
    const gpu = engineThat({ found: false });
    const packet = groupTextPacket('Den Haag', 'x: y');
    const result = await crackWithNames(gpu, names, library(), packet.hex, WORDS_ONLY, true);
    expect(result).toMatchObject({ found: true, roomName: 'Den Haag' });
    expect(gpu.crack).not.toHaveBeenCalled();
  });

  it('passes the packet on unchanged when no name fits', async () => {
    const names = await ExactNames.build([{ names: ['Den Haag'], spell: false }], new Set());
    const gpu = engineThat({ found: true });
    const packet = groupTextPacket('other', 'x: y');
    const progress = vi.fn();
    await crackWithNames(gpu, names, library(), packet.hex, WORDS_ONLY, true, progress);
    expect(gpu.crack).toHaveBeenCalledWith(packet.hex, WORDS_ONLY, progress);
  });

  it('does not try names when the wordlists are off', async () => {
    const names = await ExactNames.build([{ names: ['Test'], spell: false }], new Set());
    const gpu = engineThat({ found: false });
    const packet = groupTextPacket('Test', 'x: y');
    const options = { ...WORDS_ONLY, useDictionary: false };
    await crackWithNames(gpu, names, library(), packet.hex, options, true);
    expect(gpu.crack).toHaveBeenCalled();
  });
});

describe('the full check for the extra names', () => {
  const now = Math.floor(Date.now() / 1000);
  const find = async (packet: { hex: string }, options: CrackOptions = {}) => {
    const names = await ExactNames.build([{ names: ['Test'], spell: false }], new Set());
    const decoded = await library().decodePacket(packet.hex);
    return names.find(decoded!, options, false);
  };

  // Each case has the right channel hash and MAC: only the filters can refuse it.
  it.each([
    ['an old timestamp', groupTextPacket('Test', 'carol: hi', 1_000_000)],
    ['a timestamp after now', groupTextPacket('Test', 'carol: hi', now + 86400)],
    ['no sender', groupTextPacket('Test', 'no sender here')],
    ['text that is no UTF-8', groupTextPacket('Test', Buffer.from('carol: \xff\xfe', 'latin1'))],
  ])('refuses %s, as the library does', async (_what, packet) => {
    expect(await find(packet)).toBeNull();
  });

  it('refuses a wrong MAC', async () => {
    const { hex } = groupTextPacket('Test', 'carol: hi');
    // header, path length, channel hash, then two MAC bytes
    const wrong = hex.slice(0, 6) + (hex.slice(6, 10) === '0000' ? '0001' : '0000') + hex.slice(10);
    expect(await find({ hex: wrong })).toBeNull();
  });

  it('follows the filter options of the search', async () => {
    const old = groupTextPacket('Test', 'carol: hi', 1_000_000);
    expect(await find(old, { validSeconds: now })).toMatchObject({ found: true });
    expect(await find(old, { useTimestampFilter: false })).toMatchObject({ found: true });
  });

  it('gives the same answer as the library for a lowercase name', async () => {
    for (const [text, at] of [
      ['carol: hi', now],
      ['carol: hi', 1_000_000],
      ['no sender', now],
    ] as const) {
      const packet = groupTextPacket('test', text, at);
      const cracker = library();
      cracker.setWordlist(['test']);
      const theirs = await cracker.crack(packet.hex, { forceCpu: true, maxLength: 0 });
      const names = await ExactNames.build([{ names: ['test'], spell: false }], new Set());
      const ours = names.find((await cracker.decodePacket(packet.hex))!, {}, false);
      expect(ours?.found ?? false).toBe(theirs.found);
      expect(ours?.decryptedMessage).toBe(theirs.decryptedMessage);
      expect(ours?.key).toBe(theirs.key);
    }
  });
});
