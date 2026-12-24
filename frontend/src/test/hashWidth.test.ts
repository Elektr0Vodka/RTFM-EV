import { describe, expect, it } from 'vitest';

import type { RadioConfig } from '../types';
import { advertPathHashBytes, isNarrowerHash, ownHashBytes } from '../utils/hashWidth';

const radio = (mode: number, supported = true) =>
  ({ path_hash_mode: mode, path_hash_mode_supported: supported }) as RadioConfig;

describe('ownHashBytes', () => {
  it('turns the radio mode into bytes per hop', () => {
    expect(ownHashBytes(radio(0))).toBe(1);
    expect(ownHashBytes(radio(2))).toBe(3);
  });

  it('is unknown without a config, on firmware that does not report it, or for a bad mode', () => {
    expect(ownHashBytes(null)).toBeNull();
    expect(ownHashBytes(radio(0, false))).toBeNull();
    expect(ownHashBytes(radio(3))).toBeNull();
  });
});

describe('isNarrowerHash', () => {
  it('is true only when the node uses fewer bytes than the radio', () => {
    expect(isNarrowerHash(1, 2)).toBe(true);
    expect(isNarrowerHash(2, 2)).toBe(false);
    expect(isNarrowerHash(3, 2)).toBe(false);
  });

  it('is false when either width is unknown', () => {
    expect(isNarrowerHash(null, 2)).toBe(false);
    expect(isNarrowerHash(1, null)).toBe(false);
  });
});

describe('advertPathHashBytes', () => {
  it('takes the widest hop seen on the advert paths', () => {
    expect(
      advertPathHashBytes([
        { path: 'aa', path_len: 1 },
        { path: 'aabbccdd', path_len: 2 },
      ])
    ).toBe(2);
  });

  it('is unknown when only direct adverts were heard', () => {
    expect(advertPathHashBytes([{ path: '', path_len: 0 }])).toBeNull();
    expect(advertPathHashBytes([])).toBeNull();
  });
});
